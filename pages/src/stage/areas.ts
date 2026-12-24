// Tells the Mac app where a click belongs to the layer: whenever a piece comes, goes, moves or changes size.
import { useEffect, useLayoutEffect, useRef } from "react"
import { tell } from "../bridge.ts"
import { clickable, type Pieces, type Presence } from "./presence.ts"

const PIECES: [keyof Pieces, string][] = [["circle", ".circle"], ["line", ".circle-line"], ["card", ".asked"], ["list", ".circle-list"], ["bar", ".bar"], ["guests", ".guests"]]

/** "away" are pieces that have turned see-through over the target, and give their clicks up. */
export function useAreas(state: Presence, away: (keyof Pieces)[]) {
  const sent = useRef("")
  const report = useRef(() => {})
  report.current = () => {
    const pieces: Pieces = {}
    for (const [name, selector] of PIECES) {
      const element = document.querySelector(selector)
      if (!element || away.includes(name)) continue
      const { x, y, width, height } = element.getBoundingClientRect()
      pieces[name] = { x, y, w: width, h: height }
    }
    const areas = clickable(state, pieces), next = JSON.stringify(areas)
    if (next !== sent.current) {
      sent.current = next
      tell({ areas })
    }
  }
  const watch = useRef<ResizeObserver>(undefined)
  useLayoutEffect(() => {
    watch.current ??= new ResizeObserver(() => report.current())
    for (const [, selector] of PIECES) {
      const element = document.querySelector(selector)
      if (element) watch.current.observe(element)
    }
    report.current()
  })
  useEffect(() => {
    // The list settles into place with a small movement, which changes no size.
    const settled = () => report.current()
    addEventListener("animationend", settled)
    return () => {
      removeEventListener("animationend", settled)
      watch.current?.disconnect()
    }
  }, [])
}
