// The owner updates their Mac from the portal or the app, with their yes. A fixed step of Pact's own: no AI has any
// part in it. Their yes is signed into their own record, the newer Pact is downloaded from the release that GitHub
// named, looked at before anything changes, and then handed to the same installer a release install uses
// (mac/install.sh), which waits for Pact to close by itself, swaps keeping the old one, opens it again, and puts the
// old one back if the new one doesn't start well. Only their own windows may ask: reach.ts has the command for
// "mine" and the Mac's window, and for nobody else.
// Everything here is worked out from what is given. update-mac.ts does what touches the Mac.
import { older, parts } from "./newer.ts"
import { Sorry } from "./line.ts"

/** Where a release's file may be fetched from first: the named repository's own release, over https, and nothing else. */
export function releaseFile(address: unknown, repository: string | undefined): boolean {
  const at = plain(address)
  if (!at || repository === undefined || at.hostname !== "github.com") return false
  const [, owner, name, releases, download, tag, file, ...more] = at.pathname.split("/")
  return `${owner}/${name}`.toLowerCase() === repository.toLowerCase() && releases === "releases" && download === "download" &&
    parts(tag) !== undefined && !!file && /^[A-Za-z0-9._-]+\.dmg$/.test(file) && more.length === 0
}

/** Where GitHub keeps the files of releases. It sends a download on to one of these, with a signed address. */
const STORES = ["objects.githubusercontent.com", "release-assets.githubusercontent.com"]

/** Whether a download that was sent on may go there: every address it is sent to is looked at again. */
export function releaseHop(address: unknown, repository: string | undefined): boolean {
  const at = plain(address)
  return !!at && (STORES.includes(at.hostname) || releaseFile(address, repository))
}

/** An https address with nothing unusual about it: no name or password, no port of its own, and a host written out. */
function plain(address: unknown): URL | undefined {
  if (typeof address !== "string" || address.length > 4000 || /[\s\\]/.test(address) || !address.startsWith("https://")) return
  let at: URL
  try { at = new URL(address) } catch { return }
  if (at.protocol !== "https:" || at.username || at.password || at.port || at.hostname.endsWith(".")) return
  return at.pathname.split("/").some(part => part === ".." || part === "." || /%2f|%5c|%2e/i.test(part)) ? undefined : at
}

/** How often a download may be sent on. GitHub does it once. */
export const HOPS = 3

/** What was found out about a downloaded Pact, before anything is changed. */
export type Found = {
  sound: boolean // codesign --verify --deep --strict
  identifier: string | undefined // its bundle identifier
  version: string | undefined // the version inside it
  meets: boolean // it meets the designated requirement of the Pact that runs now: the same signer (mac/meets.sh)
}

/** Why a downloaded Pact is not put in, or null. running: the app that runs now. announced: the version GitHub named. */
export function swapRefusal(found: Found, running: { identifier: string | undefined; version: string }, announced: string): string | null {
  if (!found.sound) return "Its signature doesn't hold."
  if (running.identifier === undefined || found.identifier !== running.identifier) return "It isn't Pact."
  if (found.version === undefined || found.version !== announced) return "It isn't the version that was announced."
  if (!older(running.version, found.version)) return "It isn't newer than the Pact on this Mac."
  if (!found.meets) return "It is signed by someone else than the Pact on this Mac."
  return null
}

export type Outcome = "done" | "back" | "failed" | "refused" | "later"
/** The words of the record's lines, and of the one line in Settings. */
export const UPDATE_WORDS = {
  approved: (version: string) => `You approved updating Pact to ${version}`,
  done: (version: string) => `Pact updated to ${version}`,
  back: (_: string, had: string) => `The update didn't work. Pact ${had} is back.`,
  failed: () => "The update didn't work. Nothing was changed.",
  refused: () => "The download didn't check out, so nothing was changed.",
  later: () => "You chose Later. Nothing was changed.",
} as const
export const NO_DOWNLOAD = "Pact couldn't download the update, so nothing was changed."

