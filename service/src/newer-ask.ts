import { newerIn, releaseAnswer } from "./newer.ts"

// How often it asks. A rhythm, not a bound on what a person's Pact may do, so these are here and not in limits.json.
const SOON = 10_000 // after the start, so that a Pact started only to see that it starts (mac/build.sh) asks nothing
const DAILY = 24 * 60 * 60 * 1000
const OPENED = 60 * 60 * 1000
const WAIT = 10_000

export type Get = (address: string) => Promise<{ status: number; json(): Promise<unknown> }>

/** Privacy: the request carries nothing about the person, their Mac or their Pact: no id, no version, no cookie, no sign-in. */
export const get: Get = address => fetch(address, { headers: { accept: "application/vnd.github+json", "user-agent": "Pact" }, credentials: "omit", signal: AbortSignal.timeout(WAIT) })

export function openNewer(o: {
  version: string
  repository: string | undefined
  get: Get
  now(): number
  later(ms: number, done: () => void): () => void
  told: { get(): string | undefined; put(version: string): void }
  changed(): void
  notify(version: string): void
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
      if (answer.status !== 200 || closed) return
      const release = newerIn(await answer.json(), o.version), next = release?.version
      const same = next === found?.version
      found = release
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
