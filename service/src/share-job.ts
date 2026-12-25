// A share of something bought together, on the Mac of the one who owes it. Nobody pays for somebody else without a yes of
// their own: each sharer is asked by their own Mac, against their own limits, and their yes holds the amount in their own
// month until the purchase is done or let go. A share is a small job of its own, with one action that `owes`. It goes
// through this person's gate, and its `action.done` follows the room's `step.done`. The room's vote is never enough.
import { decide } from "../../engine/src/gate.ts"
import { written } from "../../engine/src/money.ts"
import { tally } from "../../engine/src/room.ts"
import type { Device, Event, Id, Limits, Reason, RoomBody } from "../../engine/src/types.ts"
import type { Share } from "./contract.ts"
import { newId } from "./keys.ts"
import { Sorry, type Handlers } from "./line.ts"
import { heldCents, shareFinding, sharesOf, type ShareHeld } from "./owe.ts"
import type { Private } from "./private.ts"
import type { Questions } from "./questions.ts"
import type { Ledger } from "./record.ts"
import type { Rooms, Under } from "./rooms.ts"
import type { Small } from "./small-job.ts"
import type { Till } from "./till.ts"

/** What is kept of one share: by the hash of the asking, so that being asked again is a new one. */
export type ShareKept = {
  id: Id // the hash of step.asked
  room: Id; step: Id; job: Id; action: Id
  cents: number; currency: string; pays: Id
  state: "asking" | "agreed" | "said no"
  over?: true // their yes said that it is over their limit
}
declare module "./private.ts" {
  interface Kinds { share: ShareKept; shareHeld: ShareHeld }
}

const NOT_UNDERSTOOD = "Pact couldn't use that. Check what you entered and try again."
const WHY_NOT: Partial<Record<Reason, string>> = {
  switched_off: "You have switched Pact off there", paused: "You paused Pact", needs_second: "It needed a second yes", month_unknown: "Pact couldn't reach your main Mac",
  over_limit: "It is over your limit", over_month: "It would go over your limit for the month",
}

export type Owe = ReturnType<typeof openOwe>

