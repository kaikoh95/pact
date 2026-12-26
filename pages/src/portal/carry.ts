import { FILE_PIECE, type Found } from "../../../sealed/src/files.ts"
import type { Saving } from "../../../sealed/src/saving.ts"
import { NoFilm } from "../wire.ts"

export class Dropped extends Error {
  constructor() {
    super("The line dropped.")
  }
}

type Piece = Pick<Found, "type" | "bytes"> & { total: number | undefined }
const AGAIN = 2000
const AT_ONCE = 4 // half of what may be on its way on a line, so that the page's own words pass

/** The line as files need it: usable only once the Mac knows what this window shows, as it gives no other file. Before that it says there is none. */
export function openCarry() {
  let line = 0, usable = false
  const waiting = new Set<() => void>()
  const ready = () => (usable ? Promise.resolve() : new Promise<void>((go) => waiting.add(go)))
  return {
    usable: () => usable,
    ready,
    up() {
      usable = true
      for (const go of waiting) go()
      waiting.clear()
    },
    down() {
      usable = false
      line++
    },
    /** Does it again for as long as it is the line that fails. Only for what may be asked twice. */
    async through<T>(work: () => Promise<T>, lost: () => void = () => {}): Promise<T> {
      for (;;) {
        await ready()
        const on = line
        try {
          return await work()
        } catch (error) {
          if (line === on && !(error instanceof Dropped)) throw error
          lost()
        }
      }
    },
  }
}

export type Whole = { url: string; stamp?: string | undefined }
export type Kept = Pick<Saving, "begun" | "begin" | "put" | "all">
class Another extends Error {}

/** The whole file, several pieces at once, going on after a drop with those it lacks. find: where it is now, which is another place once Pact was opened again. */
export async function fetchWhole(
  carry: Pick<ReturnType<typeof openCarry>, "through">,
  ask: (address: string, i: number) => Promise<Piece>,
  find: () => Promise<Whole>,
  got: (share: number, waits: boolean) => void,
  kept?: Kept,
  later = (ms: number) => new Promise((go) => setTimeout(go, ms)),
): Promise<{ parts: BlobPart[]; type: string }> {
  let at: Promise<Whole> | undefined, stamp: string | undefined, drops = 0, had = 0, total = 0
  const lost = () => {
    at = undefined
    drops++
    got(total && had / total, true)
  }
  async function piece(i: number): Promise<Piece & { total: number }> {
    for (let seen = 0; ; ) {
      const next = await carry.through(async () => {
        const now = await (at ??= find())
        if (now.stamp !== stamp) throw new Another()
        return ask(now.url, i)
      }, lost)
      if (next.total !== undefined && next.bytes.length) {
        if (total && next.total !== total) throw new Another()
        return next as Piece & { total: number }
      }
      if (seen === drops) throw new NoFilm("gone")
      // The address can be from before Pact was opened again, until the new one has come.
      seen = drops
      at = undefined
      await later(AGAIN)
    }
  }
  for (;;) {
    try {
      ;[had, total] = [0, 0]
      stamp = (await carry.through(() => (at ??= find()), lost)).stamp
      // Kept only where the file can be told from another. A browser that keeps nothing holds it all until it is saved.
      let store = stamp === undefined ? undefined : kept
      const here = new Map<number, Uint8Array<ArrayBuffer>>(), stays = new Set<number>()
      const begun = await store?.begun(stamp).catch(() => void (store = undefined))
      let type = begun?.type ?? ""
      if (begun) {
        ;[had, total] = [begun.bytes, begun.total]
        for (const i of begun.pieces) stays.add(i)
        got(had / total, false)
      }
      const take = async (i: number, bytes: Uint8Array<ArrayBuffer>) => {
        if (store) await store.put(i, bytes).then(() => stays.add(i), () => here.set(i, bytes))
        else here.set(i, bytes)
        had += bytes.length
        got(had / total, false)
      }
      if (!total) {
        const first = await piece(0)
        ;[total, type] = [first.total, first.type]
        await store?.begin(stamp!, total, type).catch(() => void (store = undefined))
        await take(0, first.bytes.slice())
      }
      const lacks = Array.from({ length: Math.ceil(total / FILE_PIECE) }, (_, i) => i).filter((i) => !stays.has(i) && !here.has(i))
      let failed = false
      await Promise.all(
        Array.from({ length: AT_ONCE }, async () => {
          try {
            for (let i = lacks.shift(); i !== undefined && !failed; i = lacks.shift()) await take(i, (await piece(i)).bytes.slice())
          } catch (error) {
            failed = true
            throw error
          }
        }),
      )
      const stored = stays.size ? await store!.all() : [], order = [...stays].sort((a, b) => a - b)
      if (stored.length !== order.length) throw new Another()
      const parts = new Map<number, BlobPart>([...here, ...order.map((i, n) => [i, stored[n]!] as const)])
      return { parts: [...parts].sort(([a], [b]) => a - b).map(([, part]) => part), type }
    } catch (error) {
      if (!(error instanceof Another)) throw error
    }
  }
}
