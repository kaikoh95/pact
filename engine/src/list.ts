// A list of parts: what may be written about it, and what it amounts to. A room's record and, for one's own Macs, a job's
// read it by these rules. Pure: who signed has been checked before. It imports neither record, so both may use it while loading.
import { canon } from "./canon.ts"
import { limits, shown } from "./limits.ts"
import { each, few, fields, hex, id, maybe, one, people, whole, type Check } from "./shapes.ts"
import type { Entry, Hex, Id, ListBody, Part, Print } from "./types.ts"

type How = Extract<ListBody, { kind: "part.checked" }>["how"]
type Done = { by: Id; hash: Hex; result: Print; ai: string; at: number }
export type OnePart = {
  part: Part
  taken?: { by: Id; hash: Hex; at: number; mac?: Id }
  done?: Done
  checks: Record<Id, { how: How; found: "right" | "wrong" }>
  used: boolean
  wrong: Id[] // who has got it wrong, and may not take it again
  had: Record<Id, number> // how often each has taken it
  spoiled?: { done: Done; checks: OnePart["checks"] }[] // what was said to be wrong, the newest last, which the asker may still use
}
export type ListState = {
  id: Id; v: number; asker: Id; order: Id[]; parts: Record<Id, OnePart>
  helpers: Id[] // in the order they offered
  offered: Record<Id, number> // how often each has
  ended?: "done" | "stopped"; from: Hex[]
}
type Lists = Record<Id, ListState>

// no record grows without end, whatever one member's Mac sends. The numbers are in limits.json
const parts = limits.list.parts // in one list
const versions = limits.list.versions
const offers = limits.list.offers // of one person for one list
const takings = limits.list.takings // of one part by one person
const longest = limits.list.partMinutes // minutes: 12 hours today, for one that watches
const places = limits.list.places // that an own part names
const inAll = limits.list.perPerson // lists or new versions of one person, and takings of theirs: as many as they may ask questions today

/** A record's own entry, never something every object has. */
const find = <T>(record: Record<Id, T>, key: Id): T | undefined => (Object.hasOwn(record, key) ? record[key] : undefined)

// ---------- Shapes ----------

const short: Check = v => id(v) && /^[\w-]{1,64}$/.test(v)
const print = hex(64)
// a place is a bundle id or a host name, so that no sentence gets in
const place: Check = v => typeof v === "string" && /^[\w.-]{1,255}$/.test(v)
const ai = one("claude", "codex", "local", "other") // the ids of the AIs Pact knows, so that no words get in
const part = fields({
  id: short, title: print, ask: print, after: few(parts, short), from: maybe(whole), minutes: whole, for: maybe(few(people, short)), own: maybe(few(places, place)),
})

export const listShapes: Record<ListBody["kind"], Record<string, Check>> = {
  "list.made": { list: short, v: whole, parts: each(part) },
  "help.offered": { list: short },
  "help.ended": { list: short },
  "part.taken": { list: short, part: short, mac: maybe(short) },
  "part.back": { list: short, part: short, taken: print, why: one("back", "quiet", "late") },
  "part.done": { list: short, part: short, taken: print, result: print, ai },
  "part.checked": { list: short, part: short, done: print, how: one("form", "looked", "read", "person"), found: one("right", "wrong"), why: print, ai: maybe(ai) },
  "part.used": { list: short, part: short, done: print },
  "list.ended": { list: short, outcome: one("done", "stopped"), from: few(parts, print), result: print },
}

/** Why these can't be a list, or null. */
function unfit(all: Part[]): string | null {
  if (all.length < 1 || all.length > parts) return `A list has 1 to ${shown(parts)} parts.`
  const before = new Set<Id>()
  for (const one of all) {
    if (before.has(one.id)) return "A part is named twice."
    // only after earlier ones, so that there are no rings
    if (one.after.some(a => !before.has(a))) return "A part can only come after earlier ones."
    if (new Set(one.after).size !== one.after.length) return "A part waits for another once."
    if (one.minutes < 1 || one.minutes > longest) return `A part has 1 to ${shown(longest)} minutes.`
    if (one.for?.length === 0) return "A part that is for nobody can't be done."
    if (one.own && !one.own.length) return "An own part names what it needs."
    // "com" would be every such site, signed in as the helper
    if (one.own?.some(name => !/[^.]\.[^.]/.test(name))) return "A place is a whole name, not an ending."
    if (one.own && one.for?.length !== 1) return "An own part is for exactly one person."
    before.add(one.id)
  }
  return null
}

// ---------- Where a part stands ----------

const settled = (one: OnePart): boolean => {
  if (!one.done) return false
  const found = Object.values(one.checks)
  return one.used || (found.some(c => c.found === "right") && !found.some(c => c.found === "wrong"))
}

