// `node engine/src/verify.ts <proof.json> [kept.json]` checks a proof offline.
import { canon } from "./canon.ts"
import { check } from "./record.ts"
import { print } from "./crypto.ts"
import { whereIs } from "./list.ts"
import { checkList, checkStep, type Hidden } from "./room.ts"
import type { Entry, Hex, Id, Kept, Proof, RoomBody } from "./types.ts"

// ---------- Checking ----------

const wrong = {
  hash: (n: number) => `Entry ${n} was changed after it was signed.`,
  link: (n: number) => `Something is missing or out of order at entry ${n}.`,
  gate: (n: number) => `Entry ${n} was not signed by the gate that keeps this record.`,
  author: (n: number) => `Entry ${n} was not signed by who it says.`,
  repeated: (n: number) => `Entry ${n} repeats one before it.`,
  kept: (n: number) => `Entry ${n} is not what was signed. The record was rewritten.`,
  missing: (n: number) => `The record stops short. Entry ${n} and what came after it are missing.`,
  rule: (n: number, why = "it can't be written there") => `Entry ${n} breaks Pact's own rules: ${why[0]!.toLowerCase()}${why.slice(1)}`,
}

const spoilt = "The shared job's part of this proof is not as it was signed."

/** What the room's part adds to a job's record, or what is wrong with it. The job's record is checked before this. Every step that the gate heard a yes to or
 *  allowed has to be there, asked for exactly this action, and begun if it was allowed. */
export function roomSays(entries: Entry[], part: Proof["room"], kept?: Kept): { lines: string[] } | string {
  const asked = new Map<Id, { id: Id; hash: string; action: Extract<Entry["event"]["body"], { kind: "action.asked" }>["action"] }>()
  const heard: Extract<Entry["event"]["body"], { kind: "step.heard" }>[] = []
  const allowed = new Set<Id>()
  for (const { event: { body }, hash } of entries) {
    if (body.kind === "action.asked" && body.action.step !== undefined) asked.set(body.action.step, { id: body.action.id, hash, action: body.action })
    else if (body.kind === "step.heard") heard.push(body)
    else if (body.kind === "action.decided" && body.outcome === "allow") allowed.add(body.action)
  }
  const needed = [...asked].filter(([step, one]) => allowed.has(one.id) || heard.some(said => said.step === step && said.yes)).map(([step]) => step)
  if (part === undefined) return needed.length ? "The shared job's part of this proof is missing, so nothing shows that the group said yes." : { lines: [] }
  if (!Array.isArray(part)) return spoilt
  const shown = part.flatMap(entry => {
    const body = (entry as Partial<Entry<RoomBody>>)?.event?.body
    return body?.kind === "step.asked" && asked.has(body.step?.id) ? [body.step.id] : []
  })
  if (!shown.length || needed.some(step => !shown.includes(step))) return spoilt
  const found = checkStep(part, shown)
  if (typeof found === "string") return spoilt
  const { state, missing, confirmed } = found
  for (const id of shown) {
    const { step } = state.steps[id]!, { hash, action } = asked.get(id)!
    const same = step.own === hash && step.meaning === action.meaning && canon(step.where) === canon(action.where) && canon(step.money ?? null) === canon(action.money ?? null)
    if (!same) return "The group was asked something else than what was done."
    if (allowed.has(action.id) && !state.steps[id]!.begun) return spoilt
  }
  // what the gate wrote down as it heard it has to be a place in this record
  if (heard.some(({ step, seen }) => shown.includes(step) && state.heads[seen.n] !== seen.head)) return spoilt
  if (kept !== undefined) {
    const known = new Set(kept.devices.map(d => `${d?.id} ${d?.key}`))
    const named = part.flatMap(entry => {
      const body = (entry as Partial<Entry<RoomBody>>).event?.body
      return body?.kind === "room.opened" ? body.terms.members.flatMap(m => m.devices) : body?.kind === "device.added" ? [body.device] : []
    })
    if (named.some(d => !known.has(`${d.id} ${d.key}`))) return "The shared job names a device that isn't in your kept copy."
    if (kept.checkpoints.some(c => c?.log === state.log && c.n <= state.n && state.heads[c.n] !== c.head)) return "The shared job's part is not what was signed. It was rewritten."
  }
  return {
    lines: [
      "The shared job's record shows what was asked, who said what and by which rule it counted.",
      ...missing ? [`${missing} more ${missing === 1 ? "entry is" : "entries are"} about other things this group was asked.`] : [],
      ...confirmed.length ? [] : ["Only the Mac that keeps the shared job's order and whoever asked have signed for it so far."],
    ],
  }
}

/** The proof of a job for several: the room's entries about its lists, which hold no words. Only whoever asked can add
 *  the results, each by the entry that handed it in, and then they are compared with the fingerprints. */
export type ListProof = { pact: 1; lists: Id[]; room: (Entry<RoomBody> | Hidden)[]; results?: Record<Hex, { contents: string; salt: string }> }

