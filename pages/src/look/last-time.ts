const KEPT = "pact.now"
export type LastTime = { promises: number; machines: number }

/** How many cards Now had the last time, so that as many places are held for them while they load. */
export function lastTime(): LastTime {
  try {
    const { promises, machines } = Object(JSON.parse(localStorage.getItem(KEPT) ?? "null")) as Partial<LastTime>
    const few = (n: unknown, least: number) => (Number.isSafeInteger(n) ? Math.min(3, Math.max(least, n as number)) : least)
    return { promises: few(promises, 0), machines: few(machines, 1) }
  } catch {
    return { promises: 0, machines: 1 }
  }
}

export function keepLastTime(now: Partial<LastTime>) {
  try {
    localStorage.setItem(KEPT, JSON.stringify({ ...lastTime(), ...now }))
  } catch {}
}