export function whereIs(list: ListState, part: Id, now: number): "waiting" | "open" | "taken" | "done" | "settled" | "disputed" {
  const one = list.parts[part]!
  if (settled(one)) return "settled"
  if (one.done) return Object.values(one.checks).some(c => c.found === "wrong") ? "disputed" : "done"
  if (one.taken) return "taken"
  return one.part.after.every(a => settled(list.parts[a]!)) && now >= (one.part.from ?? 0) ? "open" : "waiting"
}

/** Whether this person may take it: the asker or a helper, one it is for, who hasn't got it wrong before. */
export function mayDo(list: ListState, part: Id, who: Id): boolean {
  const one = list.parts[part]!
  return (who === list.asker || list.helpers.includes(who)) && !one.wrong.includes(who) && (!one.part.for || one.part.for.includes(who)) &&
    (find(one.had, who) ?? 0) < takings
}

/** Who checks it, in this order: whoever helps and has checked least, then who offered first. Last the asker. Never who did it. */
export function checkers(list: ListState, part: Id): Id[] {
  const doer = list.parts[part]!.done?.by
  // a check that found it wrong was thrown out with the result, and was still a check
  const load = (member: Id) => list.order.flatMap(p => [list.parts[p]!.checks, ...(list.parts[p]!.spoiled ?? []).map(s => s.checks)])
    .filter(checks => Object.hasOwn(checks, member)).length
  const helpers = list.helpers.filter(h => h !== doer).sort((a, b) => load(a) - load(b))
  return list.asker === doer ? helpers : [...helpers, list.asker]
}

// ---------- What may be written ----------

/** How often this person has taken a part, in any list. */
const takenBy = (lists: Lists, who: Id): number =>
  Object.values(lists).flatMap(l => Object.values(l.parts)).reduce((sum, one) => sum + (find(one.had, who) ?? 0), 0)

/** Why it can't be written, or null. who: the member who signed, themselves or with their Pact. */
export function acceptsList(lists: Lists, who: Id, as: "person" | "pact", body: ListBody, at: number): string | null {
  const list = find(lists, body.list)
  if (body.kind === "list.made") {
    const bad = unfit(body.parts)
    if (bad) return bad
    // or one person fills the record that everyone shares
    const made = Object.values(lists).reduce((sum, l) => sum + (l.asker === who ? l.v : 0), 0)
    if (made >= inAll) return "They have made as many lists as one person can here."
    if (!list) {
      if (body.v !== 1) return "There is no such list."
      return Object.values(lists).some(l => l.asker === who && !l.ended) ? "One list at a time for each person." : null
    }
    if (list.asker !== who) return "That list isn't theirs."
    if (list.ended) return "The list has ended."
    if (body.v !== list.v + 1) return "That isn't the next version."
    if (body.v > versions) return "A list can be changed no more."
    // so that nobody ever works on words that changed under them
    const changed = body.parts.some(p => find(list.parts, p.id) && canon(list.parts[p.id]!.part) !== canon(p))
    return changed ? "A changed part needs a new id." : null
  }
  if (!list) return "There is no such list."
  // anyone can still say that a result is right or wrong, long after
  if (list.ended && body.kind !== "part.checked") return "The list has ended."
  switch (body.kind) {
    case "help.offered":
      if (who === list.asker) return "It is their own list."
      if (list.helpers.includes(who)) return "They are helping already."
      return (find(list.offered, who) ?? 0) < offers ? null : `They have offered ${shown(offers)} times for this list.`
    case "help.ended":
      return list.helpers.includes(who) ? null : "They aren't helping."
    case "list.ended": {
      if (who !== list.asker) return "That list isn't theirs."
      if (body.outcome === "stopped") return as === "person" ? null : "Only the person stops it."
      if (as !== "pact") return "Their Pact says when it is done."
      const all = body.from.length === list.order.length && list.order.every((p, i) => settled(list.parts[p]!) && list.parts[p]!.done!.hash === body.from[i])
      return all ? null : "Not all of it is there."
    }
  }
  const one = list.order.includes(body.part) ? list.parts[body.part]! : undefined
  if (!one) return "There is no such part."
  switch (body.kind) {
    case "part.taken":
      if (whereIs(list, body.part, at) !== "open") return "That part isn't open."
      if (takenBy(lists, who) >= inAll) return "They have taken as many parts as one person can here."
      return mayDo(list, body.part, who) ? null : "It isn't theirs to take."
    case "part.back":
      if (one.taken?.hash !== body.taken) return "That taking is over."
      return who === (body.why === "back" ? one.taken.by : list.asker) ? null : "That isn't theirs to give back."
    case "part.done":
      if (one.taken?.hash !== body.taken) return "That taking is over."
      return one.taken.by === who ? null : "Someone else has it."
    case "part.checked":
      if (one.done?.hash !== body.done) return "There is nothing to check."
      if (one.done.by === who) return "Nobody checks their own."
      if (find(one.checks, who)) return "They have already checked it."
      // the form alone is no check, or plain code on the asker's Mac would settle a part
      if (body.how === "form" && (who !== list.asker || body.found !== "wrong")) return "The form only says what is wrong, on the asker's Mac."
      return (body.how === "person") === (as === "person") ? null : "It isn't signed by who checked it."
    case "part.used": {
      if (who !== list.asker) return "That list isn't theirs."
      // in spite of a no: what was said to be wrong is still there while nobody has taken the part again
      if (!one.done && !one.taken && one.spoiled?.at(-1)!.done.hash === body.done) return as === "person" ? null : "Only the person can use what was said to be wrong."
      if (one.done?.hash !== body.done) return "There is nothing to use."
      if (one.used) return "It is used already."
      const nobody = checkers(list, body.part).length === 0 && !Object.values(one.checks).some(c => c.found === "wrong")
      return as === "person" || nobody ? null : "Only the person can use it without a check."
    }
  }
}

