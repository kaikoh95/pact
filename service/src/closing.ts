import { readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import type { Closing, Commands } from "./contract.ts"
import { Sorry } from "./line.ts"

// mac/install.sh writes this with its own pid while it waits for Pact to close. It counts only while that installer runs.
export const UPDATE_WAITS = "update-waiting"
// Left for that installer when the person answers "Later".
export const UPDATE_LATER = "update-later"
// Holds the service's pid and where it listens, for the installer to read. Nothing secret is in it.
export const RUNNING = "running"
const LOOK = 2000

const runs = (pid: number) => {
  try { return process.kill(pid, 0) } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM" }
}

export function updateWaits(home: string, alive: (pid: number) => boolean = runs): number | undefined {
  try {
    const note = join(home, UPDATE_WAITS), pid = Number(readFileSync(note, "utf8").trim())
    return Number.isSafeInteger(pid) && pid > 1 && alive(pid) ? statSync(note).mtimeMs : undefined
  } catch { return }
}

export function closingNow(o: { running: number; asked: boolean; update: number | undefined; later: number | undefined; go: boolean; at: number }): Closing {
  if (o.go) return { why: o.update === undefined ? "quit" : "update", at: o.at, go: true }
  const waits = o.update !== undefined && o.update !== o.later
  if (!o.running) return waits ? { why: "update", at: o.at, go: true } : null
  if (o.asked) return { why: o.update === undefined ? "quit" : "update", at: o.at, sheet: true }
  return waits ? { why: "update", at: o.at } : null
}

export function openClosing(o: {
  running(): string[]
  stop(job: string): Promise<void>
  update(): number | undefined
  putOff?(): void
  now(): number
  changed(): void
  every?(ms: number, look: () => void): () => void
}) {
  let asked = false, go = false, later: number | undefined, at = 0, was = "null"
  const now = (): Closing => closingNow({ running: o.running().length, asked, update: o.update(), later, go, at })
  function look() {
    let next = now()
    if (next && was === "null") { at = o.now(); next = now() }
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
      if (waits?.why === "update" && !waits.go) {
        later = o.update()
        o.putOff?.()
      }
      asked = false
      go = false
      return look()
    }
    if (!waits || waits.go) throw new Sorry("Nothing is asked now.")
    for (const job of o.running()) await o.stop(job).catch(() => {})
    go = true
    look()
  }

  return { view: now, look, handler, close: () => stopLooking?.() }
}
