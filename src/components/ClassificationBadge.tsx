import type { CSSProperties } from 'react'
import type { MoveClassification } from '../types/chess'
import { CLASSIFICATION_COLORS, CLASSIFICATION_LABELS } from '../types/chess'

type Props = {
  classification: MoveClassification
  compact?: boolean
}

function ClassificationGlyph({ classification }: { classification: MoveClassification }) {
  const textSize = classification === 'blunder' || classification === 'inaccuracy' ? 11 : 15

  return (
    <svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor" aria-hidden="true" focusable="false">
      {classification === 'brilliant' && (
        <text x="12" y="17" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="15" fontWeight="900" letterSpacing="-1.2">!!</text>
      )}
      {classification === 'great' && (
        <text x="12" y="18" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="19" fontWeight="900">!</text>
      )}
      {classification === 'best' && (
        <path d="M12 1.8 14.8 8.1 21.7 8.8 16.5 13.4 18 20.3 12 16.7 6 20.3 7.5 13.4 2.3 8.8 9.2 8.1Z" fill="currentColor" />
      )}
      {classification === 'excellent' && (
        <path d="m4 12.4 5.1 5.1L20.2 6.3" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {classification === 'good' && <circle cx="12" cy="12" r="5.2" fill="currentColor" />}
      {classification === 'book' && (
        <g fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 5.1c3.4-.9 6.2-.3 8.5 1.5v12c-2.3-1.8-5.1-2.4-8.5-1.5z" />
          <path d="M20.5 5.1c-3.4-.9-6.2-.3-8.5 1.5v12c2.3-1.8 5.1-2.4 8.5-1.5z" />
          <path d="M6.2 9h3M6.2 12h3M14.8 9h3M14.8 12h3" />
        </g>
      )}
      {classification === 'inaccuracy' && (
        <text x="12" y="16.5" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize={textSize} fontWeight="900" letterSpacing="-1.1">?!</text>
      )}
      {classification === 'mistake' && (
        <text x="12" y="18" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="18" fontWeight="900">?</text>
      )}
      {classification === 'blunder' && (
        <text x="12" y="16.5" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize={textSize} fontWeight="900" letterSpacing="-1.2">??</text>
      )}
      {classification === 'missed' && (
        <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <circle cx="12" cy="12" r="9" opacity=".55" />
          <path d="m8.5 8.5 7 7m0-7-7 7" />
        </g>
      )}
    </svg>
  )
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
      data-classification={classification}
    >
      <span className="cga-classification-icon"><ClassificationGlyph classification={classification} /></span>
      {!compact && <span className="cga-classification-label">{label}</span>}
    </span>
  )
}
