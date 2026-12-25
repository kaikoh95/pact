import { useLayoutEffect, useRef } from "react"

const NEXT = [".ask", "h1", ".circle-line"]

export function useKeepPlace<T extends HTMLElement>(first?: string) {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const here = ref.current!
    return () => {
      if (!here.contains(document.activeElement)) return
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return
        for (const selector of first ? [first, ...NEXT] : NEXT) {
          const next = document.querySelector<HTMLElement>(selector)
          if (next) return next.focus({ preventScroll: true })
        }
      })
    }
  }, [first])
  return ref
}
