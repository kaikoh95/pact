import { useEffect, useLayoutEffect, useState } from "react"
import { HOME_MS } from "../light/layer.ts"

/** The size an element would like to be. It follows the element as it changes, without asking in a loop. */
export function useSize<E extends HTMLElement>(start: { w: number; h: number }) {
  const [size, setSize] = useState(start)
  const [element, ref] = useState<E | null>(null)
  useLayoutEffect(() => {
    if (!element) return
    const read = () => setSize((had) => {
      const w = element.offsetWidth, h = element.scrollHeight
      return had.w === w && had.h === h ? had : { w, h }
    })
    const watch = new ResizeObserver(read)
    read()
    watch.observe(element)
    return () => watch.disconnect()
  }, [element])
  return [ref, size] as const
}

export function useWindow() {
  const [win, setWin] = useState({ w: innerWidth, h: innerHeight })
  useEffect(() => {
    const read = () => setWin({ w: innerWidth, h: innerHeight })
    addEventListener("resize", read)
    return () => removeEventListener("resize", read)
  }, [])
  return win
}

/** True while the avatar is on its way back, so that its circle stays empty until it arrives. */
export function useReturning(out: boolean) {
  const [returning, setReturning] = useState(false)
  const [was, setWas] = useState(out)
  if (was !== out) {
    setWas(out)
    setReturning(!out && !document.documentElement.hasAttribute("data-still") && !matchMedia("(prefers-reduced-motion: reduce)").matches)
  }
  useEffect(() => {
    if (!returning) return
    const done = setTimeout(() => setReturning(false), HOME_MS)
    return () => clearTimeout(done)
  }, [returning])
  return returning
}
