// Large things in pieces. Everything over 32 KB travels in pieces, asked for four at a time, so that the record's entries
// go in between. A piece that didn't come is asked for again once the line is back, and the whole is compared with its
// fingerprint before anybody uses it. A `get` is answered only for what was meant for that member: anything else ends
// their line. A piece goes as words on the sealed line, like everything else there: 24,000 bytes are 32,000 signs.
import { limits } from "../../engine/src/limits.ts"
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs"
import { dirname } from "node:path"
import { print } from "../../engine/src/crypto.ts"
import type { Id, Print } from "../../engine/src/types.ts"
import type { Between } from "./between.ts"
import type { From, Mesh } from "./mesh.ts"

export const PIECE = 24_000 // bytes, which are 32,000 signs on the line
export const AT_ONCE = 4
export const LARGE = 32_000 // signs: a message longer than this goes as a file of its own
export const MOST = limits.list.megabytes * 1024 * 1024 // of one file, from limits.json
const AGAIN = 10_000 // how long a piece is waited for before it is asked for again

export const piecesOf = (bytes: number): number => Math.max(1, Math.ceil(bytes / PIECE))
export const pieceAt = (all: Uint8Array, at: number): Uint8Array => all.subarray(at * PIECE, (at + 1) * PIECE)

/** Which pieces to ask for now: the first that are neither here nor on their way, never more than four under way. */
export function nextPieces(count: number, have: ReadonlySet<number>, asked: ReadonlySet<number>, atOnce = AT_ONCE): number[] {
  const next: number[] = []
  for (let at = 0; at < count && asked.size + next.length < atOnce; at++) if (!have.has(at) && !asked.has(at)) next.push(at)
  return next
}

/** Whether a member may have what they ask for: only what was offered to them, and only a piece that it has. */
export const mayGet = (offered: { to: Id; bytes: number } | undefined, who: Id, at: number): boolean =>
  !!offered && offered.to === who && Number.isSafeInteger(at) && at >= 0 && at < piecesOf(offered.bytes)

export type Line = { print: Print; salt: string; bytes: number }
export type Fetch = ReturnType<typeof openFetch>

export function openFetch(o: {
  /** The lines of the circle that a member is reached in. */
  mesh(circle: Id): Mesh | undefined
  later(ms: number, done: () => void): () => void
}) {
  type Offer = { to: Id; bytes: number; all: () => Promise<Uint8Array>; held?: Promise<Uint8Array> }
  type Getting = { circle: Id; from: Id; line: Line; count: number; have: Map<number, Uint8Array>; asked: Map<number, () => void>; done(all: Uint8Array): void; fail(error: Error): void; over?: true }
  const offers = new Map<string, Offer>() // by print and member
  const getting = new Map<number, Getting>()
  const followed = new Map<Id, { mesh: Mesh; off(): void }>()
  let ids = 0

  function want(id: number, g: Getting) {
    if (g.over) return
    const mesh = o.mesh(g.circle)
    for (const at of nextPieces(g.count, new Set(g.have.keys()), new Set(g.asked.keys()))) {
      // asked again after a while, and so also once the line is back
      g.asked.set(at, o.later(AGAIN, () => { g.asked.delete(at); want(id, g) }))
      if (mesh?.here(g.from)) mesh.send(g.from, { get: { id, print: g.line.print, at } })
    }
  }

  function heard(circle: Id, from: From, m: Between) {
    if ("get" in m) {
      const { id, print: of, at } = m.get
      const offer = offers.get(`${of} ${from.member}`)
      // not meant for them: their line ends
      if (!mayGet(offer, from.member, at)) return void o.mesh(circle)?.cut?.(from)
      void (offer!.held ??= offer!.all()).then(all => {
        o.mesh(circle)?.send(from.member, { piece: { id, at, b64: Buffer.from(pieceAt(all, at)).toString("base64") } })
      }).catch(() => {})
      return
    }
    if ("piece" in m) {
      const g = getting.get(m.piece.id)
      if (!g || g.over || g.from !== from.member || !g.asked.has(m.piece.at)) return
      const bytes = new Uint8Array(Buffer.from(m.piece.b64, "base64"))
      const last = m.piece.at === g.count - 1
      // every piece is full but the last, which is what is left
      if (bytes.length !== (last ? g.line.bytes - (g.count - 1) * PIECE : PIECE)) return
      g.asked.get(m.piece.at)!()
      g.asked.delete(m.piece.at)
      g.have.set(m.piece.at, bytes)
      if (g.have.size < g.count) return want(m.piece.id, g)
      g.over = true
      getting.delete(m.piece.id)
      const all = new Uint8Array(g.line.bytes)
      for (const [at, piece] of g.have) all.set(piece, at * PIECE)
      // one changed byte, and it isn't taken
      if (print(all, g.line.salt) === g.line.print) g.done(all)
      else g.fail(new Error("It isn't what its fingerprint says."))
    }
  }

  function follow(circle: Id) {
    const mesh = o.mesh(circle)
    if (!mesh || followed.get(circle)?.mesh === mesh) return
    followed.get(circle)?.off()
    followed.set(circle, { mesh, off: mesh.on((from, m) => { try { heard(circle, from, m) } catch { /* what can't be used is passed over */ } }) })
  }

  return {
    follow,
    /** Makes these bytes there for one member to get. What it returns takes them away again. */
    offer(circle: Id, of: Print, to: Id, bytes: number, all: () => Promise<Uint8Array>): () => void {
      follow(circle)
      offers.set(`${of} ${to}`, { to, bytes, all })
      return () => { offers.delete(`${of} ${to}`) }
    },
    /** Gets it from a member, in pieces. It rejects if what came isn't what the fingerprint says, or it is too big. */
    get(circle: Id, from: Id, line: Line): { all: Promise<Uint8Array>; stop(): void } {
      follow(circle)
      const id = ++ids
      let stop = () => {}
      const all = new Promise<Uint8Array>((done, fail) => {
        if (!Number.isSafeInteger(line.bytes) || line.bytes < 0 || line.bytes > MOST) return fail(new Error("It is too big."))
        const g: Getting = { circle, from, line, count: piecesOf(line.bytes), have: new Map(), asked: new Map(), done, fail }
        getting.set(id, g)
        stop = () => { g.over = true; getting.delete(id); for (const off of g.asked.values()) off(); fail(new Error("stopped")) }
        want(id, g)
      })
      all.catch(() => {})
      return { all, stop: () => stop() }
    },
    /** The same, into a file: written beside it first, and moved there only once it is whole and right. */
    async into(circle: Id, from: Id, line: Line, file: string): Promise<void> {
      const all = await this.get(circle, from, line).all
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      const part = `${file}.part`
      const fd = openSync(part, "w", 0o600)
      try { writeSync(fd, all) } finally { closeSync(fd) }
      renameSync(part, file)
    },
    close() {
      for (const { off } of followed.values()) off()
      for (const g of getting.values()) { g.over = true; for (const off of g.asked.values()) off() }
      getting.clear()
    },
  }
}

/** A file as it goes on a line: its name, size and fingerprint. Nothing if it isn't there or is too big. */
export function lineOfFile(path: string, name: string, type: string, salt: string): { name: string; type: string; bytes: number; print: Print; salt: string } | undefined {
  try {
    const all = readFileSync(path)
    if (all.length > MOST) return
    return { name: name.replace(/[\\/\0]/g, "_").slice(-120), type, bytes: all.length, print: print(new Uint8Array(all), salt), salt }
  } catch { return }
}

export const removeFile = (file: string) => { try { rmSync(file, { force: true }) } catch { /* it wasn't there */ } }
