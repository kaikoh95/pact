// The signed entries, only ever added to, or taken away a whole job at a time. Beside them, in kept.json,
// the checkpoints that catch them being rewritten.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { append, check, write as signEvent } from "../../engine/src/record.ts"
import { accepts, add, read, type State } from "../../engine/src/state.ts"
import type { Body, Entry, Id, Kept, Signer } from "../../engine/src/types.ts"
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
  state(log: Id): State
  entries(log: Id): Entry[] // frozen
  checked(log: Id): { entries: number; ok: boolean; problem?: string } // against the kept copy
  /** What has been paid, or may have been, since then: everything allowed that didn't fail. */
  spent(currency: string, since: number): number
  onWrite(listen: (log: Id) => void): () => void
  drop(log: Id): void
  close(): void
}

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
      throw new Error("Pact's kept copy, kept.json in its folder, can't be read. Restore it from a backup.")
    }
  } else writeSafe(path, JSON.stringify(kept))

  const db = openDatabase(join(home, "record.sqlite"), `
    CREATE TABLE entries (log TEXT NOT NULL, n INTEGER NOT NULL, entry TEXT NOT NULL, PRIMARY KEY (log, n));
    CREATE TABLE own (log TEXT NOT NULL);
    CREATE TRIGGER entries_stay BEFORE UPDATE ON entries BEGIN SELECT RAISE(ABORT, 'the record is only ever added to'); END`)
  const rows = db.prepare("SELECT entry FROM entries WHERE log = ? ORDER BY n")
  const all = db.prepare("SELECT DISTINCT log FROM entries")
  const insert = db.prepare("INSERT INTO entries (log, n, entry) VALUES (?, ?, ?)")
  const logs = new Map<Id, Log>()
  const listeners = new Set<(log: Id) => void>()

  const signers: { [as in "person" | "pact" | "gate"]: { by: Signer; secret: string } } = {
    person: { by: { as: "person", id: keys.person.id, device: keys.person.device }, secret: keys.person.secret },
    pact: { by: { as: "pact", id: keys.pact.id }, secret: keys.pact.secret },
    gate: { by: { as: "gate", id: keys.gate.id }, secret: keys.gate.secret },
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
    const log = open(id)
    // Checked once, before the first thing added since the start: nothing is built on a record that was changed.
    if (log.entries.length && !checked(id).ok) throw new Refused("This job's record was changed, so nothing more is added to it.")
    const signer = signers[as]
    const event = signEvent(id, newId(), signer.by, body, signer.secret)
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
      let cents = 0
      for (const { log: id } of all.all() as { log: Id }[]) {
        const { entries, state } = open(id)
        for (const { at, event: { body } } of entries) {
          if (at < since || body.kind !== "action.decided" || body.outcome !== "allow") continue
          const deed = state.deeds[body.action]!
          if (deed.action.money?.currency === currency && deed.result !== "failed") cents += deed.action.money.cents
        }
      }
      return cents
    },
    onWrite(listen) {
      listeners.add(listen)
      return () => { listeners.delete(listen) }
    },
    drop(id) {
      if (id === own) throw new Refused("The person's own record stays.")
      // The copy goes first: stopped in between, a job without checkpoints is still a good one.
      const next = { ...kept, checkpoints: kept.checkpoints.filter(point => point.log !== id) }
      writeSafe(path, JSON.stringify(next))
      kept = next
      db.prepare("DELETE FROM entries WHERE log = ?").run(id)
      logs.delete(id)
      for (const listen of listeners) listen(id)
    },
    close() { db.close() },
  }
}
