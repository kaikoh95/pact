// The signed entries, only ever added to, or taken away a whole job at a time. Beside them, in kept.json,
// the checkpoints that catch them being rewritten.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { append, authentic, check, write as signEvent } from "../../engine/src/record.ts"
import { accepts, add, read, type State } from "../../engine/src/state.ts"
import type { Body, Device, Entry, Event, Hex, Id, Kept, Signer } from "../../engine/src/types.ts"
import { newId, writeSafe, type Keyring } from "./keys.ts"
import { Sorry } from "./line.ts"
import { openDatabase } from "./private.ts"

export class Refused extends Sorry {
  override name = "Refused"
}

export type Ledger = {
  own: Id
  write<B extends Body>(log: Id, as: "person" | "pact" | "gate", body: B): Entry<B> // throws Refused with the reason
  seal(log: Id): void
  /** Adds what someone else signed, such as a paired browser, if the record's own rules take it. */
  add(log: Id, event: Event): Entry
  state(log: Id): State
  entries(log: Id): Entry[] // frozen
  checked(log: Id): { entries: number; ok: boolean; problem?: string } // against the kept copy
  /** What has been paid, or may have been, since then: everything allowed that didn't fail. */
  spent(currency: string, since: number): number
  onWrite(listen: (log: Id) => void): () => void
  drop(log: Id): void
  /** Keeps what a room's record is checked against. Only the newest entry of it is needed. */
  keepRoom(copy: { log: Id; gate: Hex; devices: Device[]; n: number; head: Hex }): void
  close(): void
}

// no month is longer than this, so what a dropped job paid before it can no longer count
const SPENT_FOR = 62 * 24 * 60 * 60 * 1000

type Log = { entries: Entry[]; state: State; checked?: { entries: number; ok: boolean; problem?: string } }

function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) for (const part of Object.values(value)) freeze(part)
  return Object.freeze(value)
}

