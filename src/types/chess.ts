export type MoveClassification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'missed'

export interface AnalyzedMove {
  moveNumber: number
  color: 'w' | 'b'
  san: string
  uci: string
  fenBefore: string
  fenAfter: string
  bestMove?: string
  bestSan?: string
  evalBefore: number
  evalAfter: number
  evalChange: number
  classification: MoveClassification
  depth: number
  pv?: string[]
  /** UCI telemetry from the search of the resulting position. */
  searchDepth?: number
  searchNodes?: number
  searchNps?: number
  searchTimeMs?: number
  searchTablebaseHits?: number
  searchHashFull?: number
  isCheck?: boolean
  isCheckmate?: boolean
  isCapture?: boolean
  isCastle?: boolean
  isPromotion?: boolean
  clockRemainingSeconds?: number
  elapsedSeconds?: number
  timestamp?: string
}

export interface GameAnalysis {
  id: string
  title: string
  white: string
  black: string
  result: string
  date: string
  pgn: string
  engineBuild?: EngineBuild
  timeControl?: string
  moves: AnalyzedMove[]
  accuracy: { white: number; black: number }
  stats: { white: MoveStats; black: MoveStats }
  averageCentipawnLoss: { white: number; black: number }
  createdAt: number
  engineComparison?: EngineBuildComparison[]
  engineComparisonFen?: string
}

export interface EngineBuildComparison {
  build: EngineBuild
  scoreWhite: number
  depth: number
  nodes?: number
  nps?: number
  timeMs?: number
  bestMove?: string
  pv: string[]
}

export interface MoveStats {
  brilliant: number
  great: number
  best: number
  excellent: number
  good: number
  book: number
  inaccuracy: number
  mistake: number
  blunder: number
  missed: number
}

export type EngineBuild = 'lite' | 'full'

export interface EngineSettings {
  engineBuild?: EngineBuild
  depth: number
  multipv: number
  threads: number
  hash: number
  skillLevel?: number
}

export interface EngineLine {
  multipv: number
  depth: number
  score: { type: 'cp' | 'mate'; value: number }
  pv: string[]
  nodes?: number
  nps?: number
  time?: number
  tbhits?: number
  hashfull?: number
}

export interface SavedGame {
  id: string
  title: string
  white: string
  black: string
  result: string
  date: string
  pgn: string
  createdAt: number
  analysisId?: string
}

export const CLASSIFICATION_LABELS: Record<MoveClassification, string> = {
  brilliant: 'Brilliant',
  great: 'Great',
  best: 'Best',
  excellent: 'Excellent',
  good: 'Good',
  book: 'Book',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
  missed: 'Missed Win'
}

export const CLASSIFICATION_SYMBOLS: Record<MoveClassification, string> = {
  brilliant: '!!',
  great: '!',
  best: '*',
  excellent: '✓',
  good: '●',
  book: 'BOOK',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
  missed: '⊗',
}

export const CLASSIFICATION_COLORS: Record<MoveClassification, string> = {
  brilliant: '#36c5e7',
  great: '#3b82f6',
  best: '#22c55e',
  excellent: '#16a34a',
  good: '#84cc16',
  book: '#94a3b8',
  inaccuracy: '#f59e0b',
  mistake: '#f97316',
  blunder: '#ef4444',
  missed: '#dc2626'
}
