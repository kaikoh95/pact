import { older, parts } from "./newer.ts"
import { Sorry } from "./line.ts"

export function releaseFile(address: unknown, repository: string | undefined): boolean {
  const at = plain(address)
  if (!at || repository === undefined || at.hostname !== "github.com") return false
  const [, owner, name, releases, download, tag, file, ...more] = at.pathname.split("/")
  return `${owner}/${name}`.toLowerCase() === repository.toLowerCase() && releases === "releases" && download === "download" &&
    parts(tag) !== undefined && !!file && /^[A-Za-z0-9._-]+\.dmg$/.test(file) && more.length === 0
}

const STORES = ["objects.githubusercontent.com", "release-assets.githubusercontent.com"]

export function releaseHop(address: unknown, repository: string | undefined): boolean {
  const at = plain(address)
  return !!at && (STORES.includes(at.hostname) || releaseFile(address, repository))
}

function plain(address: unknown): URL | undefined {
  if (typeof address !== "string" || address.length > 4000 || /[\s\\]/.test(address) || !address.startsWith("https://")) return
  let at: URL
  try { at = new URL(address) } catch { return }
  if (at.protocol !== "https:" || at.username || at.password || at.port || at.hostname.endsWith(".")) return
  return at.pathname.split("/").some(part => part === ".." || part === "." || /%2f|%5c|%2e/i.test(part)) ? undefined : at
}

export const HOPS = 3

export type Found = {
  sound: boolean
  identifier: string | undefined
  version: string | undefined
  meets: boolean
}

export function swapRefusal(found: Found, running: { identifier: string | undefined; version: string }, announced: string): string | null {
  if (!found.sound) return "Its signature doesn't hold."
  if (running.identifier === undefined || found.identifier !== running.identifier) return "It isn't Pact."
  if (found.version === undefined || found.version !== announced) return "It isn't the version that was announced."
  if (!older(running.version, found.version)) return "It isn't newer than the Pact on this Mac."
  if (!found.meets) return "It is signed by someone else than the Pact on this Mac."
  return null
}

/** In the record, for a yes that the person gave on another Mac of theirs. */
export const FROM_MAC = "another Mac"

export type Outcome = "done" | "back" | "failed" | "refused" | "later"
export const UPDATE_WORDS = {
  approved: (version: string) => `You approved updating Pact to ${version}`,
  done: (version: string) => `Pact updated to ${version}`,
  back: (_: string, had: string) => `The update didn't work. Pact ${had} is back.`,
  failed: () => "The update didn't work. Nothing was changed.",
  refused: () => "The download didn't check out, so nothing was changed.",
  later: () => "You chose Later. Nothing was changed.",
} as const
export const NO_DOWNLOAD = "Pact couldn't download the update, so nothing was changed."

export function outcomeOf(o: { code: number | undefined; version: string; to: string }): Outcome {
  if (o.version === o.to) return "done"
  if (o.code === 3) return "later"
  return o.code === 4 || o.code === 5 ? "back" : "failed"
}

export type UpdateView = {
  to?: string
  at?: "downloading" | "checking" | "going"
  said?: string
  lines: { words: string; at: number }[]
}
type Pending = { to: string; had: string; folder?: string; pid?: number }
type Step = { kind: "update.approved"; version: string; had: string; from?: string } | { kind: "update.ended"; version: string; had: string; outcome: Outcome }

export const updateLines = (entries: { at: number; body: { kind: string } }[]): UpdateView["lines"] => entries.flatMap(({ at, body }) => {
  const step = body as Step
  if (step.kind === "update.approved") return [{ at, words: UPDATE_WORDS.approved(step.version) }]
  if (step.kind === "update.ended") return [{ at, words: UPDATE_WORDS[step.outcome](step.version, step.had) }]
  return []
}).reverse()

