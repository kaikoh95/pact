// How numbers, times and states are said.
import type { JobState } from "../../../service/src/contract.ts"

/** "30", "1,500" or "12.50" in whole cents, or nothing if it is not an amount. */
export function cents(words: string) {
  const plain = words.replace(/[\s,$€£¥]/g, "")
  if (!/^\d+(\.\d{1,2})?$/.test(plain)) return undefined
  return Math.round(Number(plain) * 100)
}

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0)

export function day(at: number, now = Date.now()) {
  const days = Math.round((midnight(now) - midnight(at)) / 86_400_000)
  if (days === 0) return "Today"
  if (days === 1) return "Yesterday"
  if (days === -1) return "Tomorrow"
  if (days > 1 && days < 7) return new Date(at).toLocaleDateString(undefined, { weekday: "long" })
  if (days >= 7 && days < 14) return "Last week"
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(Math.abs(days) > 300 ? { year: "numeric" } : {}) })
}

export const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })

/** A Mac counts its storage in thousands and its memory in 1024s. */
export function size(bytes: number, step = 1000) {
  const [value, unit] = bytes >= step ** 3 ? [bytes / step ** 3, "GB"] : bytes >= step ** 2 ? [bytes / step ** 2, "MB"] : bytes >= step ? [bytes / step, "KB"] : [bytes, "bytes"]
  return `${value >= 100 || unit === "bytes" ? Math.round(value) : Number(value.toFixed(1))} ${unit}`
}

export function length(seconds: number) {
  if (seconds < 90) return `${Math.round(seconds)} seconds`
  return `${Math.round(seconds / 60)} minutes`
}

export const percent = (share: number) => `${Math.round(share * 100)}%`

/** A large count, as people say it: 99,680 is about 100,000. */
export const about = (count: number) => (count < 1000 ? count : Math.round(count / 1000) * 1000).toLocaleString()

export const STATES: Record<JobState, string> = {
  working: "Working",
  asking: "Needs you",
  yours: "You’re in control",
  waiting: "Waiting",
  done: "Done",
  stopped: "Stopped",
  failed: "Didn’t work",
}

export const ended = (state: JobState) => state === "done" || state === "stopped" || state === "failed"
