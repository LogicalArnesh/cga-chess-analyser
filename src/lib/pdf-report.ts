import type { GameAnalysis } from '../types/chess'

function esc(s: string) {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

/** Minimal text PDF (no external deps). */
export function buildAnalysisPdf(analysis: GameAnalysis): Blob {
  const lines: string[] = []
  lines.push(`CGA Chess Game Analyser`)
  lines.push(`${analysis.white} (White) vs ${analysis.black} (Black)`)
  lines.push(`Result: ${analysis.result}   Date: ${analysis.date}`)
  lines.push(`Accuracy  White ${analysis.accuracy.white}%   Black ${analysis.accuracy.black}%`)
  lines.push(`Avg CPL   White ${analysis.averageCentipawnLoss.white}   Black ${analysis.averageCentipawnLoss.black}`)
  lines.push('')
  lines.push('Move list')
  let row = ''
  for (const m of analysis.moves) {
    if (m.color === 'w') {
      if (row) lines.push(row)
      row = `${m.moveNumber}. ${m.san} (${m.classification})`
    } else {
      row += `  ${m.san} (${m.classification})`
      lines.push(row)
      row = ''
    }
  }
  if (row) lines.push(row)
  lines.push('')
  lines.push(`Stats White: ${JSON.stringify(analysis.stats.white)}`)
  lines.push(`Stats Black: ${JSON.stringify(analysis.stats.black)}`)

  const content: string[] = []
  let y = 780
  for (const line of lines) {
    content.push(`BT /F1 11 Tf 40 ${y} Td (${esc(line.slice(0, 95))}) Tj ET`)
    y -= 16
    if (y < 40) break
  }
  const stream = content.join('\n')
  const objects: string[] = []
  objects.push('1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj')
  objects.push('2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj')
  objects.push('3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>endobj')
  objects.push(`4 0 obj<< /Length ${stream.length} >>stream\n${stream}\nendstream endobj`)
  objects.push('5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj')

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = [0]
  for (const obj of objects) {
    offsets.push(pdf.length)
    pdf += obj + '\n'
  }
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n`
  pdf += '0000000000 65535 f \n'
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return new Blob([pdf], { type: 'application/pdf' })
}

export function downloadPdf(analysis: GameAnalysis) {
  const blob = buildAnalysisPdf(analysis)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${analysis.white}_vs_${analysis.black}.pdf`.replace(/\s+/g, '_')
  a.click()
  URL.revokeObjectURL(url)
}
