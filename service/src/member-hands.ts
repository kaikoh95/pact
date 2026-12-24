// A member of a room in the window of somebody else's Mac, as that Mac's record has it. It is 0.2's friend, for a
// member instead of a browser: they are a guest of the room's job with a grant of their own, everything they or their
// Pact press is signed on their own Mac with their own key in that circle (their Pact's with its own), and the owner's
// gate writes each action for that touch, so the owner's limits hold and the owner answers.
//
// A turn begins with `control.taken`, signed by the member, and ends with the `control.returned` that their Mac signed
// along with the touch: so a turn that runs out needs no word from them. A guest is added once to a job and stays to
// the room's end: the owner's switch, which is on their own Mac alone, is what lets a touch in. The engine takes no
// key twice in one job, so ending the guest at every switch would keep them out for good.
import { hash } from "../../engine/src/crypto.ts"
import { write } from "../../engine/src/record.ts"
import type { State } from "../../engine/src/state.ts"
import type { Body, Entry, Event, Hex, Id } from "../../engine/src/types.ts"
import { Sorry } from "./line.ts"

/** What a member's Mac signs with in the owner's record: the job's log, and who they are in it. */
export type Signing = { log: Id; guest: Id }
/** What goes with each thing wanted: the touch, and a turn's beginning and end in case this touch begins one. */
export type FarSigned = { touch: Event; taken: Event; returned: Event }

/** The print of what is wanted, which the touch is signed for. */
export const wantedPrint = (wanted: unknown): string => hash(stable(wanted))
/** The same text on both Macs, whatever order its fields came in. A place in a picture is a fraction, which `canon` refuses. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`
  if (typeof value !== "object" || value === null) return JSON.stringify(value) ?? "null"
  const fields = value as { [name: string]: unknown }
  return `{${Object.keys(fields).filter(name => fields[name] !== undefined).sort().map(name => `${JSON.stringify(name)}:${stable(fields[name])}`).join(",")}}`
}

/** On the member's Mac. pact: their Pact does it, with its own key. ids: three new ones. */
export function signFar(o: { signing: Signing; wanted: unknown; pact: boolean; person: Hex; pactKey: Hex; ids: [Id, Id, Id, Id] }): FarSigned {
  const { log, guest } = o.signing, [touch, a, b, c] = o.ids
  const person = { as: "guest" as const, id: guest }
  return {
    touch: write<Body>(log, a, o.pact ? { ...person, pact: true } : person, { kind: "touch.made", touch, what: wantedPrint(o.wanted) }, o.pact ? o.pactKey : o.person),
    taken: write<Body>(log, b, person, { kind: "control.taken", why: "chose" }, o.person),
    returned: write<Body>(log, c, person, { kind: "control.returned" }, o.person),
  }
}

/** On the owner's Mac: the three events if they are this guest's, for this job, and for exactly what is wanted. */
export function readFar(signed: unknown, o: { signing: Signing; wanted: unknown; pact: boolean }): FarSigned | undefined {
  const { touch, taken, returned } = Object(signed) as Partial<FarSigned>
  const theirs = (event: Event | undefined, kind: Body["kind"], pact: boolean): boolean => {
    const by = Object(event?.by) as { as?: unknown; id?: unknown; pact?: unknown }
    return typeof event?.nonce === "string" && typeof event.sig === "string" && event.log === o.signing.log && by.as === "guest" && by.id === o.signing.guest &&
      (by.pact === true) === pact && (by.pact === undefined || by.pact === true) && Object(event.body).kind === kind
  }
  if (!theirs(touch, "touch.made", o.pact) || !theirs(taken, "control.taken", false) || !theirs(returned, "control.returned", false)) return
  const made = touch!.body as Extract<Body, { kind: "touch.made" }>
  if (typeof made.touch !== "string" || made.what !== wantedPrint(o.wanted)) return
  return { touch: touch!, taken: taken!, returned: returned! }
}

/** The guest of this key who can still act in the job, the reason they can't come, or nothing if they are to be added. */
export function guestOf(state: Pick<State, "guests" | "grants">, key: Hex, now: number): { guest: Id; grant: Id; pact: boolean } | "over" | undefined {
  const found = Object.entries(state.guests).find(([, guest]) => guest.key === key)
  if (!found) return
  const [id, guest] = found
  const grant = Object.values(state.grants).find(one => one.to === id && !one.ended && now < one.until)
  if (guest.ended || now >= guest.until || guest.may !== "control" || !grant) return "over"
  return { guest: id, grant: grant.id, pact: guest.pact !== undefined }
}

