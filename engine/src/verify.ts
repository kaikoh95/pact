// `node engine/src/verify.ts <proof.json> [kept.json]` checks a proof offline.
import { canon } from "./canon.ts"
import { check } from "./record.ts"
import { checkStep } from "./room.ts"
import type { Entry, Id, Kept, Proof, RoomBody } from "./types.ts"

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

const spoilt = "The room's part of this proof is not as it was signed."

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
  if (part === undefined) return needed.length ? "The room's part of this proof is missing, so nothing shows that the group said yes." : { lines: [] }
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
    if (!same) return "The room was asked something else than what was done."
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
    if (named.some(d => !known.has(`${d.id} ${d.key}`))) return "The room names a device that isn't in your kept copy."
    if (kept.checkpoints.some(c => c?.log === state.log && c.n <= state.n && state.heads[c.n] !== c.head)) return "The room's part is not what was signed. It was rewritten."
  }
  return {
    lines: [
      "The room's record shows what was asked, who said what and by which rule it counted.",
      ...missing ? [`${missing} more ${missing === 1 ? "entry is" : "entries are"} about other things this group was asked.`] : [],
      ...confirmed.length ? [] : ["Only the Mac that keeps the room's order and whoever asked have signed for it so far."],
    ],
  }
}

export function verdict(proof: unknown, kept?: unknown): { ok: boolean; lines: string[] } {
  const no = (line: string) => ({ ok: false, lines: [line] })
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
