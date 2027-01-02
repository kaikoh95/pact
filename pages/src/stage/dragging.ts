import { useEffect, useRef, useState } from "react"

const FAR = 5

export type Spot = [x: number, y: number]

/** The circle goes where they drag it, and stays there. A press that didn't move is still a press. */
export function useDragging(win: { w: number; h: number }, middle: { cx: number; cy: number }, drop: (at: Spot) => Promise<unknown>) {
  const [at, setAt] = useState<Spot>()
  const from = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null)
  const last = useRef({ win, middle, drop })
  last.current = { win, middle, drop }
  useEffect(() => {
    const share = (value: number, of: number) => Math.round(Math.min(1, Math.max(0, value / of)) * 1e4) / 1e4
    const spot = (event: PointerEvent): Spot => {
      const { win } = last.current, { x, y, cx, cy } = from.current!
      return [share(cx + event.clientX - x, win.w), share(cy + event.clientY - y, win.h)]
    }
    const down = (event: PointerEvent) => {
      from.current = null
      if (event.button === 0 && (event.target as Element).closest?.(".circle")) from.current = { x: event.clientX, y: event.clientY, ...last.current.middle, moved: false }
    }
    const move = (event: PointerEvent) => {
      const began = from.current
      if (!began) return
      if (!event.buttons) return void (from.current = null)
      began.moved ||= Math.hypot(event.clientX - began.x, event.clientY - began.y) > FAR
      if (began.moved) setAt(spot(event))
    }
    const up = (event: PointerEvent) => {
      if (!from.current?.moved) return
      const to = spot(event)
      setAt(to)
      void last.current.drop(to).catch(() => {}).finally(() => setAt(undefined))
    }
    const click = (event: MouseEvent) => {
      if (!from.current?.moved) return
      from.current = null
      event.stopPropagation()
      event.preventDefault()
    }
    // The picture in it would be dragged by the browser itself.
    const picture = (event: Event) => { if (from.current) event.preventDefault() }
    const all = [["dragstart", picture], ["pointerdown", down], ["pointermove", move], ["pointerup", up], ["click", click]] as [string, EventListener][]
    for (const [name, heard] of all) addEventListener(name, heard, true)
    return () => { for (const [name, heard] of all) removeEventListener(name, heard, true) }
  }, [])
  return at
}
