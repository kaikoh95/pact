// The Mac asks by itself whether a newer Pact is out: soon after it starts, then once a day, and when its person
// opens Settings if the last time is more than an hour ago. What it asks is one public address, the newest release of
// the repository that package.json names. A failure of any kind is silent: it asks again at the next time.
// It only tells. Nothing is downloaded or installed here: that takes its person's yes (update.ts). There is no switch for it.
import { newerIn, releaseAnswer } from "./newer.ts"

// How often it asks. A rhythm, not a bound on what a person's Pact may do, so these are here and not in limits.json.
const SOON = 10_000 // after the start, so that a Pact started only to see that it starts (mac/build.sh) asks nothing
const DAILY = 24 * 60 * 60 * 1000 // then once a day, for a Pact that stays open
const OPENED = 60 * 60 * 1000 // Settings opened: only if the last time is longer ago than this
const WAIT = 10_000 // for the answer

export type Get = (address: string) => Promise<{ status: number; json(): Promise<unknown> }>

/** All that is sent: a GET of the public address, with these two headers. It carries nothing about the person, their
 *  Mac or their Pact: no id, no version, no cookie, no sign-in. Whoever changes this keeps that true. */
export const get: Get = address => fetch(address, { headers: { accept: "application/vnd.github+json", "user-agent": "Pact" }, credentials: "omit", signal: AbortSignal.timeout(WAIT) })

export function openNewer(o: {
  version: string // this Pact's own
  repository: string | undefined // "owner/name". Without one nothing is asked
  get: Get
  now(): number
  later(ms: number, done: () => void): () => void
  told: { get(): string | undefined; put(version: string): void } // the newer version its person had a notice of, kept
  changed(): void // what newer() answers is another
  notify(version: string): void // once for each newer version
}): { newer(): string | undefined; release(): { version: string; dmg: string } | undefined; ask(): Promise<void>; opened(): void; close(): void } {
  let found: { version: string; dmg: string } | undefined, asked: number | undefined, asking = false, closed = false
  let cancel = o.repository === undefined ? () => {} : o.later(SOON, daily)

  function daily() {
    void ask()
    cancel = o.later(DAILY, daily)
  }

  async function ask() {
    if (asking || closed || o.repository === undefined) return
    asking = true
    asked = o.now()
    try {
      const answer = await o.get(releaseAnswer(o.repository))
      if (answer.status !== 200 || closed) return // also 403 and 429, when too many have asked from this address
      const release = newerIn(await answer.json(), o.version), next = release?.version
      const same = next === found?.version
      found = release // the file's address too, which may be another
      if (same) return
      o.changed()
      if (next !== undefined && o.told.get() !== next) {
        o.told.put(next)
        o.notify(next)
      }
    } catch { /* not online, or no answer anybody can read: at the next time */ } finally { asking = false }
  }

  return {
    newer: () => found?.version,
    release: () => found,
    ask,
    opened() { if (asked === undefined || o.now() - asked > OPENED) void ask() },
    close() { closed = true; cancel() },
  }
}
