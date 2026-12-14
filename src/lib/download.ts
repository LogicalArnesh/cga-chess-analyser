export function downloadBlob(content: string | Blob, filename: string, mime = 'text/plain') {
  const blob = typeof content === 'string'
    ? new Blob([content], { type: mime })
    : content
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  // Delay revocation so browsers have time to begin consuming the download.
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}
