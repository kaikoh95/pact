const NEAR = 28, SLOW = 60, SLOWER = 130 // px

/** A finger this close to the handle takes hold of it where it is; further away, the handle comes to the finger. */
export const grabs = (x: number, handle: number) => Math.abs(x - handle) <= NEAR

/** How much of the finger's way the handle goes: less the further the finger is above or below the line. */
export const pull = (away: number) => (Math.abs(away) > SLOWER ? 0.1 : Math.abs(away) > SLOW ? 0.3 : 1)

export const slid = (at: number, o: { by: number; away: number; width: number; total: number }) =>
  Math.max(0, Math.min(o.total, at + (o.by / Math.max(1, o.width)) * o.total * pull(o.away)))

/** 1:05, or 1:02:05 for one of an hour or more. */
export function stamp(seconds: number, total = seconds) {
  const whole = Math.floor(seconds + 0.001), two = (n: number) => String(n).padStart(2, "0")
  const minutes = Math.floor(whole / 60)
  return total >= 3600 ? `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(whole % 60)}` : `${minutes}:${two(whole % 60)}`
}
