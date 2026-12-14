import type { GameAnalysis, MoveClassification } from '../types/chess'
import { CLASSIFICATION_LABELS } from '../types/chess'
import { downloadBlob } from './download'

function ascii(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[–—]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E]/g, '?')
}

function escapePdf(value: string) {
  return ascii(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

function wrapLine(value: string, width = 92): string[] {
  const clean = ascii(value)
  if (!clean) return ['']
  const words = clean.split(/\s+/)
  const rows: string[] = []
  let row = ''

  for (const word of words) {
    if (word.length > width) {
      if (row) rows.push(row)
      row = ''
      for (let index = 0; index < word.length; index += width) {
        rows.push(word.slice(index, index + width))
      }
      continue
    }
    if (!row) row = word
    else if ((row + ' ' + word).length <= width) row += ' ' + word
    else {
      rows.push(row)
      row = word
    }
  }

  if (row) rows.push(row)
  return rows
}

function formatScore(cp: number) {
  if (Math.abs(cp) > 9000) {
    const mate = Math.max(1, Math.round((10000 - Math.abs(cp)) / 10))
    return cp > 0 ? 'M' + mate : '-M' + mate
  }
  const value = cp / 100
  return (value > 0 ? '+' : '') + value.toFixed(2)
}

function classificationLine(stats: Record<MoveClassification, number>) {
  return (Object.keys(CLASSIFICATION_LABELS) as MoveClassification[])
    .map((key) => CLASSIFICATION_LABELS[key] + ': ' + stats[key])
    .join('   ')
}

function makePageStream(pageLines: string[], pageNumber: number, pageCount: number) {
  const commands: string[] = []
  commands.push('BT /F2 15 Tf 40 756 Td (CGA CHESS STUDIO) Tj ET')
  commands.push('BT /F1 8 Tf 40 741 Td (GAME ANALYSIS REPORT - Developed by Arnesh) Tj ET')
  commands.push('0.45 w 40 733 m 572 733 l S')
  let y = 716

  for (let index = 0; index < pageLines.length; index++) {
    const line = pageLines[index]
    const font = index === 0 && pageNumber === 1 ? 'F2' : 'F1'
    const size = index === 0 && pageNumber === 1 ? 10 : 8.5
    commands.push('BT /' + font + ' ' + size + ' Tf 40 ' + y + ' Td (' + escapePdf(line) + ') Tj ET')
    y -= 13
  }

  commands.push('0.35 w 40 34 m 572 34 l S')
  commands.push('BT /F1 7 Tf 40 21 Td (CGA Chess Studio - Local analysis export) Tj ET')
  commands.push('BT /F1 7 Tf 500 21 Td (Page ' + pageNumber + ' of ' + pageCount + ') Tj ET')
  return commands.join('\n')
}

/** Creates a multi-page PDF report without a runtime PDF dependency. */
export function buildAnalysisPdf(analysis: GameAnalysis): Blob {
  const reportLines: string[] = []
  reportLines.push('Game: ' + analysis.white + ' vs ' + analysis.black)
  reportLines.push('Result: ' + analysis.result + '    Date: ' + analysis.date + '    Moves: ' + analysis.moves.length)
  reportLines.push('White accuracy: ' + analysis.accuracy.white + '%    Average CPL: ' + analysis.averageCentipawnLoss.white)
  reportLines.push('Black accuracy: ' + analysis.accuracy.black + '%    Average CPL: ' + analysis.averageCentipawnLoss.black)
  reportLines.push('')
  reportLines.push('WHITE MOVE CLASSIFICATIONS')
  reportLines.push(...wrapLine(classificationLine(analysis.stats.white), 92))
  reportLines.push('BLACK MOVE CLASSIFICATIONS')
  reportLines.push(...wrapLine(classificationLine(analysis.stats.black), 92))
  reportLines.push('')
  reportLines.push('MOVE-BY-MOVE REVIEW')

  for (const move of analysis.moves) {
    const color = move.color === 'w' ? 'White' : 'Black'
    const best = move.bestMove ? ' | Best: ' + move.bestMove : ''
    const before = formatScore(move.evalBefore)
    const after = formatScore(move.evalAfter)
    const flags = [
      move.isCapture ? 'capture' : '',
      move.isCheck ? 'check' : '',
      move.isCastle ? 'castle' : '',
      move.isPromotion ? 'promotion' : '',
    ].filter(Boolean).join(', ')
    const suffix = flags ? ' | ' + flags : ''
    const base = move.color === 'w' ? move.moveNumber + '. ' : move.moveNumber + '... '
    const line = base + move.san + ' (' + color + ') - ' + CLASSIFICATION_LABELS[move.classification] +
      ' | eval ' + before + ' -> ' + after + best + suffix
    reportLines.push(...wrapLine(line, 92))
  }

  const linesPerPage = 49
  const pageCount = Math.max(1, Math.ceil(reportLines.length / linesPerPage))
  const objects: string[] = []
  const pageRefs: string[] = []
  const firstPageObject = 3

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
    const pageObjectId = firstPageObject + pageIndex * 2
    const contentObjectId = pageObjectId + 1
    pageRefs.push(pageObjectId + ' 0 R')
    const pageLines = reportLines.slice(pageIndex * linesPerPage, (pageIndex + 1) * linesPerPage)
    const stream = makePageStream(pageLines, pageIndex + 1, pageCount)
    objects.push(
      pageObjectId + ' 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
      '/Contents ' + contentObjectId + ' 0 R /Resources << /Font << /F1 ' +
      (firstPageObject + pageCount * 2) + ' 0 R /F2 ' +
      (firstPageObject + pageCount * 2 + 1) + ' 0 R >> >> >>endobj'
    )
    objects.push(
      contentObjectId + ' 0 obj<< /Length ' + stream.length + ' >>stream\n' +
      stream + '\nendstream endobj'
    )
  }

  const font1Id = firstPageObject + pageCount * 2
  const font2Id = font1Id + 1
  objects.unshift(
    '2 0 obj<< /Type /Pages /Kids [' + pageRefs.join(' ') + '] /Count ' + pageCount + ' >>endobj'
  )
  objects.unshift('1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj')
  objects.push(font1Id + ' 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj')
  objects.push(font2Id + ' 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>endobj')

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = [0]
  for (const object of objects) {
    offsets.push(pdf.length)
    pdf += object + '\n'
  }
  const xref = pdf.length
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n'
  pdf += '0000000000 65535 f \n'
  for (let index = 1; index < offsets.length; index++) {
    pdf += String(offsets[index]).padStart(10, '0') + ' 00000 n \n'
  }
  pdf += 'trailer<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF'
  return new Blob([pdf], { type: 'application/pdf' })
}

export function downloadPdf(analysis: GameAnalysis) {
  const safeWhite = analysis.white.replace(/[^a-z0-9_-]+/gi, '_')
  const safeBlack = analysis.black.replace(/[^a-z0-9_-]+/gi, '_')
  downloadBlob(buildAnalysisPdf(analysis), 'CGA_' + safeWhite + '_vs_' + safeBlack + '.pdf', 'application/pdf')
}
