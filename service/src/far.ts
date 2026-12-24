// One's own hand, or one's own Pact, in the window of somebody else's Mac. Only what is wanted goes over, and what was
// done comes back: the other Mac does all the rest itself, with its owner's gate, blanking and questions.
import type { Id } from "../../engine/src/types.ts"
import type { Acted, Wanted } from "./act.ts"
import type { Between } from "./between.ts"
import type { Mesh } from "./mesh.ts"

const SLOW = 30_000 // how long an answer is waited for: the other Mac may be asking its owner

/** A place in the other Mac's picture, from 0 to 1, where a hand has no numbers of that window to go by. */
export type FarWanted = Wanted | { act: "point"; share: [x: number, y: number] }
export type FarAsk = { room: Id; as: "person" | "pact"; wanted: FarWanted } | { room: Id; pass: true }
export type Far = {
  act(wanted: FarWanted): Promise<Acted>
  /** Lets the hand go, for whoever is next. */
  pass(): void
  /** What the other Mac answered. The mesh's listener hands every `did` here. */
  heard(m: Between): void
  close(): void
}

export const notDone = (words: string): Acted => ({ how: "not done", why: "refused", words })

let count = 0

export function far(o: {
  mesh: Pick<Mesh, "send">
  owner: Id // whose Mac it is
  room: Id
  as: "person" | "pact"
  later(ms: number, done: () => void): () => void
}): Far {
  const waiting = new Map<number, (got: Acted) => void>()
  return {
    act(wanted) {
      const n = ++count
      return new Promise<Acted>(done => {
        const off = o.later(SLOW, () => {
          waiting.delete(n)
          done({ how: "unknown", words: "The other Mac hasn't answered, so Pact can't tell whether it was done." })
        })
        waiting.set(n, got => { off(); done(got) })
        o.mesh.send(o.owner, { do: n, with: { room: o.room, as: o.as, wanted } satisfies FarAsk })
      })
    },
    pass: () => o.mesh.send(o.owner, { do: ++count, with: { room: o.room, pass: true } satisfies FarAsk }),
    heard(m) {
      if (!("did" in m)) return
      const done = waiting.get(m.did), got = m.got as Partial<Acted> | null
      if (!done) return
      waiting.delete(m.did)
      // what was done, the words about it, and what the window shows now if its owner's Mac sent that
      done(got && (got.how === "done" || got.how === "unknown" || got.how === "not done")
        ? { how: got.how, ...typeof got.words === "string" && { words: got.words.slice(0, 2000) }, ...got.sight !== undefined && { sight: got.sight } }
        : notDone("The other Mac couldn't do that."))
    },
    close() {
      for (const done of waiting.values()) done(notDone("The room is over."))
      waiting.clear()
    },
  }
}
