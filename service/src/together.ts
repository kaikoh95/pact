// Which Macs on one account become one Pact, and under which of them. Each Mac says the same few things of itself to
// the others and works this out alone, so only the one that leads ever does anything.
export type About = { since: number; as: "alone" | "main" | "second" | "off"; chosen?: number }
export type Together = { id: "together"; off?: true; chosen?: number; skip?: string[]; meets?: Record<string, string> }
declare module "./private.ts" {
  interface Kinds { together: Together }
}

const STATES = ["alone", "main", "second", "off"]
export function readAbout(value: unknown): About | undefined {
  const { since, as, chosen } = Object(value) as Partial<Record<keyof About, unknown>>
  if (!Number.isSafeInteger(since) || !STATES.includes(as as string)) return
  return { since: since as number, as: as as About["as"], ...Number.isSafeInteger(chosen) && { chosen: chosen as number } }
}

/** The Mac the person made the main one leads, the latest choice first. Without a choice it is the first Mac on the account. */
type One = { meet: string; about: About }
const before = (a: One, b: One) =>
  (b.about.chosen ?? 0) - (a.about.chosen ?? 0) || a.about.since - b.about.since || (a.meet < b.meet ? -1 : 1)

/**
 * Asked of the Mac that is to join: what the other one heard of it can be old by then. A Mac only ever joins one that
 * comes before it, so no two Macs can each be the main one of the other.
 */
export function mayTake(by: unknown, self: One): boolean {
  const { meet, about } = Object(by) as { meet?: unknown; about?: unknown }, read = readAbout(about)
  return typeof meet === "string" && !!read && before({ meet, about: read }, self) < 0
}

/** The Macs this one now makes its second Macs. skip: those its person took off it. */
export function joinsNow(self: { meet: string; about: About }, others: { meet: string; about?: About | undefined }[], skip: string[] = []): string[] {
  const all = [self, ...others.flatMap(({ meet, about }) => (about ? [{ meet, about }] : []))]
  const mains = all.filter(one => one.about.as === "main"), alone = all.filter(one => one.about.as === "alone")
  const lead = (mains.length ? mains : alone).sort(before)[0]
  return lead?.meet === self.meet ? alone.filter(one => one.meet !== self.meet && !skip.includes(one.meet)).map(one => one.meet) : []
}
