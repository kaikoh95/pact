import { randomBytes } from "node:crypto"
import { closeSync, createReadStream, openSync, readSync, statSync } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import { extname, resolve } from "node:path"
import { pipeline, Readable } from "node:stream"
import { FILE_PIECE, FILM_PART, type FilmAsk, type Found } from "../../sealed/src/files.ts"
import type { FarFile } from "./far-files.ts"
import { openPieces, type Pieces } from "./pieces.ts"

const types: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".mp4": "video/mp4", ".json": "application/json", ".m4a": "audio/mp4" }
const typeOf = (path: string) => types[extname(path).toLowerCase()] ?? "application/octet-stream"

const FILMS = 4
const CUTS = 4
const no = (why: "gone" | "changed" | "broken"): Found => ({ total: 0, type: why, bytes: new Uint8Array() })
export const smallOf = (path: string) => `${path.replace(/\.mp4$/i, "")} small.mp4`
export const stampOf = (path: string) => {
  const stat = statSync(path, { throwIfNoEntry: false })
  return stat?.isFile() ? `${stat.size}-${Math.round(stat.mtimeMs)}` : undefined
}
type Open = { stamp: string; film: Promise<Pieces>; small?: Promise<Pieces | undefined>; smallStamp?: string; cuts: Map<number, Promise<Uint8Array>> }

