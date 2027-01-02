// A file another Mac of the person holds, read from here as if it were here: each part is fetched once, when it is
// wanted, over the lines between the Macs, and waits in a folder that is emptied at every start.
import { createHash } from "node:crypto"
import { mkdirSync, rmSync } from "node:fs"
import { open, type FileHandle } from "node:fs/promises"
import { join } from "node:path"
import { limits } from "../../engine/src/limits.ts"
import { FILE_PIECE } from "../../sealed/src/files.ts"

export type FarPart = { total: number; type: string; stamp: string; data: string }
export type FarFile = {
  name: string
  about(): Promise<{ size: number; type: string; stamp: string }>
  read(from: number, to: number): Promise<Uint8Array>
  /** All of it, as a file of this Mac. */
  whole(): Promise<string>
}
const AHEAD = 4

export function openFarFiles(o: { folder: string; part(mac: string, file: string, part: number): Promise<FarPart> }) {
  rmSync(o.folder, { recursive: true, force: true })
  const all = new Map<string, FarFile & { drop(): void }>()

  function make(mac: string, name: string): FarFile & { drop(): void } {
    const path = join(o.folder, createHash("sha256").update(`${mac} ${name}`).digest("hex").slice(0, 32))
    let parts = new Map<number, Promise<void>>(), file: Promise<FileHandle> | undefined, known: { size: number; type: string; stamp: string } | undefined
    const drop = () => {
      const old = file
      parts = new Map()
      file = known = undefined
      void old?.then(one => one.close()).catch(() => {})
      rmSync(path, { force: true })
    }
    async function fetch(n: number): Promise<void> {
      const mine = parts, got = await o.part(mac, name, n)
      if (mine !== parts) throw new Error("the file changed")
      if (known && known.stamp !== got.stamp) {
        drop()
        throw new Error("the file changed")
      }
      known = { size: got.total, type: got.type, stamp: got.stamp }
      mkdirSync(o.folder, { recursive: true, mode: 0o700 })
      file ??= open(path, "w+", 0o600)
      await (await file).write(Buffer.from(got.data, "base64"), 0, null, n * FILE_PIECE)
    }
    function part(n: number): Promise<void> {
      let one = parts.get(n)
      if (!one) {
        const mine = parts
        one = fetch(n)
        parts.set(n, one)
        one.catch(() => { if (mine.get(n) === one) mine.delete(n) })
      }
      return one
    }
    const about = async () => { if (!known) await part(0); return known! }
    async function upTo(from: number, to: number) {
      const last = Math.ceil(to / FILE_PIECE)
      for (let n = Math.floor(from / FILE_PIECE); n < last; n += AHEAD) await Promise.all(Array.from({ length: Math.min(AHEAD, last - n) }, (_, i) => part(n + i)))
    }
    return {
      name, about, drop,
      async read(from, to) {
        const { size } = await about(), end = Math.min(to, size)
        if (end <= from) return new Uint8Array()
        await upTo(from, end)
        const bytes = Buffer.alloc(end - from)
        await (await file!).read(bytes, 0, bytes.length, from)
        return bytes
      },
      async whole() {
        await upTo(0, (await about()).size)
        return path
      },
    }
  }

  return {
    file(mac: string, name: string): FarFile {
      const key = `${mac} ${name}`, one = all.get(key) ?? make(mac, name)
      all.delete(key)
      all.set(key, one)
      // What is let go is only fetched again when it is wanted.
      for (const [old, held] of all) {
        if (all.size <= limits.app.farFiles) break
        all.delete(old)
        held.drop()
      }
      return one
    },
    close() {
      for (const one of all.values()) one.drop()
      rmSync(o.folder, { recursive: true, force: true })
    },
  }
}
