// One window's part in the live picture: a window on the Mac, or a paired browser's line. It asks with "live", gets the
// pieces on the same line, and answers each picture with its number (u32). An empty message asks whether the Mac is
// there, and gets one back. A paired browser is also offered a direct line, which the pictures move to if it opens.
import { openDirect } from "./direct.ts"
import type { Hands } from "./hands.ts"
import type { Jobs } from "./jobs.ts"
import { Sorry, type Wire } from "./line.ts"
import { openLive, type Live } from "./live.ts"
import type { Reach } from "./reach.ts"

export type Viewer = {
  live(details: { job: string; on: boolean }): Promise<void>
  drawn(picture: unknown): number | undefined // when the picture of that number, of those sent to this window, was captured
  heard(data: Buffer): void // about the pictures
  signal(text: string): void // about the direct line
  drained(): void
  close(): void
}

export function openViewing(o: {
  hands: Hands; jobs: Pick<Jobs, "window" | "onWindow" | "onEnded">
  direct?: { stun: string[]; bind?: string } // none: the pictures stay on the line they were asked on
}) {
  return (wire: Wire, reach: Reach): Viewer => {
    let now: { job: string; window: number; live: Live; direct?: ReturnType<typeof openDirect> | undefined; off: (() => void)[] } | undefined

    function stop() {
      const was = now
      if (!was) return
      now = undefined
      for (const off of was.off) off()
      was.direct?.close()
      was.live.stop()
    }

    function heard(data: Buffer) {
      if (!data.length) return void wire.picture?.(new Uint8Array(0))
      if (data.length === 4) now?.live.arrived(data.readUInt32BE(0))
      else if (data.length === 1) now?.live.fresh()
    }

    function direct(one: NonNullable<typeof now>) {
      if (!o.direct || !wire.signal) return
      one.direct = openDirect({
        ...o.direct,
        tell: message => wire.signal?.(JSON.stringify(message)),
        open: send => { if (now === one) one.live.direct(send) },
        heard: data => { if (now === one) heard(data) },
        closed: () => { if (now === one) one.live.back() },
      })
    }

    return {
      async live(details) {
        const { job, on } = details
        if (typeof job !== "string" || job.length > 100 || typeof on !== "boolean") throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
        if (!on) return void (now?.job === job && stop())
        const window = o.jobs.window(job)
        if (window === undefined) throw new Sorry("This job has no window open.")
        if (now?.job === job) return now.live.fresh()
        stop()
        const one: NonNullable<typeof now> = {
          job, window, off: [],
          live: openLive({
            hands: o.hands, window,
            may: () => reach.may("live", details) && o.jobs.window(job) === one.window,
            meeting: piece => wire.picture?.(piece),
            behind: () => wire.behind,
            moved: () => {},
          }),
        }
        now = one
        one.off.push(
          o.jobs.onWindow((other, next) => { if (other === job) { one.window = next; one.live.to(next) } }),
          o.jobs.onEnded(other => { if (other === job) stop() }),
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
      close: stop,
    }
  }
}
export type Viewing = ReturnType<typeof openViewing>
