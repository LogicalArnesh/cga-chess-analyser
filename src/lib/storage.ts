import type { EngineBuild, GameAnalysis, SavedGame } from '../types/chess'

const GAMES_KEY = 'cga_saved_games'
const ANALYSES_KEY = 'cga_analyses'
const SETTINGS_KEY = 'cga_settings'
const SETTINGS_VERSION_KEY = 'cga_settings_version'

const AI_MEMORY_KEY = 'cga_ai_memory'
const ACTIVE_GAME_KEY = 'cga_active_game'

export interface AiCoachExchange {
  id: string
  question: string
  answer: string
  meta: string
  fen: string
  selectedMove: string
  createdAt: number
}

export interface AiGameMemory {
  gameId: string
  coachHistory: AiCoachExchange[]
  gameReport: string
  gameReportMeta: string
  updatedAt: number
}

type AiGameMemoryPatch = Partial<Pick<AiGameMemory, 'coachHistory' | 'gameReport' | 'gameReportMeta'>>

function readAiMemoryMap(): Record<string, AiGameMemory> {
  try {
    const raw = localStorage.getItem(AI_MEMORY_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, AiGameMemory> = {}
    for (const [gameId, value] of Object.entries(parsed)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue
      const item = value as Record<string, unknown>
      const coachHistory = Array.isArray(item.coachHistory)
        ? item.coachHistory.slice(-10).filter((entry): entry is AiCoachExchange => {
            if (!entry || typeof entry !== 'object') return false
            const message = entry as Record<string, unknown>
            return typeof message.question === 'string' && typeof message.answer === 'string'
          }).map((entry) => ({
            id: String(entry.id || ''),
            question: entry.question.slice(0, 500),
            answer: entry.answer.slice(0, 6000),
            meta: String(entry.meta || '').slice(0, 240),
            fen: String(entry.fen || '').slice(0, 120),
            selectedMove: String(entry.selectedMove || '').slice(0, 32),
            createdAt: Number(entry.createdAt) || 0,
          }))
        : []
      result[gameId] = {
        gameId,
        coachHistory,
        gameReport: typeof item.gameReport === 'string' ? item.gameReport.slice(0, 16000) : '',
        gameReportMeta: typeof item.gameReportMeta === 'string' ? item.gameReportMeta.slice(0, 240) : '',
        updatedAt: Number(item.updatedAt) || 0,
      }
    }
    return result
  } catch {
    return {}
  }
}

export function loadAiMemory(gameId: string): AiGameMemory {
  const map = readAiMemoryMap()
  return map[gameId] || {
    gameId,
    coachHistory: [],
    gameReport: '',
    gameReportMeta: '',
    updatedAt: 0,
  }
}

/** Persist AI output only - provider credentials are deliberately never accepted here. */
export function saveAiMemory(gameId: string, patch: AiGameMemoryPatch): boolean {
  if (!gameId) return false
  try {
    const map = readAiMemoryMap()
    const current = map[gameId] || loadAiMemory(gameId)
    const next: AiGameMemory = {
      ...current,
      ...patch,
      gameId,
      coachHistory: patch.coachHistory
        ? patch.coachHistory.slice(-10).map((entry) => ({
            ...entry,
            question: entry.question.slice(0, 500),
            answer: entry.answer.slice(0, 6000),
            meta: entry.meta.slice(0, 240),
            fen: entry.fen.slice(0, 120),
            selectedMove: entry.selectedMove.slice(0, 32),
          }))
        : current.coachHistory,
      gameReport: patch.gameReport === undefined ? current.gameReport : patch.gameReport.slice(0, 16000),
      gameReportMeta: patch.gameReportMeta === undefined ? current.gameReportMeta : patch.gameReportMeta.slice(0, 240),
      updatedAt: Date.now(),
    }
    map[gameId] = next
    const ordered = Object.values(map).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20)
    localStorage.setItem(AI_MEMORY_KEY, JSON.stringify(Object.fromEntries(ordered.map((item) => [item.gameId, item]))))
    return true
  } catch {
    return false
  }
}