export function openRecord(home: string, keys: Keyring, now: () => number): Ledger {
  const path = join(home, "kept.json")
  let kept: Kept = { gate: keys.gate.key, devices: [{ id: keys.person.device, name: keys.person.name, key: keys.person.key }], checkpoints: [] }
  if (existsSync(path)) {
    try {
      kept = JSON.parse(readFileSync(path, "utf8")) as Kept
      if (!Array.isArray(kept.checkpoints) || !Array.isArray(kept.devices) || typeof kept.gate !== "string") throw new Error()
    } catch {
      throw new Sorry("Pact's kept copy, kept.json in its folder, can't be read. Restore it from a backup.")
    }
  } else writeSafe(path, JSON.stringify(kept))

  const db = openDatabase(join(home, "record.sqlite"), `
    CREATE TABLE entries (log TEXT NOT NULL, n INTEGER NOT NULL, entry TEXT NOT NULL, PRIMARY KEY (log, n));
    CREATE TABLE own (log TEXT NOT NULL);
    CREATE TRIGGER entries_stay BEFORE UPDATE ON entries BEGIN SELECT RAISE(ABORT, 'the record is only ever added to'); END`)
  // what a dropped job paid: enough for the month's total, and nothing about what it was
  db.exec("CREATE TABLE IF NOT EXISTS paid (at INTEGER NOT NULL, currency TEXT NOT NULL, cents INTEGER NOT NULL)")
  const paidBefore = db.prepare("SELECT coalesce(sum(cents), 0) AS cents FROM paid WHERE currency = ? AND at >= ?")
  const keepPaid = db.prepare("INSERT INTO paid (at, currency, cents) VALUES (?, ?, ?)")
  const forgetPaid = db.prepare("DELETE FROM paid WHERE at < ?")
  const remove = db.prepare("DELETE FROM entries WHERE log = ?")
  const rows = db.prepare("SELECT entry FROM entries WHERE log = ? ORDER BY n")
  const all = db.prepare("SELECT DISTINCT log FROM entries")
  const insert = db.prepare("INSERT INTO entries (log, n, entry) VALUES (?, ?, ?)")
  const logs = new Map<Id, Log>()
  const listeners = new Set<(log: Id) => void>()

  // Read when something is signed: a passport that was reset has another key.
  const signers: { [as in "person" | "pact" | "gate"]: () => { by: Signer; secret: string } } = {
    person: () => ({ by: { as: "person", id: keys.person.id, device: keys.person.device }, secret: keys.person.secret }),
    pact: () => ({ by: { as: "pact", id: keys.pact.id }, secret: keys.pact.secret }),
    gate: () => ({ by: { as: "gate", id: keys.gate.id }, secret: keys.gate.secret }),
  }

  function open(id: Id): Log {
    let log = logs.get(id)
    if (!log) {
      let entries: Entry[]
      try {
        entries = (rows.all(id) as { entry: string }[]).map(row => freeze(JSON.parse(row.entry) as Entry))
        log = { entries, state: read(entries) }
      } catch {
        throw new Refused("This job's record can't be read.")
      }
      if (entries.length) logs.set(id, log)
    }
    return log
  }

  function checked(id: Id) {
    const log = open(id)
    if (!log.checked) {
      const found = check(log.entries, kept)
      log.checked = found.ok ? { entries: log.entries.length, ok: true } : { entries: log.entries.length, ok: false, problem: found.problem }
    }
    return log.checked
  }

  function keep(id: Id, n: number, head: string) {
    if (kept.checkpoints.some(point => point.log === id && point.n === n && point.head === head)) return
    const next = { ...kept, checkpoints: [...kept.checkpoints, { log: id, n, head }] }
    writeSafe(path, JSON.stringify(next))
    kept = next
  }

  function write<B extends Body>(id: Id, as: keyof typeof signers, body: B): Entry<B> {
    const signer = signers[as]()
    return put(id, signEvent(id, newId(), signer.by, body, signer.secret))
  }

  function put<B extends Body>(id: Id, event: Event<B>): Entry<B> {
    const log = open(id), body = event.body
    // Checked once, before the first thing added since the start: nothing is built on a record that was changed.
    if (log.entries.length && !checked(id).ok) throw new Refused("This job's record was changed, so nothing more is added to it.")
    const at = now()
    const why = accepts(log.state, event, at)
    if (why !== null) throw new Refused(why)
    const entry = freeze(append(log.entries.at(-1), structuredClone(event), at, keys.gate.secret)) as Entry<B>
    insert.run(id, entry.n, JSON.stringify(entry))
    log.entries.push(entry)
    log.state = add(log.state, entry)
    log.checked = { entries: log.entries.length, ok: true }
    logs.set(id, log)
    if (body.kind === "checkpoint.signed") keep(id, body.n, body.head)
    for (const listen of listeners) listen(id)
    return entry
  }

  /** What a job has paid, or may have: everything allowed that didn't fail. */
  function payments(id: Id) {
    const { entries, state } = open(id)
    return entries.flatMap(({ at, event: { body } }) => {
      if (body.kind !== "action.decided" || body.outcome !== "allow") return []
      const deed = state.deeds[body.action]!
      return deed.action.money && deed.result !== "failed" ? [{ at, ...deed.action.money }] : []
    })
  }

  function paidSince(id: Id, since: number) {
    try {
      return payments(id).filter(one => one.at >= since)
    } catch {
      return [] // a record that can't be read can still be forgotten
    }
  }

  const first = db.prepare("SELECT log FROM own").get() as { log: Id } | undefined
  const own = first?.log ?? newId()
  if (!first) {
    db.exec("BEGIN")
    try {
      db.prepare("INSERT INTO own (log) VALUES (?)").run(own)
      write(own, "person", { kind: "person.made", person: keys.person.id, device: kept.devices[0]!, gate: keys.gate.key })
      db.exec("COMMIT")
    } catch (error) {
      db.exec("ROLLBACK")
      db.close()
      throw error
    }
  }

  return {
    own,
    write,
    add(id, event) {
      const { state, entries } = open(id)
      const keys = { members: state.terms?.members ?? [], devices: state.devices, passports: state.passports, guests: state.guests }
      if (event?.log !== id || entries.some(entry => entry.event.nonce === event.nonce) || !authentic(keys, event)) throw new Refused("That answer wasn't signed by this browser.")
      return put(id, event)
    },
    seal(id) {
      const { state, entries } = open(id)
      if (!state.n) return
      if (!state.sealed) return void write(id, "person", { kind: "checkpoint.signed", n: state.n, head: state.head })
      // Sealed already, but perhaps the disk was full when the copy was to be kept.
      const body = entries.at(-1)!.event.body
      if (body.kind === "checkpoint.signed") keep(id, body.n, body.head)
    },
    state: id => structuredClone(open(id).state),
    entries: id => [...open(id).entries],
    checked: id => ({ ...checked(id) }),
    spent(currency, since) {
      let { cents } = paidBefore.get(currency, since) as { cents: number }
      for (const { log: id } of all.all() as { log: Id }[]) {
        for (const one of payments(id)) if (one.at >= since && one.currency === currency) cents += one.cents
      }
      return cents
    },
    onWrite(listen) {
      listeners.add(listen)
      return () => { listeners.delete(listen) }
    },
    keepRoom({ log, gate, devices, n, head }) {
      const known = new Set(kept.devices.map(d => `${d.id} ${d.key}`))
      const added = devices.filter(d => !known.has(`${d.id} ${d.key}`) && known.add(`${d.id} ${d.key}`))
      if (!added.length && kept.checkpoints.some(point => point.log === log && point.n >= n)) return
      const next = {
        ...kept, devices: [...kept.devices, ...added],
        checkpoints: [...kept.checkpoints.filter(point => point.log !== log), { log, n, head }],
        rooms: [...(kept.rooms ?? []).filter(room => room.log !== log), { log, gate }],
      }
      writeSafe(path, JSON.stringify(next))
      kept = next
    },
    drop(id) {
      if (id === own) throw new Refused("The person's own record stays.")
      // The copy goes first: stopped in between, a job without checkpoints is still a good one.
      const next = { ...kept, checkpoints: kept.checkpoints.filter(point => point.log !== id) }
      writeSafe(path, JSON.stringify(next))
      kept = next
      const since = now() - SPENT_FOR
      const paid = paidSince(id, since)
      db.exec("BEGIN")
      try {
        for (const one of paid) keepPaid.run(one.at, one.currency, one.cents)
        forgetPaid.run(since)
        remove.run(id)
        db.exec("COMMIT")
      } catch (error) {
        db.exec("ROLLBACK")
        throw error
      }
      logs.delete(id)
      for (const listen of listeners) listen(id)
    },
    close() { db.close() },
  }
}
