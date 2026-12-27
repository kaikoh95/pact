import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react"
import { grabs, pull, slid, stamp } from "./scrub.ts"

const KEYS: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }

/** The browser's own slider can't be held still under a finger, and says no time. */
export function Scrubber({ at, total, onHold, onSlide, onLetGo, onGo }: { at: number; total: number; onHold: () => void; onSlide: (second: number) => void; onLetGo: (second: number) => void; onGo: (second: number) => void }) {
  const line = useRef<HTMLDivElement>(null)
  const held = useRef<{ pointer: number; x: number; at: number }>(null)
  const [away, setAway] = useState<number>()
  const share = total > 0 ? Math.max(0, Math.min(1, at / total)) : 0

  function down(event: PointerEvent) {
    if (event.button !== 0 || held.current) return
    event.preventDefault()
    const box = line.current!.getBoundingClientRect(), x = event.clientX - box.left
    event.currentTarget.setPointerCapture(event.pointerId)
    ;(event.currentTarget as HTMLElement).focus({ preventScroll: true })
    onHold()
    const from = grabs(x, share * box.width) ? at : slid(0, { by: x, away: 0, width: box.width, total })
    held.current = { pointer: event.pointerId, x: event.clientX, at: from }
    setAway(0)
    onSlide(from)
  }
  function move(event: PointerEvent) {
    const hold = held.current
    if (hold?.pointer !== event.pointerId) return
    const box = line.current!.getBoundingClientRect(), off = event.clientY - (box.top + box.height / 2)
    hold.at = slid(hold.at, { by: event.clientX - hold.x, away: off, width: box.width, total })
    hold.x = event.clientX
    setAway(off)
    onSlide(hold.at)
  }
  function up(event: PointerEvent) {
    const hold = held.current
    if (hold?.pointer !== event.pointerId) return
    held.current = null
    setAway(undefined)
    onLetGo(hold.at)
  }
  function key(event: KeyboardEvent) {
    const to = event.key === "Home" ? 0 : event.key === "End" ? total : KEYS[event.key] === undefined ? undefined : at + KEYS[event.key]!
    if (to === undefined || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    onGo(Math.max(0, Math.min(total, to)))
  }

  return (
    <div
      className="scrubber"
      role="slider"
      tabIndex={0}
      aria-label="Position"
      aria-valuemin={0}
      aria-valuemax={Math.round(total)}
      aria-valuenow={Math.round(at)}
      aria-valuetext={`${stamp(at, total)} of ${stamp(total)}`}
      data-held={away !== undefined || undefined}
      style={{ "--at": share } as CSSProperties}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={key}
    >
      <div ref={line} className="scrubber-line">
        <span className="scrubber-handle" />
        {away !== undefined && (
          <output className="scrubber-time">
            {stamp(at, total)}
            {pull(away) < 1 && <small>Fine</small>}
          </output>
        )}
      </div>
    </div>
  )
}
