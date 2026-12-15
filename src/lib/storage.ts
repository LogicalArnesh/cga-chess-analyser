import type { EngineBuild, GameAnalysis, SavedGame } from '../types/chess'

const GAMES_KEY = 'cga_saved_games'
const ANALYSES_KEY = 'cga_analyses'
const SETTINGS_KEY = 'cga_settings'
const SETTINGS_VERSION_KEY = 'cga_settings_version'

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
    const migrated = version < 2 && stored.engineBuild === 'lite' ? { ...stored, engineBuild: 'full' as const } : stored
    const next = { ...defaultSettings, ...migrated }
    localStorage.setItem(SETTINGS_VERSION_KEY, '2')
    return next
  } catch {
    return defaultSettings
  }
}

export function saveSettings(settings: AppSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  localStorage.setItem(SETTINGS_VERSION_KEY, '2')
}