export function openUpdate(o: {
  version: string
  able(): boolean
  release(): { version: string; dmg: string } | undefined
  ask(): Promise<void>
  repository: string | undefined
  write(step: Step): void
  entries(): { at: number; body: { kind: string } }[]
  pending: { get(): Pending | undefined; put(pending: Pending | undefined): void }
  download(address: string, may: (address: string, first: boolean) => boolean, stop: AbortSignal): Promise<{ folder: string; file: string }>
  check(got: { folder: string; file: string }, stop: AbortSignal): Promise<{ found: Found; running: { identifier: string | undefined }; app: string }>
  hand(folder: string, app: string): number
  result(): number | undefined
  alive(pid: number): boolean
  clean(folder?: string): void
  changed(): void
}) {
  let at: UpdateView["at"], said: string | undefined, stop: AbortController | undefined
  let finishing: number | undefined

  const view = (): UpdateView => {
    const to = o.able() ? o.release()?.version : undefined
    return { ...(to !== undefined && { to }), ...(at && { at }), ...(said !== undefined && { said }), lines: updateLines(o.entries()) }
  }
  function now(next: typeof at, words?: string) {
    at = next
    said = words
    o.changed()
  }
  function end(pending: Pending, outcome: Outcome, words?: string) {
    o.pending.put(undefined)
    try { o.write({ kind: "update.ended", version: pending.to, had: pending.had, outcome }) } catch { /* the record takes nothing more: the windows are told all the same */ }
    now(undefined, words)
  }

  function look() {
    if (at === "downloading" || at === "checking") return
    const code = o.result()
    if (finishing !== undefined && (code !== undefined || !o.alive(finishing))) {
      finishing = undefined
      o.clean()
    }
    const pending = o.pending.get()
    if (!pending) return
    const over = code !== undefined || pending.pid === undefined || !o.alive(pending.pid)
    if (o.version !== pending.to && !over) return
    const outcome = outcomeOf({ code, version: o.version, to: pending.to })
    if (over) o.clean()
    else finishing = pending.pid
    end(pending, outcome, outcome === "done" || outcome === "later" ? undefined : UPDATE_WORDS[outcome](pending.to, pending.had))
  }

  async function run(pending: Pending, dmg: string, stopped: AbortSignal) {
    let folder: string | undefined, handed = false
    try {
      if (!releaseFile(dmg, o.repository)) return end(pending, "refused", UPDATE_WORDS.refused())
      let got: { folder: string; file: string }
      try {
        got = await o.download(dmg, (address, first) => first ? releaseFile(address, o.repository) : releaseHop(address, o.repository), stopped)
        folder = got.folder
      } catch {
        return stopped.aborted ? end(pending, "later") : end(pending, "failed", NO_DOWNLOAD)
      }
      if (stopped.aborted) return end(pending, "later")
      now("checking")
      let checked: Awaited<ReturnType<typeof o.check>>
      try { checked = await o.check(got, stopped) } catch { return stopped.aborted ? end(pending, "later") : end(pending, "refused", UPDATE_WORDS.refused()) }
      if (stopped.aborted) return end(pending, "later")
      if (swapRefusal(checked.found, { identifier: checked.running.identifier, version: o.version }, pending.to) !== null) return end(pending, "refused", UPDATE_WORDS.refused())
      const pid = o.hand(got.folder, checked.app)
      handed = true
      o.pending.put({ ...pending, folder: got.folder, pid })
      now("going")
    } catch {
      end(pending, "failed", UPDATE_WORDS.failed())
    } finally {
      stop = undefined
      if (!handed) o.clean(folder)
    }
  }

  return {
    view, look,
    async handler(details: { to: string } | { later: true }, from?: string): Promise<void> {
      const asked = Object(details) as { to?: unknown; later?: unknown }
      if (asked.later === true) {
        if (stop) stop.abort()
        else if (said !== undefined) now(at)
        return
      }
      if (typeof asked.to !== "string" || !parts(asked.to)) throw new Sorry("Pact didn't understand that.")
      if (!o.able()) throw new Sorry("This Mac can't update Pact by itself. Download the newer Pact and open it.")
      if (stop || o.pending.get()) return
      if (o.release()?.version !== asked.to) await o.ask().catch(() => {})
      const release = o.release()
      if (stop || o.pending.get()) return
      if (!release || release.version !== asked.to || !older(o.version, release.version)) throw new Sorry("Pact couldn't find that update. Try again later.")
      const pending: Pending = { to: release.version, had: o.version }
      // Their yes, before anything is fetched. Without it in the record nothing goes on.
      o.write({ kind: "update.approved", version: pending.to, had: pending.had, ...(from !== undefined && { from }) })
      o.pending.put(pending)
      stop = new AbortController()
      now("downloading")
      void run(pending, release.dmg, stop.signal)
    },
    close() { stop?.abort() },
  }
}
