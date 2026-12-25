import type { Id } from "../../engine/src/types.ts"
import type { Acted, Wanted } from "./act.ts"
import type { Between } from "./between.ts"
import type { FarSigned, Signing } from "./member-hands.ts"
import type { Mesh } from "./mesh.ts"

const SLOW = 30_000 // how long an answer is waited for: the other Mac may be asking its owner

export type FarWanted = Wanted | { act: "point"; share: [x: number, y: number] }
export type FarAsk = { room: Id; as: "person" | "pact"; wanted: FarWanted; signed?: FarSigned } | { room: Id; as: "pact"; look: true } | { room: Id; pass: true }
export type FarActed = Acted & { sign?: Signing }
export type Far = {
  act(wanted: FarWanted): Promise<Acted>
  look(): Promise<Acted>
  pass(): void
  heard(m: Between): void
  close(): void
}

export const notDone = (words: string): Acted => ({ how: "not done", why: "refused", words })

let count = 0

export function far(o: {
  mesh: Pick<Mesh, "send">
  owner: Id
  room: Id
  as: "person" | "pact"
  later(ms: number, done: () => void): () => void
  sign?(signing: Signing, wanted: FarWanted, pact: boolean): FarSigned
}): Far {
  const waiting = new Map<number, (got: FarActed) => void>()
  let signing: Signing | undefined
  const ask = (what: FarAsk, late: Acted) => {
    const n = ++count
    return new Promise<FarActed>(done => {
      const off = o.later(SLOW, () => {
        waiting.delete(n)
        done(late)
      })
      waiting.set(n, got => { off(); done(got) })
      o.mesh.send(o.owner, { do: n, with: what })
    })
  }
  const UNKNOWN: Acted = { how: "unknown", words: "The other Mac hasn't answered, so Pact can't tell whether it was done." }
  const send = (wanted: FarWanted) => ask({ room: o.room, as: o.as, wanted, ...signing && o.sign && { signed: o.sign(signing, wanted, o.as === "pact") } }, UNKNOWN)
  return {
    async act(wanted) {
      let { sign, ...got } = await send(wanted)
      if (sign && o.sign && got.how === "not done" && (sign.log !== signing?.log || sign.guest !== signing.guest)) {
        signing = sign;
        ({ sign, ...got } = await send(wanted))
      }
      return got
    },
    look: async () => {
      const { sign: _, ...got } = await ask({ room: o.room, as: "pact", look: true }, notDone("The other Mac hasn't answered."))
      return got
    },
    pass: () => o.mesh.send(o.owner, { do: ++count, with: { room: o.room, pass: true } satisfies FarAsk }),
    heard(m) {
      if (!("did" in m)) return
      const done = waiting.get(m.did), got = m.got as Partial<FarActed> | null
      if (!done) return
      waiting.delete(m.did)
      done(got && (got.how === "done" || got.how === "unknown" || got.how === "not done")
        ? { how: got.how, ...typeof got.words === "string" && { words: got.words.slice(0, 2000) }, ...got.sight !== undefined && { sight: got.sight },
          ...typeof got.sign?.log === "string" && typeof got.sign.guest === "string" && { sign: { log: got.sign.log, guest: got.sign.guest } } }
        : notDone("The other Mac couldn't do that."))
    },
    close() {
      for (const done of waiting.values()) done(notDone("The shared job is over."))
      waiting.clear()
    },
  }
}
