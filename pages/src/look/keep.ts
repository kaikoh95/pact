// The keyboard keeps its place: when what has it goes away, it moves to what comes next, never to nothing.
import { useLayoutEffect, useRef } from "react"

/** What can come next, after what was asked for first: another question, the page's heading, or the circle. */
const NEXT = [".ask", "h1", ".circle-line"]

export function useKeepPlace<T extends HTMLElement>(first?: string) {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const here = ref.current!
    return () => {
      if (!here.contains(document.activeElement)) return
      // once what takes its place is there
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
