// Pictures, icons and recordings, each at an address nobody can guess, for as long as the service runs.
import { randomBytes } from "node:crypto"
import { closeSync, createReadStream, openSync, readSync, statSync } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import { extname, resolve } from "node:path"
import { pipeline } from "node:stream"
import { FILE_PIECE, type Found } from "../../sealed/src/files.ts"

const types: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".mp4": "video/mp4", ".json": "application/json" }
const typeOf = (path: string) => types[extname(path).toLowerCase()] ?? "application/octet-stream"

export function openFiles(): {
  address(path: string): string
  serve(request: IncomingMessage, response: ServerResponse): boolean
  piece(address: string, n: number): Found | undefined // for a window that can't ask by address
} {
  const addresses = new Map<string, string>() // path → address
  const paths = new Map<string, string>() // address → path
  return {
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