/** What a list's proof says: each part, who did it and who checked it, or what is wrong with it. */
export function listSays(proof: ListProof): { ok: boolean; lines: string[] } {
  const no = (line: string) => ({ ok: false, lines: [line] })
  if (!Array.isArray(proof.lists) || !proof.lists.length || !Array.isArray(proof.room)) return no("This isn't a Pact proof.")
  const found = checkList(proof.room, proof.lists)
  if (typeof found === "string") return no(found === "missing" ? "The list isn't in this part of the shared job's record." : spoilt)
  const lines: string[] = []
  const done = new Map<Hex, string>() // by the entry that handed it in: the fingerprint of its result
  for (const id of proof.lists) {
    const list = found.state.lists[id]!
    // time doesn't settle anything here: only what was signed does
    const where = list.order.map(part => whereIs(list, part, Infinity))
    const checked = list.order.filter(part => Object.entries(list.parts[part]!.checks).some(([by, check]) => check.found === "right" && by !== list.parts[part]!.done?.by)).length
    const alone = list.order.filter(part => list.parts[part]!.used && !Object.values(list.parts[part]!.checks).some(check => check.found === "right")).length
    for (const part of list.order) { const one = list.parts[part]!.done; if (one) done.set(one.hash, one.result) }
    lines.push(
      `${list.order.length} ${list.order.length === 1 ? "part" : "parts"}, ${where.filter(state => state === "settled").length} settled.${list.ended ? ` The list ${list.ended === "done" ? "is done" : "was stopped"}.` : " The list hasn't ended."}`,
      ...(checked ? [`${checked} checked by somebody else.`] : []),
      ...(alone ? [`${alone} used though nobody else has checked ${alone === 1 ? "it" : "them"}.`] : []),
      ...(where.includes("disputed") ? ["A part is disputed."] : []),
    )
  }
  if (found.missing) lines.push(`${found.missing} ${found.missing === 1 ? "entry of the shared job isn't" : "entries of the shared job aren't"} shown. They belong to other things.`)
  if (proof.results !== undefined) {
    if (typeof proof.results !== "object" || proof.results === null) return no("This isn't a Pact proof.")
    for (const [hash, result] of Object.entries(proof.results)) {
      const signed = done.get(hash)
      if (signed === undefined) return no("A result is in the file that no part of the list handed in.")
      if (typeof result?.contents !== "string" || typeof result.salt !== "string" || print(result.contents, result.salt) !== signed) return no("A result is not what was handed in.")
    }
    const count = Object.keys(proof.results).length
    lines.push(`${count} ${count === 1 ? "result is" : "results are"} in the file, each exactly what was handed in.`)
  } else lines.push("The file holds no words: the results are not in it.")
  return { ok: true, lines: ["Each entry shown is as it was signed.", ...lines] }
}

export function verdict(proof: unknown, kept?: unknown): { ok: boolean; lines: string[] } {
  const no = (line: string) => ({ ok: false, lines: [line] })
  if (typeof proof === "object" && proof !== null && "lists" in proof && (proof as ListProof).pact === 1) return listSays(proof as ListProof)
  const { pact, entries } = (proof ?? {}) as Partial<Proof>
  const { room } = (proof ?? {}) as Partial<Proof>
  if (pact !== 1 || !Array.isArray(entries) || Object.keys(proof as object).length !== (room === undefined ? 2 : 3)) return no("This isn't a Pact proof.")
  const copy = kept as Partial<Kept> | undefined
  if (kept !== undefined && !(typeof copy?.gate === "string" && Array.isArray(copy.devices) && Array.isArray(copy.checkpoints))) {
    return no("The kept copy isn't one Pact made.")
  }
  const found = check(entries, kept as Kept | undefined)
  if (!found.ok) return no(wrong[found.problem](found.n, found.why))
  const against =
    kept === undefined ? "Not checked against a kept copy."
    : found.upTo ? `It matches your kept copy up to entry ${found.upTo}.`
    : "Your kept copy has its keys but no checkpoint of it, so it could have been rewritten."
  // without its end or a kept copy, a record cut short reads like a whole one
  const ended = found.upTo > 0 || entries.some(entry => ["pact.closed", "room.closed"].includes(entry.event.body.kind))
  const said = ended
    ? `${entries.length} ${entries.length === 1 ? "entry" : "entries"}. Nothing was changed.`
    : "Each entry is as it was signed. The record has no end, so later entries may be missing."
  const group = roomSays(entries, room, copy as Kept | undefined)
  if (typeof group === "string") return no(group)
  return { ok: true, lines: [said, against, ...group.lines] }
}

// ---------- Reading the files ----------

async function run(files: string[]): Promise<{ ok: boolean; lines: string[] }> {
  const [proof, kept] = files
  if (proof === undefined) return { ok: false, lines: ["Say which proof to check: verify.ts <proof.json> [kept.json]"] }
  const { readFile } = await import("node:fs/promises") // only here, so a browser can use the checking
  try {
    const read = async (file: string) => JSON.parse(await readFile(file, "utf8")) as unknown
    return verdict(await read(proof), kept === undefined ? undefined : await read(kept))
  } catch {
    return { ok: false, lines: ["That file can't be read."] }
  }
}

if (import.meta.main) {
  const { ok, lines } = await run(process.argv.slice(2))
  console.log(lines.join("\n"))
  process.exitCode = ok ? 0 : 1
}
