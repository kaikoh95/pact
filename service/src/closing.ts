// The question before Pact closes under a job that runs: "A job is running. Stop it and update?" It is asked in every
// window of the person's own, at the Mac and away, so a quit never waits on a sheet that nobody can see. Only they
// answer it: reach.ts lets their own paired browser answer and never ask, and nobody else's browser has the command.
import { statSync } from "node:fs"
import { join } from "node:path"
import type { Closing, Commands } from "./contract.ts"
import { Sorry } from "./line.ts"

/** mac/install.sh leaves this in Pact's folder when it finds Pact open: an update waits. A start of Pact takes it away. */
export const UPDATE_WAITS = "update-waiting"
const FRESH = 30 * 60_000 // an installer that left it longer ago than this has given up
const LOOK = 2000

/** When the note that an update waits was written, if it still counts. */
export function updateWaits(home: string, now: number): number | undefined {
  try {
    const at = statSync(join(home, UPDATE_WAITS)).mtimeMs
    return now - at < FRESH ? at : undefined
  } catch { return }
}

/**
 * What is asked now. asked: the app was told to quit. update: when the note that an update waits was written.
 * later: the note they answered "Later" to. Nothing is asked without a job that runs.
 */
export function closingNow(o: { running: number; asked: boolean; update: number | undefined; later: number | undefined; go: boolean; at: number }): Closing {
  if (o.go) return { why: o.update === undefined ? "quit" : "update", at: o.at, go: true }
  if (!o.running) return null
  if (o.asked) return { why: o.update === undefined ? "quit" : "update", at: o.at, sheet: true }
  return o.update !== undefined && o.update !== o.later ? { why: "update", at: o.at } : null
}

export function openClosing(o: {
  running(): string[] // the jobs that run now
  stop(job: string): Promise<void> // as the person's own Stop
  update(): number | undefined
  now(): number
  changed(): void
  every?(ms: number, look: () => void): () => void // looks for the note. Without it, only when something is asked
}) {
  let asked = false, go = false, later: number | undefined, at = 0, was = "null"
  const now = (): Closing => closingNow({ running: o.running().length, asked, update: o.update(), later, go, at })
  /** After anything changed: the windows are told, and a question that is new is asked from now. */
  function look() {
    let next = now()
    if (next && !next.go && was === "null") { at = o.now(); next = now() }
    // The quit that was asked goes on once no job runs: the job was all that held it.
    if (asked && !go && !o.running().length) { go = true; next = now() }
    const text = JSON.stringify(next)
    if (text === was) return
    was = text
    o.changed()
  }
  const stopLooking = o.every?.(LOOK, look)

  const handler = async (details: Commands["closing"][0]): Promise<Commands["closing"][1]> => {
    const said = Object(details) as { ask?: unknown; yes?: unknown }
    if (said.ask !== undefined) {
      if (said.ask !== "quit") throw new Sorry("Pact didn't understand that.")
      asked = true
      go = false
      look()
      return { why: o.update() === undefined ? "quit" : "update" }
    }
    if (typeof said.yes !== "boolean") throw new Sorry("Pact didn't understand that.")
    const waits = now()
    if (!said.yes) {
      // "Later": the quit is called off, and this update isn't asked about again until its installer runs once more.
      if (waits?.why === "update") later = o.update()
      asked = false
      go = false
      return look()
    }
    if (!waits || waits.go) throw new Sorry("Nothing is asked now.")
    for (const job of o.running()) await o.stop(job).catch(() => {}) // one that couldn't be written down is stopped all the same
    go = true
    look()
  }

  return { view: now, look, handler, close: () => stopLooking?.() }
}
