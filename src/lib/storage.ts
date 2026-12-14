import type { GameAnalysis, SavedGame } from '../types/chess'

const GAMES_KEY = 'cga_saved_games'
const ANALYSES_KEY = 'cga_analyses'
const SETTINGS_KEY = 'cga_settings'

export function loadSavedGames(): SavedGame[] {
  try {
    const raw = localStorage.getItem(GAMES_KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

export function saveGame(game: SavedGame) {
  const games = loadSavedGames()
  const idx = games.findIndex((g) => g.id === game.id)
  if (idx >= 0) games[idx] = game
  else games.unshift(game)
  localStorage.setItem(GAMES_KEY, JSON.stringify(games.slice(0, 100)))
}

export function deleteGame(id: string) {
  const games = loadSavedGames().filter((g) => g.id !== id)
  localStorage.setItem(GAMES_KEY, JSON.stringify(games))
}

export function loadAnalyses(): GameAnalysis[] {
  try {
    const raw = localStorage.getItem(ANALYSES_KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

export function saveAnalysis(analysis: GameAnalysis) {
  const list = loadAnalyses()
  const idx = list.findIndex((a) => a.id === analysis.id)
  if (idx >= 0) list[idx] = analysis
  else list.unshift(analysis)
  localStorage.setItem(ANALYSES_KEY, JSON.stringify(list.slice(0, 30)))
}

export function deleteAnalysis(id: string) {
  const list = loadAnalyses().filter((a) => a.id !== id)
  localStorage.setItem(ANALYSES_KEY, JSON.stringify(list))
}

export interface AppSettings {
  engineDepth: number
  multipv: number
  autoAnalyse: boolean
  boardTheme: 'green' | 'brown' | 'blue' | 'purple'
  pieceSet: 'standard'
  soundEnabled: boolean
  whiteName?: string
  blackName?: string
  apiKey?: string
}

export const defaultSettings: AppSettings = {
  engineDepth: 14,
  multipv: 3,
  autoAnalyse: true,
  boardTheme: 'green',
  pieceSet: 'standard',
  soundEnabled: false,
  whiteName: 'White',
  blackName: 'Black',
  apiKey: '',
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    return raw ? { ...defaultSettings, ...JSON.parse(raw) } : defaultSettings
  } catch {
    return defaultSettings
  }
}

export function saveSettings(s: AppSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
}
