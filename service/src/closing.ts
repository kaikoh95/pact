// The question before Pact closes under a job that runs: "A job is running. Stop it and update?" It is asked in every
// window of the person's own, at the Mac and away, so a quit never waits on a sheet that nobody can see. Only they
// answer it: reach.ts lets their own paired browser answer and never ask, and nobody else's browser has the command.
import { readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import type { Closing, Commands } from "./contract.ts"
import { Sorry } from "./line.ts"

/** mac/install.sh leaves this in Pact's folder while it waits for Pact to close: an update waits. It holds the
 *  installer's own number among the Mac's programs, and counts for as long as that installer runs: Pact never closes
 *  for one that has gone, because nobody would open it again. */
export const UPDATE_WAITS = "update-waiting"
/** Left for that installer when the person answers "Later": it then changes nothing and says so. */
export const UPDATE_LATER = "update-later"
/** Written once the service is up, with its number among the Mac's programs and where it listens, and taken away when
 *  it closes. The installer reads it to see that the Pact it opened again is well. Nothing secret is in it. */
export const RUNNING = "running"
const LOOK = 2000

const runs = (pid: number) => {
  try { return process.kill(pid, 0) } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM" }
}

/** When the note that an update waits was written, if its installer still runs. */
export function updateWaits(home: string, alive: (pid: number) => boolean = runs): number | undefined {
  try {
    const note = join(home, UPDATE_WAITS), pid = Number(readFileSync(note, "utf8").trim())
    return Number.isSafeInteger(pid) && pid > 1 && alive(pid) ? statSync(note).mtimeMs : undefined
  } catch { return }
}

/**
 * What is asked now. asked: the app was told to quit. update: when the note that an update waits was written.
 * later: the note they answered "Later" to. Nothing is asked without a job that runs: with none, the note alone lets
 * Pact close for the update, and every window of the person's says "Updating Pact…".
 */
export function closingNow(o: { running: number; asked: boolean; update: number | undefined; later: number | undefined; go: boolean; at: number }): Closing {
  if (o.go) return { why: o.update === undefined ? "quit" : "update", at: o.at, go: true }
  const waits = o.update !== undefined && o.update !== o.later
  if (!o.running) return waits ? { why: "update", at: o.at, go: true } : null
  if (o.asked) return { why: o.update === undefined ? "quit" : "update", at: o.at, sheet: true }
  return waits ? { why: "update", at: o.at } : null
}

export function openClosing(o: {
  running(): string[] // the jobs that run now
  stop(job: string): Promise<void> // as the person's own Stop
  update(): number | undefined
  putOff?(): void // they answered "Later" to an update: its installer is told, and changes nothing
  now(): number
  changed(): void
  every?(ms: number, look: () => void): () => void // looks for the note. Without it, only when something is asked
}) {
  let asked = false, go = false, later: number | undefined, at = 0, was = "null"
  const now = (): Closing => closingNow({ running: o.running().length, asked, update: o.update(), later, go, at })
  /** After anything changed: the windows are told, and a question that is new is asked from now. */
  function look() {
    let next = now()
    if (next && was === "null") { at = o.now(); next = now() }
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
      if (waits?.why === "update" && !waits.go) {
        later = o.update()
        o.putOff?.()
      }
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
