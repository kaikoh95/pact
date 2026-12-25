// One window's part in the live picture: a window on the Mac, or a paired browser's line. It asks with "live", gets the
// pieces on the same line, and answers each picture with its number (u32). An empty message asks whether the Mac is
// there, and gets one back. A paired browser is also offered a direct line, which the pictures move to if it opens.
import { openDirect } from "./direct.ts"
import { LOCK_SCREEN } from "./hand.ts"
import type { Hands } from "./hands.ts"
import type { Jobs } from "./jobs.ts"
import { Sorry, type Wire } from "./line.ts"
import { openLive, type Live, type Way } from "./live.ts"
import { YOUR_MAC, ownScreen, type Reach } from "./reach.ts"
import { soundWay, unbundle } from "./sound.ts"

const SPREAD = 600_000 // bits a second a line is kept to during a call, until a picture has shown what it can carry

export type Viewer = {
  live(details: { job: string; on: boolean }): Promise<void>
  drawn(picture: unknown): number | undefined // when the picture of that number, of those sent to this window, was captured
  heard(data: Buffer): void // about the pictures
  signal(text: string): void // about the direct line
  drained(): void
  close(): void
  // Sound, for whoever holds a call with this window. A packet at a time, as sound.ts writes them.
  call(on: boolean): void // pictures and everything else give way to the sound
  speak(packet: Uint8Array): void
  listen(take: (packet: Uint8Array) => void): void
  sounded(message: Uint8Array): void // sound that came on the window's own line
}

export function openViewing(o: {
  hands: Hands; jobs: Pick<Jobs, "window" | "onWindow" | "onEnded"> & Partial<Pick<Jobs, "unlocking" | "onUnlocking" | "whole" | "locked" | "onLocked">>
  direct?: { stun: string[]; bind?: string } // none: the pictures stay on the line they were asked on
  /** The window that somebody in a room shows from their Mac, asked for as the job "far/<room>/<person>". */
  far?(room: string, person: string, take: (piece: Uint8Array) => void): Pick<Live, "arrived" | "fresh" | "stop"> | undefined
}) {
  return (wire: Wire, reach: Reach): Viewer => {
    const sound = soundWay({ send: message => wire.sound?.(message), together: wire.together ?? 1 })
    let take: (packet: Uint8Array) => void = () => {}
    let calling = false
    let now: { job: string; window: number; live: Live; direct?: ReturnType<typeof openDirect> | undefined; off: (() => void)[] } | undefined

    // Whoever may type what is private is the person themselves: while they unlock the Mac, they see its locked screen.
    // And the whole screen, while they have switched to it, is for them alone in the same way: but for a friend they show it to.
    // Their Mac with no job (YOUR_MAC) is the same two pictures, for them alone: its whole screen, or its locked one to unlock.
    const wholeOf = (job: string) => job === YOUR_MAC ? ownScreen(reach) && !o.jobs.locked?.()
      : !o.jobs.unlocking?.(job) && !!o.jobs.whole?.(job) && (reach.whole ? reach.whole(job) : reach.may("screen", { job, on: true }) && reach.may("enter", { job }))
    const windowOf = (job: string) => job === YOUR_MAC ? (ownScreen(reach) ? LOCK_SCREEN : undefined)
      : (o.jobs.unlocking?.(job) && reach.may("enter", { job })) || wholeOf(job) ? LOCK_SCREEN : o.jobs.window(job)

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

    // Sound takes the direct line when the pictures do, and leaves it when they do.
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
          // somebody else's window: its pictures come from their Mac as they are, and only what is said about them goes back
          if (now?.job === job) return now.live.fresh()
          stop()
          const [, room = "", person = ""] = job.split("/")
          const theirs = o.far?.(room, person, piece => wire.picture?.(piece))
          if (!theirs) throw new Sorry("Nothing is shown to you there.")
          now = { job, window: 0, off: [], live: { ...theirs, direct() {}, back() {}, drained() {}, calling() {}, rate: () => 0, drawn: () => undefined, to() {} } }
          return
        }
        const window = windowOf(job)
        if (window === undefined) throw new Sorry(job === YOUR_MAC ? "Only you can see your Mac's whole screen, from a browser of your own." : "This job has no window open.")
        if (now?.job === job) return now.live.fresh()
        stop()
        // Nothing of a display that sleeps can be seen. A locked Mac stays locked: they unlock it in the picture.
        if (job === YOUR_MAC) void o.hands.ask("wake", {}).catch(() => {})
        let whole = wholeOf(job) // whether window 0 is the whole screen, not the locked one
        const one: NonNullable<typeof now> = {
          job, window, off: [],
          live: openLive({
            hands: o.hands, window,
            may: () => reach.may("live", details) && windowOf(job) === one.window && wholeOf(job) === whole,
            own: reach.may("screen", { job, on: true }),
            whole: () => whole,
            far: wire.signal !== undefined,
            meeting: piece => wire.picture?.(piece),
            behind: () => wire.behind,
            moved: way => { pictures = way; follow() },
            spread: bits => wire.spread?.(bits),
          }),
        }
        const again = () => {
          const next = windowOf(job)
          if (next === undefined) return stop()
          const is = wholeOf(job)
          if (next !== one.window || is !== whole) { one.window = next; whole = is; one.live.to(next) }
        }
        now = one
        pictures = "meeting"
        channel = undefined
        if (calling) one.live.calling(true)
        one.off.push(
          o.jobs.onWindow((other, next) => { if (other === job) { one.window = next; one.live.to(next) } }),
          o.jobs.onEnded(other => { if (other === job) stop() }),
          // to the locked screen and back. A job that has no window of its own shows nothing once the Mac is unlocked
          o.jobs.onUnlocking?.(other => { if (other === job) again() }) ?? (() => {}),
          (job === YOUR_MAC ? o.jobs.onLocked?.(again) : undefined) ?? (() => {}),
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
