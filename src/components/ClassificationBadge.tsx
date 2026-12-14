import type { CSSProperties } from 'react'
import type { MoveClassification } from '../types/chess'
import { CLASSIFICATION_COLORS, CLASSIFICATION_LABELS } from '../types/chess'

const ICONS: Record<MoveClassification, string> = {
  brilliant: '✦',
  great: '↗',
  best: '★',
  excellent: '✓',
  good: '●',
  book: '▤',
  inaccuracy: '△',
  mistake: '!',
  blunder: '✕',
  missed: '⊘',
}

type Props = {
  classification: MoveClassification
  compact?: boolean
}

export function ClassificationBadge({ classification, compact = false }: Props) {
  const label = CLASSIFICATION_LABELS[classification]
  const color = CLASSIFICATION_COLORS[classification]
  const style: CSSProperties = {
    color,
    backgroundColor: color + '1A',
    borderColor: color + '55',
  }

  return (
    <span
      className={'cga-classification-badge' + (compact ? ' is-compact' : '')}
      style={style}
      title={label}
      aria-label={label}
    >
      <span className="cga-classification-icon" aria-hidden="true">{ICONS[classification]}</span>
      {!compact && <span className="cga-classification-label">{label}</span>}
    </span>
  )
}
