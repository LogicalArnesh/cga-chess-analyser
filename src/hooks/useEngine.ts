import { useEffect, useRef, useState, useCallback } from 'react'
import { getEngine, type StockfishEngine } from '../lib/engine'
import type { EngineBuild, EngineLine, EngineSettings } from '../types/chess'

export function useEngine(settings?: Partial<EngineSettings>, enabled = true) {
  const engineRef = useRef<StockfishEngine | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [lines, setLines] = useState<EngineLine[]>([])
  const [linesFen, setLinesFen] = useState<string | null>(null)
  const [analysing, setAnalysing] = useState(false)
  const throttleRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingLines = useRef<EngineLine[]>([])
  const pendingFen = useRef<string | null>(null)
  const engineBuild: EngineBuild = settings?.engineBuild ?? 'full'

  useEffect(() => {
    let active = true
    if (!enabled) {
      engineRef.current = null
      setReady(false)
      setError('')
      setLines([])
      setLinesFen(null)
      setAnalysing(false)
      return () => { active = false }
    }
    setReady(false)
    setError('')
    setLines([])
    setLinesFen(null)
    pendingLines.current = []
    pendingFen.current = null
    setAnalysing(false)
    let activeEngine = getEngine(engineBuild)
    engineRef.current = activeEngine

    const subscribe = (engine: StockfishEngine) => engine.onUpdate((nextLines, fen) => {
      pendingLines.current = nextLines
      pendingFen.current = fen
      if (throttleRef.current) return
      throttleRef.current = setTimeout(() => {
        throttleRef.current = null
        if (active) {
          setLines([...pendingLines.current])
          setLinesFen(pendingFen.current)
        }
      }, 60)
    })
    let unsubscribe = subscribe(activeEngine)

    const initialise = async () => {
      try {
        await activeEngine.init()
        if (!active) return
        setError('')
        setReady(true)
      } catch (reason) {
        if (!active) return
        const detail = reason instanceof Error ? reason.message : 'Engine failed to initialize.'
        if (engineBuild === 'full') {
          // Keep the Studio usable on devices/browsers where the large Full
          // network times out or cannot be compiled by the available WASM runtime.
          const liteEngine = getEngine('lite')
          activeEngine = liteEngine
          engineRef.current = liteEngine
          unsubscribe()
          unsubscribe = subscribe(liteEngine)
          try {
            await liteEngine.init()
            if (!active) return
            setLines([])
            setError('Stockfish Full could not start (' + detail + '). Lite is running instead; you can retry Full from Settings.')
            setReady(true)
            return
          } catch (liteReason) {
            const liteDetail = liteReason instanceof Error ? liteReason.message : 'Lite engine failed to initialize.'
            setError(detail + ' Lite fallback also failed: ' + liteDetail)
            setReady(false)
            return
          }
        }
        setError(detail)
        setReady(false)
      }
    }
    void initialise()

    return () => {
      active = false
      unsubscribe()
      activeEngine.stop()
      if (throttleRef.current) clearTimeout(throttleRef.current)
      throttleRef.current = null
    }
    // The engine is a shared singleton; initialization runs once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineBuild, enabled])

  useEffect(() => {
    if (ready && settings) engineRef.current?.applySettings(settings)
  }, [settings, ready])

  const analyse = useCallback(async (fen: string, depth?: number) => {
    if (!engineRef.current) return []
    setAnalysing(true)
    try {
      setLines([])
      setLinesFen(null)
      pendingLines.current = []
      pendingFen.current = null
      const result = await engineRef.current.analysePosition(fen, depth)
      setLines(result)
      setLinesFen(fen)
      return result
    } finally {
      setAnalysing(false)
    }
  }, [])

  const startInfinite = useCallback((fen: string) => {
    // Clear old candidate lines and their provenance before a new position is searched.
    if (throttleRef.current) clearTimeout(throttleRef.current)
    throttleRef.current = null
    pendingLines.current = []
    pendingFen.current = null
    setLines([])
    setLinesFen(null)
    engineRef.current?.startInfinite(fen)
    setAnalysing(true)
  }, [])

  const stop = useCallback(() => {
    engineRef.current?.stop()
    setAnalysing(false)
  }, [])

  return { ready, error, lines, linesFen, analysing, analyse, startInfinite, stop, engine: engineRef }
}
