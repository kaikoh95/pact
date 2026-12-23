// Made-up people, keys and jobs shared by the tests. It has no tests of its own.
import { newKeys } from "../src/crypto.ts"
import { append, write } from "../src/record.ts"
import type { Body, Entry, Grant, Kept, Passport, Signer, Action, Meaning, Limits } from "../src/types.ts"

export const keys = (n: number) => newKeys(new Uint8Array(32).fill(n))
export const mac = keys(1), pactKey = keys(2), gate = keys(3), other = keys(4)
export const person = { as: "person", id: "ana", device: "mac" } as const
export const pact = { as: "pact", id: "ember" } as const
export const gatekeeper = { as: "gate", id: "gate" } as const
export const secretOf = (by: Signer) => (by.as === "person" ? mac : by.as === "pact" ? pactKey : gate).secret
export const device = { id: "mac", name: "A MacBook", key: mac.key }
export const passport: Passport = { pact: "ember", person: "ana", key: pactKey.key, avatar: "fire", ai: "Claude Code" }
export const grant: Grant = { id: "g1", from: "ana", to: "ember", limits: "0".repeat(64), until: 1_000_000 }
export const fingerprint = "a".repeat(64)
export const limits: Limits = { currency: "USD", freeCents: 0, oneCents: 10_000, monthCents: 50_000, messages: "ask", people: [], off: [], free: [] }

export function action(id: string, meaning: Meaning, more: Partial<Action> = {}): Action {
  return { id, grant: "g1", act: "press", meaning, where: { app: "com.apple.Safari", site: "shop.example" }, what: fingerprint, ...more }
}

export class Log {
  entries: Entry[] = []
  nonces = 0
  id: string
  gateSecret: string
  constructor(id = "job1", gateSecret = gate.secret) {
    this.id = id
    this.gateSecret = gateSecret
  }
  event(by: Signer, body: Body, secret = secretOf(by)) {
    return write(this.id, `n${++this.nonces}`, by, body, secret)
  }
  add(by: Signer, body: Body, secret = secretOf(by)): Entry {
    const entry = append(this.entries.at(-1), this.event(by, body, secret), this.entries.length + 1, this.gateSecret)
    this.entries.push(entry)
    return entry
  }
  checkpoint(by: Signer = person): Entry {
    const last = this.entries.at(-1)!
    return this.add(by, { kind: "checkpoint.signed", n: last.n, head: last.hash })
  }
  kept(): Kept {
    const checkpoints = this.entries.flatMap(e => (e.event.body.kind === "checkpoint.signed" ? [{ log: this.id, n: e.event.body.n, head: e.event.body.head }] : []))
    return { gate: gate.key, devices: [device], checkpoints }
  }
}

export const opened = (until = 1_000_000): Extract<Body, { kind: "pact.opened" }> =>
  ({ kind: "pact.opened", terms: { goal: fingerprint, members: ["ana"], opened: 0, until }, devices: [device], gate: gate.key })

/** An open job with a passport and a grant. */
export function job(until = 1_000_000): Log {
  const log = new Log()
  log.add(person, opened(until))
  log.add(person, { kind: "passport.added", passport })
  log.add(person, { kind: "grant.given", grant: { ...grant, until } })
  return log
}
