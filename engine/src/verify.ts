// `node engine/src/verify.ts <proof.json> [kept.json]` checks a proof offline.
import { check } from "./record.ts"
import type { Kept, Proof } from "./types.ts"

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

export function verdict(proof: unknown, kept?: unknown): { ok: boolean; lines: string[] } {
  const no = (line: string) => ({ ok: false, lines: [line] })
  const { pact, entries } = (proof ?? {}) as Partial<Proof>
  if (pact !== 1 || !Array.isArray(entries) || Object.keys(proof as object).length !== 2) return no("This isn't a Pact proof.")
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
  return { ok: true, lines: [said, against] }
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
