import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { BoardWithArrows } from './components/BoardWithArrows'
import { EngineVariationPreview } from './components/EngineVariationPreview'
import { ArenaTelemetryPanel } from './components/ArenaTelemetryPanel'
import { EventDeskPanel, type EventDeskMatch } from './components/EventDeskPanel'
import { PublicPages, type SitePage } from './components/PublicPages'
import { useEngine } from './hooks/useEngine'
import { StockfishEngine } from './lib/engine'
import { analyseGame, classifyLiveMoveLoss, formatEval } from './lib/analysis'
import {
  deleteAnalysis,
  deleteGame,
  deleteAiMemory,
  defaultSettings,
  loadAnalyses,
  loadSavedGames,
  loadSettings,
  saveAnalysis,
  saveGame,
  saveSettings,
  loadAiMemory,
  loadActiveGameId,
  saveAiMemory,
  saveActiveGameId,
  type AiCoachExchange,
  type AppSettings,
} from './lib/storage'
import { downloadBlob } from './lib/download'
import { downloadJson, downloadPgn } from './lib/pgn'
import { buildAnalysisPdf, downloadPdf } from './lib/pdf-report'
import type { AnalyzedMove, EngineBuild, EngineBuildComparison, EngineLine, GameAnalysis, SavedGame } from './types/chess'
import { uid } from './lib/id'
import { CLASSIFICATION_LABELS, type MoveClassification } from './types/chess'
import { ClassificationBadge } from './components/ClassificationBadge'
import { detectFenInput, parseChessComArchiveUrl, pgnGameLabel, splitPgnGames } from './lib/chess-import'
import { formatClockSeconds } from './lib/chess-clock'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const SAMPLE = '[Event "CGA Training Game"]\n[White "Player One"]\n[Black "Player Two"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 1-0'

type LiveMoveReview = {
  id: string; fenBefore: string; fenAfter: string; san: string; uci: string; color: 'w' | 'b'
  moveNumber: number; playedAt: number; evalBeforeWhite: number | null; bestMove: string
  evalAfterWhite?: number; lossCp?: number; classification?: MoveClassification; depth?: number
  nodes?: number; nps?: number; timeMs?: number; tbhits?: number
}

type AiProviderId = 'gemini' | 'openai' | 'orcarouter' | 'openrouter' | 'groq'
type SavedAiKey = { id: string; provider: AiProviderId; label: string; model: string; priority: number; enabled: boolean; createdAt: string | null; lastUsedAt: string | null }
type ChessComArchiveMonth = { year: number; month: number }
type ChessComImportedGame = {
  id: string
  pgn: string
  endTime: number
  url: string
  timeControl: string
  timeClass: string
  rated: boolean
  rules: string
  white: { username: string; rating: number | null; result: string }
  black: { username: string; rating: number | null; result: string }
}
type LichessImportedGame = {
  id: string
  pgn: string
  status: string
  ongoing: boolean
  rated: boolean
  speed: string
  variant: string
  createdAt: number
  lastMoveAt: number
  winner: 'white' | 'black' | null
  opening: string
  white: { username: string; rating: number | null; title: string }
  black: { username: string; rating: number | null; title: string }
  clock: { initial: number; increment: number; totalTime: number } | null
  clocks: number[]
  url: string
}
type AiProviderEntry = {
  id: AiProviderId
  label: string
  apiKey: string
  model: string
  models: string[]
  status: 'idle' | 'testing' | 'valid' | 'invalid'
  message: string
}
const AI_PROVIDER_DEFAULTS: AiProviderEntry[] = [
  { id: 'gemini', label: 'Google Gemini', apiKey: '', model: '', models: [], status: 'idle', message: '' },
  { id: 'openai', label: 'OpenAI', apiKey: '', model: '', models: [], status: 'idle', message: '' },
  { id: 'orcarouter', label: 'OrcaRouter', apiKey: '', model: '', models: [], status: 'idle', message: '' },
  { id: 'openrouter', label: 'OpenRouter', apiKey: '', model: '', models: [], status: 'idle', message: '' },
  { id: 'groq', label: 'Groq', apiKey: '', model: '', models: [], status: 'idle', message: '' },
]

function engineScoreForWhite(score: EngineLine['score'] | undefined, sideToMove: 'w' | 'b') {
  if (!score) return 0
  let value = score.type === 'mate'
    ? Math.sign(score.value || 1) * (10000 - Math.abs(score.value) * 10)
    : score.value
  if (sideToMove === 'b') value *= -1
  return value
}

function shortClockTimestamp(value: string) {
  return value.match(/(?:T|\s)(\d{2}:\d{2}(?::\d{2})?)/)?.[1] || value.slice(0, 16)
}

function safeFileName(value: string) {
  return value.trim().replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '') || 'CGA-game'
}

function uciToSan(fen: string, uci: string) {
  const match = uci.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i)
  if (!match) return uci
  try {
    const position = new Chess(fen)
    const move = position.move({
      from: match[1].toLowerCase() as Square,
      to: match[2].toLowerCase() as Square,
      promotion: (match[3]?.toLowerCase() || 'q') as 'q' | 'r' | 'b' | 'n',
    })
    return move?.san || uci
  } catch {
    return uci
  }
}

function getPositionResult(fen: string) {
  try {
    const game = new Chess(fen)
    if (game.isCheckmate()) return game.turn() === 'w' ? '0-1' : '1-0'
    if (game.isDraw()) return '1/2-1/2'
  } catch {
    // Keep an unfinished/invalid position unscored rather than guessing.
  }
  return '*'
}

function buildPgn(sans: string[], white: string, black: string, result: string, startFen: string) {
  const game = new Chess(startFen)
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '.')
  const headers = [
    'Event', 'CGA Chess Studio',
    'Site', 'CGA',
    'Date', today,
    'White', white || 'White',
    'Black', black || 'Black',
    'Result', result || '*',
  ]
  if (startFen !== START) headers.push('SetUp', '1', 'FEN', startFen)
  game.header(...headers)
  for (const san of sans) {
    if (!game.move(san)) throw new Error('Could not export move: ' + san)
  }
  return game.pgn()
}