/** How an installer's run ended, by what it ended with (mac/install.sh) and by which Pact runs now. */
export function outcomeOf(o: { code: number | undefined; version: string; to: string }): Outcome {
  if (o.version === o.to) return "done" // whatever else was said: the new Pact is the one that runs
  if (o.code === 3) return "later"
  return o.code === 4 || o.code === 5 ? "back" : "failed"
}

export type UpdateView = {
  to?: string // the newer Pact that the Mac found
  at?: "downloading" | "checking" | "going" // what it is at, once its person said yes
  said?: string // why the last try changed nothing
  lines: { words: string; at: number }[] // what the record says of updates, the newest first
}
type Pending = { to: string; had: string; folder?: string; pid?: number }
type Step = { kind: "update.approved"; version: string; had: string; from?: string } | { kind: "update.ended"; version: string; had: string; outcome: Outcome }

/** The lines the record has, in words. */
export const updateLines = (entries: { at: number; body: { kind: string } }[]): UpdateView["lines"] => entries.flatMap(({ at, body }) => {
  const step = body as Step
  if (step.kind === "update.approved") return [{ at, words: UPDATE_WORDS.approved(step.version) }]
  if (step.kind === "update.ended") return [{ at, words: UPDATE_WORDS[step.outcome](step.version, step.had) }]
  return []
}).reverse()

export function openUpdate(o: {
  version: string // of the Pact that runs
  able(): boolean // this Pact is an app in the Applications folder, with the installer inside it
  release(): { version: string; dmg: string } | undefined // the newest release the Mac found
  ask(): Promise<void> // asks GitHub again
  repository: string | undefined
  write(step: Step): void // signed into the person's own record. It throws when the record takes nothing
  entries(): { at: number; body: { kind: string } }[] // of their own record
  pending: { get(): Pending | undefined; put(pending: Pending | undefined): void } // kept, so that the Pact that opens afterwards knows
  /** Downloads into a folder of its own and says where. Every address it is sent to is asked about first. */
  download(address: string, may: (address: string, first: boolean) => boolean, stop: AbortSignal): Promise<{ folder: string; file: string }>
  /** Mounts it read-only, says what it found, and leaves a copy of the app in the folder for the installer. */
  check(got: { folder: string; file: string }, stop: AbortSignal): Promise<{ found: Found; running: { identifier: string | undefined }; app: string }>
  hand(folder: string, app: string): number // starts the installer apart from Pact, and says its number among the Mac's programs
  result(): number | undefined // what an installer that finished ended with
  alive(pid: number): boolean
  clean(folder?: string): void // the download, the mounted image and the copy: all of it. Without a folder, whatever is left
  changed(): void
}) {
  let at: UpdateView["at"], said: string | undefined, stop: AbortController | undefined
  let finishing: number | undefined // an installer that put the new Pact in and is still tidying up after itself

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

  /** After a start, and every few seconds: how an installer that was started has ended. */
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
    if (o.version !== pending.to && !over) return // it waits for Pact to close, or for its person's answer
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
      // From here the installer has it: it waits for Pact to close, and "Later" is its question's own.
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
    /** to: their yes to that version, from a window of their own. later: they called it off while it downloads. */
    async handler(details: { to: string } | { later: true }, from?: string): Promise<void> {
      const asked = Object(details) as { to?: unknown; later?: unknown }
      if (asked.later === true) {
        // Once the installer has it, "Later" is the answer to its own question (closing.ts). Before that it stops here.
        if (stop) stop.abort()
        else if (said !== undefined) now(at)
        return
      }
      if (typeof asked.to !== "string" || !parts(asked.to)) throw new Sorry("Pact didn't understand that.")
      if (!o.able()) throw new Sorry("This Mac can't update Pact by itself. Download the newer Pact and open it.")
      if (stop || o.pending.get()) return // one at a time: it is under way already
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
