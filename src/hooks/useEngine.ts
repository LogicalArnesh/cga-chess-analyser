import { useEffect, useRef, useState, useCallback } from 'react'
import { getEngine, type StockfishEngine } from '../lib/engine'
import type { EngineLine, EngineSettings } from '../types/chess'

export function useEngine(settings?: Partial<EngineSettings>) {
  const engineRef = useRef<StockfishEngine | null>(null)
  const [ready, setReady] = useState(false)
  const [lines, setLines] = useState<EngineLine[]>([])
  const [analysing, setAnalysing] = useState(false)
  const throttleRef = useRef<number | null>(null)
  const pendingLines = useRef<EngineLine[]>([])

  useEffect(() => {
    const engine = getEngine()
    engineRef.current = engine
    engine
      .init()
      .then(() => {
        if (settings) engine.applySettings(settings)
        setReady(true)
      })
      .catch((err) => console.error('[CGA] Engine init failed', err))

    const unsub = engine.onUpdate((l) => {
      pendingLines.current = l
      if (throttleRef.current != null) return
      throttleRef.current = window.setTimeout(() => {
        throttleRef.current = null
        setLines([...pendingLines.current])
      }, 120)
    })
    return () => {
      unsub()
      engine.stop()
      if (throttleRef.current) window.clearTimeout(throttleRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
    engineRef.current?.startInfinite(fen)
    setAnalysing(true)
  }, [])

  const stop = useCallback(() => {
    engineRef.current?.stop()
    setAnalysing(false)
  }, [])

  return { ready, lines, analysing, analyse, startInfinite, stop, engine: engineRef }
}
