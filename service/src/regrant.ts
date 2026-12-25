// A job's own limit or end, changed after it was given: for a promise whose budget or date its person changes. A signed
// grant is never rewritten. The person ends the one the job had and gives a fresh one in its place, which names the one
// before it, so the record shows who raised or lowered it or moved its end and when, and what was paid before still
// counts under the new amount.
import type { Id, Money, Print } from "../../engine/src/types.ts"
import type { Ledger } from "./record.ts"

/** Both entries are the person's own. Returns the new grant's id, which the job acts under from then on. until: the
 *  fresh grant's end, where that changes: the record has to last that long already. */
export function regrant(o: { record: Pick<Ledger, "write">; person: Id; pact: Id; limits: Print; fresh: Id }, job: { id: Id; grant: Id; until: number }, most: Money | undefined, until = job.until): Id {
  o.record.write(job.id, "person", { kind: "grant.ended", grant: job.grant })
  o.record.write(job.id, "person", { kind: "grant.given", grant: { id: o.fresh, from: o.person, to: o.pact, ...(most && { most }), limits: o.limits, until, after: job.grant } })
  return o.fresh
}