export function openOwe(o: {
  rooms: Pick<Rooms, "record" | "list" | "onChange" | "circleOf">
  circles: Under
  record: Ledger
  private: Private
  small: Small
  questions: Questions
  limits(): Limits
  /** What is paid this month, over this person's Macs, without what this file holds. null: not known. */
  spent(): number | null
  till(): Pick<Till, "hold" | "end" | "main"> | undefined
  month(): number
  now(): number
}) {
  const store = o.private
  const asking = new Map<Id, Id>() // by share: its question
  const busy = new Set<Id>()
  let closed = false

  const record = (room: Id) => { try { return o.rooms.record(room) } catch { return undefined } }
  const meIn = (room: Id): Id | undefined => {
    const circle = o.rooms.circleOf(room)
    try { return circle === undefined ? undefined : o.circles.of(circle).me } catch { return undefined }
  }
  const nameOf = (room: Id, member: Id): string => {
    const circle = o.rooms.circleOf(room)
    try { return o.circles.of(circle!).cards[member]?.name ?? "Someone" } catch { return "Someone" }
  }
  const held = (but?: Id) => heldCents(store.list("shareHeld"), o.limits().currency, o.month(), but)
  /** Everything else this month: what is paid, and what other shares hold. On a Mac that isn't the main one, the main one counts both. */
  const spent = (but: Id): number | null => {
    const till = o.till(), base = o.spent()
    return base === null ? null : till && !till.main() ? base : base + held(but)
  }

  const close = (kept: ShareKept, outcome: "done" | "stopped" | "failed", line: string) => o.small.close(kept.job, outcome, line)

  /** Lets the amount go: it was never paid. */
  function letGo(kept: ShareKept, result: "failed" | "not done") {
    store.remove("shareHeld", kept.action)
    o.till()?.end({ id: kept.action, cents: kept.cents, currency: kept.currency }, result)
  }

  /** Says it in the room, as this person. signed: what a phone of theirs signed there. */
  async function sayInRoom(kept: ShareKept, yes: boolean, signed?: unknown) {
    const body: RoomBody = { kind: "step.answered", step: kept.step, asked: kept.id, yes }
    await record(kept.room)!.sign("person", body, signed)
  }

  /** Their own gate, with their own limits and their own month. */
  function gate(kept: ShareKept) {
    o.record.seal(kept.job)
    const said = decide(o.record.state(kept.job), kept.action, { limits: o.limits(), spentCents: spent(kept.action) }, o.now())
    o.record.write(kept.job, "gate", { kind: "action.decided", action: kept.action, outcome: said.outcome, reason: said.reason, ...(said.also && { also: said.also }) })
    return said
  }

  /** A new share: its own small job, the one action that owes, what the gate says to it, and the question. */
  async function begin(room: Id, step: Id, asked: { hash: string; step: { where: { app: string; site?: string }; money?: { cents: number; currency: string }; shares?: { pays: Id; cents: Record<Id, number> }; until: number } }, me: Id) {
    const { shares, money, where } = asked.step
    const cents = shares!.cents[me]!, pays = shares!.pays, limits = o.limits()
    const view = o.rooms.list().find(one => one.id === room)?.steps.find(one => one.step === step)
    const what = (view?.lines.slice(1).find(line => line && line !== "Nothing more was said.") ?? "").replace(/\s+/g, " ").slice(0, 80)
    const amount = written({ cents, currency: money!.currency }, limits.currency), whom = nameOf(room, pays)
    const title = `Pay ${amount} to ${whom}${what ? ` for ${what}` : ""}?`
    const { job, grant } = o.small.open(title, "Waiting for your yes", room), action = newId(), opened = o.now()
    // a payment of this amount, owed to whoever pays for all. Nothing allowed ahead ever covers it
    o.record.write(job, "pact", { kind: "action.asked", action: { id: action, grant, act: "press", meaning: "pay", where, money: { cents, currency: money!.currency }, what: store.keep(`${step}\n${asked.hash}`, job), owes: pays } })
    const kept: ShareKept = { id: asked.hash, room, step, job, action, cents, currency: money!.currency, pays, state: "asking" }
    store.put("share", kept.id, kept, job)

    // held before it is decided, so that two shares asked at once can't both fit the same room in the month
    store.put("shareHeld", action, { id: action, cents, currency: money!.currency, at: opened })
    await o.till()?.hold({ id: action, cents, currency: money!.currency })
    const first = gate(kept)
    if (first.outcome !== "ask") return refuse(kept, WHY_NOT[first.reason] ?? "It wasn't allowed here")

    const total = spent(action), found = shareFinding(cents, limits, total)
    const over = first.reason === "over_limit" || first.reason === "over_month"
    const money_ = (cents_: number) => written({ cents: cents_, currency: limits.currency }, limits.currency)
    const lines = [
      where.site ?? where.app, ...(what ? [what] : []), `${whom} pays ${written(money!, limits.currency)} for all, and you owe ${whom} your share`,
      found.over === "one" ? "Over your limit for one thing" : found.over === "month" ? "Over your limit for this month" : found.over === "unknown" ? "Pact can’t reach your main Mac, so it doesn’t know this month’s total" : `Within your ${money_(limits.oneCents)} limit`,
      ...(found.left !== null ? [`This month you have ${money_(Math.max(0, found.left))} of ${money_(limits.monthCents)} left`] : []),
    ]
    const sign = { log: job, action, asked: o.record.state(job).deeds[action]!.hash, ...(over && { over: true as const }) }
    const question = o.questions.ask(job, { kind: "yes", title, lines, yes: "Pay my share", no: "Not now", money: { cents, currency: money!.currency }, sign }, {
      heard: ({ yes, signed, from }) => answered(kept, yes, over, signed, from),
    })
    asking.set(kept.id, question.id)
    void question.reply.then(reply => {
      asking.delete(kept.id)
      if ("gone" in reply) return
      return settle(kept, reply.yes)
    }).catch(error => console.error(`Pact couldn't go on with a share: ${error instanceof Error ? error.name : "unknown"}`))
  }

  /** Their answer, signed into the share's own record the moment they give it. */
  function answered(kept: ShareKept, yes: boolean, over: boolean, signed?: Event, from?: Device) {
    const body = { kind: "action.answered" as const, action: kept.action, yes, ...(yes && over && { over: true }) }
    if (from) {
      if (!signed || JSON.stringify(signed.body) !== JSON.stringify(body) || signed.by.as !== "person" || signed.by.device !== from.id) throw new Sorry("That answer wasn't signed by this browser.")
      if (!o.record.state(kept.job).devices.some(device => device.id === from.id)) o.record.write(kept.job, "person", { kind: "device.added", device: from })
      o.record.add(kept.job, signed)
    } else o.record.write(kept.job, "person", body)
    o.record.seal(kept.job)
    if (yes && over) kept.over = true
  }

  /** After their answer: the gate once more, and only then the yes in the room. roomSigned: a phone's own yes there. */
  async function settle(kept: ShareKept, yes: boolean, roomSigned?: unknown) {
    if (!yes) {
      o.record.write(kept.job, "gate", { kind: "action.decided", action: kept.action, outcome: "refuse", reason: "declined" })
      return refuse(kept, "You said no")
    }
    const said = gate(kept)
    if (said.outcome !== "allow") return refuse(kept, WHY_NOT[said.reason] ?? "It wasn't allowed here")
    store.put("share", kept.id, { ...kept, state: "agreed" }, kept.job)
    o.small.line(kept.job, `Waiting for ${nameOf(kept.room, kept.pays)} to buy it`)
    try {
      await sayInRoom(kept, true, roomSigned)
    } catch (error) {
      // the room didn't take it: nothing is owed, and nothing is held
      letGo(kept, "not done")
      store.put("share", kept.id, { ...kept, state: "said no" }, kept.job)
      close(kept, "stopped", "The shared job didn’t take your yes")
      if (roomSigned !== undefined) throw error
    }
  }

  /**
   * Their limits changed. A yes that no longer fits them, and never said that it was over, is taken back before the
   * purchase begins: the room hears a no, which ends the question for everyone.
   */
  async function limitsChanged() {
    for (const kept of store.list("share")) {
      if (kept.state !== "agreed" || kept.over) continue
      const asked = record(kept.room)?.state().steps[kept.step]
      if (!asked || asked.hash !== kept.id || asked.begun || asked.ended !== undefined) continue
      const { over } = shareFinding(kept.cents, o.limits(), spent(kept.action))
      if (over !== "one" && over !== "month") continue
      try { await sayInRoom(kept, false) } catch { continue } // it has begun, or the room is over: what became of it is followed as ever
      letGo(kept, "not done")
      try { o.record.write(kept.job, "gate", { kind: "action.done", action: kept.action, result: "failed", evidence: store.keep("", kept.job) }) } catch { /* the hold is gone either way */ }
      store.put("share", kept.id, { ...kept, state: "said no" }, kept.job)
      close(kept, "stopped", "Your limit is lower now, so your yes was taken back")
    }
  }

  /** No share: the amount is let go, and the room hears a no, which ends the question for everyone. */
  async function refuse(kept: ShareKept, line: string) {
    letGo(kept, "not done")
    store.put("share", kept.id, { ...kept, state: "said no" }, kept.job)
    close(kept, "stopped", line)
    await sayInRoom(kept, false).catch(() => {})
  }

  /** What became of the purchase: done or unknown, the share counts. Failed or ended, it is let go. */
  function follow(room: Id) {
    const rec = record(room)
    if (!rec) return
    const state = rec.state()
    for (const kept of store.list("share")) {
      if (kept.room !== room || kept.state === "said no") continue
      const asked = state.steps[kept.step]
      const over = !asked || asked.hash !== kept.id || asked.ended !== undefined || ["no", "expired"].includes(tally(state, kept.step, o.now()).is)
      if (kept.state === "asking") {
        if (!over) continue
        // asked anew, or over, before they answered: the question is taken away, and nothing was held for long
        o.questions.withdraw(kept.job, "moot")
        asking.delete(kept.id)
        letGo(kept, "not done")
        store.put("share", kept.id, { ...kept, state: "said no" }, kept.job)
        close(kept, "stopped", "It wasn’t bought")
        continue
      }
      const done = asked?.hash === kept.id ? asked.done : undefined
      if (done) {
        const result = done.result
        try { o.record.write(kept.job, "gate", { kind: "action.done", action: kept.action, result, evidence: store.keep(done.hash, kept.job) }) } catch { /* said below all the same */ }
        if (result === "failed") letGo(kept, "failed")
        else {
          // it is in this month's payments now, by the share's own record
          store.remove("shareHeld", kept.action)
          o.till()?.end({ id: kept.action, cents: kept.cents, currency: kept.currency }, result)
        }
        store.put("share", kept.id, { ...kept, state: "said no" }, kept.job)
        const whom = nameOf(room, kept.pays), amount = written({ cents: kept.cents, currency: kept.currency }, o.limits().currency)
        close(kept, result === "failed" ? "failed" : "done", result === "done" ? `You owe ${whom} ${amount}` : result === "unknown" ? `It may or may not have been bought. Check with ${whom} first. If it was, you owe ${amount}` : "It wasn’t bought, so you owe nothing")
      } else if (over) {
        letGo(kept, "not done")
        try { o.record.write(kept.job, "gate", { kind: "action.done", action: kept.action, result: "failed", evidence: store.keep("", kept.job) }) } catch { /* the hold is gone either way */ }
        store.put("share", kept.id, { ...kept, state: "said no" }, kept.job)
        close(kept, "stopped", "It wasn’t bought, so you owe nothing")
      }
    }
  }

  /** Looks through a room for a share of this person's that nobody has asked them about yet. */
  function ask(room: Id) {
    if (closed) return
    follow(room)
    const rec = record(room), me = meIn(room)
    if (!rec || me === undefined) return
    const state = rec.state()
    if (!state.members[me]?.joined || state.members[me]!.left) return
    for (const [step, asked] of Object.entries(state.steps)) {
      const { shares, money } = asked.step
      if (!shares || !money || shares.pays === me || !Object.hasOwn(shares.cents, me)) continue
      if (asked.ended !== undefined || asked.begun || Object.hasOwn(asked.answers, me) || tally(state, step, o.now()).is !== "waiting") continue
      if (store.get("share", asked.hash) || busy.has(asked.hash)) continue
      busy.add(asked.hash)
      void begin(room, step, asked, me).catch(error => console.error(`Pact couldn't ask about a share: ${error instanceof Error ? error.name : "unknown"}`)).finally(() => busy.delete(asked.hash))
    }
  }

  // a question doesn't outlive a restart: a share that was being asked is asked again, in a new small job
  for (const kept of store.list("share")) {
    if (kept.state !== "asking") continue
    letGo(kept, "not done")
    close(kept, "stopped", "Pact was restarted")
    store.remove("share", kept.id)
  }
  const unwatch = o.rooms.onChange(ask)
  for (const room of o.rooms.list()) ask(room.id)

  /** The share of this person's that a step in a room asks for now, if their own Mac is asking them. */
  const mine = (room: Id, step: Id): ShareKept | undefined => {
    const asked = record(room)?.state().steps[step]
    const kept = asked && store.get("share", asked.hash)
    return kept?.state === "asking" ? kept : undefined
  }

  return {
    ask,
    limitsChanged: () => void limitsChanged().catch(() => {}),
    shares: (room: Id): Share[] => { const rec = record(room); return rec ? sharesOf(rec.state()) : [] },
    /** Whether this step asks this person for a share: then the room's vote alone is never their yes. */
    owes(room: Id, step: Id): boolean {
      const shares = record(room)?.state().steps[step]?.step.shares, me = meIn(room)
      return !!shares && me !== undefined && shares.pays !== me && Object.hasOwn(shares.cents, me)
    },
    /** A yes or no pressed on the room's own card: the same as answering the share's question, gate and hold included. */
    async vote(room: Id, step: Id, yes: boolean, signed?: unknown): Promise<void> {
      const kept = mine(room, step)
      if (!kept) throw new Sorry("Your Pact is still working out your share. Try again in a moment.")
      const question = asking.get(kept.id)
      if (question === undefined) throw new Sorry(NOT_UNDERSTOOD)
      const over = !!store.get("question", question)?.sign?.over
      if (signed === undefined) return void o.questions.answer(question, { yes })
      // signed on a phone for the room: the share's own record gets this Mac's word for it, and the room the phone's
      answered(kept, yes, over)
      asking.delete(kept.id)
      o.questions.withdraw(kept.job, "moot", one => one.id === question)
      await settle(kept, yes, signed)
    },
    /** Stop on a share's own job is a no. */
    stop(job: Id): boolean {
      const kept = store.list("share").find(one => one.job === job && one.state === "asking")
      const question = kept && asking.get(kept.id)
      if (question === undefined) return false
      o.questions.answer(question, { yes: false })
      return true
    },
    held: (): number => { const till = o.till(); return till && !till.main() ? 0 : held() },
    handlers: {
      async paid({ room, step, member, signed }) {
        if (typeof room !== "string" || typeof step !== "string" || typeof member !== "string") throw new Sorry(NOT_UNDERSTOOD)
        const rec = record(room)
        if (!rec) throw new Sorry("That shared job isn’t here any more.")
        await rec.sign("person", { kind: "share.paid", step, member }, signed)
      },
    } satisfies Pick<Handlers, "paid">,
    close() { closed = true; unwatch() },
  }
}
