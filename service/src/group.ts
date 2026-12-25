import type { Money, Where, Weighty } from "../../engine/src/types.ts"
import type { Questions } from "./questions.ts"
import type { Group } from "./rooms.ts"

export const OVER = "The shared job is over, so nobody can say yes. Start this again outside it."

export type Asked = {
  is: "yes" | "no" | "late" | "back" | "gone" | "changed" | "left" | "cannot"
  why?: string
}

export type Wish = {
  id: string
  meaning: Exclude<Weighty, "sign_in"> | "unsure"
  where: Where
  money?: Money
  own: string
  title: string
  yes: string
  place: string
  lines: string[]
}

export async function askTheRoom(o: {
  job: string
  group: Group
  questions: Questions
  wish: Wish
  signal: AbortSignal
  answered(yes: boolean): void
  gone(why: string): void
  until(ready: () => boolean): Promise<unknown>
  later(ms: number, done: () => void): () => void
  wake(): void
  save(): void
  changed(): number
  same(): Promise<boolean>
}): Promise<Asked & { taken?: () => boolean; close?: () => void }> {
  const { wish, questions, group, job } = o
  const cannot = group.stopped()
  if (cannot !== undefined) return { is: "cannot", why: cannot }
  let words: string | undefined
  const first = questions.ask(job, { kind: "room", title: wish.title, lines: [wish.place, ...wish.lines], yes: wish.yes, no: "Not now", ...wish.money && { money: wish.money } }, {
    heard: answer => { o.answered(answer.yes); words = answer.words },
    gone: why => o.gone(why),
  })
  o.save()
  const cut = () => questions.withdraw(job, "moot", one => one.id === first.id)
  o.signal.addEventListener("abort", cut)
  let got: Awaited<typeof first.reply> | undefined
  void first.reply.then(said => { got = said; o.wake() })
  await o.until(() => got !== undefined || group.stopped() !== undefined)
  if (got === undefined && group.stopped() !== undefined) cut()
  const reply = await first.reply
  o.signal.removeEventListener("abort", cut)
  o.save()
  const closed = group.stopped()
  if (closed !== undefined && !o.signal.aborted) return { is: "cannot", why: closed }
  if ("gone" in reply) return { is: "gone" }
  if (!reply.yes) return { is: "no" }

  const said = words === undefined ? wish.lines : [...wish.lines.slice(0, -1), words]
  try {
    await group.ask({ id: wish.id, meaning: wish.meaning, where: wish.where, ...wish.money && { money: wish.money }, own: wish.own }, said)
  } catch (error) {
    return { is: "cannot", why: (error as Error).message }
  }

  const waitingFor = () => { const t = group.tally(wish.id); return `Waiting for ${Math.max(0, t.need - t.yes)} of ${t.of}` }
  let back: "back" | "gone" | undefined
  let title = waitingFor()
  const waiting = questions.ask(job, { kind: "room", title, lines: [wish.place, ...said], yes: "", no: "Take it back", waiting: true }, {
    heard: answer => {
      if (answer.yes) throw new Error("There is only Take it back.")
      o.answered(false)
    },
  })
  void waiting.reply.then(got => { back = "gone" in got ? "gone" : "back"; o.wake() })
  const close = () => questions.withdraw(job, "moot", one => one.id === waiting.id)
  o.signal.addEventListener("abort", close)
  o.save()
  const end = async (is: Asked["is"], why?: "changed" | "withdrawn"): Promise<Asked> => {
    close()
    o.signal.removeEventListener("abort", close)
    if (why) await group.end(wish.id, why).catch(() => {})
    o.save()
    return { is }
  }

  let seen = o.changed()
  const out = o.later(Math.max(0, group.until(wish.id) - group.now()) + 100, o.wake)
  try {
    for (;;) {
      const now = group.tally(wish.id), key = `${now.is} ${now.yes} ${now.need}`
      const stopped = group.stopped()
      if (back) return end(back, "withdrawn")
      if (o.signal.aborted) return end("gone", "withdrawn")
      if (stopped !== undefined) return { ...await end("cannot"), why: stopped }
      if (now.is === "no" || now.is === "late") return end(now.is)
      if (now.is === "ended") return end("left")
      if (o.changed() !== seen) {
        seen = o.changed()
        if (!await o.same()) return end("changed", "changed")
        continue
      }
      if (now.is === "yes") return { is: "yes", taken: () => back !== undefined, close: () => { o.signal.removeEventListener("abort", close); close() } }
      if (waitingFor() !== title) {
        questions.retitle(waiting.id, title = waitingFor())
        o.save()
      }
      await o.until(() => {
        const next = group.tally(wish.id)
        return !!back || o.changed() !== seen || group.stopped() !== undefined || `${next.is} ${next.yes} ${next.need}` !== key
      })
    }
  } finally {
    out()
  }
}
