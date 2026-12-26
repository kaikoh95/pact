import type { Found } from "../../../sealed/src/files.ts"
import { NoFilm } from "../wire.ts"

export class Dropped extends Error {
  constructor() {
    super("The line dropped.")
  }
}

type Piece = Pick<Found, "type" | "bytes"> & { total: number | undefined }
const AGAIN = 2000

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

/** The whole file, going on after a drop with the piece it had come to. find: its address now, which is another once Pact was opened again. */
export async function fetchWhole(carry: Pick<ReturnType<typeof openCarry>, "through">, ask: (address: string, i: number) => Promise<Piece>, find: () => Promise<string>, got: (share: number, waits: boolean) => void, later = (ms: number) => new Promise((go) => setTimeout(go, ms))): Promise<{ parts: Uint8Array<ArrayBuffer>[]; type: string }> {
  let parts: Uint8Array<ArrayBuffer>[] = [], had = 0, total = 0, address: string | undefined, back = false
  const lost = () => {
    address = undefined
    back = true
    got(total && had / total, true)
  }
  for (;;) {
    const next = await carry.through(async () => ask((address ??= await find()), parts.length), lost)
    if (next.total === undefined || !next.bytes.length) {
      if (!back) throw new NoFilm("gone")
      // The address can be from before Pact was opened again, until the new one has come.
      back = false
      address = undefined
      await later(AGAIN)
      continue
    }
    back = false
    if (total && next.total !== total) {
      ;[parts, had, total] = [[], 0, 0]
      continue
    }
    total = next.total
    parts.push(next.bytes.slice())
    had += next.bytes.length
    got(had / total, false)
    if (had >= total) return { parts, type: next.type }
  }
}
