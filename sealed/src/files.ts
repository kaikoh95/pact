// Files on a sealed line travel as kind 1, and only in pieces that were asked for. A browser asks with
// {id, get, piece, size?}. The answer is the id (4 bytes), the whole file's length (4 bytes), what kind of
// file it is (its length in 1 byte, then the words) and that piece.
export const FILE_PIECE = 128 * 1024 // small enough that what else is on the line waits little on a slow one
const NONE = 0xffffffff // there is no such thing

const text = new TextEncoder()

export const askForFile = (id: number, get: string, piece: number) => text.encode(JSON.stringify({ id, get, piece }))

export function readFileAsk(data: Uint8Array): { id: number; get: string; piece: number } | null {
  try {
    const { id, get, piece = 0 } = Object(JSON.parse(new TextDecoder().decode(data))) as Record<string, unknown>
    const count = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < NONE
    return count(id) && typeof get === "string" && count(piece) ? { id, get, piece } : null
  } catch {
    return null
  }
}

export type Found = { total: number; type: string; bytes: Uint8Array } // total and type are the whole file's

export function filePiece(id: number, found: Found | undefined): Uint8Array {
  const type = text.encode(found?.type ?? "")
  const out = new Uint8Array(9 + type.length + (found?.bytes.length ?? 0)), view = new DataView(out.buffer)
  view.setUint32(0, id)
  view.setUint32(4, found ? found.total : NONE)
  out[8] = type.length
  out.set(type, 9)
  if (found) out.set(found.bytes, 9 + type.length)
  return out
}

export function readFilePiece(data: Uint8Array): { id: number; total: number | undefined; type: string; bytes: Uint8Array } {
  const view = new DataView(data.buffer, data.byteOffset), total = view.getUint32(4), end = 9 + data[8]!
  return { id: view.getUint32(0), total: total === NONE ? undefined : total, type: new TextDecoder().decode(data.subarray(9, end)), bytes: data.subarray(end) }
}
