// The window answers each picture with its number (u32). An empty message asks whether the Mac is there, and gets one back.
import { openDirect } from "./direct.ts"
import { SCREEN } from "./hand.ts"
import type { Hands } from "./hands.ts"
import type { Jobs } from "./jobs.ts"
import { Sorry, type Wire } from "./line.ts"
import { openLive, type Live, type Way } from "./live.ts"
import { YOUR_MAC, ownScreen, type Reach } from "./reach.ts"
import { soundWay, unbundle } from "./sound.ts"

const SPREAD = 600_000 // bits a second

export type Viewer = {
  live(details: { job: string; on: boolean }): Promise<void>
  drawn(picture: unknown): number | undefined
  heard(data: Buffer): void
  signal(text: string): void
  drained(): void
  close(): void
  call(on: boolean): void
  speak(packet: Uint8Array): void
  listen(take: (packet: Uint8Array) => void): void
  sounded(message: Uint8Array): void
}

/** you: the person, at the Mac's window or a browser of their own. shown: someone they show the whole screen for this visit. guest: anyone else they let in. */
export type Who = "you" | "shown" | "guest"
/** screen: the whole main display, without Pact's own window for all but the person. lock: the locked screen, to unlock it. window: only the job's window. */
export type Picture = "screen" | "lock" | "window" | "nothing"

/** What one viewer's picture of a job is, and so what their finger reaches.
 *  desktop: the job has the Mac's desktop, so the whole screen is about it. narrow: a part, or a shared job's, which keeps to one window.
 *  window: there is one this viewer may see. */
export function pictureFor(who: Who, at: { desktop: boolean; narrow: boolean; window: boolean; locked: boolean; unlocking: boolean }): Picture {
  const window = at.window ? "window" : "nothing"
  if (who === "you" && at.locked && at.unlocking) return "lock"
  if (at.locked || who === "guest" || (who === "you" && at.narrow)) return window
  return at.desktop ? "screen" : "nothing"
}

/** The Mac with no job, which is the person's alone. */
export const macPicture = (who: Who, locked: boolean): Picture => who !== "you" ? "nothing" : locked ? "lock" : "screen"

export type Seen = { picture: Picture; window: number | undefined }
type Watched = Pick<Jobs, "window" | "shared" | "desktop" | "narrow" | "locked" | "unlocking">

/** The one answer that the live picture, a friend's visit and every finger on the picture go by. */
export function seenBy(jobs: Watched, who: Who, job: string): Seen {
  const own = who === "you" ? jobs.window(job) : jobs.shared(job), unlocking = jobs.unlocking(job)
  const picture = pictureFor(who, { desktop: jobs.desktop(job), narrow: jobs.narrow(job), window: own !== undefined, locked: jobs.locked() || unlocking, unlocking })
  return { picture, window: picture === "nothing" ? undefined : picture === "window" ? own : SCREEN }
}
export const macSeen = (jobs: Pick<Jobs, "locked">, who: Who): Seen => {
  const picture = macPicture(who, jobs.locked())
  return { picture, window: picture === "nothing" ? undefined : SCREEN }
}

const GONE = -1

