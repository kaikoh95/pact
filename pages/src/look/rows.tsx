// A long list, a few at a time: the first ones, then more at each press. Once many are shown, only the rows near the
// window are drawn, and the room of the others is kept empty. The page itself is what scrolls.
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode } from "react"
import { Button } from "./button.tsx"

export const FIRST = 5 // shown at first
export const MORE = 20 // brought by each "Show more"
const LONG = 40 // from here on, only what is near the window is drawn

/** How many to show. It starts over when `from` changes, such as a search. */
export function useShown(from = "") {
  const [shown, setShown] = useState({ from, many: FIRST })
  const many = shown.from === from ? shown.many : FIRST
  return [many, () => setShown({ from, many: many + MORE })] as const
}

type Drawn = { from: number; to: number; columns: number; gap: number; measured: number } // from and to: lines of the list

/** items: what is shown. total: how many there are. tall: about how high a row is, until it has been measured.
 *  scroll: more are brought when the end of the list comes near the window. "Show more" stays, for the keyboard. */
export function Rows<T extends { id: string }>({ items, total, more, label, className, tall, scroll, children }: { items: T[]; total: number; more: () => void; label: string; className: string; tall: number; scroll?: boolean; children: (item: T) => ReactNode }) {
  const list = useRef<HTMLUListElement>(null)
  const heights = useRef<number[]>([]) // of each line, once it has been drawn
  const [drawn, setDrawn] = useState<Drawn>({ from: 0, to: LONG, columns: 1, gap: 0, measured: 0 })
  const [held, setHeld] = useState<number>() // the row the keyboard is in stays, wherever the window is
  const long = items.length > LONG

  const lines = Math.ceil(items.length / drawn.columns)
  const usual = () => {
    const known = heights.current.filter((height) => height > 0)
    return known.length ? known.reduce((sum, height) => sum + height, 0) / known.length : tall
  }
  const high = (line: number, guess: number) => heights.current[line] || guess

  function place() {
    const ul = list.current
    if (!ul) return
    const style = getComputedStyle(ul)
    const columns = style.gridTemplateColumns === "none" ? 1 : style.gridTemplateColumns.split(" ").length
    const gap = parseFloat(style.rowGap) || 0
    let measured = drawn.measured
    if (columns !== drawn.columns) heights.current = []
    for (const row of ul.querySelectorAll<HTMLElement>(":scope > li[data-row]")) {
      const line = Math.floor(Number(row.dataset.row) / columns)
      if (Math.abs((heights.current[line] ?? 0) - row.offsetHeight) > 0.5) {
        heights.current[line] = row.offsetHeight
        measured++
      }
    }
    // A window's height above and below is drawn too, so that Tab and a quick scroll find rows there.
    const guess = usual(), all = Math.ceil(items.length / columns)
    const top = -ul.getBoundingClientRect().top - innerHeight, bottom = top + 3 * innerHeight
    let from = 0, to = all, at = 0
    for (let line = 0; line < all; line++) {
      const end = at + high(line, guess)
      if (end < top) from = line + 1
      if (at > bottom) { to = line; break }
      at = end + gap
    }
    from = Math.min(from, Math.max(0, all - 1))
    if (from !== drawn.from || to !== drawn.to || columns !== drawn.columns || gap !== drawn.gap || measured !== drawn.measured) setDrawn({ from, to, columns, gap, measured })
  }
  const placing = useRef(place)
  placing.current = place

  useLayoutEffect(() => {
    if (long) place()
  })
  useEffect(() => {
    if (!long) return
    let frame = 0
    const moved = () => (frame ||= requestAnimationFrame(() => ((frame = 0), placing.current())))
    addEventListener("scroll", moved, { passive: true })
    addEventListener("resize", moved)
    return () => {
      cancelAnimationFrame(frame)
      removeEventListener("scroll", moved)
      removeEventListener("resize", moved)
    }
  }, [long])

  // Looked at again each time more have arrived: while the end is still near the window, the next ones are brought.
  const end = useRef<HTMLSpanElement>(null)
  const bring = useRef(more)
  bring.current = more
  const rest = total - items.length
  useEffect(() => {
    if (!scroll || rest <= 0 || !end.current) return
    const watch = new IntersectionObserver((entries) => entries.at(-1)!.isIntersecting && bring.current(), { rootMargin: "0px 0px 400px 0px" })
    watch.observe(end.current)
    return () => watch.disconnect()
  }, [scroll, rest])

  const focused = (event: FocusEvent) => {
    const row = (event.target as Element).closest<HTMLElement>("li[data-row]")
    setHeld(row ? Math.floor(Number(row.dataset.row) / drawn.columns) : undefined)
  }
  const left = (event: FocusEvent) => void (list.current!.contains(event.relatedTarget) || setHeld(undefined))

  const row = (item: T, i: number) => (
    <li key={item.id} data-row={i} aria-setsize={total} aria-posinset={i + 1}>
      {children(item)}
    </li>
  )
  const rows: ReactNode[] = []
  if (!long) items.forEach((item, i) => rows.push(row(item, i)))
  else {
    const guess = usual()
    const show = [...new Set([...Array.from({ length: Math.max(0, Math.min(drawn.to, lines) - drawn.from) }, (_, i) => drawn.from + i), ...(held !== undefined && held < lines ? [held] : [])])].sort((a, b) => a - b)
    /** The room of the lines from `a` up to `b`, which aren't drawn. */
    const room = (a: number, b: number) => {
      if (b <= a) return
      let height = (b - a - 1) * drawn.gap
      for (let line = a; line < b; line++) height += high(line, guess)
      rows.push(<li key={`room ${a}`} role="presentation" aria-hidden="true" style={{ height, gridColumn: "1 / -1", flex: "none" }} />)
    }
    let next = 0
    for (const line of show) {
      room(next, line)
      for (let i = line * drawn.columns; i < Math.min(items.length, (line + 1) * drawn.columns); i++) rows.push(row(items[i]!, i))
      next = line + 1
    }
    room(next, lines)
  }

  return (
    <>
      <ul ref={list} className={className} aria-label={label} onFocus={focused} onBlur={left}>
        {rows}
      </ul>
      {scroll && items.length < total && <span ref={end} aria-hidden="true" />}
      {items.length < total && (
        <Button className="show-more" onClick={more}>
          Show more
        </Button>
      )}
      <p className="hidden" role="status">
        {items.length < total ? `Showing ${items.length} of ${total}` : `Showing all ${total}`}
      </p>
    </>
  )
}
