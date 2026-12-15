import { useEffect, useRef, useState, useCallback } from 'react'
import { getEngine, type StockfishEngine } from '../lib/engine'
import type { EngineBuild, EngineLine, EngineSettings } from '../types/chess'

export function useEngine(settings?: Partial<EngineSettings>) {
  const engineRef = useRef<StockfishEngine | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [lines, setLines] = useState<EngineLine[]>([])
  const [analysing, setAnalysing] = useState(false)
  const throttleRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingLines = useRef<EngineLine[]>([])
  const engineBuild: EngineBuild = settings?.engineBuild ?? 'lite'

  useEffect(() => {
    let active = true
    setReady(false)
    setError('')
    setLines([])
    setAnalysing(false)
    const engine = getEngine(engineBuild)
    engineRef.current = engine

    engine.init()
      .then(() => {
        if (!active) return
        setError('')
        setReady(true)
      })
      .catch((reason: unknown) => {
        if (!active) return
        const detail = reason instanceof Error ? reason.message : 'Engine failed to initialize.'
        setError(engineBuild === 'full'
          ? detail + ' Switch to Stockfish Lite in Settings if this browser cannot load the Full engine.'
          : detail)
        setReady(false)
      })

    const unsubscribe = engine.onUpdate((nextLines) => {
      pendingLines.current = nextLines
      if (throttleRef.current) return
      throttleRef.current = setTimeout(() => {
        throttleRef.current = null
        if (active) setLines([...pendingLines.current])
      }, 60)
    })

    return () => {
      active = false
      unsubscribe()
      engine.stop()
      if (throttleRef.current) clearTimeout(throttleRef.current)
      throttleRef.current = null
    }
    // The engine is a shared singleton; initialization runs once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineBuild])

  useEffect(() => {
    if (ready && settings) engineRef.current?.applySettings(settings)
  }, [settings, ready])

  const analyse = useCallback(async (fen: string, depth?: number) => {
    if (!engineRef.current) return []
    setAnalysing(true)
    try {
      const result = await engineRef.current.analysePosition(fen, depth)
      setLines(result)
      return result
    } finally {
      setAnalysing(false)
    }
  }, [])

  const startInfinite = useCallback((fen: string) => {
    // Clear the previous position's candidate lines before a new search starts.
    setLines([])
    engineRef.current?.startInfinite(fen)
    setAnalysing(true)
  }, [])

  const stop = useCallback(() => {
    engineRef.current?.stop()
    setAnalysing(false)
  }, [])

  return { ready, error, lines, analysing, analyse, startInfinite, stop, engine: engineRef }
}