type Kept = { state(log: Id): State; write(log: Id, as: "person" | "gate", body: Body): Entry; add(log: Id, event: Event): Entry }

export function openMemberHands(o: {
  record: Kept
  now(): number
  newId(): Id
  /** The job's own grant, which a guest's is made from. */
  grant(job: Id): Id | undefined
  /** A member has the hand in this job's window, or no longer: its own Pact waits meanwhile, and looks again after. */
  lend(job: Id, on: boolean): void
}) {
  const turns = new Map<Id, { guest: Id; returned: Event }>() // by job: whose turn it is, and what ends it
  const logged = (what: string, error: unknown) => console.error(`Pact couldn't ${what}: ${error instanceof Error ? error.name : "unknown"}`)

  /** Ends a turn in the record. If the member's own word isn't taken any more, the visit is ended and the owner hands back. */
  function back(job: Id) {
    const turn = turns.get(job)
    if (!turn) return
    turns.delete(job)
    try {
      if (o.record.state(job).control === turn.guest) {
        try { o.record.add(job, turn.returned) } catch {
          o.record.write(job, "gate", { kind: "guest.ended", guest: turn.guest, why: "time" })
          if (o.record.state(job).control === "person") o.record.write(job, "person", { kind: "control.returned" })
        }
      }
    } catch (error) { logged("write down that a hand was given back", error) }
    o.lend(job, false)
  }

  return {
    /** Who they sign as in this job: the guest they are already, or a new one with a grant. until: the room's end. */
    enter(job: Id, who: { key: Hex; pact: Hex }, until: number): Signing & { grant: Id; pact: boolean } {
      const state = o.record.state(job), known = guestOf(state, who.key, o.now())
      if (known === "over") throw new Sorry("This job's window can't be used any more.")
      if (known) return { log: job, ...known }
      const mine = state.grants[o.grant(job) ?? ""]
      if (!mine || mine.ended) throw new Sorry("That job has ended.")
      const taken = (key: Hex) => state.gate === key || state.devices.some(d => d.key === key) || Object.values(state.passports).some(p => p.key === key) || Object.values(state.guests).some(g => g.key === key || g.pact === key)
      if (taken(who.key)) throw new Sorry("This job's window can't be used from that Mac.")
      // their Pact's key is the same on each of their Macs: it comes with the first of them
      const pact = who.pact !== who.key && !taken(who.pact)
      const guest = o.newId(), ends = Math.min(until, mine.until)
      o.record.write(job, "person", { kind: "guest.added", guest: { id: guest, key: who.key, may: "control", until: ends, ...pact && { pact: who.pact } } })
      const grant = o.newId()
      o.record.write(job, "person", { kind: "grant.given", grant: { id: grant, from: mine.from, to: guest, limits: mine.limits, until: ends } })
      return { log: job, guest, grant, pact }
    },
    /** Their signed touch goes into the record, and with it the beginning of their turn if they haven't the window yet. */
    touch(job: Id, guest: Id, signed: FarSigned): Id {
      const state = o.record.state(job)
      if (state.control !== guest) {
        if (state.control !== "pact") throw new Sorry("Someone else is using it now.")
        if (state.guests[guest]?.wait) {
          // The owner took the window from them in the middle of a turn, and has handed it back to their own Pact since.
          // The record lets such a guest in again only when the owner gives them control, and the switch that is still
          // on is that leave: this Mac writes it for them.
          o.record.write(job, "person", { kind: "control.returned", to: guest })
        } else o.record.add(job, signed.taken)
        o.lend(job, true)
      }
      turns.set(job, { guest, returned: signed.returned })
      o.record.add(job, signed.touch) // refused unless they are in control and their time isn't over
      return (signed.touch.body as Extract<Body, { kind: "touch.made" }>).touch
    },
    back,
    /** Whose turn it is in a job, if a member's. */
    holder: (job: Id): Id | undefined => turns.get(job)?.guest,
    /** For good: the room is over, or they left it or the circle. */
    out(job: Id, key: Hex, why: "time" | "owner" | "left") {
      try {
        const state = o.record.state(job), found = Object.entries(state.guests).find(([, guest]) => guest.key === key && !guest.ended)
        if (!found) return
        if (turns.get(job)?.guest === found[0]) back(job)
        o.record.write(job, "gate", { kind: "guest.ended", guest: found[0], why })
        if (o.record.state(job).control === "person" && state.control === found[0]) o.record.write(job, "person", { kind: "control.returned" })
      } catch (error) { logged("write down that a visit ended", error) }
    },
  }
}
export type MemberHands = ReturnType<typeof openMemberHands>
