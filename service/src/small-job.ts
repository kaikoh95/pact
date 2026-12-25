// A small job that no AI works on: a share of something bought together, or a friend's question that waits for this
// person's press. It has a record of its own, like every job, so that what was asked and answered can be proved, and it
// shows on Now and in the history like the others. The jobs themselves never take it up: it is marked `apart`.
import { days, limits } from "../../engine/src/limits.ts"
import type { Id, Limits } from "../../engine/src/types.ts"
import { newId, type Keyring } from "./keys.ts"
import type { JobKept, Private } from "./private.ts"
import type { Ledger } from "./record.ts"

const LASTS = days(limits.job.smallDays)

export type Small = ReturnType<typeof openSmall>

export function openSmall(o: { record: Ledger; private: Private; keys: Keyring; limits(): Limits; now(): number; changed?(job: Id): void; circleOf?(room: Id): Id | undefined }) {
  const store = o.private
  const save = (job: JobKept) => { store.put("job", job.id, job, job.id); o.changed?.(job.id) }
  return {
    /** Opens it, with a grant to this person's own Pact under their limits as they are now. */
    open(title: string, line: string, room?: Id): { job: Id; grant: Id } {
      const circle = room === undefined ? undefined : o.circleOf?.(room) // as a job asked for in the room keeps it
      const job = newId(), grant = newId(), opened = o.now(), lasts = opened + LASTS, { keys } = o
      o.record.write(job, "person", {
        kind: "pact.opened", terms: { goal: store.keep(title, job), members: [keys.person.id], opened, until: lasts },
        devices: [{ id: keys.person.device, name: "Mac", key: keys.person.key }], gate: keys.gate.key,
      })
      o.record.write(job, "person", { kind: "passport.added", passport: { pact: keys.pact.id, person: keys.person.id, key: keys.pact.key, avatar: store.get("me", "me")?.avatar ?? "fire", ai: "" } })
      o.record.write(job, "person", { kind: "grant.given", grant: { id: grant, from: keys.person.id, to: keys.pact.id, limits: store.keep(JSON.stringify(o.limits()), job), until: lasts } })
      save({ id: job, title: title.replace(/\s+/g, " ").slice(0, 60), line, state: "asking", wish: title, ai: "", control: "pact", plan: [], started: opened, grant, ...(room !== undefined && { room }), ...(circle !== undefined && { circle }), apart: true })
      return { job, grant }
    },
    line(job: Id, line: string, state: "asking" | "waiting" = "waiting") {
      const kept = store.get("job", job)
      if (kept && kept.ended === undefined) save({ ...kept, line, state })
    },
    /** Ends it, in its record and on the page. */
    close(job: Id, outcome: "done" | "stopped" | "failed", line: string) {
      const kept = store.get("job", job)
      try {
        if (o.record.state(job).status === "open") o.record.write(job, "gate", { kind: "pact.closed", outcome, result: store.keep(line, job) })
        o.record.seal(job)
      } catch (error) {
        console.error(`Pact couldn't write down how a small job ended: ${error instanceof Error ? error.name : "unknown"}`)
      }
      if (kept && kept.ended === undefined) save({ ...kept, state: outcome, line, ended: o.now(), result: line })
    },
    /** What a restart left open: a question doesn't outlive one, so these are closed, and whoever asked asks again. */
    left(): JobKept[] { return store.list("job").filter(job => job.apart && job.ended === undefined) },
  }
}