export function openViewing(o: {
  hands: Hands; jobs: Watched & Pick<Jobs, "onWindow" | "onEnded" | "onUnlocking" | "onLocked" | "onDesktop">
  /** The places they switched off, which nobody they let in is shown. */
  off?: { places(): string[]; changed(listen: () => void): () => void }
  direct?: { stun: string[]; bind?: string }
  far?(room: string, person: string, take: (piece: Uint8Array) => void): Pick<Live, "arrived" | "fresh" | "stop"> | undefined
}) {
  return (wire: Wire, reach: Reach): Viewer => {
    const sound = soundWay({ send: message => wire.sound?.(message), together: wire.together ?? 1 })
    let take: (packet: Uint8Array) => void = () => {}
    let calling = false
    let now: { job: string; window: number; live: Live; direct?: ReturnType<typeof openDirect> | undefined; off: (() => void)[] } | undefined

    // Only the person's own reach lets a private field be typed into; a guest's says for itself whether the screen is shown.
    const who = (job: string): Who => reach.whole ? (reach.whole(job) ? "shown" : "guest") : reach.may("enter", { job }) ? "you" : "guest"
    const seen = (job: string): Seen => job === YOUR_MAC ? macSeen(o.jobs, ownScreen(reach) ? "you" : "guest") : seenBy(o.jobs, who(job), job)
    const wholeOf = (job: string) => seen(job).picture === "screen"
    const windowOf = (job: string) => seen(job).window

    function stop() {
      const was = now
      if (!was) return
      now = undefined
      for (const off of was.off) off()
      sound.over(undefined)
      was.direct?.close()
      was.live.stop()
      if (calling) wire.spread?.(SPREAD)
    }

    function heard(data: Buffer) {
      if (!data.length) return void wire.picture?.(new Uint8Array(0))
      if (data.length === 4) now?.live.arrived(data.readUInt32BE(0))
      else if (data.length === 1) now?.live.fresh()
    }

    let pictures: Way = "meeting"
    let channel: ((packet: Uint8Array) => void) | undefined
    const follow = () => sound.over(pictures === "direct" ? channel : undefined)

    function direct(one: NonNullable<typeof now>) {
      if (!o.direct || !wire.signal) return
      one.direct = openDirect({
        ...o.direct,
        tell: message => wire.signal?.(JSON.stringify(message)),
        open: send => { if (now === one) one.live.direct(send) },
        heard: data => { if (now === one) heard(data) },
        closed: () => {
          if (now !== one) return
          channel = undefined
          follow()
          one.live.back()
        },
        sound: {
          open: send => { if (now === one) { channel = send; follow() } },
          heard: packet => { if (now === one) take(packet) },
        },
      })
    }

    return {
      async live(details) {
        const { job, on } = details
        if (typeof job !== "string" || job.length > 100 || typeof on !== "boolean") throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
        if (!on) return void (now?.job === job && stop())
        if (job.startsWith("far/")) {
          if (now?.job === job) return now.live.fresh()
          stop()
          const [, room = "", person = ""] = job.split("/")
          const theirs = o.far?.(room, person, piece => wire.picture?.(piece))
          if (!theirs) throw new Sorry("Nothing is shown to you there.")
          now = { job, window: 0, off: [], live: { ...theirs, direct() {}, back() {}, drained() {}, calling() {}, rate: () => 0, drawn: () => undefined, to() {} } }
          return
        }
        const window = windowOf(job)
        if (window === undefined) throw new Sorry(job === YOUR_MAC ? "Only you can see your Mac's whole screen, from a browser of your own." : "There is nothing of this job to see just now.")
        if (now?.job === job) return now.live.fresh()
        stop()
        if (job === YOUR_MAC) void o.hands.ask("wake", {}).catch(() => {})
        let whole = wholeOf(job)
        const one: NonNullable<typeof now> = {
          job, window, off: [],
          live: openLive({
            hands: o.hands, window,
            may: () => reach.may("live", details) && windowOf(job) === one.window && wholeOf(job) === whole,
            own: job === YOUR_MAC || who(job) === "you",
            whole: () => whole,
            ...(o.off && { off: o.off.places }),
            far: wire.signal !== undefined,
            meeting: piece => wire.picture?.(piece),
            behind: () => wire.behind,
            moved: way => { pictures = way; follow() },
            spread: bits => wire.spread?.(bits),
          }),
        }
        const again = () => {
          const next = windowOf(job)
          // Nothing to show for a moment, as while a Mac unlocks: the watch stays, and may() lets nothing through meanwhile.
          if (next === undefined) return void (one.window = GONE)
          const is = wholeOf(job)
          if (next !== one.window || is !== whole) { one.window = next; whole = is; one.live.to(next) }
        }
        now = one
        pictures = "meeting"
        channel = undefined
        if (calling) one.live.calling(true)
        one.off.push(
          o.jobs.onWindow(other => { if (other === job) again() }),
          o.jobs.onEnded(other => { if (other === job) stop() }),
          o.jobs.onUnlocking(other => { if (other === job) again() }),
          o.jobs.onLocked(again),
          o.jobs.onDesktop(again),
          o.off?.changed(() => { if (whole && who(job) !== "you") one.live.to(one.window) }) ?? (() => {}),
        )
        direct(one)
      },
      heard,
      drawn: picture => (typeof picture === "number" ? now?.live.drawn(picture) : undefined),
      signal(text) {
        let said: { answer?: unknown; candidate?: unknown; mid?: unknown }
        try { said = Object(JSON.parse(text)) } catch { return }
        if (typeof said.answer === "string") now?.direct?.answer(said.answer)
        else if (typeof said.candidate === "string" && typeof said.mid === "string") now?.direct?.candidate(said.candidate, said.mid)
      },
      drained: () => now?.live.drained(),
      close() {
        calling = false
        stop()
      },
      call(on) {
        calling = on
        wire.spread?.(on ? SPREAD : 0)
        now?.live.calling(on)
      },
      speak: packet => sound.send(packet),
      listen: heard => void (take = heard),
      sounded: message => { for (const packet of unbundle(message)) take(packet) },
    }
  }
}
export type Viewing = ReturnType<typeof openViewing>