export function deleteAiMemory(gameId: string) {
  try {
    const map = readAiMemoryMap()
    delete map[gameId]
    localStorage.setItem(AI_MEMORY_KEY, JSON.stringify(map))
  } catch {
    // A failed cleanup must not make deleting the game fail.
  }
}

export function loadActiveGameId(): string {
  try {
    return localStorage.getItem(ACTIVE_GAME_KEY) || ''
  } catch {
    return ''
  }
}

export function saveActiveGameId(gameId: string) {
  try {
    if (gameId) localStorage.setItem(ACTIVE_GAME_KEY, gameId)
    else localStorage.removeItem(ACTIVE_GAME_KEY)
  } catch {
    // Active-session restoration is best-effort when browser storage is unavailable.
  }
}

export type BoardTheme = 'green' | 'brown' | 'blue' | 'purple'
export type PieceSet = 'classic' | 'bold' | 'minimal'

export function loadSavedGames(): SavedGame[] {
  try {
    const raw = localStorage.getItem(GAMES_KEY)
    return raw ? JSON.parse(raw) as SavedGame[] : []
  } catch {
    return []
  }
}

export function saveGame(game: SavedGame) {
  const games = loadSavedGames()
  const idx = games.findIndex((item) => item.id === game.id)
  if (idx >= 0) games[idx] = game
  else games.unshift(game)
  localStorage.setItem(GAMES_KEY, JSON.stringify(games.slice(0, 100)))
}

export function deleteGame(id: string) {
  const games = loadSavedGames().filter((game) => game.id !== id)
  localStorage.setItem(GAMES_KEY, JSON.stringify(games))
}

export function loadAnalyses(): GameAnalysis[] {
  try {
    const raw = localStorage.getItem(ANALYSES_KEY)
    return raw ? JSON.parse(raw) as GameAnalysis[] : []
  } catch {
    return []
  }
}

export function saveAnalysis(analysis: GameAnalysis) {
  const list = loadAnalyses()
  const idx = list.findIndex((item) => item.id === analysis.id)
  if (idx >= 0) list[idx] = analysis
  else list.unshift(analysis)
  localStorage.setItem(ANALYSES_KEY, JSON.stringify(list.slice(0, 30)))
}

export function deleteAnalysis(id: string) {
  const list = loadAnalyses().filter((item) => item.id !== id)
  localStorage.setItem(ANALYSES_KEY, JSON.stringify(list))
}

export interface AppSettings {
  engineBuild: EngineBuild
  engineDepth: number
  multipv: number
  autoAnalyse: boolean
  boardTheme: BoardTheme
  pieceSet: PieceSet
  soundEnabled: boolean
  whiteName?: string
  blackName?: string
}

export const defaultSettings: AppSettings = {
  engineBuild: 'full',
  engineDepth: 14,
  multipv: 2,
  autoAnalyse: true,
  boardTheme: 'blue',
  pieceSet: 'classic',
  soundEnabled: false,
  whiteName: 'White',
  blackName: 'Black',
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    const stored = raw ? JSON.parse(raw) as Partial<AppSettings> : {}
    const version = Number(localStorage.getItem(SETTINGS_VERSION_KEY) || '0')
    const migrated = {
      ...stored,
      ...(version < 2 && stored.engineBuild === 'lite' ? { engineBuild: 'full' as const } : {}),
      ...(version < 3 && stored.boardTheme === 'blue' ? { boardTheme: 'green' as const } : {}),
      ...(version < 4 ? { boardTheme: 'blue' as const } : {}),
    }
    const next = { ...defaultSettings, ...migrated }
    localStorage.setItem(SETTINGS_VERSION_KEY, '4')
    return next
  } catch {
    return defaultSettings
  }
}

export function saveSettings(settings: AppSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  localStorage.setItem(SETTINGS_VERSION_KEY, '4')
}
