// A guest is added once to a job and stays to the room's end: the engine takes no key twice in one job, so ending
// the guest at every switch would keep them out for good.
import { hash } from "../../engine/src/crypto.ts"
import { write } from "../../engine/src/record.ts"
import type { State } from "../../engine/src/state.ts"
import type { Body, Entry, Event, Hex, Id } from "../../engine/src/types.ts"
import { Sorry } from "./line.ts"

export type Signing = { log: Id; guest: Id }
export type FarSigned = { touch: Event; taken: Event; returned: Event }

export const wantedPrint = (wanted: unknown): string => hash(stable(wanted))
/** A place in a picture is a fraction, which `canon` refuses. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`
  if (typeof value !== "object" || value === null) return JSON.stringify(value) ?? "null"
  const fields = value as { [name: string]: unknown }
  return `{${Object.keys(fields).filter(name => fields[name] !== undefined).sort().map(name => `${JSON.stringify(name)}:${stable(fields[name])}`).join(",")}}`
}

export function signFar(o: { signing: Signing; wanted: unknown; pact: boolean; person: Hex; pactKey: Hex; ids: [Id, Id, Id, Id] }): FarSigned {
  const { log, guest } = o.signing, [touch, a, b, c] = o.ids
  const person = { as: "guest" as const, id: guest }
  return {
    touch: write<Body>(log, a, o.pact ? { ...person, pact: true } : person, { kind: "touch.made", touch, what: wantedPrint(o.wanted) }, o.pact ? o.pactKey : o.person),
    taken: write<Body>(log, b, person, { kind: "control.taken", why: "chose" }, o.person),
    returned: write<Body>(log, c, person, { kind: "control.returned" }, o.person),
  }
}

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
  grant(job: Id): Id | undefined
  lend(job: Id, on: boolean): void
}) {
  const turns = new Map<Id, { guest: Id; returned: Event }>()
  const logged = (what: string, error: unknown) => console.error(`Pact couldn't ${what}: ${error instanceof Error ? error.name : "unknown"}`)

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
      o.record.add(job, signed.touch)
      return (signed.touch.body as Extract<Body, { kind: "touch.made" }>).touch
    },
    back,
    holder: (job: Id): Id | undefined => turns.get(job)?.guest,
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
