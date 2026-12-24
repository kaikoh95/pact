// Pictures, icons and recordings, each at an address nobody can guess, for as long as the service runs.
import { randomBytes } from "node:crypto"
import { closeSync, createReadStream, openSync, readSync, statSync } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import { extname, resolve } from "node:path"
import { pipeline } from "node:stream"
import { FILE_PIECE, FILM_PART, type FilmAsk, type Found } from "../../sealed/src/files.ts"
import { openPieces, type Pieces } from "./pieces.ts"

const types: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".mp4": "video/mp4", ".json": "application/json", ".m4a": "audio/mp4" }
const typeOf = (path: string) => types[extname(path).toLowerCase()] ?? "application/octet-stream"

const FILMS = 4 // films held open
const CUTS = 4 // pieces of one that are kept while their parts are taken
const no = (why: "gone" | "changed" | "broken"): Found => ({ total: 0, type: why, bytes: new Uint8Array() })
/** A second, smaller copy that a recording may have, with fresh pictures at the same places. */
export const smallOf = (path: string) => `${path.replace(/\.mp4$/i, "")} small.mp4`
const stampOf = (path: string) => {
  const stat = statSync(path, { throwIfNoEntry: false })
  return stat?.isFile() ? `${stat.size}-${Math.round(stat.mtimeMs)}` : undefined
}
type Open = { stamp: string; film: Promise<Pieces>; small?: Promise<Pieces | undefined>; smallStamp?: string; cuts: Map<number, Promise<Uint8Array>> }

export function openFiles(): {
  address(path: string): string
  serve(request: IncomingMessage, response: ServerResponse): boolean
  piece(address: string, n: number): Found | undefined // for a window that can't ask by address
  film(address: string, piece: number, ask: FilmAsk): Promise<Found> // the same for a recording, by its own pieces
} {
  const addresses = new Map<string, string>() // path → address
  const paths = new Map<string, string>() // address → path
  const films = new Map<string, Open>() // by path, the last used at the end

  function shut(one: Open) {
    for (const film of [one.film, one.small]) void film?.then(it => it?.close(), () => {})
  }

  /** The film as it is on the disk now: one that was changed is opened anew. */
  function opened(path: string, stamp: string): Open {
    let one = films.get(path)
    if (one && one.stamp !== stamp) shut(one)
    if (!one || one.stamp !== stamp) one = { stamp, film: openPieces(path), cuts: new Map() }
    films.delete(path)
    films.set(path, one)
    for (const [old, held] of films) {
      if (films.size <= FILMS) break
      films.delete(old)
      shut(held)
    }
    return one
  }

  /** The small copy, if it is there and is this film's. */
  async function smallFor(path: string, keys: number[]): Promise<Pieces | undefined> {
    const small = await openPieces(smallOf(path)).catch(() => undefined)
    if (small && small.keys.length === keys.length && small.keys.every((at, i) => Math.abs(at - keys[i]!) < 0.1)) return small
    small?.close()
    return
  }

  async function whole(path: string, stamp: string, i: number, size: FilmAsk["size"]): Promise<{ type: string; bytes: Uint8Array }> {
    const one = opened(path, stamp), film = await one.film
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
      const path = paths.get(address)
      const now = path ? stampOf(path) : undefined
      if (!path || !now || typeOf(path) !== "video/mp4") return no("gone")
      if (stamp !== undefined && stamp !== now) return no("changed")
      try {
        const { type, bytes } = await whole(path, now, i, size)
        const from = part * FILM_PART
        return from < bytes.length ? { total: bytes.length, type, bytes: bytes.subarray(from, from + FILM_PART) } : no("broken")
      } catch (error) {
        // What couldn't be read is opened anew the next time.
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
    piece(address, n) {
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
      const path = paths.get(address)
      const stat = path ? statSync(path, { throwIfNoEntry: false }) : undefined
      if (!path || !stat?.isFile()) { response.writeHead(404).end(); return true }
      const size = stat.size
      const headers: Record<string, string | number> = { "content-type": typeOf(path), "accept-ranges": "bytes", "cache-control": "private, no-cache" }
      let from = 0, to = size - 1, status = 200
      const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "")
      if (range && (range[1] || range[2])) {
        from = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
        to = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
        if (from > to || from >= size) { response.writeHead(416, { "content-range": `bytes */${size}` }).end(); return true }
        status = 206
        headers["content-range"] = `bytes ${from}-${to}/${size}`
      }
      headers["content-length"] = size ? to - from + 1 : 0
      response.writeHead(status, headers)
      if (request.method === "HEAD" || !size) response.end()
      else pipeline(createReadStream(path, { start: from, end: to }), response, () => {}) // a window that goes away is not a fault
      return true
    },
  }
}