export function openFiles(): {
  address(path: string): string
  serve(request: IncomingMessage, response: ServerResponse): boolean
  /** An address here for a file of another Mac of the person. */
  lend(file: () => FarFile, key: string): string
  piece(address: string, n: number): Found | Promise<Found | undefined> | undefined
  /** The same for another Mac of the person, which also hears when the file is another one. */
  part(address: string, n: number): (Found & { stamp: string }) | undefined
  film(address: string, piece: number, ask: FilmAsk): Promise<Found>
} {
  const addresses = new Map<string, string>()
  const paths = new Map<string, string>()
  const films = new Map<string, Open>()
  const far = new Map<string, () => FarFile>()

  function shut(one: Open) {
    for (const film of [one.film, one.small]) void film?.then(it => it?.close(), () => {})
  }

  function opened(path: string, stamp: string, from: Parameters<typeof openPieces>[0] = path): Open {
    let one = films.get(path)
    if (one && one.stamp !== stamp) shut(one)
    if (!one || one.stamp !== stamp) one = { stamp, film: openPieces(from), cuts: new Map() }
    films.delete(path)
    films.set(path, one)
    for (const [old, held] of films) {
      if (films.size <= FILMS) break
      films.delete(old)
      shut(held)
    }
    return one
  }

  async function smallFor(path: string, keys: number[]): Promise<Pieces | undefined> {
    const small = await openPieces(smallOf(path)).catch(() => undefined)
    if (small && small.keys.length === keys.length && small.keys.every((at, i) => Math.abs(at - keys[i]!) < 0.1)) return small
    small?.close()
    return
  }

  async function whole(path: string, stamp: string, i: number, size: FilmAsk["size"], from?: Parameters<typeof openPieces>[0]): Promise<{ type: string; bytes: Uint8Array }> {
    const one = opened(path, stamp, from), film = await one.film
    if (size === "about") {
      return { type: "application/json", bytes: Buffer.from(JSON.stringify({ type: film.type, seconds: film.seconds, keys: film.keys, stamp })) }
    }
    if (i >= film.keys.length) throw new RangeError("no such piece")
    if (size === "small") {
      const there = stampOf(smallOf(path))
      if (one.smallStamp !== there) {
        void one.small?.then(it => it?.close())
        one.small = there ? smallFor(path, film.keys) : undefined
        one.smallStamp = there
      }
      return { type: "video/h264", bytes: await (await one.small ?? film).first(i) }
    }
    let cut = one.cuts.get(i)
    if (!cut) {
      cut = film.piece(i)
      one.cuts.set(i, cut)
      for (const old of one.cuts.keys()) if (one.cuts.size > CUTS) one.cuts.delete(old)
    }
    return { type: "video/mp4", bytes: await cut }
  }

  return {
    async film(address, i, { size, part = 0, stamp }) {
      const lent = far.get(address)?.()
      const there = await lent?.about().catch(() => undefined)
      const path = lent ? address : paths.get(address)
      const now = lent ? there?.stamp : path ? stampOf(path) : undefined
      if (!path || !now || (there?.type ?? typeOf(path)) !== "video/mp4") return no("gone")
      if (stamp !== undefined && stamp !== now) return no("changed")
      try {
        const { type, bytes } = await whole(path, now, i, size, lent && { size: there!.size, read: lent.read })
        const from = part * FILM_PART
        return from < bytes.length ? { total: bytes.length, type, bytes: bytes.subarray(from, from + FILM_PART) } : no("broken")
      } catch (error) {
        const held = films.get(path)
        if (held && !(error instanceof RangeError)) { films.delete(path); shut(held) }
        return no("broken")
      }
    },
    address(path) {
      const full = resolve(path)
      let address = addresses.get(full)
      if (!address) {
        address = `/file/${randomBytes(32).toString("base64url")}`
        addresses.set(full, address)
        paths.set(address, full)
      }
      return address
    },
    lend(file, key) {
      const address = addresses.get(key) ?? `/file/${randomBytes(32).toString("base64url")}`
      addresses.set(key, address)
      far.set(address, file)
      return address
    },
    part(address, n) {
      const path = paths.get(address), found = path ? this.piece(address, n) as Found | undefined : undefined
      return found && { ...found, stamp: stampOf(path!)! }
    },
    piece(address, n) {
      const lent = far.get(address)?.()
      if (lent) return lent.about().then(async ({ size, type }) => ({ total: size, type, bytes: await lent.read(n * FILE_PIECE, (n + 1) * FILE_PIECE) })).catch(() => undefined)
      const path = paths.get(address)
      const stat = path ? statSync(path, { throwIfNoEntry: false }) : undefined
      const from = n * FILE_PIECE
      if (!path || !stat?.isFile() || from > 0 && from >= stat.size) return
      const bytes = Buffer.alloc(Math.min(FILE_PIECE, stat.size - from))
      const file = openSync(path, "r")
      try { return { total: stat.size, type: typeOf(path), bytes: bytes.subarray(0, readSync(file, bytes, 0, bytes.length, from)) } }
      finally { closeSync(file) }
    },
    serve(request, response) {
      const address = (request.url ?? "").split("?")[0]!
      if (!address.startsWith("/file/")) return false
      if (request.method !== "GET" && request.method !== "HEAD") { response.writeHead(405, { allow: "GET, HEAD" }).end(); return true }
      const lent = far.get(address)?.()
      if (lent) {
        void lent.about().then(({ size, type }) => give(request, response, size, type, (from, to) => Readable.from(readAhead(lent, from, to))), () => { response.writeHead(404).end() })
        return true
      }
      const path = paths.get(address)
      const stat = path ? statSync(path, { throwIfNoEntry: false }) : undefined
      if (!path || !stat?.isFile()) { response.writeHead(404).end(); return true }
      give(request, response, stat.size, typeOf(path), (start, end) => createReadStream(path, { start, end }))
      return true
    },
  }
}

const READ = 4 * FILE_PIECE
async function* readAhead(file: FarFile, from: number, to: number) {
  for (let at = from; at <= to; at += READ) yield await file.read(at, Math.min(at + READ, to + 1))
}

function give(request: IncomingMessage, response: ServerResponse, size: number, type: string, read: (from: number, to: number) => Readable): void {
  const headers: Record<string, string | number> = { "content-type": type, "accept-ranges": "bytes", "cache-control": "private, no-cache" }
  let from = 0, to = size - 1, status = 200
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "")
  if (range && (range[1] || range[2])) {
    from = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
    to = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
    if (from > to || from >= size) { response.writeHead(416, { "content-range": `bytes */${size}` }).end(); return }
    status = 206
    headers["content-range"] = `bytes ${from}-${to}/${size}`
  }
  headers["content-length"] = size ? to - from + 1 : 0
  response.writeHead(status, headers)
  if (request.method === "HEAD" || !size) response.end()
  else pipeline(read(from, to), response, () => {})
}