export default function App() {
  const [activePage, setActivePage] = useState<SitePage>('studio')
  const [lichessLiveGame, setLichessLiveGame] = useState<LichessImportedGame | null>(null)
  const [settings, setSettings] = useState<AppSettings>(() => {
    try { return loadSettings() } catch { return defaultSettings }
  })
  const [settingsOpen, setSettingsOpen] = useState(false)
  const engineSettings = useMemo(
    () => ({
      depth: settings.engineDepth,
      multipv: settings.multipv,
      engineBuild: settings.engineBuild,
    }),
    [settings.engineDepth, settings.multipv, settings.engineBuild],
  )
  const { ready, error: engineError, lines, linesFen, analysing, startInfinite, stop } = useEngine(engineSettings, activePage === 'studio' && !lichessLiveGame?.ongoing)

  const [history, setHistory] = useState<string[]>([START])
  const [moveSans, setMoveSans] = useState<string[]>([])
  const [startFen, setStartFen] = useState(START)
  const [cursor, setCursor] = useState(0)
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null)
  const [reviewIdx, setReviewIdx] = useState(-1)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState({ current: 0, total: 0 })
  const [orientation, setOrientation] = useState<'white' | 'black'>('white')
  const [pgnText, setPgnText] = useState('')
  const [selectedPgnIndex, setSelectedPgnIndex] = useState(0)
  const [error, setError] = useState('')
  const [san, setSan] = useState('')
  const [boardSize, setBoardSize] = useState(520)
  const [analyses, setAnalyses] = useState<GameAnalysis[]>([])
  const [savedGames, setSavedGames] = useState<SavedGame[]>([])
  const [whiteName, setWhiteName] = useState(settings.whiteName || 'White')
  const [blackName, setBlackName] = useState(settings.blackName || 'Black')
  const [gameId, setGameId] = useState(() => loadActiveGameId() || uid())
  const [showArrows, setShowArrows] = useState(true)
  const [autoPlay, setAutoPlay] = useState(false)
  const [toast, setToast] = useState('')
  const [aiQuestion, setAiQuestion] = useState('Explain the current position and suggest a practical plan.')
  const [aiAnswer, setAiAnswer] = useState('')
  const [aiHistory, setAiHistory] = useState<AiCoachExchange[]>([])
  const [aiBusy, setAiBusy] = useState(false)
  const [aiError, setAiError] = useState('')
  // Provider keys stay out of browser storage. The NEXUS database is a shared encrypted vault.
  const [aiProviders, setAiProviders] = useState<AiProviderEntry[]>(AI_PROVIDER_DEFAULTS)
  const [adminAuthenticated, setAdminAuthenticated] = useState(false)
  const [adminPassword, setAdminPassword] = useState('')
  const [adminAuthBusy, setAdminAuthBusy] = useState(false)
  const [adminAuthMessage, setAdminAuthMessage] = useState('')
  const [nexusDbStatus, setNexusDbStatus] = useState('Checking NEXUS shared database…')
  const [savedAiKeys, setSavedAiKeys] = useState<SavedAiKey[]>([])
  const [aiTesting, setAiTesting] = useState<AiProviderId | null>(null)
  const [aiMeta, setAiMeta] = useState('')
  const [emailTo, setEmailTo] = useState('')
  const [emailBusy, setEmailBusy] = useState(false)
  const [emailReady, setEmailReady] = useState(false)
  const [emailProvider, setEmailProvider] = useState('')
  const [emailSender, setEmailSender] = useState('')
  const [emailStatus, setEmailStatus] = useState('')
  const [engineCompareBusy, setEngineCompareBusy] = useState(false)
  const [engineCompareError, setEngineCompareError] = useState('')
  const [liveMoveReviews, setLiveMoveReviews] = useState<LiveMoveReview[]>([])
  const [aiReport, setAiReport] = useState('')
  const [aiReportMeta, setAiReportMeta] = useState('')
  const [aiReportError, setAiReportError] = useState('')
  const [aiReportBusy, setAiReportBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [chessComUsername, setChessComUsername] = useState('')
  const [chessComProfile, setChessComProfile] = useState<{ username: string; name: string; title: string } | null>(null)
  const [chessComArchives, setChessComArchives] = useState<ChessComArchiveMonth[]>([])
  const [chessComArchiveMonth, setChessComArchiveMonth] = useState('')
  const [chessComGames, setChessComGames] = useState<ChessComImportedGame[]>([])
  const [chessComSelectedGameId, setChessComSelectedGameId] = useState('')
  const [chessComLoading, setChessComLoading] = useState(false)
  const [chessComError, setChessComError] = useState('')
  const [chessComTotalGames, setChessComTotalGames] = useState(0)
  const [chessComNextOffset, setChessComNextOffset] = useState<number | null>(null)
  const [chessComLoadingMore, setChessComLoadingMore] = useState(false)
  const chessComRequestIdRef = useRef(0)
  const lichessLivePgnRef = useRef('')
  const [gameProvider, setGameProvider] = useState<'chesscom' | 'lichess'>('chesscom')
  const [lichessSearchMode, setLichessSearchMode] = useState<'username' | 'gameId'>('username')
  const [lichessSearchValue, setLichessSearchValue] = useState('')
  const [lichessGames, setLichessGames] = useState<LichessImportedGame[]>([])
  const [lichessSelectedGameId, setLichessSelectedGameId] = useState('')
  const [lichessLoading, setLichessLoading] = useState(false)
  const [lichessError, setLichessError] = useState('')
  const [lichessMessage, setLichessMessage] = useState('')
  const [lichessLiveUpdatedAt, setLichessLiveUpdatedAt] = useState<number | null>(null)

  const chessComSelectedGame = chessComGames.find((game) => game.id === chessComSelectedGameId) || null
  const lichessSelectedGame = lichessGames.find((game) => game.id === lichessSelectedGameId) || null
  const isLichessLive = Boolean(lichessLiveGame?.ongoing)

  const eventDeskMatch: EventDeskMatch = useMemo(() => {
    const live = lichessLiveGame || lichessSelectedGame
    if (live) return {
      provider: 'Lichess public feed', gameId: live.id, white: live.white.username, black: live.black.username,
      status: live.ongoing ? 'Live · delayed spectator feed' : 'Finished game',
      details: [live.speed, live.opening, live.clock ? (live.clock.initial / 60) + '+' + live.clock.increment : ''].filter(Boolean).join(' · '),
      url: live.url,
    }
    if (chessComSelectedGame) return {
      provider: 'Chess.com public archive', gameId: chessComSelectedGame.id,
      white: chessComSelectedGame.white.username, black: chessComSelectedGame.black.username,
      status: 'Completed archive game',
      details: [chessComSelectedGame.timeControl, chessComSelectedGame.timeClass, chessComSelectedGame.rated ? 'Rated' : 'Unrated'].filter(Boolean).join(' · '),
      url: chessComSelectedGame.url,
    }
    return {
      provider: 'CGA local board', gameId, white: whiteName, black: blackName, status: 'Local study session',
      details: moveSans.length + ' plies loaded', url: '',
    }
  }, [lichessLiveGame, lichessSelectedGame, chessComSelectedGame, gameId, whiteName, blackName, moveSans.length])
  const fenImport = useMemo(() => detectFenInput(pgnText), [pgnText])
  const archiveImport = useMemo(() => parseChessComArchiveUrl(pgnText), [pgnText])
  const pgnGames = useMemo(
    () => fenImport.matched || archiveImport ? [] : splitPgnGames(pgnText),
    [pgnText, fenImport, archiveImport],
  )

  useEffect(() => {
    const storedAnalyses = loadAnalyses()
    const storedGames = loadSavedGames()
    setAnalyses(storedAnalyses)
    setSavedGames(storedGames)

    // Restore the last active, automatically saved game after a browser refresh.
    const activeId = loadActiveGameId()
    if (!activeId) return
    const savedGame = storedGames.find((item) => item.id === activeId)
    if (savedGame) {
      loadSavedGame(savedGame)
      return
    }
    const storedAnalysis = storedAnalyses.find((item) => item.id === activeId)
    if (storedAnalysis) {
      loadSavedGame({
        id: storedAnalysis.id,
        title: storedAnalysis.title,
        white: storedAnalysis.white,
        black: storedAnalysis.black,
        result: storedAnalysis.result,
        date: storedAnalysis.date,
        pgn: storedAnalysis.pgn,
        createdAt: storedAnalysis.createdAt,
        analysisId: storedAnalysis.id,
      })
    }
  }, [])

  useEffect(() => {
    saveActiveGameId(gameId)
  }, [gameId])

  useEffect(() => {
    const memory = loadAiMemory(gameId)
    setAiHistory(memory.coachHistory)
    const latest = memory.coachHistory[memory.coachHistory.length - 1]
    setAiAnswer(latest?.answer || '')
    setAiMeta(latest?.meta || '')
    setAiReport(memory.gameReport)
    setAiReportMeta(memory.gameReportMeta)
    setAiReportError('')
  }, [gameId])

  useEffect(() => {
    let active = true
    const checkVault = async () => {
      try {
        const response = await fetch('/api/admin-auth', { credentials: 'same-origin' })
        const payload = await response.json().catch(() => ({})) as {
          authenticated?: boolean; database?: string; adminConfigured?: boolean; error?: string
        }
        if (!response.ok) throw new Error(payload.error || 'NEXUS database is unavailable.')
        if (!active) return
        setAdminAuthenticated(Boolean(payload.authenticated))
        setNexusDbStatus(payload.adminConfigured
          ? 'NEXUS database connected · CGA admin access is ready.'
          : 'NEXUS database connected · add CGA_ADMIN_PASSWORD in Vercel to unlock the key vault.')
        if (payload.authenticated) await refreshSavedAiKeys()
      } catch (error) {
        if (active) setNexusDbStatus(error instanceof Error ? error.message : 'NEXUS database is not connected.')
      }
    }
    void checkVault()
    return () => { active = false }
  }, [])

  useEffect(() => {
    const resize = () => {
      const width = window.innerWidth
      const available = width < 640 ? width - 28 : width < 1024 ? width - 90 : 560
      setBoardSize(Math.max(280, Math.min(560, available)))
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  useEffect(() => {
    const activeId = lichessLiveGame?.ongoing ? lichessLiveGame.id : ''
    if (!activeId) return
    let active = true
    let inFlight = false
    const poll = async () => {
      if (inFlight) return
      inFlight = true
      try {
        const params = new URLSearchParams({ action: 'game', gameId: activeId })
        const response = await fetch('/api/lichess-public-games?' + params.toString())
        const payload = await response.json().catch(() => ({})) as { game?: LichessImportedGame; error?: string }
        if (!response.ok || !payload.game) throw new Error(payload.error || 'The Lichess live feed could not be refreshed.')
        if (!active) return
        const game = payload.game
        if (game.pgn && game.pgn !== lichessLivePgnRef.current) {
          applyLichessGameToBoard(game)
        } else {
          setLichessLiveGame(game)
          setLichessLiveUpdatedAt(Date.now())
        }
        setLichessGames((items) => items.map((item) => item.id === game.id ? game : item))
        if (!game.ongoing) {
              setLichessMessage('Match finished. Stockfish review is now available.')
          showToast('Lichess match finished — analyse the full game')
        }
      } catch (reason) {
        if (active) setLichessError(reason instanceof Error ? reason.message : 'Live match refresh failed.')
      } finally {
        inFlight = false
      }
    }
    const timer = window.setInterval(() => { void poll() }, 12_000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [lichessLiveGame?.id, lichessLiveGame?.ongoing])

  useEffect(() => {
    if (!ready || busy) {
      if (busy) stop()
      return
    }
    const timeout = window.setTimeout(() => startInfinite(history[cursor] || START), 45)
    return () => {
      window.clearTimeout(timeout)
      stop()
    }
  }, [history, cursor, ready, busy, startInfinite, stop])

  // Review playback advances through the imported mainline without discarding its analysis.
  useEffect(() => {
    if (!autoPlay) return
    const totalMoves = analysis ? analysis.moves.length : Math.max(0, history.length - 1)
    if (cursor >= totalMoves) {
      setAutoPlay(false)
      return
    }
    const timer = window.setTimeout(() => {
      if (analysis) goToMove(cursor)
      else setCursor(cursor + 1)
    }, 850)
    return () => window.clearTimeout(timer)
  }, [autoPlay, cursor, history.length, analysis])

  const fen = history[cursor] || START
  const chess = useMemo(() => {
    try { return new Chess(fen) } catch { return new Chess() }
  }, [fen])

  const currentMove: AnalyzedMove | null = analysis && reviewIdx >= 0
    ? analysis.moves[reviewIdx] || null
    : null

  const liveWhiteEval = engineScoreForWhite(lines[0]?.score, chess.turn())
  const evalCp = currentMove ? currentMove.evalAfter : liveWhiteEval
  const evalText = formatEval(evalCp)
  const evalBar = Math.max(3, Math.min(97, 50 + evalCp / 30))
  const clockStats = useMemo(() => {
    if (!analysis) return null
    const sideStats = (side: 'w' | 'b') => {
      const own = analysis.moves.filter((move) => move.color === side)
      const timed = own.filter((move) => move.elapsedSeconds !== undefined)
      const total = timed.reduce((sum, move) => sum + (move.elapsedSeconds || 0), 0)
      return {
        timedCount: timed.length,
        average: timed.length ? total / timed.length : undefined,
        underTwoSeconds: timed.filter((move) => (move.elapsedSeconds || 0) < 2).length,
      }
    }
    return { white: sideStats('w'), black: sideStats('b'), coverage: analysis.moves.filter((move) => move.elapsedSeconds !== undefined || move.clockRemainingSeconds !== undefined).length }
  }, [analysis])
  const liveMove = cursor > 0 ? liveMoveReviews[cursor - 1] : undefined
  const liveMoveFeedback = useMemo(() => {
    if (analysis || !liveMove || liveMove.fenAfter !== fen || !liveMove.classification) return null
    return { ...liveMove, bestSan: liveMove.bestMove ? uciToSan(liveMove.fenBefore, liveMove.bestMove) : '' }
  }, [analysis, liveMove, fen])

  // Resolve Stockfish's top move against the exact FEN shown on the main board.
  // During a completed-game review, use the next position's stored best move;
  // otherwise use the live engine line only when it belongs to this exact FEN.
  // Never expose engine recommendations while viewing an ongoing competitive game.
  const engineBestMove = useMemo(() => {
    if (isLichessLive) return null
    const nextReviewedMove = analysis?.moves[reviewIdx + 1]
    const archivedBest = nextReviewedMove?.fenBefore === fen ? nextReviewedMove.bestMove || '' : ''
    const liveBest = linesFen === fen
      ? (lines.find((line) => line.multipv === 1) || lines[0])?.pv?.[0] || ''
      : ''
    const candidate = archivedBest || liveBest
    const match = candidate.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i)
    if (!match) return null
    try {
      const position = new Chess(fen)
      const move = position.move({
        from: match[1].toLowerCase() as Square,
        to: match[2].toLowerCase() as Square,
        promotion: (match[3]?.toLowerCase() || 'q') as 'q' | 'r' | 'b' | 'n',
      })
      return move ? { from: move.from, to: move.to, san: move.san, uci: candidate } : null
    } catch {
      return null
    }
  }, [analysis, reviewIdx, fen, linesFen, lines, isLichessLive])
  const bestMoveArrows = showArrows && engineBestMove
    ? [{ from: engineBestMove.from, to: engineBestMove.to, color: '#a9e56f' }]
    : []
  const boardMarker = useMemo(() => {
    if (currentMove) {
      const tone = currentMove.classification === 'blunder' || currentMove.classification === 'missed' ? 'danger' as const
        : currentMove.classification === 'mistake' || currentMove.classification === 'inaccuracy' ? 'warning' as const : 'good' as const
      return currentMove.uci.length >= 4 ? [{ square: currentMove.uci.slice(2, 4), classification: currentMove.classification, tone }] : []
    }
    if (liveMoveFeedback?.classification) {
      const kind = liveMoveFeedback.classification
      const tone = kind === 'blunder' || kind === 'missed' ? 'danger' as const : kind === 'mistake' || kind === 'inaccuracy' ? 'warning' as const : 'good' as const
      return [{ square: liveMoveFeedback.uci.slice(2, 4), classification: kind, tone }]
    }
    return []
  }, [currentMove, liveMoveFeedback])

  useEffect(() => {
    if (analysis || !ready || !lines.length || linesFen !== fen || cursor <= 0) return
    const index = cursor - 1
    const played = liveMoveReviews[index]
    if (!played || played.fenAfter !== fen || played.classification || played.evalBeforeWhite === null) return
    const top = lines.find((line) => line.multipv === 1) || lines[0]
    if (!top || top.depth < Math.min(10, settings.engineDepth)) return
    const afterWhite = engineScoreForWhite(top.score,chess.turn())
    const loss = Math.max(0,played.color === 'w' ? played.evalBeforeWhite-afterWhite : afterWhite-played.evalBeforeWhite)
    const classification = classifyLiveMoveLoss(loss,!!played.bestMove && played.uci === played.bestMove)
    setLiveMoveReviews((previous)=>previous.map((item,i)=>i===index?{...item,evalAfterWhite:afterWhite,lossCp:loss,classification,depth:top.depth}:item))
  },[analysis,ready,lines,linesFen,cursor,liveMoveReviews,fen,settings.engineDepth,chess])
  const fairPlayStats = useMemo(() => {
    if (!analysis) return null
    const summarize = (side: 'w' | 'b') => {
      const moves = analysis.moves.filter((move) => move.color === side)
      const checked = moves.filter((move) => !!move.bestMove)
      const matches = checked.filter((move) => move.uci === move.bestMove).length
      return {
        moves: moves.length,
        checked: checked.length,
        matches,
        rate: checked.length ? Math.round(matches / checked.length * 100) : 0,
      }
    }
    return { white: summarize('w'), black: summarize('b') }
  }, [analysis])
  const keyMoments = useMemo(() => {
    if (!analysis) return []
    return analysis.moves
      .map((move, index) => ({ move, index }))
      .filter(({ move }) => ['blunder', 'mistake', 'inaccuracy', 'missed'].includes(move.classification))
      .sort((a, b) => Math.abs(b.move.evalChange) - Math.abs(a.move.evalChange))
      .slice(0, 8)
  }, [analysis])

  const lastMove = useMemo(() => {
    if (currentMove?.uci && currentMove.uci.length >= 4) {
      return { from: currentMove.uci.slice(0, 2), to: currentMove.uci.slice(2, 4) }
    }
    if (cursor <= 0) return null
    try {
      const replay = new Chess(startFen)
      let last: { from: string; to: string } | null = null
      for (const move of moveSans.slice(0, cursor)) {
        const played = replay.move(move)
        if (played) last = { from: played.from, to: played.to }
      }
      return last
    } catch {
      return null
    }
  }, [currentMove, cursor, moveSans, startFen])

  const showToast = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(''), 2600)
  }, [])

  async function askCoach(preset?: string) {
    if (lichessLiveGame?.ongoing) {
      setAiError('The coach is paused during an active online match. Review the game after it finishes.')
      return
    }
    const question = (preset ?? aiQuestion).trim()
    if (!question) {
      setAiError('Enter a question for the coach first.')
      return
    }
    setAiBusy(true)
    setAiError('')
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 50000)
    const recentMoves = analysis && reviewIdx >= 0
      ? analysis.moves.slice(Math.max(0, reviewIdx - 7), reviewIdx + 1).map((move) => move.san)
      : moveSans.slice(Math.max(0, cursor - 12), cursor)
    const configuredProviders = providerPayload()
    try {
      const response = await fetch('/api/chess-coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          question,
          fen: currentMove?.fenBefore || fen,
          selectedMove: currentMove?.san || (cursor > 0 ? moveSans[cursor - 1] : ''),
          color: currentMove?.color || chess.turn(),
          classification: currentMove?.classification || '',
          evaluation: currentMove?.evalBefore ?? evalCp,
          engineLine: currentMove?.pv?.slice(0, 6) || lines[0]?.pv?.slice(0, 6) || [],
          recentMoves,
          providers: configuredProviders,
        }),
      })
      const payload = await response.json().catch(() => ({})) as {
        text?: string; error?: string; providerUsed?: string; modelUsed?: string; fallbackFrom?: string[]
      }
      if (!response.ok) throw new Error(payload.error || 'The AI coach request failed.')
      if (!payload.text) throw new Error('The AI coach returned an empty response.')
      const fallback = payload.fallbackFrom?.length ? ' · fallback used after ' + payload.fallbackFrom.join(', ') : ''
      const meta = 'Answered by ' + (payload.providerUsed || 'AI provider') + (payload.modelUsed ? ' / ' + payload.modelUsed : '') + fallback
      const exchange: AiCoachExchange = {
        id: uid(),
        question,
        answer: payload.text,
        meta,
        fen: currentMove?.fenBefore || fen,
        selectedMove: currentMove?.san || (cursor > 0 ? moveSans[cursor - 1] : ''),
        createdAt: Date.now(),
      }
      const nextHistory = [...aiHistory, exchange].slice(-10)
      setAiHistory(nextHistory)
      setAiAnswer(payload.text)
      setAiMeta(meta)
      if (!saveAiMemory(gameId, { coachHistory: nextHistory })) {
        setAiError('Answer received, but this browser could not save it. Check local storage space or browser privacy settings.')
      }
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'The AI coach could not answer.'
      setAiError(message.includes('abort')
        ? 'AI fallback chain timed out. Check provider availability or reduce the number of configured providers.'
        : message)
    } finally {
      window.clearTimeout(timeout)
      setAiBusy(false)
    }
  }
  function makeLiveMoveRecord(beforeFen: string, afterFen: string, move: {from:string;to:string;promotion?:string;color:'w'|'b';san:string}, beforeLines: EngineLine[], evaluatedFen: string | null): LiveMoveReview {
    const before = new Chess(beforeFen)
    const top = evaluatedFen === beforeFen
      ? beforeLines.find((line) => line.multipv === 1) || beforeLines[0]
      : undefined
    // A move is only rated when its exact pre-move FEN has a settled engine score.
    const reliable = top && top.depth >= Math.min(10, settings.engineDepth) ? top : undefined
    return {
      id: uid(), fenBefore: beforeFen, fenAfter: afterFen, san: move.san,
      uci: move.from + move.to + (move.promotion || ''), color: move.color,
      moveNumber: Number(beforeFen.split(' ')[5] || '1'), playedAt: Date.now(),
      evalBeforeWhite: reliable ? engineScoreForWhite(reliable.score,before.turn()) : null,
      bestMove: reliable?.pv?.[0] || '', depth: reliable?.depth,
      nodes: reliable?.nodes, nps: reliable?.nps, timeMs: reliable?.time, tbhits: reliable?.tbhits,
    }
  }

  function applyFen(nextFen: string, sanMove: string, record?: LiveMoveReview) {
    setHistory((previous) => [...previous.slice(0,cursor+1),nextFen])
    setMoveSans((previous) => [...previous.slice(0,cursor),sanMove])
    setCursor(cursor+1)
    if(record) setLiveMoveReviews((previous) => [...previous.slice(0,cursor),record])
    setAnalysis(null); setReviewIdx(-1)
  }

  const onPieceMove = useCallback((from: Square,to: Square,promotion:'q'|'r'|'b'|'n'='q') => {
    if(busy || lichessLiveGame?.ongoing) return false
    try {
      const beforeFen=fen
      const game=new Chess(beforeFen)
      const move=game.move({from,to,promotion})
      if(!move) return false
      const afterFen=game.fen()
      const record=makeLiveMoveRecord(beforeFen,afterFen,move,lines,linesFen)
      applyFen(afterFen,move.san,record)
      return true
    } catch { return false }
  },[fen,busy,cursor,lines,linesFen,settings.engineDepth,lichessLiveGame?.ongoing])

  function playSan(value: string) {
    if (lichessLiveGame?.ongoing) return
    const input = value.trim()
    if (!input) return
    try {
      const game = new Chess(fen)
      const uci = input.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i)
      const move = uci
        ? game.move({
            from: uci[1].toLowerCase() as Square,
            to: uci[2].toLowerCase() as Square,
            promotion: (uci[3]?.toLowerCase() || 'q') as 'q' | 'r' | 'b' | 'n',
          })
        : game.move(input)
      if (!move) throw new Error('Illegal move')
      const afterFen = game.fen()
      const record = makeLiveMoveRecord(fen, afterFen, move, lines, linesFen)
      applyFen(afterFen, move.san, record)
      setSan('')
      setError('')
    } catch {
      setError('That move is not legal in the current position. Try SAN (Nf3) or UCI (e2e4).')
    }
  }

  function resetBoard() {
    if (engineCompareBusy || lichessLiveGame?.ongoing) return
    stop()
    setAutoPlay(false)
    setHistory([START])
    setMoveSans([])
    setStartFen(START)
    setCursor(0)
    setAnalysis(null)
    setReviewIdx(-1)
    setLiveMoveReviews([])
    setAiReport('')
    setGameId(uid())
    setPgnText('')
    setSan('')
    setError('')
  }

  function goToMove(index: number) {
    if (!analysis) return
    const base = analysis.moves[0]?.fenBefore || START
    const selectedMoves = analysis.moves.slice(0, index + 1)
    setStartFen(base)
    setHistory([base, ...selectedMoves.map((move) => move.fenAfter)])
    setMoveSans(analysis.moves.map((move) => move.san))
    setCursor(index + 1)
    setLiveMoveReviews([])
    setReviewIdx(index)
  }

  function goToStart() {
    setCursor(0)
    setReviewIdx(-1)
  }

  function goToEnd() {
    if (analysis?.moves.length) {
      goToMove(analysis.moves.length - 1)
      return
    }
    setCursor(Math.max(0, history.length - 1))
    setReviewIdx(-1)
  }

  function undo() {
    if (cursor <= 0) return
    if (analysis) {
      goToMove(cursor - 2)
      return
    }
    setCursor((value) => value - 1)
    setReviewIdx(-1)
  }

  function redo() {
    const totalMoves = analysis ? analysis.moves.length : history.length - 1
    if (cursor >= totalMoves) return
    if (analysis) {
      goToMove(cursor)
      return
    }
    setCursor((value) => value + 1)
    setReviewIdx(-1)
  }

  function currentPgn() {
    const result = analysis && cursor === moveSans.length ? analysis.result : getPositionResult(fen)
    return buildPgn(moveSans.slice(0, cursor), whiteName, blackName, result, startFen)
  }

  function saveCurrentGame() {
    try {
      // A reviewed analysis is saved as the complete game, not just the selected half-move.
      const pgn = analysis?.pgn || currentPgn()
      const today = new Date().toISOString().slice(0, 10)
      const record: SavedGame = {
        id: gameId,
        title: (whiteName || 'White') + ' vs ' + (blackName || 'Black'),
        white: whiteName || 'White',
        black: blackName || 'Black',
        result: analysis?.result || getPositionResult(fen),
        date: analysis?.date || today,
        pgn,
        createdAt: Date.now(),
        analysisId: analysis?.id,
      }
      saveGame(record)
      setSavedGames(loadSavedGames())
      showToast('Game saved to your local library')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save this game in browser storage.')
    }
  }

  function downloadCurrentPgn() {
    try {
      const pgn = currentPgn()
      downloadBlob(pgn, safeFileName(whiteName + '_vs_' + blackName) + '.pgn', 'application/x-chess-pgn')
      showToast('PGN export prepared')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not export this game.')
    }
  }

  function downloadCurrentFen() {
    downloadBlob(fen + '\n', 'CGA-position.fen', 'text/plain')
    showToast('FEN position exported')
  }

  async function shareCurrentGame() {
    try {
      const pgn = currentPgn()
      const shareText = [
        'CGA Chess Studio · ' + (whiteName || 'White') + ' vs ' + (blackName || 'Black'),
        'Current evaluation (White perspective): ' + evalText,
        'Current position FEN: ' + fen,
        '',
        pgn,
      ].join('\n')
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: 'CGA Chess Studio game', text: shareText })
        showToast('Game shared')
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText)
        showToast('Game, FEN and evaluation copied')
      } else {
        downloadBlob(shareText, 'CGA-share.txt', 'text/plain')
        showToast('Share text exported')
      }
    } catch (reason) {
      if (reason instanceof Error && reason.name === 'AbortError') return
      setError(reason instanceof Error ? reason.message : 'Could not share this position.')
    }
  }

  function downloadPositionJson() {
    const payload = {
      application: 'CGA Chess Studio',
      developedBy: 'Arnesh',
      exportedAt: new Date().toISOString(),
      white: whiteName,
      black: blackName,
      fen,
      startFen,
      moves: moveSans.slice(0, cursor),
      pgn: currentPgn(),
      analysis: analysis || undefined,
    }
    downloadBlob(JSON.stringify(payload, null, 2), 'CGA-game.json', 'application/json')
    showToast('Game data exported')
  }

  function loadSavedGame(record: SavedGame) {
    if (engineCompareBusy || lichessLiveGame?.ongoing) return
    try {
      const parsed = new Chess()
      parsed.loadPgn(record.pgn)
      const headers = parsed.header()
      const base = headers.FEN || START
      const replay = new Chess(base)
      const verboseMoves = parsed.history({ verbose: true })
      const positions = [base]
      const sans: string[] = []
      for (const move of verboseMoves) {
        const next = replay.move({
          from: move.from,
          to: move.to,
          promotion: move.promotion || 'q',
        })
        if (!next) throw new Error('The saved PGN contains a move that cannot be replayed.')
        positions.push(replay.fen())
        sans.push(next.san)
      }
      const report = record.analysisId ? loadAnalyses().find((item) => item.id === record.analysisId) || null : null
      setStartFen(base)
      setHistory(positions)
      setMoveSans(sans)
      setCursor(sans.length)
      setAnalysis(report)
      setLiveMoveReviews([])
      setReviewIdx(-1)
      setGameId(record.id)
      setWhiteName(record.white)
      setBlackName(record.black)
      setPgnText(record.pgn)
      setError('')
      showToast('Game loaded from your library')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load that saved game.')
    }
  }

  function applyLichessGameToBoard(game: LichessImportedGame) {
    try {
      const parsed = new Chess()
      parsed.loadPgn(game.pgn)
      const headers = parsed.header()
      const base = headers.FEN || START
      const replay = new Chess(base)
      const verboseMoves = parsed.history({ verbose: true })
      const positions = [base]
      const sans: string[] = []
      for (const move of verboseMoves) {
        const next = replay.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' })
        if (!next) throw new Error('A move in the public game could not be replayed.')
        positions.push(replay.fen())
        sans.push(next.san)
      }
      const white = game.white.username || headers.White || 'White'
      const black = game.black.username || headers.Black || 'Black'
      setStartFen(base)
      setHistory(positions)
      setMoveSans(sans)
      setCursor(Math.max(0, positions.length - 1))
      setAnalysis(null)
      setLiveMoveReviews([])
      setReviewIdx(-1)
      setAiReport('')
      setAiReportMeta('')
      setGameId(game.id)
      setWhiteName(white)
      setBlackName(black)
      setPgnText(game.pgn)
      lichessLivePgnRef.current = game.pgn
      setLichessLiveGame(game)
      setLichessLiveUpdatedAt(Date.now())
      setError('')
      return true
    } catch (reason) {
      setLichessError(reason instanceof Error ? reason.message : 'Could not display this Lichess game.')
      return false
    }
  }

  async function searchLichessGames() {
    const value = lichessSearchValue.trim()
    if (!value) {
      setLichessError(lichessSearchMode === 'gameId' ? 'Enter an 8-character Lichess game ID.' : 'Enter a Lichess username.')
      return
    }
    setLichessLoading(true)
    setLichessError('')
    setLichessMessage('')
    setLichessGames([])
    setLichessSelectedGameId('')
    try {
      const params = new URLSearchParams(lichessSearchMode === 'gameId'
        ? { action: 'game', gameId: value }
        : { action: 'recent', username: value })
      const response = await fetch('/api/lichess-public-games?' + params.toString())
      const payload = await response.json().catch(() => ({})) as {
        game?: LichessImportedGame
        games?: LichessImportedGame[]
        message?: string
        error?: string
      }
      if (!response.ok) throw new Error(payload.error || 'Lichess search failed.')
      const games = payload.game ? [payload.game] : payload.games || []
      setLichessGames(games)
      setLichessSelectedGameId(games[0]?.id || '')
      setLichessMessage(payload.message || (games.length ? 'Select a game to review. Recent games are listed newest first.' : 'No matching public games were returned.'))
    } catch (reason) {
      setLichessError(reason instanceof Error ? reason.message : 'Could not search Lichess games.')
    } finally {
      setLichessLoading(false)
    }
  }

  async function findOngoingLichessMatches() {
    const username = lichessSearchValue.trim()
    if (lichessSearchMode !== 'username' || !username) {
      setLichessError('Enter a Lichess username to search for ongoing matches.')
      return
    }
    setLichessLoading(true)
    setLichessError('')
    setLichessMessage('')
    try {
      const params = new URLSearchParams({ action: 'ongoing', username })
      const response = await fetch('/api/lichess-public-games?' + params.toString())
      const payload = await response.json().catch(() => ({})) as { games?: LichessImportedGame[]; message?: string; error?: string; delayed?: boolean }
      if (!response.ok) throw new Error(payload.error || 'Could not retrieve ongoing matches.')
      const games = payload.games || []
      setLichessGames(games)
      setLichessSelectedGameId(games[0]?.id || '')
      setLichessMessage(games.length
        ? games.length + ' public ongoing match(es) found. Moves are intentionally delayed by Lichess for fair play.'
        : payload.message || 'No ongoing public matches were found for this player.')
    } catch (reason) {
      setLichessError(reason instanceof Error ? reason.message : 'Could not retrieve ongoing matches.')
    } finally {
      setLichessLoading(false)
    }
  }

  async function trackSelectedLichessMatch() {
    const selected = lichessGames.find((game) => game.id === lichessSelectedGameId)
    if (!selected) {
      setLichessError('Select a Lichess match first.')
      return
    }
    setLichessError('')
    setLichessMessage('')
    setLichessLoading(true)
    stop()
    try {
      const params = new URLSearchParams({ action: 'game', gameId: selected.id })
      const response = await fetch('/api/lichess-public-games?' + params.toString())
      const payload = await response.json().catch(() => ({})) as { game?: LichessImportedGame; error?: string }
      if (!response.ok || !payload.game) throw new Error(payload.error || 'Could not open this Lichess match.')
      if (!payload.game.ongoing) throw new Error('This match is already finished. Choose Analyse selected game to run a full review.')
      if (!applyLichessGameToBoard(payload.game)) return
      setLichessMessage('Live viewer connected · public moves are delayed by Lichess. Engine assistance is paused until the match ends.')
      showToast('Lichess live viewer connected')
    } catch (reason) {
      setLichessError(reason instanceof Error ? reason.message : 'Could not start the live match viewer.')
    } finally {
      setLichessLoading(false)
    }
  }

  async function analyseSelectedLichessGame() {
    const selected = lichessGames.find((game) => game.id === lichessSelectedGameId)
    if (!selected) {
      setLichessError('Select a Lichess game first.')
      return
    }
    if (selected.ongoing) {
      setLichessError('This match is still live. Use Track live match; full engine analysis becomes available after it finishes.')
      return
    }
    setPgnText(selected.pgn)
    setSelectedPgnIndex(0)
    setLichessLiveGame(null)
    void runAnalysis(selected.pgn, { white: selected.white.username, black: selected.black.username })
  }

  function removeSavedGame(id: string) {
    deleteGame(id)
    deleteAiMemory(id)
    if (gameId === id) setGameId(uid())
    setSavedGames(loadSavedGames())
    showToast('Saved game removed')
  }

  function persistSettings(next: AppSettings) {
    setSettings(next)
    try { saveSettings(next) } catch { showToast('Settings could not be stored in this browser.') }
  }

  function updateAiProvider(id: AiProviderId, patch: Partial<AiProviderEntry>) {
    setAiProviders((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item))
  }

  async function refreshSavedAiKeys() {
    const response = await fetch('/api/ai-keys', { credentials: 'same-origin' })
    const payload = await response.json().catch(() => ({})) as { keys?: SavedAiKey[]; error?: string }
    if (!response.ok) throw new Error(payload.error || 'Could not load the shared provider-key vault.')
    const keys = payload.keys || []
    setSavedAiKeys(keys)
    setNexusDbStatus('NEXUS database connected · ' + keys.length + ' encrypted provider key(s) stored in the shared vault.')
  }

  async function signInToAdmin() {
    setAdminAuthBusy(true)
    setAdminAuthMessage('')
    try {
      const response = await fetch('/api/admin-auth', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: adminPassword }),
      })
      const payload = await response.json().catch(() => ({})) as { authenticated?: boolean; error?: string }
      if (!response.ok || !payload.authenticated) throw new Error(payload.error || 'CGA admin unlock failed.')
      setAdminAuthenticated(true)
      setAdminPassword('')
      setAdminAuthMessage('Admin vault unlocked.')
      await refreshSavedAiKeys()
    } catch (error) {
      setAdminAuthMessage(error instanceof Error ? error.message : 'CGA admin unlock failed.')
    } finally {
      setAdminAuthBusy(false)
    }
  }

  async function signOutAdmin() {
    setAdminAuthBusy(true)
    try {
      await fetch('/api/admin-auth', { method: 'DELETE', credentials: 'same-origin' })
    } finally {
      setAdminAuthenticated(false)
      setSavedAiKeys([])
      setAdminAuthMessage('Admin vault locked on this browser.')
      setAdminAuthBusy(false)
    }
  }

  async function removeSavedAiKey(id: string) {
    try {
      const response = await fetch('/api/ai-keys?id=' + encodeURIComponent(id), {
        method: 'DELETE',
        credentials: 'same-origin',
      })
      const payload = await response.json().catch(() => ({})) as { error?: string }
      if (!response.ok) throw new Error(payload.error || 'Could not remove this saved key.')
      setSavedAiKeys((items) => items.filter((item) => item.id !== id))
      showToast('Provider key removed from NEXUS vault')
    } catch (error) {
      setAdminAuthMessage(error instanceof Error ? error.message : 'Could not remove this saved key.')
    }
  }

  async function moveSavedAiKey(id: string, direction: -1 | 1) {
    const ordered = [...savedAiKeys].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id))
    const index = ordered.findIndex((item) => item.id === id)
    const nextIndex = index + direction
    if (index < 0 || nextIndex < 0 || nextIndex >= ordered.length) return
    ;[ordered[index], ordered[nextIndex]] = [ordered[nextIndex], ordered[index]]
    try {
      const results = await Promise.all(ordered.map((item, priority) => fetch('/api/ai-keys', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, priority }),
      })))
      const failed = results.find((response) => !response.ok)
      if (failed) throw new Error('Could not save the provider fallback order.')
      await refreshSavedAiKeys()
    } catch (error) {
      setAdminAuthMessage(error instanceof Error ? error.message : 'Could not reorder saved keys.')
    }
  }

  async function testAiProvider(id: AiProviderId) {
    const entry = aiProviders.find((item) => item.id === id)
    if (!entry) return
    const suppliedKey = entry.apiKey.trim()
    if (!suppliedKey) {
      updateAiProvider(id, { status: 'invalid', message: 'Enter an API key to validate it.' })
      return
    }
    setAiTesting(id)
    updateAiProvider(id, { status: 'testing', message: 'Checking key and loading available models…' })
    try {
      const response = await fetch('/api/ai-providers', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: id, apiKey: suppliedKey }),
      })
      const payload = await response.json().catch(() => ({})) as { valid?: boolean; models?: string[]; error?: string }
      if (!response.ok || !payload.valid || !payload.models?.length) {
        throw new Error(payload.error || 'Provider validation failed.')
      }
      const models = payload.models
      const preference = id === 'gemini'
        ? models.find((model) => /flash/i.test(model))
        : id === 'openai'
          ? models.find((model) => /gpt-4o-mini|gpt-5-mini|gpt-4\.1-mini/i.test(model))
          : id === 'groq'
            ? models.find((model) => /llama.*instruct|qwen.*instruct/i.test(model))
            : id === 'orcarouter'
              ? models.find((model) => model === 'orcarouter/auto')
              : models[0]
      const model = entry.model && models.includes(entry.model) ? entry.model : preference || models[0]
      updateAiProvider(id, {
        apiKey: suppliedKey,
        models,
        model,
        status: 'valid',
        message: models.length + ' compatible models loaded. Choose a model, then save this key to the shared vault.',
      })
      showToast(entry.label + ' key validated')
    } catch (reason) {
      updateAiProvider(id, { status: 'invalid', message: reason instanceof Error ? reason.message : 'Could not validate provider.' })
    } finally {
      setAiTesting(null)
    }
  }

  async function saveAiProvider(id: AiProviderId) {
    const entry = aiProviders.find((item) => item.id === id)
    if (!entry || !entry.apiKey.trim() || entry.status !== 'valid') return
    if (!adminAuthenticated) {
      updateAiProvider(id, { message: 'Unlock the CGA admin vault before saving keys to NEXUS.' })
      return
    }
    setAiTesting(id)
    updateAiProvider(id, { message: 'Encrypting and saving this key to the shared NEXUS database…' })
    try {
      const count = savedAiKeys.filter((item) => item.provider === id).length
      const response = await fetch('/api/ai-keys', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: id,
          apiKey: entry.apiKey.trim(),
          label: entry.label + ' Key ' + (count + 1),
          model: entry.model,
          priority: savedAiKeys.length,
        }),
      })
      const payload = await response.json().catch(() => ({})) as { saved?: boolean; error?: string }
      if (!response.ok || !payload.saved) throw new Error(payload.error || 'The NEXUS key vault could not save this key.')
      await refreshSavedAiKeys()
      updateAiProvider(id, {
        apiKey: '',
        status: 'idle',
        message: 'Saved as a separate encrypted key in the shared NEXUS vault. You can add another key for this provider.',
      })
      showToast(entry.label + ' key saved to NEXUS')
    } catch (error) {
      updateAiProvider(id, { message: error instanceof Error ? error.message : 'Could not save this provider key.' })
    } finally {
      setAiTesting(null)
    }
  }

  function providerPayload() {
    return aiProviders
      .filter((provider) => provider.status === 'valid' && provider.apiKey.trim() && provider.model.trim())
      .map(({ id, apiKey, model }) => ({ id, apiKey, model }))
  }

  async function checkEmailDelivery() {
    setEmailBusy(true); setEmailReady(false); setEmailStatus('Checking configured SMTP / email connection…')
    setEmailProvider(''); setEmailSender('')
    try {
      const response = await fetch('/api/send-report', {
        method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({action:'check'}),
      })
      const payload = await response.json().catch(() => ({})) as {
        ready?:boolean;provider?:string;from?:string;message?:string;error?:string;missing?:string[];hint?:string;smtpWarning?:string
      }
      if (!response.ok || !payload.ready) {
        const missing = payload.missing?.length ? ' Missing: ' + payload.missing.join(', ') + '.' : ''
        throw new Error((payload.error || 'Email connection check failed.') + missing + (payload.hint || ''))
      }
      setEmailReady(true); setEmailProvider(payload.provider || 'smtp'); setEmailSender(payload.from || '')
      setEmailStatus((payload.message || 'Email connection verified. No email was sent.') + (payload.smtpWarning ? ' SMTP fallback note: ' + payload.smtpWarning : ''))
    } catch (error) {
      setEmailStatus(error instanceof Error ? error.message : 'Could not check email connection.')
    } finally { setEmailBusy(false) }
  }

  async function generateAiReport() {
    if (!analysis) return
    const providers = providerPayload()
    if (!providers.length && !(adminAuthenticated && savedAiKeys.length)) { setAiReportError('Unlock the CGA admin vault and add a provider key, or validate a temporary key above.'); return }
    setAiReportBusy(true)
    setAiReportError('')
    try {
      const moments = keyMoments.map(({move}) => ({
        move: move.moveNumber + (move.color === 'w' ? '.' : '...') + move.san,
        side: move.color, classification: move.classification, evalBefore: move.evalBefore, evalAfter: move.evalAfter,
        bestMove: move.bestMove ? uciToSan(move.fenBefore,move.bestMove) : '', elapsedSeconds: move.elapsedSeconds ?? null,
      }))
      const response = await fetch('/api/chess-coach', {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({
          question: 'Write a concise professional game report. Explain turning points, the strongest and weakest phases for each player, practical lessons, and whether recorded clock usage may have affected decisions. Separate engine evidence from inference. Do not give a cheating verdict.',
          fen: analysis.moves[analysis.moves.length-1]?.fenAfter || START,
          selectedMove: '', color: 'w', evaluation: analysis.moves[analysis.moves.length-1]?.evalAfter ?? 0,
          engineLine: [], recentMoves: analysis.moves.slice(-12).map(m=>m.san), providers,
          gameContext: {
            white: analysis.white, black: analysis.black, result: analysis.result, date: analysis.date,
            totalMoves: analysis.moves.length, accuracyWhite: analysis.accuracy.white, accuracyBlack: analysis.accuracy.black,
            averageCplWhite: analysis.averageCentipawnLoss.white, averageCplBlack: analysis.averageCentipawnLoss.black,
            timeControl: analysis.timeControl || '', clockCoverage: clockStats?.coverage || 0,
            averageMoveSecondsWhite: clockStats?.white.average || 0, averageMoveSecondsBlack: clockStats?.black.average || 0,
            classifications: {white:analysis.stats.white,black:analysis.stats.black}, keyMoments: moments,
          },
        }),
      })
      const payload = await response.json().catch(()=>({})) as {text?:string;error?:string;providerUsed?:string;modelUsed?:string}
      if (!response.ok || !payload.text) throw new Error(payload.error || 'AI report generation failed.')
      const reportMeta = 'Game report written by ' + (payload.providerUsed || 'AI provider') + (payload.modelUsed ? ' / ' + payload.modelUsed : '')
      setAiReport(payload.text)
      setAiReportMeta(reportMeta)
      if (!saveAiMemory(gameId, { gameReport: payload.text, gameReportMeta: reportMeta })) {
        setAiReportError('Report generated, but this browser could not save it. Check local storage space or browser privacy settings.')
      }
      showToast('AI game review generated and saved')
    } catch(error) {
      setAiReportError('AI game report could not be generated: ' + (error instanceof Error ? error.message : 'provider request failed'))
    } finally { setAiReportBusy(false) }
  }

  async function sendAnalysisEmail() {
    if (!analysis) return
    if (!emailReady || !emailTo.trim()) { setEmailStatus('Check the server email connection and enter a recipient email first.'); return }
    setEmailBusy(true); setEmailStatus('Preparing the branded PDF and sending through the configured mail service…')
    try {
      const bytes = new Uint8Array(await buildAnalysisPdf(analysis, aiReport, aiReportMeta).arrayBuffer())
      let binary = ''
      const size = 0x8000
      for(let offset=0;offset<bytes.length;offset+=size) binary += String.fromCharCode(...bytes.subarray(offset,offset+size))
      const response = await fetch('/api/send-report', {
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          action:'send',to:emailTo.trim(),white:analysis.white,black:analysis.black,result:analysis.result,date:analysis.date,
          pdfBase64:btoa(binary),
          summary:{
            accuracyWhite:analysis.accuracy.white,accuracyBlack:analysis.accuracy.black,
            blunders:analysis.stats.white.blunder+analysis.stats.black.blunder,
            mistakes:analysis.stats.white.mistake+analysis.stats.black.mistake,
             inaccuracies:analysis.stats.white.inaccuracy+analysis.stats.black.inaccuracy,
             brilliants:analysis.stats.white.brilliant+analysis.stats.black.brilliant,
             greatMoves:analysis.stats.white.great+analysis.stats.black.great,
             bestMoves:analysis.stats.white.best+analysis.stats.black.best,
             engineBuild:'Stockfish 19 '+(analysis.engineBuild==='full'?'Full':'Lite'),
             engineComparison:analysis.engineComparison || [],
          },
        }),
      })
      const payload=await response.json().catch(()=>({})) as {sent?:boolean;id?:string;provider?:string;error?:string}
      if(!response.ok || !payload.sent) throw new Error(payload.error || 'Email was not sent.')
      setEmailStatus('Report sent using '+(payload.provider || emailProvider)+'. Reference: '+(payload.id || 'accepted'))
      showToast('CGA PDF report email sent')
    } catch(error) {
      setEmailStatus(error instanceof Error ? error.message : 'Email sending failed.')
    } finally { setEmailBusy(false) }
  }

  async function compareStockfishBuilds() {
    if (!analysis || engineCompareBusy || busy) return
    const positionFen = fen
    setEngineCompareBusy(true)
    setEngineCompareError('')
    stop()
    const comparisons: EngineBuildComparison[] = []
    try {
      for (const build of ['lite', 'full'] as EngineBuild[]) {
        // Use an isolated, short-lived worker: switching the shared singleton
        // could interrupt the board analyser or its Lite fallback.
        const comparisonEngine = new StockfishEngine(build)
        try {
          await comparisonEngine.init()
          comparisonEngine.applySettings({ depth: settings.engineDepth, multipv: 2 })
          const lines = await comparisonEngine.analysePosition(positionFen, settings.engineDepth, 450)
          const top = lines.find((line) => line.multipv === 1) || lines[0]
          if (!top) throw new Error('Stockfish ' + (build === 'full' ? 'Full' : 'Lite') + ' did not return a completed search.')
          comparisons.push({
            build,
            scoreWhite: engineScoreForWhite(top.score, new Chess(positionFen).turn()),
            depth: top.depth,
            nodes: top.nodes,
            nps: top.nps,
            timeMs: top.time,
            bestMove: top.pv[0] || '',
            pv: top.pv.slice(0, 8),
          })
        } finally {
          await comparisonEngine.destroy()
        }
      }
      const updated: GameAnalysis = {
        ...analysis,
        engineComparison: comparisons,
        engineComparisonFen: positionFen,
      }
      setAnalysis(updated)
      saveAnalysis(updated)
      setAnalyses(loadAnalyses())
      showToast('Stockfish Lite and Full comparison saved')
    } catch (reason) {
      setEngineCompareError(reason instanceof Error ? reason.message : 'Engine comparison could not be completed.')
    } finally {
      // The main useEngine worker was not replaced; restart it on the exact same FEN.
      startInfinite(positionFen)
      setEngineCompareBusy(false)
    }
  }

  async function loadChessComMonth(year: number, month: number, username = chessComUsername.trim(), requestId?: number) {
    if (!username) return
    const activeRequest = requestId ?? ++chessComRequestIdRef.current
    setChessComLoading(true)
    setChessComLoadingMore(false)
    setChessComError('')
    setChessComGames([])
    setChessComSelectedGameId('')
    setChessComTotalGames(0)
    setChessComNextOffset(null)
    try {
      const params = new URLSearchParams({
        action: 'games',
        username,
        year: String(year),
        month: String(month),
        offset: '0',
      })
      const response = await fetch('/api/chess-com-username?' + params.toString())
      const payload = await response.json().catch(() => ({})) as {
        games?: ChessComImportedGame[]
        totalGames?: number
        returnedGames?: number
        nextOffset?: number | null
        error?: string
      }
      if (activeRequest !== chessComRequestIdRef.current) return
      if (!response.ok) throw new Error(payload.error || 'Could not load this Chess.com archive.')
      const games = Array.isArray(payload.games) ? payload.games.filter((game) => !!game.pgn) : []
      setChessComGames(games)
      setChessComSelectedGameId(games[0]?.id || '')
      setChessComTotalGames(Number(payload.totalGames) || games.length)
      setChessComNextOffset(typeof payload.nextOffset === 'number' ? payload.nextOffset : null)
      if (!games.length) {
        setChessComError('No standard chess PGNs were available in this monthly archive.')
      } else {
        showToast('Loaded ' + games.length + ' of ' + (Number(payload.totalGames) || games.length) + ' public games from ' + year + '/' + String(month).padStart(2, '0'))
      }
    } catch (reason) {
      if (activeRequest === chessComRequestIdRef.current) {
        setChessComError(reason instanceof Error ? reason.message : 'Chess.com games could not be loaded.')
      }
    } finally {
      if (activeRequest === chessComRequestIdRef.current) setChessComLoading(false)
    }
  }

  async function loadMoreChessComGames() {
    if (chessComLoading || chessComLoadingMore || chessComNextOffset === null || !chessComProfile) return
    const [year, month] = chessComArchiveMonth.split('-').map(Number)
    if (!Number.isInteger(year) || !Number.isInteger(month)) return
    const activeRequest = ++chessComRequestIdRef.current
    setChessComLoadingMore(true)
    setChessComError('')
    try {
      const params = new URLSearchParams({
        action: 'games',
        username: chessComProfile.username,
        year: String(year),
        month: String(month),
        offset: String(chessComNextOffset),
      })
      const response = await fetch('/api/chess-com-username?' + params.toString())
      const payload = await response.json().catch(() => ({})) as {
        games?: ChessComImportedGame[]
        totalGames?: number
        nextOffset?: number | null
        error?: string
      }
      if (activeRequest !== chessComRequestIdRef.current) return
      if (!response.ok) throw new Error(payload.error || 'Could not load more Chess.com matches.')
      const games = Array.isArray(payload.games) ? payload.games.filter((game) => !!game.pgn) : []
      setChessComGames((current) => {
        const existing = new Set(current.map((game) => game.id))
        return [...current, ...games.filter((game) => !existing.has(game.id))]
      })
      setChessComTotalGames(Number(payload.totalGames) || chessComTotalGames)
      setChessComNextOffset(typeof payload.nextOffset === 'number' ? payload.nextOffset : null)
      showToast('Loaded ' + games.length + ' more matches')
    } catch (reason) {
      if (activeRequest === chessComRequestIdRef.current) {
        setChessComError(reason instanceof Error ? reason.message : 'More Chess.com matches could not be loaded.')
      }
    } finally {
      if (activeRequest === chessComRequestIdRef.current) setChessComLoadingMore(false)
    }
  }

  async function findChessComGames() {
    const username = chessComUsername.trim()
    if (!username) {
      setChessComError('Enter a Chess.com username first.')
      return
    }
    const activeRequest = ++chessComRequestIdRef.current
    setChessComLoading(true)
    setChessComLoadingMore(false)
    setChessComError('')
    setChessComProfile(null)
    setChessComArchives([])
    setChessComGames([])
    setChessComSelectedGameId('')
    setChessComTotalGames(0)
    setChessComNextOffset(null)
    setChessComArchiveMonth('')
    try {
      const params = new URLSearchParams({ action: 'archives', username })
      const response = await fetch('/api/chess-com-username?' + params.toString())
      const payload = await response.json().catch(() => ({})) as {
        profile?: { username: string; name?: string; title?: string }
        archives?: ChessComArchiveMonth[]
        message?: string
        error?: string
      }
      if (activeRequest !== chessComRequestIdRef.current) return
      if (!response.ok) throw new Error(payload.error || 'Could not find that Chess.com player.')
      const archives = Array.isArray(payload.archives) ? payload.archives : []
      setChessComProfile({
        username: payload.profile?.username || username,
        name: payload.profile?.name || '',
        title: payload.profile?.title || '',
      })
      setChessComArchives(archives)
      if (!archives.length) {
        setChessComError(payload.message || 'No public monthly games were found for this player.')
        return
      }
      const latest = archives[0]
      const archiveKey = latest.year + '-' + String(latest.month).padStart(2, '0')
      setChessComArchiveMonth(archiveKey)
      await loadChessComMonth(latest.year, latest.month, username, activeRequest)
    } catch (reason) {
      if (activeRequest === chessComRequestIdRef.current) {
        setChessComError(reason instanceof Error ? reason.message : 'Chess.com username lookup failed.')
      }
    } finally {
      if (activeRequest === chessComRequestIdRef.current) setChessComLoading(false)
    }
  }

  async function importFile(file?: File) {
    if (!file) return
    try {
      const text = await file.text()
      setPgnText(text)
      setSelectedPgnIndex(0)
      setError('')
      showToast('File loaded — CGA will detect PGN or FEN when you analyse it')
    } catch {
      setError('Could not read that file. Please choose a valid .pgn, .fen or .txt file.')
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function runAnalysis(sourceOverride?: string, playerOverrides?: { white: string; black: string }) {
    if (engineCompareBusy) return
    if (lichessLiveGame?.ongoing) {
      setError('Engine analysis is paused during an active online match. Review it after Lichess marks the game finished.')
      return
    }
    setLichessLiveGame(null)
    const pastedInput = (sourceOverride ?? pgnText).trim()
    if (!pastedInput) {
      setError('Paste a Chess.com PGN, a FEN position, or a public monthly archive URL, or upload a .pgn/.fen file.')
      return
    }
    setBusy(true)
    setError('')
    setProgress({ current: 0, total: 1 })
    stop()
    try {
      let sourceText = pastedInput
      const archive = parseChessComArchiveUrl(sourceText)
      if (archive) {
        showToast('Fetching the public Chess.com archive…')
        const params = new URLSearchParams({
          username: archive.username,
          year: String(archive.year),
          month: String(archive.month),
        })
        const response = await fetch('/api/chess-com-archive?' + params.toString())
        const payload = await response.json().catch(() => ({})) as { pgn?: string; error?: string }
        if (!response.ok || !payload.pgn) {
          throw new Error(payload.error || 'Could not import that Chess.com archive.')
        }
        sourceText = payload.pgn
        setPgnText(sourceText)
        setSelectedPgnIndex(0)
        const archiveGames = splitPgnGames(sourceText)
        if (archiveGames.length > 1) {
          showToast('Imported ' + archiveGames.length + ' games — choose one below, then analyse again')
          return
        }
      }

      const detectedFen = detectFenInput(sourceText)
      if (detectedFen.matched) {
        if ('error' in detectedFen) throw new Error(detectedFen.error)
        const position = new Chess(detectedFen.fen)
        const canonicalFen = position.fen()
        setStartFen(canonicalFen)
        setHistory([canonicalFen])
        setMoveSans([])
        setCursor(0)
        setAnalysis(null)
        setReviewIdx(-1)
        setLiveMoveReviews([])
        setAiReport('')
        setGameId(uid())
        setProgress({ current: 1, total: 1 })
        showToast('FEN position loaded — Stockfish is analysing this position')
        return
      }

      const games = splitPgnGames(sourceText)
      if (!games.length) throw new Error('No PGN games were found in that input.')
      const gameIndex = archive ? 0 : Math.min(selectedPgnIndex, games.length - 1)
      const selectedPgn = games[gameIndex]
      const result = await analyseGame(selectedPgn, {
        depth: settings.engineDepth,
        multipv: settings.multipv,
        engineBuild: settings.engineBuild,
        onProgress: (current, total) => setProgress({ current, total }),
      })
      const whiteOverride = (playerOverrides?.white ?? whiteName).trim()
      const blackOverride = (playerOverrides?.black ?? blackName).trim()
      result.white = whiteOverride && whiteOverride !== 'White' ? whiteOverride : result.white
      result.black = blackOverride && blackOverride !== 'Black' ? blackOverride : result.black
      result.title = result.white + ' vs ' + result.black
      setWhiteName(result.white)
      setBlackName(result.black)

      const base = result.moves[0]?.fenBefore || START
      setStartFen(base)
      setHistory([base, ...result.moves.map((move) => move.fenAfter)])
      setMoveSans(result.moves.map((move) => move.san))
      setCursor(result.moves.length)
      setAnalysis(result)
      setLiveMoveReviews([])
      setAiReport('')
      setReviewIdx(result.moves.length - 1)
      setGameId(result.id)

      try {
        saveAnalysis(result)
        saveGame({
          id: result.id,
          title: result.title,
          white: result.white,
          black: result.black,
          result: result.result,
          date: result.date,
          pgn: result.pgn,
          createdAt: result.createdAt,
          analysisId: result.id,
        })
        setAnalyses(loadAnalyses())
        setSavedGames(loadSavedGames())
        showToast('Analysis complete and saved to your library')
      } catch {
        showToast('Analysis complete — browser storage is full, so the report was not saved')
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Game analysis failed. Check the PGN and engine status.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="cga-app-shell">
      <header className="cga-topbar">
        <div className="cga-brand">
          <div className="cga-brand-mark" aria-hidden="true">
            <svg viewBox="0 0 36 36" width="28" height="28">
              <path d="M18 3v8M14 7h8M9 14h18l-2 12H11zM7 29h22v3H7z" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M13 15l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </div>
          <div>
            <div className="cga-brand-title">CGA <span>CHESS STUDIO</span></div>
            <div className="cga-brand-subtitle">ANALYSIS · TRAINING · ARCHIVE</div>
          </div>
        </div>

        <nav className="cga-main-nav" aria-label="Primary navigation">
          {([
            ['home', 'Home'],
            ['studio', 'Analyzer'],
            ['guides', 'Guides'],
            ['games', 'Classic games'],
            ['glossary', 'Glossary'],
            ['about', 'About'],
          ] as const).map(([page, label]) => (
            <button key={page} type="button" className={activePage === page ? 'is-active' : ''} aria-current={activePage === page ? 'page' : undefined} onClick={() => setActivePage(page)}>{label}</button>
          ))}
        </nav>

        {activePage === 'studio' && (
        <div className="cga-engine-status" title={engineError || 'Local Stockfish analysis engine'}>
          <span className={'cga-status-dot ' + (ready ? 'is-ready' : engineError ? 'has-error' : '')} />
          <span>
            {isLichessLive
              ? 'PUBLIC LIVE MATCH · ENGINE PAUSED'
              : ready
                ? 'STOCKFISH 19 ' + (settings.engineBuild === 'full' ? 'FULL' : 'LITE') + ' READY'
                : engineError
                  ? 'ENGINE OFFLINE'
                  : settings.engineBuild === 'full'
                    ? 'LOADING FULL ENGINE · ~94 MB'
                    : 'STARTING LITE ENGINE'}
          </span>
          <span className="cga-status-divider">/</span>
          <span className="cga-status-muted">{isLichessLive ? 'READ-ONLY VIEWER' : 'LOCAL ANALYSIS'}</span>
        </div>
        )}

        {activePage === 'studio' ? (
        <div className="cga-header-actions">
          <button className="cga-button cga-button-quiet" type="button" onClick={() => setSettingsOpen(true)}>Settings</button>
          <button className="cga-button cga-button-quiet cga-hide-small" type="button" onClick={() => fileInputRef.current?.click()}>Import PGN</button>
          <button className="cga-button cga-button-primary" type="button" onClick={saveCurrentGame}>Save game</button>
        </div>
        ) : (
          <div className="cga-header-actions">
            <button className="cga-button cga-button-primary" type="button" onClick={() => setActivePage('studio')}>Open studio <span aria-hidden="true">→</span></button>
          </div>
        )}
      </header>

      <input
        ref={fileInputRef}
        type="file"
        accept=".pgn,.txt,.fen,text/plain"
        className="cga-visually-hidden"
        onChange={(event) => importFile(event.target.files?.[0])}
      />

{activePage === 'studio' ? (
      <main className="cga-workspace">
        <details className="cga-tools-drawer">
          <summary><span>IMPORT & STUDY TOOLS</span><small>PGN / FEN · player setup · saved games · board controls</small></summary>
        <aside className="cga-sidebar cga-sidebar-left">
          <section className="cga-panel">
            <div className="cga-panel-heading">
              <span>GAME SETUP</span>
              <span className="cga-panel-kicker">SESSION</span>
            </div>
            <label className="cga-field-label">
              White player
              <input className="cga-field" value={whiteName} onChange={(event) => setWhiteName(event.target.value)} placeholder="White" maxLength={32} />
            </label>
            <label className="cga-field-label">
              Black player
              <input className="cga-field" value={blackName} onChange={(event) => setBlackName(event.target.value)} placeholder="Black" maxLength={32} />
            </label>
            <div className="cga-player-meta">
              <span><i className="cga-player-dot cga-player-white" /> White pieces</span>
              <span><i className="cga-player-dot cga-player-black" /> {chess.turn() === 'w' ? 'White' : 'Black'} to move</span>
            </div>
          </section>

          <section className="cga-panel">
            <div className="cga-panel-heading">
              <span>IMPORT A GAME</span>
              <span className="cga-panel-kicker">PGN · FEN</span>
            </div>
            <div className="cga-import-manual-label">OR PASTE PGN / FEN</div>
            <textarea
              className="cga-field cga-pgn-input"
              value={pgnText}
              onChange={(event) => setPgnText(event.target.value)}
              placeholder={'Paste a complete PGN here…\n\nExample: 1. e4 e5 2. Nf3 Nc6'}
              spellCheck={false}
            />
            <div className="cga-input-help">
              Paste Chess.com PGN, a FEN position, or a public monthly PGN archive URL. Upload .pgn, .fen or .txt files too.
            </div>
            {fenImport.matched && (
              <div className={ 'cga-inline-' + ('error' in fenImport ? 'error' : 'warning') }>
                {'error' in fenImport
                  ? fenImport.error
                  : 'FEN position detected. This gives one board position, not the move history; live Stockfish analysis will show its evaluation and best move.'}
              </div>
            )}
            {archiveImport && (
              <div className="cga-inline-warning">
                Chess.com archive detected: {archiveImport.username} · {archiveImport.year}/{String(archiveImport.month).padStart(2, '0')}. CGA will fetch the public monthly PGN when you analyse.
              </div>
            )}
            {!fenImport.matched && pgnGames.length > 1 && (
              <>
                <div className="cga-inline-warning">Found {pgnGames.length} games in this Chess.com bulk PGN. Select which game to analyse.</div>
                <label className="cga-field-label">
                  Game to analyse
                  <select
                    className="cga-field"
                    value={Math.min(selectedPgnIndex, pgnGames.length - 1)}
                    onChange={(event) => setSelectedPgnIndex(Number(event.target.value))}
                  >
                    {pgnGames.map((game, index) => (
                      <option key={index} value={index}>{pgnGameLabel(game, index)}</option>
                    ))}
                  </select>
                </label>
              </>
            )}
            <div className="cga-button-row">
              <button className="cga-button cga-button-primary cga-button-grow" type="button" onClick={() => void runAnalysis()} disabled={busy}>
                {busy ? 'Analysing ' + progress.current + '/' + progress.total : 'Analyse game'}
              </button>
              <button className="cga-button cga-button-square" type="button" onClick={() => fileInputRef.current?.click()} title="Choose PGN file" aria-label="Choose PGN file">↑</button>
            </div>
            <button className="cga-text-button" type="button" onClick={() => { setPgnText(SAMPLE); setError('') }}>Load sample game</button>
            {busy && (
              <div className="cga-progress-track" aria-label="Analysis progress">
                <span style={{ width: progress.total ? (progress.current / progress.total * 100) + '%' : '4%' }} />
              </div>
            )}
            {error && <div className="cga-inline-error" role="alert">{error}</div>}
            {engineError && <div className="cga-inline-warning">Engine startup issue: {engineError}</div>}
          </section>

          <section className="cga-panel">
            <div className="cga-panel-heading">
              <span>MOVE INPUT</span>
              <span className="cga-panel-kicker">SAN / UCI</span>
            </div>
            <form className="cga-input-row" onSubmit={(event) => { event.preventDefault(); playSan(san) }}>
              <input className="cga-field cga-mono" value={san} onChange={(event) => setSan(event.target.value)} placeholder="e4 or e2e4" aria-label="Move in SAN or UCI" />
              <button className="cga-button" type="submit">Play</button>
            </form>
          </section>

          <section className="cga-panel">
            <div className="cga-panel-heading">
              <span>BOARD CONTROLS</span>
              <span className="cga-panel-kicker">NAVIGATION</span>
            </div>
            <div className="cga-control-grid">
              <button className="cga-control-button" type="button" onClick={undo} disabled={isLichessLive || cursor <= 0}>↶ <span>Undo</span></button>
              <button className="cga-control-button" type="button" onClick={redo} disabled={isLichessLive || cursor >= history.length - 1}>↷ <span>Redo</span></button>
              <button className="cga-control-button" type="button" onClick={goToStart}>|◀ <span>Start</span></button>
              <button className="cga-control-button" type="button" onClick={resetBoard}>⟳ <span>New game</span></button>
            </div>
          </section>

          <section className="cga-panel cga-library-panel">
            <div className="cga-panel-heading">
              <span>SAVED GAMES</span>
              <span className="cga-count">{savedGames.length}</span>
            </div>
            <div className="cga-library-list">
              {savedGames.slice(0, 12).map((record) => (
                <div className="cga-library-item" key={record.id}>
                  <button className="cga-library-open" type="button" onClick={() => loadSavedGame(record)}>
                    <strong>{record.white} <span>vs</span> {record.black}</strong>
                    <small>{record.date} · {record.result}</small>
                  </button>
                  <button className="cga-library-delete" type="button" onClick={() => removeSavedGame(record.id)} aria-label={'Delete ' + record.title} title="Delete saved game">×</button>
                </div>
              ))}
              {!savedGames.length && <div className="cga-empty-state">Your saved games will appear here.</div>}
            </div>
          </section>
        </aside>
        </details>

        <section className="cga-board-column">
          <div className="cga-board-heading">
            <div>
              <div className="cga-eyebrow">MATCH BOARD · ACTUAL PLAYED POSITION</div>
              <h1>{isLichessLive ? 'Live match viewer' : analysis ? 'Game review' : 'Study position'}</h1>
            </div>
            <div className="cga-board-heading-actions">
              <button className="cga-icon-button" type="button" onClick={() => setOrientation((value) => value === 'white' ? 'black' : 'white')} title="Flip board" aria-label="Flip board">⇅</button>
              <button className={'cga-icon-button ' + (showArrows ? 'is-active' : '')} type="button" onClick={() => setShowArrows((value) => !value)} title="Toggle the Stockfish best-move arrow on both boards" aria-label="Toggle best-move arrows">↗</button>
            </div>
          </div>

          <div
            className={'cga-best-move-ribbon ' + (isLichessLive ? 'is-live' : '')}
            role="status"
            aria-live="polite"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              margin: '0 0 12px',
              padding: '10px 13px',
              border: '1px solid rgba(168,227,107,.22)',
              borderRadius: 10,
              background: 'rgba(168,227,107,.07)',
              minHeight: 42,
            }}
          >
            {isLichessLive ? (
              <>
                <span>LIVE MATCH</span>
                <strong>Delayed spectator feed</strong>
                <small>Engine assistance paused</small>
              </>
            ) : (
              <>
                <span>{engineBestMove ? 'STOCKFISH BEST MOVE' : 'ENGINE RECOMMENDATION'}</span>
                <strong>{engineBestMove ? engineBestMove.san + ' · ' + engineBestMove.from + ' → ' + engineBestMove.to : analysing ? 'Calculating…' : ready ? 'No legal top move reported' : 'Starting Stockfish…'}</strong>
                <small>{engineBestMove ? 'Green arrow shows the best legal move from this exact position · it is a suggestion, not a played move' : 'Only actual played moves change the game board; the engine variation remains separate'}</small>
              </>
            )}
          </div>

          <div className={'cga-board-stage ' + (isLichessLive ? 'is-live-match' : '')}>
            <div className="cga-opponent-row">
              <div className="cga-avatar cga-avatar-dark">B</div>
              <div className="cga-player-label">
                <strong>{orientation === 'white' ? blackName : whiteName}</strong>
                <small>{orientation === 'white' ? 'BLACK' : 'WHITE'} · {isLichessLive ? 'LIVE FEED' : 'ANALYSIS SIDE'}</small>
              </div>
              <div className="cga-stage-tag">{isLichessLive ? 'LICHESS LIVE · DELAYED' : 'CGA ANALYSIS'}</div>
            </div>

            <div className="cga-board-wrap">
              {!isLichessLive && (
                <div className="cga-evaluation-bar" aria-label={'Evaluation ' + evalText}>
                  <span className="cga-evaluation-white" style={{ height: evalBar + '%' }} />
                </div>
              )}
              <BoardWithArrows
                fen={fen}
                squareMarkers={boardMarker}
                size={boardSize}
                orientation={orientation}
                arrows={bestMoveArrows}
                lastMove={lastMove}
                onMove={onPieceMove}
                interactive={!busy && !lichessLiveGame?.ongoing}
                theme={settings.boardTheme}
                pieceSet={settings.pieceSet}
              />
              {!isLichessLive && (
                <div className="cga-evaluation-readout" aria-live="polite" aria-label={'Live evaluation ' + evalText + ', White perspective'}>
                  <strong>{evalText}</strong>
                  <span>LIVE EVAL</span>
                  <small>WHITE POV</small>
                </div>
              )}
              {!isLichessLive && (currentMove || liveMoveFeedback) && (
                <div className={'cga-live-feedback is-' + ((currentMove?.classification || liveMoveFeedback!.classification) === 'blunder' || (currentMove?.classification || liveMoveFeedback!.classification) === 'missed' ? 'danger' : (currentMove?.classification || liveMoveFeedback!.classification) === 'mistake' || (currentMove?.classification || liveMoveFeedback!.classification) === 'inaccuracy' ? 'warning' : 'good')}>
                  <div className="cga-live-feedback-head"><strong>{currentMove ? 'MOVE REVIEW' : 'LIVE MOVE REVIEW'}</strong><ClassificationBadge classification={currentMove?.classification || liveMoveFeedback!.classification!} /></div>
                  <span>{currentMove ? currentMove.moveNumber + (currentMove.color === 'w' ? '.' : '...') + currentMove.san : liveMoveFeedback!.moveNumber + (liveMoveFeedback!.color === 'w' ? '.' : '...') + liveMoveFeedback!.san}</span>
                  <small>Best move: {currentMove ? (currentMove.bestMove ? uciToSan(currentMove.fenBefore,currentMove.bestMove) : 'not recorded') : (liveMoveFeedback!.bestMove ? uciToSan(liveMoveFeedback!.fenBefore,liveMoveFeedback!.bestMove) : 'not recorded')}</small>
                  <small>Evaluation loss: {currentMove ? Math.max(0,currentMove.color === 'w' ? currentMove.evalBefore-currentMove.evalAfter : currentMove.evalAfter-currentMove.evalBefore) : Math.round(liveMoveFeedback!.lossCp || 0)} cp · depth {currentMove?.depth || liveMoveFeedback?.depth || 0}</small>
                  {liveMoveFeedback && <small>Played at {new Date(liveMoveFeedback.playedAt).toLocaleTimeString()} · local board timestamp</small>}
                </div>
              )}
            </div>

            <div className="cga-current-player-row">
              <div className="cga-avatar cga-avatar-light">{orientation === 'white' ? 'W' : 'B'}</div>
              <div className="cga-player-label">
                <strong>{orientation === 'white' ? whiteName : blackName}</strong>
                <small>{orientation === 'white' ? 'WHITE' : 'BLACK'} · TO MOVE: {chess.turn() === 'w' ? 'WHITE' : 'BLACK'}</small>
              </div>
              <div className="cga-turn-indicator">{chess.isCheck() ? 'CHECK' : chess.isGameOver() ? 'GAME OVER' : 'READY'}</div>
            </div>
          </div>

          <div className="cga-board-toolbar">
            <div className="cga-toolbar-group cga-move-playback-controls" aria-label="Move navigation">
              <button className="cga-button cga-button-quiet" type="button" onClick={goToStart} disabled={cursor <= 0 || isLichessLive} title="Go to first position" aria-label="Go to first position">|◀</button>
              <button className="cga-button cga-button-quiet" type="button" onClick={undo} disabled={cursor <= 0 || isLichessLive} title="Previous move" aria-label="Previous move">‹</button>
              <button className="cga-button cga-button-quiet cga-playback-toggle" type="button" onClick={() => setAutoPlay((value) => !value)} disabled={(analysis?.moves.length ?? Math.max(0, history.length - 1)) === 0 || isLichessLive} title={autoPlay ? 'Pause move playback' : 'Play through moves'} aria-label={autoPlay ? 'Pause move playback' : 'Play through moves'}>{autoPlay ? 'Ⅱ' : '▶'}</button>
              <button className="cga-button cga-button-quiet" type="button" onClick={redo} disabled={cursor >= (analysis?.moves.length ?? Math.max(0, history.length - 1)) || isLichessLive} title="Next move" aria-label="Next move">›</button>
              <button className="cga-button cga-button-quiet" type="button" onClick={goToEnd} disabled={cursor >= (analysis?.moves.length ?? Math.max(0, history.length - 1)) || isLichessLive} title="Go to final position" aria-label="Go to final position">▶|</button>
              <span className="cga-playback-position">{cursor}/{analysis?.moves.length ?? Math.max(0, history.length - 1)}</span>
            </div>
            <div className="cga-toolbar-group cga-board-export-controls">
              <button className="cga-button cga-button-quiet" type="button" onClick={() => void shareCurrentGame()}>Share</button>
              <button className="cga-button cga-button-quiet" type="button" onClick={downloadCurrentFen}>FEN</button>
              <button className="cga-button cga-button-quiet" type="button" onClick={downloadCurrentPgn}>Export PGN</button>
            </div>
          </div>

          <div className="cga-position-strip">
            <span><i className="cga-live-dot" /> POSITION</span>
            <code>{fen}</code>
            <button type="button" onClick={downloadPositionJson}>Export JSON</button>
          </div>

          <ArenaTelemetryPanel
            analysis={analysis}
            selectedMoveIndex={reviewIdx}
            liveMoveReviews={liveMoveReviews}
            currentEval={!analysis && linesFen === fen ? liveWhiteEval : null}
            currentLine={!analysis && linesFen === fen ? (lines.find((line) => line.multipv === 1) || lines[0]) : undefined}
            cursorIndex={cursor}
            onSelectMove={goToMove}
            onSelectLivePosition={setCursor}
          />

          {analysis && (
            <section className="cga-report-panel">
              <div className="cga-report-header">
                <div>
                  <div className="cga-eyebrow">CGA ANALYSIS REPORT</div>
                  <h2>{analysis.white} <span>vs</span> {analysis.black}</h2>
                </div>
                <div className="cga-report-meta">{analysis.date} · {analysis.moves.length} plies · {analysis.result}</div>
              </div>

              <div className="cga-report-brief">
                <div className="cga-report-section-label">BRIEF ANALYSIS</div>
                <p>
                  {analysis.stats.white.blunder + analysis.stats.black.blunder +
                    analysis.stats.white.mistake + analysis.stats.black.mistake +
                    analysis.stats.white.inaccuracy + analysis.stats.black.inaccuracy === 0
                    ? 'A clean-looking game at the selected Stockfish search settings: no blunders, mistakes or inaccuracies were recorded by CGA.'
                    : 'CGA identified ' +
                      (analysis.stats.white.blunder + analysis.stats.black.blunder) + ' blunder(s), ' +
                      (analysis.stats.white.mistake + analysis.stats.black.mistake) + ' mistake(s) and ' +
                      (analysis.stats.white.inaccuracy + analysis.stats.black.inaccuracy) +
                      ' inaccuracy/ies. The key moments below are ranked by evaluation swing.'}
                </p>
                <small>Engine: Stockfish 19 {analysis.engineBuild === 'full' ? 'Full' : 'Lite'} · Move labels and accuracy are CGA estimates, not official Chess.com ratings.</small>
                <div className="cga-ai-report-actions"><button className="cga-button" type="button" onClick={() => void generateAiReport()} disabled={aiReportBusy}>{aiReportBusy ? 'Writing AI review…' : aiReport ? 'Regenerate AI game review' : 'Generate AI game review'}</button><small>Uses your configured AI fallback order.</small></div>
                {aiReportError && <div className="cga-inline-warning" role="status">{aiReportError}</div>}
                {aiReport && <div className="cga-ai-report-text"><strong>AI GAME REVIEW · SAVED WITH THIS GAME</strong><p>{aiReport}</p>{aiReportMeta && <small>{aiReportMeta}</small>}</div>}
              </div>

              <div className="cga-accuracy-grid">
                <div className="cga-accuracy-card">
                  <span>WHITE ACCURACY</span>
                  <strong>{analysis.accuracy.white}<small>%</small></strong>
                  <div className="cga-mini-track"><i style={{ width: analysis.accuracy.white + '%' }} /></div>
                  <small>Average CPL: {analysis.averageCentipawnLoss.white}</small>
                </div>
                <div className="cga-accuracy-card">
                  <span>BLACK ACCURACY</span>
                  <strong>{analysis.accuracy.black}<small>%</small></strong>
                  <div className="cga-mini-track"><i style={{ width: analysis.accuracy.black + '%' }} /></div>
                  <small>Average CPL: {analysis.averageCentipawnLoss.black}</small>
                </div>
              </div>

              <div className="cga-report-section-label">MOVE QUALITY BREAKDOWN</div>
              <div className="cga-classification-summary">
                {(Object.keys(CLASSIFICATION_LABELS) as MoveClassification[]).map((key) => (
                  <div key={key} className="cga-classification-chip">
                    <ClassificationBadge classification={key} compact />
                    <strong>{analysis.stats.white[key] + analysis.stats.black[key]}</strong>
                    <span>{CLASSIFICATION_LABELS[key]}</span>
                  </div>
                ))}
              </div>

              {clockStats && clockStats.coverage > 0 && (
                <div className="cga-clock-review-card">
                  <div className="cga-report-section-label">CLOCK & TIMESTAMP REVIEW</div>
                  <div className="cga-fairplay-grid">
                    <div><span>WHITE AVG / MOVE</span><strong>{clockStats.white.average === undefined ? '—' : formatClockSeconds(clockStats.white.average)}</strong><small>{clockStats.white.timedCount} timed plies · {clockStats.white.underTwoSeconds} under 2s</small></div>
                    <div><span>BLACK AVG / MOVE</span><strong>{clockStats.black.average === undefined ? '—' : formatClockSeconds(clockStats.black.average)}</strong><small>{clockStats.black.timedCount} timed plies · {clockStats.black.underTwoSeconds} under 2s</small></div>
                  </div>
                  <p>Clock annotations found on {clockStats.coverage} of {analysis.moves.length} plies{analysis.timeControl ? ' · Time control ' + analysis.timeControl : ''}. Missing clock data is not inferred.</p>
                </div>
              )}
              <div className="cga-fairplay-card">
                <div className="cga-report-section-label">FAIR-PLAY CONTEXT · ENGINE ALIGNMENT</div>
                <div className="cga-fairplay-grid">
                  <div><span>WHITE TOP-MOVE MATCH</span><strong>{fairPlayStats?.white.rate ?? 0}%</strong><small>{fairPlayStats?.white.matches ?? 0} / {fairPlayStats?.white.checked ?? 0} evaluated moves</small></div>
                  <div><span>BLACK TOP-MOVE MATCH</span><strong>{fairPlayStats?.black.rate ?? 0}%</strong><small>{fairPlayStats?.black.matches ?? 0} / {fairPlayStats?.black.checked ?? 0} evaluated moves</small></div>
                </div>
                <p>These are engine-alignment statistics, not a cheating detector or verdict. A single PGN does not contain enough evidence to establish cheating or intent. Timing, multiple games and platform-side evidence are needed for a meaningful fair-play review.</p>
              </div>

              <div className="cga-report-section-label">KEY MOMENTS</div>
              <div className="cga-key-moments">
                {keyMoments.length ? keyMoments.map(({ move, index }) => (
                  <button type="button" key={move.uci + '-' + index} onClick={() => goToMove(index)} className="cga-key-moment">
                    <span>{move.moveNumber}{move.color === 'w' ? '.' : '...'} {move.san}</span>
                    <ClassificationBadge classification={move.classification} />
                    <small>{formatEval(move.evalBefore)} → {formatEval(move.evalAfter)} · {move.bestMove ? 'Engine: ' + uciToSan(move.fenBefore, move.bestMove) + ' (' + move.bestMove + ')' : 'No best line recorded'}</small>
                  </button>
                )) : <div className="cga-report-empty">No critical moments were flagged at this engine depth.</div>}
              </div>

              <div className="cga-report-section-label">COMPLETE MOVE-BY-MOVE REVIEW</div>
              <div className="cga-report-table-wrap">
                <div className="cga-report-table-head"><span>MOVE</span><span>PLAYER</span><span>CLASSIFICATION</span><span>EVALUATION</span><span>ENGINE TOP MOVE</span></div>
                {analysis.moves.map((move, index) => (
                  <button type="button" key={move.uci + '-' + index} onClick={() => goToMove(index)} className={'cga-report-table-row is-' + move.classification}>
                    <strong>{move.moveNumber}{move.color === 'w' ? '.' : '...'} {move.san}</strong>
                    <span>{move.color === 'w' ? 'White' : 'Black'}</span>
                    <span><ClassificationBadge classification={move.classification} /></span>
                    <small>{formatEval(move.evalBefore)} → {formatEval(move.evalAfter)}</small>
                    <code>{move.bestMove ? uciToSan(move.fenBefore, move.bestMove) + ' · ' + move.bestMove : '—'}</code>
                  </button>
                ))}
              </div>

              <div className="cga-report-actions">
                <button className="cga-button" type="button" onClick={() => downloadPgn(analysis, true)}>Download annotated PGN</button>
                <button className="cga-button" type="button" onClick={() => downloadJson(analysis, { coachHistory: aiHistory, gameReport: aiReport, gameReportMeta: aiReportMeta })}>Download JSON + AI report</button>
                <button className="cga-button cga-button-primary" type="button" onClick={() => downloadPdf(analysis, aiReport, aiReportMeta)}>Download premium PDF</button>
              </div>

              <div className="cga-email-card">
                <div className="cga-report-section-label">EMAIL REPORT · SERVER-WIDE SMTP</div>
                <p>CGA uses the server-side email account configured in Vercel. Everyone using the app sends from the same CGA sender; SMTP credentials are never entered into or exposed by the browser.</p>
                <div className="cga-email-actions">
                  <button className="cga-button" type="button" onClick={() => void checkEmailDelivery()} disabled={emailBusy}>{emailBusy ? 'Checking…' : 'Check SMTP / email connection'}</button>
                  <span className={emailReady ? 'is-valid' : ''}>{emailReady ? emailProvider.toUpperCase() + ' READY' : 'Not checked'}</span>
                </div>
                {emailSender && <small className="cga-field-help">Server sender: {emailSender}</small>}
                <label className="cga-field-label">Recipient email
                  <input className="cga-field" type="email" value={emailTo} onChange={(event) => setEmailTo(event.target.value)} placeholder="recipient@example.com" autoComplete="email" />
                </label>
                <button className="cga-button cga-button-primary cga-button-full" type="button" onClick={() => void sendAnalysisEmail()} disabled={emailBusy || !emailReady || !emailTo.trim()}>{emailBusy ? 'Sending report…' : 'Send premium PDF report'}</button>
                {emailStatus && <div className="cga-email-status" role="status">{emailStatus}</div>}
                <small className="cga-field-help">The check authenticates with SMTP but does not send an email. Add your new sender and App Password to the CGA Vercel environment, then redeploy.</small>
              </div>

              <div className="cga-report-copyright">CGA Chess Studio / CGA Analyser by Arnesh · Copyright © 2026 Arnesh. All rights reserved.</div>
            </section>
          )}

          <footer className="cga-footer">
            <span>CGA CHESS STUDIO <i>·</i> CRYSTAL BLUE ANALYSIS</span>
            <strong>© 2026 Arnesh. All rights reserved.</strong>
          </footer>
        </section>

        <aside className="cga-sidebar cga-sidebar-right">
          <section className="cga-panel cga-game-search-panel">
            <div className="cga-panel-heading">
              <span>GAME SEARCH</span>
              <span className="cga-panel-kicker">PUBLIC GAMES</span>
            </div>
            <details className="cga-game-search-dropdown">
              <summary>
                <strong>Search player / game ID</strong>
                <small>{gameProvider === 'chesscom' ? 'Chess.com username' : 'Lichess username or 8-character ID'}</small>
              </summary>
            <label className="cga-field-label">Platform
              <select className="cga-field" value={gameProvider} onChange={(event) => {
                setGameProvider(event.target.value as 'chesscom' | 'lichess')
                setLichessError('')
                setLichessMessage('')
              }}>
                <option value="chesscom">Chess.com · archive search</option>
                <option value="lichess">Lichess · games & live viewer</option>
              </select>
            </label>
            {gameProvider === 'chesscom' ? (
            <div className="cga-chesscom-import">
              <div className="cga-chesscom-heading">
                <strong>Import by Chess.com username</strong>
                <span>PUBLIC GAMES</span>
              </div>
              <form className="cga-input-row cga-chesscom-search" onSubmit={(event) => { event.preventDefault(); void findChessComGames() }}>
                <input
                  className="cga-field"
                  value={chessComUsername}
                  onChange={(event) => {
                    const value = event.target.value
                    if (value.trim().toLowerCase() !== chessComUsername.trim().toLowerCase()) {
                      chessComRequestIdRef.current += 1
                      setChessComProfile(null)
                      setChessComArchives([])
                      setChessComArchiveMonth('')
                      setChessComGames([])
                      setChessComSelectedGameId('')
                      setChessComTotalGames(0)
                      setChessComNextOffset(null)
                      setChessComLoading(false)
                      setChessComLoadingMore(false)
                    }
                    setChessComUsername(value)
                  }}
                  placeholder="Enter a Chess.com username"
                  maxLength={30}
                  autoComplete="off"
                  aria-label="Chess.com username"
                />
                <button className="cga-button cga-button-primary" type="submit" disabled={chessComLoading || !chessComUsername.trim()}>
                  {chessComLoading ? 'Loading…' : 'Find games'}
                </button>
              </form>
              {chessComProfile && (
                <div className="cga-chesscom-profile">
                  <strong>{chessComProfile.title ? chessComProfile.title + ' ' : ''}@{chessComProfile.username}</strong>
                  {chessComProfile.name && <span>{chessComProfile.name}</span>}
                  <span>{chessComArchives.length} monthly archives</span>
                </div>
              )}
              {chessComArchives.length > 0 && (
                <label className="cga-field-label">
                  Archive month
                  <select
                    className="cga-field"
                    value={chessComArchiveMonth}
                    disabled={chessComLoading}
                    onChange={(event) => {
                      const [year, month] = event.target.value.split('-').map(Number)
                      setChessComArchiveMonth(event.target.value)
                      void loadChessComMonth(year, month)
                    }}
                  >
                    {chessComArchives.map((archive) => (
                      <option key={archive.year + '-' + archive.month} value={archive.year + '-' + String(archive.month).padStart(2, '0')}>
                        {new Date(archive.year, archive.month - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {chessComGames.length > 0 && (
                <>
                  <label className="cga-field-label">
                    Choose a match ({chessComGames.length} of {chessComTotalGames || chessComGames.length} loaded)
                    <select
                      className="cga-field"
                      value={chessComSelectedGameId}
                      onChange={(event) => setChessComSelectedGameId(event.target.value)}
                    >
                      {chessComGames.map((game) => {
                        const date = game.endTime ? new Date(game.endTime * 1000).toLocaleDateString() : 'Date unavailable'
                        const timeClass = game.timeClass ? game.timeClass.toUpperCase() : 'CHESS'
                        const result = game.white.result || game.black.result || 'finished'
                        return (
                          <option key={game.id} value={game.id}>
                            {date} · {game.white.username} ({game.white.rating ?? '—'}) vs {game.black.username} ({game.black.rating ?? '—'}) · {timeClass} · {result}
                          </option>
                        )
                      })}
                    </select>
                  </label>
                  {chessComNextOffset !== null && (
                    <button
                      className="cga-button cga-button-quiet cga-chesscom-analyse"
                      type="button"
                      disabled={chessComLoading || chessComLoadingMore || busy}
                      onClick={() => void loadMoreChessComGames()}
                    >
                      {chessComLoadingMore ? 'Loading more matches…' : 'Load more matches →'}
                    </button>
                  )}
                  <button
                    className="cga-button cga-button-primary cga-chesscom-analyse"
                    type="button"
                    disabled={busy || chessComLoading || !chessComSelectedGame}
                    onClick={() => {
                      if (!chessComSelectedGame) return
                      setPgnText(chessComSelectedGame.pgn)
                      setSelectedPgnIndex(0)
                      void runAnalysis(chessComSelectedGame.pgn, {
                        white: chessComSelectedGame.white.username,
                        black: chessComSelectedGame.black.username,
                      })
                    }}
                  >
                    {busy ? 'Analysing selected game…' : 'Analyse selected game →'}
                  </button>
                  <div className="cga-input-help">The analyser receives the exact PGN belonging to the selected match. Older matches in this month load in additional pages; analysis runs locally with Stockfish.</div>
                </>
              )}
              {chessComLoading && <div className="cga-input-help" role="status">Retrieving public profile and game archive…</div>}
              {chessComGames.length > 0 && <div className="cga-input-help">Showing {chessComGames.length} loaded PGN matches from {chessComTotalGames} standard-chess games in this month.</div>}
              {chessComError && <div className="cga-inline-warning" role="status">{chessComError}</div>}
              <div className="cga-chesscom-footnote">Only public standard-chess archives are imported. Private games and account credentials are not accessed.</div>
            </div>
            ) : (
              <div className="cga-lichess-import">
                <div className="cga-chesscom-heading">
                  <strong>Search public Lichess games</strong>
                  <span>NO LOGIN REQUIRED</span>
                </div>
                <label className="cga-field-label">Search type
                  <select className="cga-field" value={lichessSearchMode} onChange={(event) => {
                    setLichessSearchMode(event.target.value as 'username' | 'gameId')
                    setLichessGames([])
                    setLichessSelectedGameId('')
                    setLichessError('')
                    setLichessMessage('')
                  }}>
                    <option value="username">Player username</option>
                    <option value="gameId">Game ID · 8 characters</option>
                  </select>
                </label>
                <form className="cga-input-row" onSubmit={(event) => { event.preventDefault(); void searchLichessGames() }}>
                  <input className="cga-field" value={lichessSearchValue} onChange={(event) => setLichessSearchValue(event.target.value)} placeholder={lichessSearchMode === 'gameId' ? 'Enter Lichess game ID' : 'Enter Lichess username'} maxLength={lichessSearchMode === 'gameId' ? 8 : 30} autoComplete="off" />
                  <button className="cga-button cga-button-primary" type="submit" disabled={lichessLoading || !lichessSearchValue.trim()}>{lichessLoading ? 'Searching…' : 'Find games'}</button>
                </form>
                {lichessSearchMode === 'username' && (
                  <button className="cga-button cga-button-quiet cga-button-full" type="button" onClick={() => void findOngoingLichessMatches()} disabled={lichessLoading || !lichessSearchValue.trim()}>
                    Find ongoing matches
                  </button>
                )}
                {lichessGames.length > 0 && (
                  <>
                    <label className="cga-field-label">Select match ({lichessGames.length} found)
                      <select className="cga-field" value={lichessSelectedGameId} onChange={(event) => setLichessSelectedGameId(event.target.value)}>
                        {lichessGames.map((game) => (
                          <option key={game.id} value={game.id}>
                            {new Date(game.createdAt).toLocaleDateString()} · {game.white.username} ({game.white.rating ?? '—'}) vs {game.black.username} ({game.black.rating ?? '—'}) · {game.speed.toUpperCase()} · {game.ongoing ? 'LIVE · DELAYED' : game.status}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="cga-lichess-actions">
                      <button className="cga-button cga-button-primary" type="button" onClick={() => void analyseSelectedLichessGame()} disabled={lichessLoading || !lichessSelectedGame || lichessSelectedGame.ongoing}>
                        Analyse selected game
                      </button>
                      {lichessSearchMode === 'username' && (
                        <button className="cga-button cga-button-quiet" type="button" onClick={() => void trackSelectedLichessMatch()} disabled={lichessLoading || !lichessSelectedGame?.ongoing}>
                          Track live match
                        </button>
                      )}
                      {lichessSearchMode === 'gameId' && lichessSelectedGame?.ongoing && (
                        <button className="cga-button cga-button-quiet" type="button" onClick={() => void trackSelectedLichessMatch()} disabled={lichessLoading}>
                          Track live match
                        </button>
                      )}
                    </div>
                  </>
                )}
                {lichessMessage && <div className="cga-input-help" role="status">{lichessMessage}</div>}
                {lichessError && <div className="cga-inline-warning" role="status">{lichessError}</div>}
                {lichessLiveGame && (
                  <div className="cga-live-match-card">
                    <div className="cga-live-match-head">
                      <strong>{lichessLiveGame.ongoing ? 'LIVE MATCH VIEWER' : 'MATCH FINISHED'}</strong>
                      <span className={lichessLiveGame.ongoing ? 'is-live' : 'is-finished'}>{lichessLiveGame.ongoing ? 'DELAYED FEED' : 'FINAL'}</span>
                    </div>
                    <p>{lichessLiveGame.white.username} vs {lichessLiveGame.black.username}</p>
                    <small>{lichessLiveGame.speed.toUpperCase()} · {lichessLiveGame.id} · {lichessLiveUpdatedAt ? 'Updated ' + new Date(lichessLiveUpdatedAt).toLocaleTimeString() : 'Connecting…'}</small>
                    {lichessLiveGame.ongoing ? (
                      <div className="cga-live-fairplay-note">Read-only public viewer. Moves are delayed by Lichess; engine lines and coaching are paused until the game is over.</div>
                    ) : (
                      <button className="cga-button cga-button-primary cga-button-full" type="button" onClick={() => {
                        setPgnText(lichessLiveGame.pgn)
                        void runAnalysis(lichessLiveGame.pgn, { white: lichessLiveGame.white.username, black: lichessLiveGame.black.username })
                      }} disabled={busy}>Analyse finished match</button>
                    )}
                  </div>
                )}
                <div className="cga-chesscom-footnote">Lichess public API · no account credentials requested. Ongoing games may be delayed by several moves for fair-play protection.</div>
              </div>
            )}
            </details>
          </section>
          <section className="cga-panel cga-engine-panel">
            <div className="cga-panel-heading">
              <span>ENGINE ANALYSIS</span>
              <span className={'cga-engine-pill ' + (ready ? 'is-ready' : '')}>{isLichessLive ? 'PAUSED' : ready ? 'ONLINE' : 'OFFLINE'}</span>
            </div>
            {isLichessLive ? (
              <div className="cga-engine-paused" role="status">
                <div className="cga-engine-paused-icon">Ⅱ</div>
                <strong>Analysis paused during live play</strong>
                <p>This is a read-only public match view. Stockfish evaluations, principal variations, move arrows and AI coaching stay hidden until Lichess marks the game finished.</p>
                <small>Public move feed · delayed by Lichess for fair play</small>
              </div>
            ) : (
              <>
            <div className="cga-engine-main">
              <div>
                <div className="cga-engine-eval">{evalText}</div>
                <div className="cga-engine-caption">WHITE ADVANTAGE</div>
              </div>
              <div className="cga-engine-depth">
                <strong>{lines[0]?.depth || settings.engineDepth}</strong>
                <small>DEPTH</small>
              </div>
            </div>
            <div className="cga-engine-bar"><i style={{ width: evalBar + '%' }} /></div>
            <div className="cga-engine-subline">
              <span><i className="cga-live-dot" /> Stockfish 19 {settings.engineBuild === 'full' ? 'Full · single-thread' : 'Lite · single-thread'}</span>
              <span>{analysing ? 'Thinking…' : ready ? 'Ready' : settings.engineBuild === 'full' ? 'Loading ~94 MB…' : 'Starting'}</span>
            </div>
            <EngineVariationPreview
              fen={fen}
              lines={linesFen === fen ? lines.slice(0, settings.multipv) : []}
              orientation={orientation}
              theme={settings.boardTheme}
              pieceSet={settings.pieceSet}
              showArrow={showArrows}
            />
            <details className="cga-engine-compare-details">
              <summary><strong>ENGINE BUILD COMPARISON</strong><small>Stockfish 19 Lite vs Full · same position</small></summary>
              <div className="cga-engine-compare-card">
              <div className="cga-report-section-label">ENGINE BUILD COMPARISON</div>
              <p>Compare the two installed Stockfish 19 builds on this exact board position. These are Full and Lite builds of Stockfish, not separate engine brands.</p>
              <button className="cga-button cga-button-primary cga-button-full" type="button" onClick={() => void compareStockfishBuilds()} disabled={!analysis || busy || engineCompareBusy}>
                {engineCompareBusy ? 'Comparing Stockfish builds…' : 'Compare Lite vs Full on this position'}
              </button>
              {engineCompareBusy && <small className="cga-field-help">Running two sequential local searches. The first Full build may need its larger neural network loaded.</small>}
              {engineCompareError && <div className="cga-inline-warning" role="status">{engineCompareError}</div>}
              {analysis?.engineComparison?.length && analysis.engineComparisonFen === fen ? (
                <div className="cga-engine-compare-results">
                  {analysis.engineComparison.map((item) => (
                    <div className={'cga-engine-compare-result ' + (item.build === 'full' ? 'is-full' : 'is-lite')} key={item.build}>
                      <div><strong>Stockfish 19 {item.build === 'full' ? 'Full' : 'Lite'}</strong><span>DEPTH {item.depth}</span></div>
                      <b>{formatEval(item.scoreWhite)}</b>
                      <small>{item.nodes === undefined ? '—' : item.nodes.toLocaleString()} nodes · {item.nps === undefined ? '—' : item.nps.toLocaleString()} n/s · {item.timeMs === undefined ? '—' : item.timeMs + ' ms'}</small>
                      <code>{item.pv.join(' ') || 'No principal variation returned'}</code>
                    </div>
                  ))}
                  <small className="cga-field-help">Comparison is stored with this analysis and included in the PDF/email report.</small>
                </div>
              ) : analysis?.engineComparison?.length ? (
                <div className="cga-chart-empty">A comparison is saved for another position. Run it again to compare the currently selected board position.</div>
              ) : (
                <div className="cga-empty-state">No comparison recorded for this position yet.</div>
              )}
              </div>
            </details>
              </>
            )}
            <button className="cga-text-button" type="button" onClick={() => setSettingsOpen(true)}>Engine settings →</button>
          </section>

          <EventDeskPanel match={eventDeskMatch} />

          <section className="cga-panel cga-ai-panel">
            <div className="cga-panel-heading">
              <span>AI CHESS COACH</span>
              <span className="cga-panel-kicker">LANGUAGE MODEL</span>
            </div>
            <p className="cga-ai-intro">Ask why a move worked, what you missed, or how to build a plan from this position.</p>
            <div className="cga-ai-provider-shortcut">
              <span>{aiProviders.find((provider) => provider.status === 'valid')?.label || 'No AI provider validated'}</span>
              <button className="cga-text-button" type="button" onClick={() => setSettingsOpen(true)}>Configure AI providers →</button>
            </div>
            <textarea
              className="cga-field cga-ai-input"
              value={aiQuestion}
              onChange={(event) => setAiQuestion(event.target.value.slice(0, 500))}
              placeholder="Ask about this position or move…"
              maxLength={500}
              rows={3}
              aria-label="Question for the AI chess coach"
            />
            <div className="cga-ai-actions">
              <button className="cga-button cga-button-primary" type="button" onClick={() => void askCoach()} disabled={aiBusy || isLichessLive}>
                {aiBusy ? 'Thinking…' : 'Ask AI coach'}
              </button>
              <button className="cga-button" type="button" onClick={() => void askCoach('Explain the current position and give me a simple plan for both sides.')} disabled={aiBusy || isLichessLive}>
                Explain position
              </button>
            </div>
            {aiBusy && <div className="cga-ai-thinking" role="status">The coach is reviewing the position…</div>}
            {aiError && <div className="cga-inline-error" role="alert">{aiError}</div>}
            {!!aiHistory.length && (
              <div className="cga-ai-conversation-list" aria-label="Saved AI coach conversation">
                {aiHistory.map((entry) => (
                  <article className="cga-ai-exchange" key={entry.id}>
                    <div className="cga-ai-question"><span>YOU ASKED</span><p>{entry.question}</p></div>
                    <div className="cga-ai-output">
                      <strong>COACH RESPONSE</strong>
                      <p>{entry.answer}</p>
                      <small>{entry.meta} · {new Date(entry.createdAt).toLocaleString()}</small>
                    </div>
                  </article>
                ))}
              </div>
            )}
            {!aiHistory.length && aiAnswer && (
              <div className="cga-ai-output"><strong>COACH RESPONSE</strong><p>{aiAnswer}</p>{aiMeta && <small>{aiMeta}</small>}</div>
            )}
            <p className="cga-ai-disclaimer">CGA saves this game's coach conversation in this browser. Provider keys are never included in saved chat history; shared vault keys remain encrypted server-side. Provider usage may incur charges.</p>
          </section>

          <section className="cga-panel cga-moves-panel">
            <div className="cga-panel-heading">
              <span>{isLichessLive ? 'LIVE MATCH MOVES' : 'MOVE EXPLORER'}</span>
              <span className="cga-count">{analysis?.moves.length || moveSans.length}</span>
            </div>
            {analysis ? (
              <>
                <div className="cga-move-list">
                  <button type="button" className={'cga-move-row cga-move-start ' + (reviewIdx === -1 ? 'is-selected' : '')} onClick={goToStart}>
                    <span>START POSITION</span>
                    <small>Initial board</small>
                  </button>
                  {analysis.moves.map((move, index) => (
                    <button
                      key={index}
                      type="button"
                      className={'cga-move-row ' + (reviewIdx === index ? 'is-selected' : '')}
                      onClick={() => goToMove(index)}
                    >
                      <span className="cga-move-number">{move.moveNumber}{move.color === 'w' ? '.' : '…'}</span>
                      <strong>{move.san}</strong>
                      <ClassificationBadge classification={move.classification} compact />
                      {(move.elapsedSeconds !== undefined || move.clockRemainingSeconds !== undefined || move.timestamp) && <small className="cga-move-clock" title={[move.elapsedSeconds !== undefined ? 'Spent ' + formatClockSeconds(move.elapsedSeconds) : '', move.clockRemainingSeconds !== undefined ? 'Clock left ' + formatClockSeconds(move.clockRemainingSeconds) : '', move.timestamp || ''].filter(Boolean).join(' · ')}>{move.elapsedSeconds !== undefined ? 'spent ' + formatClockSeconds(move.elapsedSeconds) : ''}{move.clockRemainingSeconds !== undefined ? ' · left ' + formatClockSeconds(move.clockRemainingSeconds) : ''}{move.timestamp ? ' · ' + shortClockTimestamp(move.timestamp) : ''}</small>}
                    </button>
                  ))}
                </div>
                <div className="cga-move-nav">
                  <button className="cga-button cga-button-quiet" type="button" onClick={() => goToMove(Math.max(0, reviewIdx - 1))} disabled={reviewIdx <= 0}>← Previous</button>
                  <button className="cga-button cga-button-quiet" type="button" onClick={() => goToMove(Math.min(analysis.moves.length - 1, reviewIdx + 1))} disabled={reviewIdx >= analysis.moves.length - 1}>Next →</button>
                </div>
              </>
            ) : moveSans.length > 0 ? (
              <div className="cga-move-list">
                <button type="button" className={'cga-move-row cga-move-start ' + (cursor === 0 ? 'is-selected' : '')} onClick={goToStart}><span>START POSITION</span><small>Live board session</small></button>
                {moveSans.map((move,index) => {
                  const review=liveMoveReviews[index]
                  return <button key={index} type="button" className={'cga-move-row ' + (cursor === index+1 ? 'is-selected' : '')} onClick={() => setCursor(index+1)}>
                    <span className="cga-move-number">{Math.floor(index/2)+1}{index%2===0?'.':'…'}</span><strong>{move}</strong>
                    {review?.classification ? <ClassificationBadge classification={review.classification} compact /> : <span className="cga-move-review-state" title={review ? (review.evalBeforeWhite === null ? 'Not rated: Stockfish had not finished evaluating the position before this move.' : 'Stockfish is evaluating this move.') : 'Not yet evaluated'}>{review ? (review.evalBeforeWhite === null ? '—' : '…') : '·'}</span>}
                  </button>
                })}
                <div className="cga-move-nav"><small>Play moves on the board; CGA rates them after Stockfish evaluates the resulting position.</small></div>
              </div>
            ) : (
              <div className="cga-empty-state cga-moves-empty">Make moves on the board for live Stockfish analysis, or import a PGN for a complete review.</div>
            )}
          </section>

          <section className="cga-panel cga-library-panel">
            <div className="cga-panel-heading">
              <span>ANALYSIS LIBRARY</span>
              <span className="cga-count">{analyses.length}</span>
            </div>
            <div className="cga-library-list">
              {analyses.slice(0, 8).map((item) => (
                <div className="cga-library-item" key={item.id}>
                  <button className="cga-library-open" type="button" onClick={() => {
                    const record: SavedGame = {
                      id: item.id,
                      title: item.title,
                      white: item.white,
                      black: item.black,
                      result: item.result,
                      date: item.date,
                      pgn: item.pgn,
                      createdAt: item.createdAt,
                      analysisId: item.id,
                    }
                    loadSavedGame(record)
                  }}>
                    <strong>{item.white} <span>vs</span> {item.black}</strong>
                    <small>{item.date} · {item.accuracy.white}% / {item.accuracy.black}%</small>
                  </button>
                  <button className="cga-library-delete" type="button" onClick={() => {
                    deleteAnalysis(item.id)
                    setAnalyses(loadAnalyses())
                  }} aria-label="Delete analysis" title="Delete analysis">×</button>
                </div>
              ))}
              {!analyses.length && <div className="cga-empty-state">Completed reports will be kept here.</div>}
            </div>
          </section>
        </aside>
      </main>
      ) : (
        <PublicPages page={activePage} onNavigate={setActivePage} />
      )}

      {settingsOpen && (
        <div className="cga-modal-backdrop" role="presentation" onClick={() => setSettingsOpen(false)}>
          <div className="cga-settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={(event) => event.stopPropagation()}>
            <div className="cga-modal-heading">
              <div>
                <div className="cga-eyebrow">PREFERENCES</div>
                <h2 id="settings-title">Studio settings</h2>
              </div>
              <button className="cga-icon-button" type="button" onClick={() => setSettingsOpen(false)} aria-label="Close settings">×</button>
            </div>
            <label className="cga-field-label">
              Board theme
              <select className="cga-field" value={settings.boardTheme} onChange={(event) => persistSettings({ ...settings, boardTheme: event.target.value as AppSettings['boardTheme'] })}>
                <option value="green">Tournament green</option>
                <option value="brown">Classic wood</option>
                <option value="blue">Ocean blue</option>
                <option value="purple">Violet study</option>
              </select>
            </label>
            <label className="cga-field-label">
              Piece style
              <select className="cga-field" value={settings.pieceSet} onChange={(event) => persistSettings({ ...settings, pieceSet: event.target.value as AppSettings['pieceSet'] })}>
                <option value="classic">Classic</option>
                <option value="bold">Bold outline</option>
                <option value="minimal">Minimal</option>
              </select>
            </label>
            <label className="cga-field-label">
              Engine build
              <select
                className="cga-field"
                value={settings.engineBuild}
                disabled={busy}
                onChange={(event) => persistSettings({ ...settings, engineBuild: event.target.value as AppSettings['engineBuild'] })}
              >
                <option value="lite">Stockfish 19 Lite · fast · ~1.7 MB</option>
                <option value="full">Stockfish 19 Full · stronger · ~94 MB</option>
              </select>
              <small className="cga-field-help">
                Full is downloaded only when selected. Its first load is about 94 MB; the browser can cache it for later visits. Both choices are single-threaded, so no special browser isolation headers are required. Engine changes are locked while a game review is running.
              </small>
            </label>
            <label className="cga-field-label">
              Analysis depth <strong className="cga-setting-value">{settings.engineDepth}</strong>
              <input className="cga-range" type="range" min="8" max="20" step="1" value={settings.engineDepth} onChange={(event) => persistSettings({ ...settings, engineDepth: Number(event.target.value) })} />
              <small className="cga-field-help">Game review uses a short search budget per move, so long PGNs finish sooner. Higher depth gets a larger budget.</small>
            </label>
            <label className="cga-field-label">
              Engine lines
              <select className="cga-field" value={settings.multipv} onChange={(event) => persistSettings({ ...settings, multipv: Number(event.target.value) })}>
                <option value="1">1 best line</option>
                <option value="2">2 candidate lines</option>
                <option value="3">3 candidate lines</option>
                <option value="4">4 candidate lines</option>
              </select>
            </label>
            <div className="cga-nexus-account-card">
              <div className="cga-report-section-label">CGA ADMIN KEY VAULT · NEXUS DATABASE</div>
              <p>NEXUS is used only as encrypted database storage. No NEXUS account or subscription is required. Unlock the CGA admin vault to add, reorder and remove shared provider keys. Key contents stay server-side and are never returned to this page.</p>
              <div className="cga-nexus-status" role="status">{nexusDbStatus}</div>
              {adminAuthenticated ? (
                <>
                  <div className="cga-nexus-account-row">
                    <div><strong>CGA Admin · {savedAiKeys.length} saved provider key(s)</strong><small>Shared encrypted vault · no per-user key limit</small></div>
                    <button className="cga-button cga-button-quiet" type="button" onClick={() => void signOutAdmin()} disabled={adminAuthBusy}>Lock vault</button>
                  </div>
                  {savedAiKeys.length ? (
                    <div className="cga-saved-key-list">
                      {savedAiKeys.map((key, index) => (
                        <div className="cga-provider-row" key={key.id}>
                          <div className="cga-provider-heading">
                            <strong>{index + 1}. {key.label}</strong>
                            <span className="cga-provider-status is-valid">{key.enabled ? key.provider.toUpperCase() + ' · ACTIVE' : key.provider.toUpperCase() + ' · DISABLED'}</span>
                          </div>
                          <small className="cga-field-help">{key.model || 'Provider default model'} · {key.lastUsedAt ? 'Last used ' + key.lastUsedAt : 'Not used yet'}</small>
                          <div className="cga-provider-actions">
                            <button className="cga-button cga-button-quiet" type="button" onClick={() => void moveSavedAiKey(key.id, -1)} disabled={index === 0} aria-label={'Move ' + key.label + ' up'}>↑</button>
                            <button className="cga-button cga-button-quiet" type="button" onClick={() => void moveSavedAiKey(key.id, 1)} disabled={index === savedAiKeys.length - 1} aria-label={'Move ' + key.label + ' down'}>↓</button>
                            <button className="cga-button cga-button-quiet" type="button" onClick={() => void removeSavedAiKey(key.id)}>Remove key</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <small className="cga-field-help">No keys saved yet. Validate a provider key below, then save it to the vault.</small>
                  )}
                </>
              ) : (
                <>
                  <label className="cga-field-label">CGA admin passcode
                    <input
                      className="cga-field"
                      type="password"
                      autoComplete="current-password"
                      value={adminPassword}
                      onChange={(event) => setAdminPassword(event.target.value)}
                      onKeyDown={(event) => { if (event.key === 'Enter' && adminPassword) void signInToAdmin() }}
                      placeholder="Enter the CGA_ADMIN_PASSWORD set in Vercel"
                    />
                  </label>
                  <button className="cga-button cga-button-primary" type="button" onClick={() => void signInToAdmin()} disabled={adminAuthBusy || adminPassword.length < 16}>
                    {adminAuthBusy ? 'Unlocking…' : 'Unlock CGA Admin Vault'}
                  </button>
                </>
              )}
              {adminAuthMessage && <small className="cga-field-help">{adminAuthMessage}</small>}
            </div>
            <div className="cga-ai-provider-settings">
              <div className="cga-report-section-label">AI PROVIDERS · ADD MULTIPLE KEYS</div>
              <p>Validate a key, choose its model, then save it to NEXUS. Each save creates a separate encrypted record, so adding another key for the same provider never overwrites an existing one. Saved keys are tried in the order shown above.</p>
              {aiProviders.map((provider) => (
                <div className="cga-provider-row" key={provider.id}>
                  <div className="cga-provider-heading">
                    <strong>{provider.label}</strong>
                    <span className={'cga-provider-status is-' + provider.status}>{provider.status === 'valid' ? 'VALIDATED' : provider.status === 'testing' ? 'TESTING' : provider.status === 'invalid' ? 'CHECK KEY' : 'READY TO ADD'}</span>
                  </div>
                  <input
                    className="cga-field"
                    type="password"
                    autoComplete="off"
                    value={provider.apiKey}
                    onChange={(event) => updateAiProvider(provider.id, { apiKey: event.target.value, status: 'idle', message: '', models: [] })}
                    placeholder={provider.label + ' API key · add another key any time'}
                    aria-label={provider.label + ' API key'}
                  />
                  {provider.models.length ? (
                    <select
                      className="cga-field cga-provider-model"
                      value={provider.model}
                      onChange={(event) => updateAiProvider(provider.id, { model: event.target.value, message: 'Model selected. Save this key to the shared vault.' })}
                      aria-label={provider.label + ' model'}
                    >
                      {provider.models.map((model) => <option key={model} value={model}>{model}</option>)}
                    </select>
                  ) : (
                    <input
                      className="cga-field cga-provider-model"
                      value={provider.model}
                      onChange={(event) => updateAiProvider(provider.id, { model: event.target.value, status: 'idle', message: 'Validate the key to load supported models.' })}
                      placeholder="Model is selected automatically after validation"
                      aria-label={provider.label + ' model'}
                    />
                  )}
                  <div className="cga-provider-actions">
                    <button className="cga-button" type="button" onClick={() => void testAiProvider(provider.id)} disabled={aiTesting !== null || !provider.apiKey.trim()}>
                      {aiTesting === provider.id ? 'Working…' : 'Test & load models'}
                    </button>
                    <button className="cga-button cga-button-primary" type="button" onClick={() => void saveAiProvider(provider.id)} disabled={!adminAuthenticated || aiTesting !== null || provider.status !== 'valid' || !provider.apiKey.trim()}>
                      Save another key
                    </button>
                  </div>
                  {provider.message && <small className="cga-field-help">{provider.message}</small>}
                </div>
              ))}
              <div className="cga-settings-note">Privacy: saved provider keys are encrypted with the NEXUS AES-256-GCM key and stored in the shared Turso database. Plaintext keys are only decrypted server-side when an AI request needs them. CGA admin access has no subscription fee; calls to external AI providers remain subject to their own pricing and quotas.</div>
            </div>
            <div className="cga-settings-note">
    {settings.engineBuild === 'full'
      ? 'Full Stockfish 19 uses its larger neural network for stronger analysis. The first load downloads about 94 MB; keep this tab open until the engine reports READY. It runs locally in a single-threaded worker.'
      : 'Lite Stockfish 19 starts quickly and downloads about 1.7 MB. Choose Full above for the larger neural network when you want stronger local analysis.'}
    {' '}Game analysis and position evaluation run locally in your browser.
  </div>
            <button className="cga-button cga-button-primary cga-button-full" type="button" onClick={() => setSettingsOpen(false)}>Done</button>
          </div>
        </div>
      )}

      {toast && <div className="cga-toast" role="status">{toast}</div>}
      {activePage === 'studio' && <div className="cga-attribution">CGA Chess Studio / CGA Analyser by Arnesh · Copyright © 2026 Arnesh. All rights reserved.</div>}
    </div>
  )
}
