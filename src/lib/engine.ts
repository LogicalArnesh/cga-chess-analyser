import type { EngineLine, EngineSettings } from '../types/chess'

export class StockfishEngine {
  private worker: Worker | null = null
  private ready = false
  private pending: Map<string, (value: string) => void> = new Map()
  private listeners: Set<(lines: EngineLine[]) => void> = new Set()
  private currentLines: EngineLine[] = []
  private settings: EngineSettings = {
    depth: 16,
    multipv: 3,
    threads: Math.min(4, typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2),
    hash: 128,
  }
  private initPromise: Promise<void> | null = null

  async init(): Promise<void> {
    if (this.ready) return
    if (this.initPromise) return this.initPromise
    this.initPromise = this._doInit()
    return this.initPromise
  }

  private async _doInit(): Promise<void> {
    const sources = [
      '/stockfish.js',
      'https://cdn.jsdelivr.net/npm/stockfish.js@10.0.2/stockfish.js',
      'https://unpkg.com/stockfish.js@10.0.2/stockfish.js',
    ]
    let lastError: unknown
    for (const src of sources) {
      try {
        const res = await fetch(src)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const code = await res.text()
        const blob = new Blob([code], { type: 'application/javascript' })
        const url = URL.createObjectURL(blob)
        this.worker = new Worker(url)
        this.worker.onmessage = (e) => this.handleMessage(String(e.data))
        this.worker.onerror = (err) => console.error('[Stockfish Worker]', err)
        await this.sendAndWait('uci', 'uciok', 12000)
        await this.sendAndWait('isready', 'readyok', 8000)
        this.ready = true
        this.applySettings()
        return
      } catch (e) {
        lastError = e
        this.worker?.terminate()
        this.worker = null
      }
    }
    throw new Error('Failed to load Stockfish: ' + String(lastError))
  }

  private handleMessage(data: string) {
    if (data === 'uciok' || data === 'readyok') {
      const resolve = this.pending.get(data)
      if (resolve) {
        resolve(data)
        this.pending.delete(data)
      }
      return
    }
    if (data.startsWith('info ')) this.parseInfo(data)
  }

  private parseInfo(line: string) {
    const multipvMatch = line.match(/multipv (\d+)/)
    const depthMatch = line.match(/depth (\d+)/)
    const scoreCp = line.match(/score cp (-?\d+)/)
    const scoreMate = line.match(/score mate (-?\d+)/)
    const pvMatch = line.match(/ pv (.+)$/)
    if (!depthMatch || !pvMatch) return
    const multipv = multipvMatch ? parseInt(multipvMatch[1], 10) : 1
    const depth = parseInt(depthMatch[1], 10)
    const pv = pvMatch[1].trim().split(/\s+/)
    let score: EngineLine['score']
    if (scoreMate) score = { type: 'mate', value: parseInt(scoreMate[1], 10) }
    else if (scoreCp) score = { type: 'cp', value: parseInt(scoreCp[1], 10) }
    else return
    const entry: EngineLine = { multipv, depth, score, pv }
    const idx = this.currentLines.findIndex((l) => l.multipv === multipv)
    if (idx >= 0) this.currentLines[idx] = entry
    else this.currentLines.push(entry)
    this.currentLines.sort((a, b) => a.multipv - b.multipv)
    this.listeners.forEach((cb) => cb([...this.currentLines]))
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd)
  }

  private sendAndWait(cmd: string, expect: string, timeoutMs = 8000): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(expect)
        reject(new Error(`Timeout waiting for ${expect}`))
      }, timeoutMs)
      this.pending.set(expect, (v) => {
        clearTimeout(timer)
        resolve(v)
      })
      this.send(cmd)
    })
  }

  applySettings(settings?: Partial<EngineSettings>) {
    if (settings) this.settings = { ...this.settings, ...settings }
    if (!this.ready) return
    this.send(`setoption name MultiPV value ${this.settings.multipv}`)
    this.send(`setoption name Threads value ${this.settings.threads}`)
    this.send(`setoption name Hash value ${this.settings.hash}`)
  }

  async analysePosition(fen: string, depth?: number): Promise<EngineLine[]> {
    if (!this.ready) await this.init()
    this.currentLines = []
    const d = depth ?? this.settings.depth
    this.send('stop')
    this.send(`position fen ${fen}`)
    this.send(`go depth ${d}`)
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.send('stop')
        resolve([...this.currentLines])
      }, Math.max(12000, d * 1200))
      const check = () => {
        const best = this.currentLines.find((l) => l.multipv === 1)
        if (best && best.depth >= d) {
          clearTimeout(timeout)
          this.send('stop')
          resolve([...this.currentLines])
        } else setTimeout(check, 50)
      }
      check()
    })
  }

  startInfinite(fen: string) {
    if (!this.ready) return
    this.currentLines = []
    this.send('stop')
    this.send(`position fen ${fen}`)
    this.send('go infinite')
  }

  stop() {
    this.send('stop')
  }

  onUpdate(cb: (lines: EngineLine[]) => void) {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }
}

let engineInstance: StockfishEngine | null = null
export function getEngine(): StockfishEngine {
  if (!engineInstance) engineInstance = new StockfishEngine()
  return engineInstance
}
