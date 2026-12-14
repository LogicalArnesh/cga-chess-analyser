import { useCallback, useEffect, useMemo, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { BoardWithArrows } from './components/BoardWithArrows'
import { useEngine } from './hooks/useEngine'
import { analyseGame, formatEval } from './lib/analysis'
import {
  saveGame,
  loadAnalyses,
  saveAnalysis,
  deleteAnalysis,
  loadSettings,
  saveSettings,
  type AppSettings,
} from './lib/storage'
import { downloadPgn, downloadJson } from './lib/pgn'
import { downloadPdf } from './lib/pdf-report'
import type { GameAnalysis, AnalyzedMove } from './types/chess'
import { uid as uuidv4 } from './lib/id'
import { CLASSIFICATION_COLORS, CLASSIFICATION_LABELS } from './types/chess'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const SAMPLE = `[Event "CGA Sample"]\n[White "Player One"]\n[Black "Player Two"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 1-0`

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => {
    try { return loadSettings() } catch {
      return { engineDepth: 14, multipv: 3, autoAnalyse: true, boardTheme: 'green', pieceSet: 'standard', soundEnabled: false, whiteName: 'White', blackName: 'Black', apiKey: '' }
    }
  })
  const [settingsOpen, setSettingsOpen] = useState(false)
  const { ready, lines, analysing, startInfinite, stop } = useEngine({ depth: settings.engineDepth, multipv: settings.multipv })
  const [history, setHistory] = useState<string[]>([START])
  const [cursor, setCursor] = useState(0)
  const fen = history[cursor] ?? START
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null)
  const [reviewIdx, setReviewIdx] = useState(-1)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState({ current: 0, total: 0 })
  const [orientation, setOrientation] = useState<'white' | 'black'>('white')
  const [pgnText, setPgnText] = useState('')
  const [error, setError] = useState('')
  const [san, setSan] = useState('')
  const [boardSize, setBoardSize] = useState(440)
  const [analyses, setAnalyses] = useState<GameAnalysis[]>([])
  const [whiteName, setWhiteName] = useState(settings.whiteName || 'White')
  const [blackName, setBlackName] = useState(settings.blackName || 'Black')

  useEffect(() => { setAnalyses(loadAnalyses()) }, [])
  useEffect(() => {
    const onResize = () => {
      const w = window.innerWidth
      if (w < 640) setBoardSize(Math.min(w - 24, 420))
      else if (w < 1024) setBoardSize(Math.min(480, w * 0.45))
      else setBoardSize(Math.min(520, w * 0.34))
    }
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    if (!ready || busy) return
    stop()
    const t = window.setTimeout(() => startInfinite(fen), 100)
    return () => { window.clearTimeout(t); stop() }
  }, [fen, ready, busy, startInfinite, stop])

  const chess = useMemo(() => { try { return new Chess(fen) } catch { return new Chess() } }, [fen])
  const currentMove: AnalyzedMove | null = analysis && reviewIdx >= 0 ? analysis.moves[reviewIdx] ?? null : null
  const bestUci = lines[0]?.pv?.[0] || currentMove?.bestMove || ''
  const arrows = useMemo(() => {
    const list: { from: string; to: string; color?: string }[] = []
    if (bestUci && bestUci.length >= 4) list.push({ from: bestUci.slice(0, 2), to: bestUci.slice(2, 4), color: 'var(--arrow)' })
    const second = lines[1]?.pv?.[0]
    if (second && second.length >= 4) list.push({ from: second.slice(0, 2), to: second.slice(2, 4), color: 'var(--arrow-alt)' })
    return list
  }, [bestUci, lines])
  const lastMove = currentMove?.uci && currentMove.uci.length >= 4
    ? { from: currentMove.uci.slice(0, 2), to: currentMove.uci.slice(2, 4) }
    : null
  const evalText = useMemo(() => {
    if (currentMove) return formatEval(currentMove.evalAfter)
    const s = lines[0]?.score
    if (!s) return '0.00'
    if (s.type === 'mate') return s.value > 0 ? `M${s.value}` : `-M${Math.abs(s.value)}`
    const p = s.value / 100
    return p > 0 ? `+${p.toFixed(2)}` : p.toFixed(2)
  }, [currentMove, lines])

  function applyFen(nextFen: string) {
    setHistory((h) => { const base = h.slice(0, cursor + 1); base.push(nextFen); return base })
    setCursor((c) => c + 1)
    setAnalysis(null)
    setReviewIdx(-1)
  }

  const onPieceMove = useCallback((from: Square, to: Square) => {
    if (busy) return false
    try {
      const g = new Chess(fen)
      const mv = g.move({ from, to, promotion: 'q' })
      if (!mv) return false
      applyFen(g.fen())
      return true
    } catch { return false }
  }, [fen, busy, cursor])

  function playSan(text: string) {
    try {
      const g = new Chess(fen)
      if (!g.move(text.trim())) throw new Error('illegal')
      applyFen(g.fen())
      setSan('')
      setError('')
    } catch { setError('Illegal move') }
  }

  async function runAnalysis() {
    const pgn = pgnText.trim() || SAMPLE
    setBusy(true)
    setError('')
    setProgress({ current: 0, total: 1 })
    try {
      const result = await analyseGame(pgn, {
        depth: settings.engineDepth,
        onProgress: (c, t) => setProgress({ current: c, total: t }),
      })
      result.white = whiteName || result.white
      result.black = blackName || result.black
      setAnalysis(result)
      setReviewIdx(0)
      saveAnalysis(result)
      setAnalyses(loadAnalyses())
      if (result.moves[0]) {
        setHistory([START, ...result.moves.map((m) => m.fenAfter)])
        setCursor(0)
      }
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
    } catch (e: any) {
      setError(e?.message || 'Analysis failed')
    } finally {
      setBusy(false)
    }
  }

  function goToMove(idx: number) {
    if (!analysis) return
    setReviewIdx(idx)
    const fenAt = idx < 0 ? START : analysis.moves[idx]?.fenAfter || START
    setHistory((h) => {
      const base = [START]
      for (let i = 0; i <= idx && i < analysis.moves.length; i++) base.push(analysis.moves[i].fenAfter)
      return base
    })
    setCursor(idx + 1)
  }

  function undo() {
    if (cursor <= 0) return
    setCursor((c) => c - 1)
    setAnalysis(null)
    setReviewIdx(-1)
  }
  function redo() {
    if (cursor >= history.length - 1) return
    setCursor((c) => c + 1)
  }
  function resetBoard() {
    setHistory([START])
    setCursor(0)
    setAnalysis(null)
    setReviewIdx(-1)
    setError('')
  }

  function persistSettings(next: AppSettings) {
    setSettings(next)
    saveSettings(next)
    setWhiteName(next.whiteName || 'White')
    setBlackName(next.blackName || 'Black')
  }

  return (
    <div className="min-h-full flex flex-col" style={{ background: 'var(--bg)' }}>
      <header className="border-b px-3 sm:px-4 py-3 flex flex-wrap items-center gap-2 sm:gap-3" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
        <div className="font-semibold text-lg tracking-tight" style={{ color: 'var(--primary)' }}>CGA</div>
        <div className="text-sm" style={{ color: 'var(--muted)' }}>Chess Game Analyser</div>
        <div className="ml-auto flex flex-wrap gap-2 items-center">
          <span className="text-xs px-2 py-1 rounded" style={{ background: ready ? '#14532d' : '#3f3f46', color: '#fff' }}>{ready ? 'Engine ready' : 'Loading engine…'}</span>
          <button type="button" className="text-sm px-3 py-1.5 rounded border" style={{ borderColor: 'var(--line)' }} onClick={() => setSettingsOpen(true)}>Settings</button>
        </div>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] gap-3 p-3 sm:p-4 max-w-[1400px] w-full mx-auto">
        <section className="order-2 lg:order-1 space-y-3">
          <div className="rounded-xl p-3 space-y-2" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
            <div className="text-sm font-medium">Players</div>
            <div className="flex gap-2">
              <input className="flex-1 rounded-lg px-3 py-2 text-sm bg-transparent border" style={{ borderColor: 'var(--line)' }} value={whiteName} onChange={(e) => setWhiteName(e.target.value)} placeholder="White" />
              <input className="flex-1 rounded-lg px-3 py-2 text-sm bg-transparent border" style={{ borderColor: 'var(--line)' }} value={blackName} onChange={(e) => setBlackName(e.target.value)} placeholder="Black" />
            </div>
          </div>
          <div className="rounded-xl p-3 space-y-2" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
            <div className="text-sm font-medium">Import PGN (Chess.com paste)</div>
            <textarea className="w-full h-28 rounded-lg px-3 py-2 text-xs font-mono bg-transparent border" style={{ borderColor: 'var(--line)' }} value={pgnText} onChange={(e) => setPgnText(e.target.value)} placeholder="Paste full PGN here…" />
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} className="px-3 py-2 rounded-lg text-sm font-medium" style={{ background: 'var(--primary)', color: 'var(--primary-ink)' }} onClick={runAnalysis}>{busy ? `Analysing ${progress.current}/${progress.total}` : 'Analyse game'}</button>
              <button type="button" className="px-3 py-2 rounded-lg text-sm border" style={{ borderColor: 'var(--line)' }} onClick={() => setPgnText(SAMPLE)}>Load sample</button>
            </div>
            {error && <div className="text-sm" style={{ color: 'var(--danger)' }}>{error}</div>}
          </div>
          <div className="rounded-xl p-3 space-y-2" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
            <div className="text-sm font-medium">Manual move (SAN / UCI)</div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); playSan(san) }}>
              <input className="flex-1 rounded-lg px-3 py-2 text-sm font-mono bg-transparent border" style={{ borderColor: 'var(--line)' }} value={san} onChange={(e) => setSan(e.target.value)} placeholder="e4 or e2e4" />
              <button type="submit" className="px-3 py-2 rounded-lg text-sm border" style={{ borderColor: 'var(--line)' }}>Play</button>
            </form>
          </div>
          {analysis && (
            <div className="rounded-xl p-3 space-y-2" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
              <div className="text-sm font-medium">Accuracy</div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div>White: <strong>{analysis.accuracy.white}%</strong> · CPL {analysis.averageCentipawnLoss.white}</div>
                <div>Black: <strong>{analysis.accuracy.black}%</strong> · CPL {analysis.averageCentipawnLoss.black}</div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" className="text-xs px-2 py-1 rounded border" style={{ borderColor: 'var(--line)' }} onClick={() => downloadPgn(analysis.pgn, 'cga-game.pgn')}>PGN</button>
                <button type="button" className="text-xs px-2 py-1 rounded border" style={{ borderColor: 'var(--line)' }} onClick={() => downloadJson(analysis, 'cga-analysis.json')}>JSON</button>
                <button type="button" className="text-xs px-2 py-1 rounded border" style={{ borderColor: 'var(--line)' }} onClick={() => downloadPdf(analysis)}>PDF</button>
              </div>
            </div>
          )}
        </section>

        <section className="order-1 lg:order-2 flex flex-col items-center gap-2">
          <div className="flex items-center gap-3 text-sm">
            <span style={{ color: 'var(--muted)' }}>{orientation === 'white' ? blackName : whiteName}</span>
            <span className="font-mono font-semibold">{evalText}</span>
            {analysing && <span className="text-xs" style={{ color: 'var(--muted)' }}>thinking…</span>}
          </div>
          <BoardWithArrows
            fen={fen}
            size={boardSize}
            orientation={orientation}
            arrows={arrows}
            lastMove={lastMove}
            onMove={onPieceMove}
            interactive={!busy}
          />
          <div className="flex items-center gap-3 text-sm">
            <span style={{ color: 'var(--muted)' }}>{orientation === 'white' ? whiteName : blackName}</span>
          </div>
          <div className="flex flex-wrap gap-2 justify-center">
            <button type="button" className="px-3 py-1.5 rounded border text-sm" style={{ borderColor: 'var(--line)' }} onClick={undo}>Undo</button>
            <button type="button" className="px-3 py-1.5 rounded border text-sm" style={{ borderColor: 'var(--line)' }} onClick={redo}>Redo</button>
            <button type="button" className="px-3 py-1.5 rounded border text-sm" style={{ borderColor: 'var(--line)' }} onClick={resetBoard}>Reset</button>
            <button type="button" className="px-3 py-1.5 rounded border text-sm" style={{ borderColor: 'var(--line)' }} onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}>Flip</button>
          </div>
        </section>

        <section className="order-3 space-y-3">
          <div className="rounded-xl p-3 space-y-2" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
            <div className="text-sm font-medium">Engine lines</div>
            <div className="space-y-1 font-mono text-xs">
              {lines.slice(0, settings.multipv).map((l) => (
                <div key={l.multipv} className="flex gap-2">
                  <span style={{ color: 'var(--primary)' }}>#{l.multipv}</span>
                  <span>{l.score.type === 'mate' ? `M${l.score.value}` : (l.score.value / 100).toFixed(2)}</span>
                  <span className="truncate" style={{ color: 'var(--muted)' }}>{l.pv?.slice(0, 8).join(' ')}</span>
                </div>
              ))}
              {!lines.length && <div style={{ color: 'var(--muted)' }}>Waiting for Stockfish…</div>}
            </div>
          </div>

          {analysis && (
            <div className="rounded-xl p-3 max-h-80 overflow-auto custom-scroll" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
              <div className="text-sm font-medium mb-2">Moves</div>
              <div className="space-y-1">
                {analysis.moves.map((m, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => goToMove(i)}
                    className="w-full text-left text-xs px-2 py-1 rounded flex gap-2 items-center"
                    style={{
                      background: reviewIdx === i ? 'var(--surface2)' : 'transparent',
                      border: '1px solid transparent',
                    }}
                  >
                    <span className="w-8 opacity-60">{m.color === 'w' ? `${m.moveNumber}.` : `${m.moveNumber}…`}</span>
                    <span className="font-mono">{m.san}</span>
                    <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded" style={{ background: CLASSIFICATION_COLORS[m.classification] + '33', color: CLASSIFICATION_COLORS[m.classification] }}>
                      {CLASSIFICATION_LABELS[m.classification]}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl p-3 space-y-2" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
            <div className="text-sm font-medium">Previous analyses</div>
            <div className="space-y-1 max-h-40 overflow-auto custom-scroll">
              {analyses.map((a) => (
                <div key={a.id} className="flex items-center gap-2 text-xs">
                  <button type="button" className="flex-1 text-left truncate" onClick={() => { setAnalysis(a); setReviewIdx(0); goToMove(0) }}>
                    {a.white} vs {a.black} · {a.accuracy.white}/{a.accuracy.black}%
                  </button>
                  <button type="button" style={{ color: 'var(--danger)' }} onClick={() => { deleteAnalysis(a.id); setAnalyses(loadAnalyses()) }}>×</button>
                </div>
              ))}
              {!analyses.length && <div style={{ color: 'var(--muted)' }}>None yet</div>}
            </div>
          </div>
        </section>
      </main>

      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)' }} onClick={() => setSettingsOpen(false)}>
          <div className="w-full max-w-md rounded-2xl p-4 space-y-3" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }} onClick={(e) => e.stopPropagation()}>
            <div className="font-semibold">Settings</div>
            <label className="block text-sm">Engine depth
              <input type="number" min={8} max={22} className="w-full mt-1 rounded-lg px-3 py-2 border bg-transparent" style={{ borderColor: 'var(--line)' }} value={settings.engineDepth} onChange={(e) => persistSettings({ ...settings, engineDepth: Number(e.target.value) || 14 })} />
            </label>
            <label className="block text-sm">MultiPV lines
              <input type="number" min={1} max={5} className="w-full mt-1 rounded-lg px-3 py-2 border bg-transparent" style={{ borderColor: 'var(--line)' }} value={settings.multipv} onChange={(e) => persistSettings({ ...settings, multipv: Number(e.target.value) || 3 })} />
            </label>
            <label className="block text-sm">Optional AI API key (local only)
              <input type="password" className="w-full mt-1 rounded-lg px-3 py-2 border bg-transparent" style={{ borderColor: 'var(--line)' }} value={settings.apiKey || ''} onChange={(e) => persistSettings({ ...settings, apiKey: e.target.value })} placeholder="sk-…" />
            </label>
            <button type="button" className="w-full py-2 rounded-lg text-sm font-medium" style={{ background: 'var(--primary)', color: 'var(--primary-ink)' }} onClick={() => setSettingsOpen(false)}>Done</button>
          </div>
        </div>
      )}
    </div>
  )
}
