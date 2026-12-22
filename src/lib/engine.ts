import type { EngineBuild, EngineLine, EngineSettings } from '../types/chess'

type SearchStopHook = {
  onDone?: () => void
}

type ActiveSearch = SearchStopHook & {
  resolve: (lines: EngineLine[]) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class StockfishEngine {
  constructor(private readonly build: EngineBuild = 'lite') {}

  private worker: Worker | null = null
  private ready = false
  private pending: Map<string, (value: string) => void> = new Map()
  private listeners: Set<(lines: EngineLine[], fen: string | null) => void> = new Set()
  private currentFen: string | null = null
  private currentLines: EngineLine[] = []
  private activeSearch: ActiveSearch | null = null
  private infiniteSearch: SearchStopHook | null = null
  private stopping: Promise<void> | null = null
  private infiniteRequest = 0
  private ignoredBestmoves = 0
  private settings: EngineSettings = {
    depth: 12,
    multipv: 2,
    threads: 1,
    hash: 64,
  }
  private initPromise: Promise<void> | null = null

  async init(): Promise<void> {
    if (this.ready) return
    if (this.initPromise) return this.initPromise
    this.initPromise = this._doInit().catch((error) => {
      this.initPromise = null
      throw error
    })
    return this.initPromise
  }

  private async _doInit(): Promise<void> {
    try {
      if (typeof Worker === 'undefined') throw new Error('Web Workers are unavailable in this browser.')
      const workerPath = this.build === 'full' ? '/stockfish-19-single.js' : '/stockfish-19-lite-single.js'
      this.worker = new Worker(workerPath)
      this.worker.onmessage = (event: MessageEvent<string>) => this.handleMessage(String(event.data))
      this.worker.onerror = (event) => {
        console.error('[CGA] Stockfish worker error', event)
        const error = new Error('The Stockfish worker stopped unexpectedly. Reload the page and try again.')
        const finite = this.activeSearch
        if (finite) {
          clearTimeout(finite.timer)
          this.activeSearch = null
          finite.reject(error)
          finite.onDone?.()
        }
        this.infiniteSearch?.onDone?.()
        this.infiniteSearch = null
        this.ready = false
      }

      // Full Stockfish must fetch and initialise a ~94 MB WASM network on first use.
      // Allow slower connections more time; Lite keeps its shorter startup timeout.
      const uciTimeout = this.build === 'full' ? 90_000 : 20_000
      await this.sendAndWait('uci', 'uciok', uciTimeout)
      await this.sendAndWait('isready', 'readyok', 30_000)
      this.ready = true
      this.applySettings()
    } catch (error) {
      this.worker?.terminate()
      this.worker = null
      this.ready = false
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error('Stockfish could not start. Check that the engine files were copied into /public. ' + reason)
    }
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

    if (data.startsWith('bestmove')) {
      if (this.ignoredBestmoves > 0) {
        this.ignoredBestmoves -= 1
        return
      }

      const finiteTask = this.activeSearch
      if (finiteTask) {
        clearTimeout(finiteTask.timer)
        this.activeSearch = null
        finiteTask.resolve([...this.currentLines])
        finiteTask.onDone?.()
        return
      }

      const infiniteTask = this.infiniteSearch
      if (infiniteTask) {
        this.infiniteSearch = null
        infiniteTask.onDone?.()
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

    const multipv = multipvMatch ? Number(multipvMatch[1]) : 1
    const depth = Number(depthMatch[1])
    const pv = pvMatch[1].trim().split(/\s+/)
    let score: EngineLine['score']
    if (scoreMate) score = { type: 'mate', value: Number(scoreMate[1]) }
    else if (scoreCp) score = { type: 'cp', value: Number(scoreCp[1]) }
    else return

    const nodesMatch = line.match(/nodes (\d+)/)
    const npsMatch = line.match(/nps (\d+)/)
    const timeMatch = line.match(/time (\d+)/)
    const tablebaseMatch = line.match(/tbhits (\d+)/)
    const hashfullMatch = line.match(/hashfull (\d+)/)
    const entry: EngineLine = {
      multipv,
      depth,
      score,
      pv,
      nodes: nodesMatch ? Number(nodesMatch[1]) : undefined,
      nps: npsMatch ? Number(npsMatch[1]) : undefined,
      time: timeMatch ? Number(timeMatch[1]) : undefined,
      tbhits: tablebaseMatch ? Number(tablebaseMatch[1]) : undefined,
      hashfull: hashfullMatch ? Number(hashfullMatch[1]) : undefined,
    }

    const index = this.currentLines.findIndex((item) => item.multipv === multipv)
    if (index >= 0) this.currentLines[index] = entry
    else this.currentLines.push(entry)
    this.currentLines.sort((a, b) => a.multipv - b.multipv)
    this.listeners.forEach((listener) => listener([...this.currentLines], this.currentFen))
  }

  private send(command: string) {
    this.worker?.postMessage(command)
  }

  private sendAndWait(command: string, expected: string, timeoutMs = 10000): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(expected)
        reject(new Error('Timed out waiting for ' + expected))
      }, timeoutMs)
      this.pending.set(expected, (value) => {
        clearTimeout(timer)
        resolve(value)
      })
      this.send(command)
    })
  }

  private stopActiveSearch(): Promise<void> {
    if (this.stopping) return this.stopping

    const finiteTask = this.activeSearch
    const infiniteTask = this.infiniteSearch
    const task = finiteTask || infiniteTask
    if (!task) {
      this.send('stop')
      return Promise.resolve()
    }

    this.stopping = new Promise<void>((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        clearTimeout(fallback)
        resolve()
      }
      const fallback = setTimeout(() => {
        if (finiteTask && this.activeSearch === finiteTask) this.activeSearch = null
        if (infiniteTask && this.infiniteSearch === infiniteTask) this.infiniteSearch = null
        this.ignoredBestmoves += 1
        finish()
      }, 2500)

      task.onDone = finish
      this.send('stop')
    }).finally(() => {
      this.stopping = null
    })

    return this.stopping
  }

  applySettings(settings?: Partial<EngineSettings>) {
    if (settings) this.settings = { ...this.settings, ...settings }
    this.settings.depth = Math.max(6, Math.min(24, Math.floor(this.settings.depth || 12)))
    this.settings.multipv = Math.max(1, Math.min(4, Math.floor(this.settings.multipv || 2)))
    this.settings.hash = 64
    if (!this.ready) return
    this.send('setoption name MultiPV value ' + this.settings.multipv)
    this.send('setoption name Hash value ' + this.settings.hash)
  }

  async analysePosition(fen: string, depth?: number, movetimeMs?: number): Promise<EngineLine[]> {
    if (!this.ready) await this.init()
    this.infiniteRequest += 1
    await this.stopActiveSearch()
    this.currentLines = []

    const targetDepth = Math.max(6, Math.min(24, Math.floor(depth ?? this.settings.depth)))
    const timeLimit = movetimeMs == null
      ? undefined
      : Math.max(80, Math.min(1500, Math.floor(movetimeMs)))

    return new Promise((resolve, reject) => {
      const timeoutMs = timeLimit == null
        ? Math.max(25000, targetDepth * 1800)
        : timeLimit + 8000

      const task: ActiveSearch = {
        resolve,
        reject,
        timer: setTimeout(() => {
          if (this.activeSearch !== task) return
          this.activeSearch = null
          this.ignoredBestmoves += 1
          this.send('stop')
          reject(new Error('Stockfish did not finish this position in time. Try reducing the analysis depth.'))
          task.onDone?.()
        }, timeoutMs),
      }
      this.activeSearch = task
      this.currentFen = fen
      this.send('position fen ' + fen)
      this.send('go depth ' + targetDepth + (timeLimit == null ? '' : ' movetime ' + timeLimit))
    })
  }

  startInfinite(fen: string) {
    if (!this.ready) return
    const request = ++this.infiniteRequest
    void this.stopActiveSearch().then(() => {
      if (!this.ready || request !== this.infiniteRequest) return
      this.currentLines = []
      this.currentFen = fen
      this.infiniteSearch = {}
      this.send('position fen ' + fen)
      this.send('go infinite')
    })
  }

  stop() {
    this.infiniteRequest += 1
    void this.stopActiveSearch()
  }

  /** Dispose an isolated comparison worker without touching the shared engine singleton. */
  async destroy(): Promise<void> {
    this.infiniteRequest += 1
    try {
      await this.stopActiveSearch()
    } catch {
      // The worker is about to be terminated; cleanup should still complete.
    }
    if (this.activeSearch) {
      clearTimeout(this.activeSearch.timer)
      this.activeSearch = null
    }
    this.infiniteSearch = null
    this.worker?.terminate()
    this.worker = null
    this.ready = false
    this.initPromise = null
    this.currentFen = null
    this.currentLines = []
  }

  onUpdate(callback: (lines: EngineLine[], fen: string | null) => void) {
    this.listeners.add(callback)
    return () => this.listeners.delete(callback)
  }
}

const engineInstances: Partial<Record<EngineBuild, StockfishEngine>> = {}

export function getEngine(build: EngineBuild = 'lite'): StockfishEngine {
  // Keep only one engine searching at a time. A previously selected build may
  // remain initialised so switching back does not force another 94 MB download.
  for (const [otherBuild, instance] of Object.entries(engineInstances)) {
    if (otherBuild !== build) instance?.stop()
  }
  if (!engineInstances[build]) engineInstances[build] = new StockfishEngine(build)
  return engineInstances[build]!
}
