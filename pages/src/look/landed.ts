import { useEffect, useRef, useState } from "react"

const SLOW = 400 // ms

/** What was picked before stays until the next one is here, so that a click is seen as one change. Only one that takes long shows its shape first. */
export function useLanded<T>(id: string | undefined, value: T | undefined): { at: { id: string; value: T } | undefined; slow: boolean } {
  const last = useRef<{ id: string; value: T }>(undefined)
  const [late, setLate] = useState<string>()
  if (id !== undefined && value !== undefined) last.current = { id, value }
  const waiting = id !== undefined && value === undefined
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setLate(id), SLOW)
    return () => (clearTimeout(timer), setLate(undefined))
  }, [id, waiting])
  const slow = waiting && late === id
  return { at: slow || id === undefined ? undefined : last.current, slow }
}
