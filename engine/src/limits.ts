// The platform's limits, from limits.json at the top of the repository: whoever builds Pact sets them there and
// rebuilds. Nothing changes them while it runs. See "Platform limits" in the README.
import manifest from "../../limits.json" with { type: "json" }

// Of a Mac's lines at its meeting point, each other person of a room holds one. The rest are for the Mac's own
// phones and browsers: three, as with 32 lines and 30 people.
const OWN = 3

/** The limits as numbers, or an error that says what is wrong with the file. */
export function readLimits(from: unknown): { people: number; devices: number; entries: number; lines: number } {
  const given = typeof from === "object" && from !== null ? from as Record<string, unknown> : {}
  const names = ["people", "devices", "entries", "lines"] as const
  for (const name of names) {
    if (!Number.isSafeInteger(given[name]) || (given[name] as number) < 1) throw new Error(`limits.json: "${name}" has to be a whole number above zero.`)
  }
  const other = Object.keys(given).find(key => !(names as readonly string[]).includes(key))
  if (other !== undefined) throw new Error(`limits.json: "${other}" is no limit. It holds people, devices, entries and lines.`)
  const { people, devices, entries, lines } = given as Record<typeof names[number], number>
  if (people < 2) throw new Error('limits.json: "people" has to be at least 2, which is what a shared job takes.')
  if (lines < people - 1 + OWN) {
    throw new Error(`limits.json: "lines" has to be at least ${people - 1 + OWN} for ${people} people: one for each other person, and ${OWN} for a Mac's own phones and browsers.`)
  }
  return { people, devices, entries, lines }
}

/** people: in one room, and named in one record. devices: of one person in a shared job, at once. entries: in one
 *  shared job's record, after which nothing new is asked or added. lines: of one Mac at its meeting point. */
export const limits = readLimits(manifest)
