import { typedCents } from "../../../engine/src/money.ts"
import { when } from "../../../engine/src/promise.ts"
import type { JobLine, JobState } from "../../../service/src/contract.ts"

export function understood(words: string, currency: string) {
  const cents = typedCents(words, currency)
  return cents === undefined ? undefined : (cents / 100).toFixed(2)
}

export const money = (cents: number, currency: string) => (cents / 100).toLocaleString(undefined, { style: "currency", currency })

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

export const cut = (name: string) => (Array.from(name).length > 24 ? `${Array.from(name).slice(0, 24).join("").trimEnd()}…` : name)

/** What a saved recording is called: the job's title without what a file name can't hold, and which part it is when there are several. */
export function filmName(title: string, part: number, parts: number) {
  const name = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Pact recording"
  return `${name}${parts > 1 ? ` ${part + 1}` : ""}.mp4`
}

/** What a job is doing, as a list says it. */
export const lineOf = (job: Pick<JobLine, "line"> & { promise?: JobLine["promise"]; on?: JobLine["on"] }): string => promiseLine(job, Date.now()) ?? job.line

/** The Mac writes this line by its own clock. Here it is the clock of whoever reads it. */
export function promiseLine({ promise, on }: { promise?: JobLine["promise"]; on?: JobLine["on"] }, now: number): string | undefined {
  if (!promise?.asleep || on) return
  if (promise.paused) return "Paused"
  return promise.next === undefined ? undefined : `Next ${promise.does ? "time" : "look"} ${when(promise.next, now).replace(/^today /, "")}`
}
