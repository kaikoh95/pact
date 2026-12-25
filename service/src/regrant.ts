import type { Id, Money, Print } from "../../engine/src/types.ts"
import type { Ledger } from "./record.ts"

/** until: the record has to last that long already. */
export function regrant(o: { record: Pick<Ledger, "write">; person: Id; pact: Id; limits: Print; fresh: Id }, job: { id: Id; grant: Id; until: number }, most: Money | undefined, until = job.until): Id {
  o.record.write(job.id, "person", { kind: "grant.ended", grant: job.grant })
  o.record.write(job.id, "person", { kind: "grant.given", grant: { id: o.fresh, from: o.person, to: o.pact, ...(most && { most }), limits: o.limits, until, after: job.grant } })
  return o.fresh
}