// ---------- What it amounts to ----------

/** A helper is gone, and what they had is open again. What they finished stays. */
function free(list: ListState, who: Id): void {
  list.helpers = list.helpers.filter(h => h !== who)
  for (const one of Object.values(list.parts)) if (one.taken?.by === who) delete one.taken
}

/** Someone left the room: what they had is open again, and a list they asked for is over. */
export function leftList(lists: Lists, who: Id): void {
  for (const list of Object.values(lists)) {
    free(list, who)
    if (list.asker === who) list.ended ??= "stopped"
  }
}

const saidWrong = (checks: OnePart["checks"]): boolean => Object.values(checks).some(c => c.found === "wrong")

/** A wrong one goes back on the list, unless somebody said right, or it is in use, or the list is over. */
function reopen(list: ListState, one: OnePart): void {
  if (!one.done || one.used || list.ended || !saidWrong(one.checks) || Object.values(one.checks).some(c => c.found === "right")) return
  one.wrong.push(one.done.by)
  ;(one.spoiled ??= []).push({ done: one.done, checks: one.checks })
  delete one.done
  one.checks = {}
}

/** Puts a thrown out result back, in place of whoever has only taken the part since. */
function restore(one: OnePart, at: number): void {
  const [back] = one.spoiled!.splice(at, 1)
  one.done = back!.done
  one.checks = back!.checks
  delete one.taken
  if (!one.spoiled!.length) delete one.spoiled
}

/** One of their Macs was taken out, and it had their Pact's key. Their parts are open again, as if it had gone quiet, and
 *  their checks of what isn't settled are gone. What they handed in stays, to be checked by somebody else. */
export function takenOut(lists: Lists, who: Id): void {
  for (const list of Object.values(lists)) {
    // settled as it was before any of these checks went
    const unsettled = Object.values(list.parts).filter(one => !settled(one))
    for (const one of Object.values(list.parts)) if (one.taken?.by === who) delete one.taken
    for (const one of unsettled) {
      delete one.checks[who]
      // what their "wrong" alone threw out is there again, and who did it isn't barred
      for (const thrown of one.spoiled ?? []) {
        if (!Object.hasOwn(thrown.checks, who)) continue
        delete thrown.checks[who]
        if (!saidWrong(thrown.checks)) one.wrong = one.wrong.filter(member => member !== thrown.done.by)
      }
      const back = one.done ? -1 : (one.spoiled?.findLastIndex(thrown => !saidWrong(thrown.checks)) ?? -1)
      if (back >= 0) restore(one, back)
      // and where their "right" was all that stood against a "wrong", that one holds now
      reopen(list, one)
    }
  }
}

/** Takes an entry that acceptsList() allowed. */
export function applyList(lists: Lists, who: Id, entry: Entry<any>): void {
  const body = entry.event.body as ListBody
  if (body.kind === "list.made") {
    const list = (lists[body.list] ??= { id: body.list, v: 0, asker: who, order: [], parts: {}, helpers: [], offered: {}, from: [] })
    list.v = body.v
    list.order = body.parts.map(p => p.id)
    for (const part of body.parts) if (!find(list.parts, part.id)) list.parts[part.id] = { part, checks: {}, used: false, wrong: [], had: {} }
    return
  }
  const list = lists[body.list]!
  switch (body.kind) {
    case "help.offered":
      list.helpers.push(who)
      list.offered[who] = (find(list.offered, who) ?? 0) + 1
      return
    case "help.ended":
      return free(list, who)
    case "list.ended":
      list.ended = body.outcome
      list.from = body.from
      return
  }
  const one = list.parts[body.part]!
  switch (body.kind) {
    case "part.taken":
      one.taken = { by: who, hash: entry.hash, at: entry.at, ...(body.mac !== undefined && { mac: body.mac }) }
      one.had[who] = (find(one.had, who) ?? 0) + 1
      return
    case "part.back":
      delete one.taken
      return
    case "part.done":
      one.done = { by: who, hash: entry.hash, result: body.result, ai: body.ai, at: entry.at }
      delete one.taken
      return
    case "part.used":
      if (!one.done) restore(one, one.spoiled!.length - 1)
      one.used = true
      return
    case "part.checked":
      one.checks[who] = { how: body.how, found: body.found }
      reopen(list, one)
  }
}
