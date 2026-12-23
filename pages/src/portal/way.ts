// The way to the Mac from a browser that isn't on it: one sealed line that browser.ts keeps and brings back.
// The page's own line runs over it, and pictures and recordings come down it in the pieces that are asked for.
import { useEffect, useSyncExternalStore } from "react"
import { open, type Paired } from "../../../sealed/src/browser.ts"
import { askForFile, readFilePiece } from "../../../sealed/src/files.ts"
import { say, type Sealed } from "../../../sealed/src/seal.ts"
import { again } from "../line.ts"
import { comeBy, type Wire } from "../wire.ts"
import { openDirect } from "./direct.ts"

export type There = "looking" | "here" | "away" | "gone" | "removed"

const AT_ONCE = 2 // files on their way
const KEPT = 1024 * 1024 // a file longer than this is let go once nothing shows it

export function enter(mac: Paired): { there(): There; watch(changed: () => void): () => void } {
  let there: There = "looking"
  let line: Sealed | undefined
  let wire: Wire | undefined
  const watchers = new Set<() => void>()
  const stir = () => watchers.forEach((look) => look())

  // ---------- The page's words ----------

  function attach(to: Wire, sealed: Sealed) {
    sealed.onmessage = (kind, data) => {
      if (kind === 0) to.onmessage?.(say(data))
      else if (kind === 1) arrived(data)
      else if (kind === 2) to.onpicture?.(data, "line")
      else if (kind === 3) void direct.heard(to, sealed, say(data))
    }
    sealed.onclose = () => {
      direct.close()
      if (line === sealed) line = undefined
      for (const piece of asked.values()) piece.reject(new Error("The line dropped."))
      asked.clear()
      if (wire === to) wire = undefined
      to.onclose?.({ code: 1006 })
    }
    to.onopen?.()
  }

  /** The page's next line: it opens as soon as there is a sealed one, and ends with it. */
  function openWire(): Wire {
    let bound: Sealed | undefined
    const next: Wire = {
      send: (text) => bound?.send(0, text),
      quick: (text) => bound?.send(0, text),
      onopen: null,
      onmessage: null,
      onclose: null,
      close: () => bound?.close(),
      picture: (message, over) => (over === "direct" ? direct.send(message) : bound?.send(2, message)),
      onpicture: null,
    }
    wire = next
    const join = () => {
      if (wire !== next || bound || !line) return
      bound = line
      attach(next, line)
    }
    waiting = join
    queueMicrotask(join)
    return next
  }
  let waiting = () => {}

  const direct = openDirect()

  // ---------- Files ----------

  const asked = new Map<number, { resolve(data: Uint8Array): void; reject(why: Error): void }>()
  let ids = 0

  function arrived(data: Uint8Array) {
    const { id } = readFilePiece(data)
    asked.get(id)?.resolve(data)
    asked.delete(id)
  }

  function ask(url: string, i: number) {
    return new Promise<ReturnType<typeof readFilePiece>>((resolve, reject) => {
      if (!line) return reject(new Error("The line dropped."))
      const id = ++ids
      asked.set(id, { resolve: (data) => resolve(readFilePiece(data)), reject })
      line.send(1, askForFile(id, url, i))
    })
  }

  // gone: the Mac has no such file. Asking again at once would be asking without end.
  type File = { users: number; url?: string; size: number; loading?: boolean; gone?: boolean }
  const files = new Map<string, File>()
  let loading = 0

  async function load(address: string, file: File) {
    file.loading = true
    loading++
    try {
      const first = await ask(address, 0)
      if (first.total === undefined) return void (file.gone = true)
      const parts = [first.bytes.slice()]
      for (let i = 1, had = first.bytes.length; had < first.total && file.users; i++) {
        const next = await ask(address, i)
        if (next.total === undefined || !next.bytes.length) return void (file.gone = true) // or it got shorter
        parts.push(next.bytes.slice())
        had += next.bytes.length
      }
      if (!file.users) return
      file.size = first.total
      file.url = URL.createObjectURL(new Blob(parts, { type: first.type }))
      stir()
    } catch {
      // The line dropped: it is asked for again on the next one.
    } finally {
      file.loading = false
      loading--
      pull()
    }
  }

  function pull() {
    if (!line) return
    for (const [address, file] of files) {
      if (loading >= AT_ONCE) return
      if (file.users && !file.url && !file.loading && !file.gone) void load(address, file)
    }
  }

  function want(address: string) {
    const file = files.get(address) ?? { users: 0, size: 0 }
    files.set(address, file)
    file.users++
    file.gone = false // wanted anew
    pull()
    return () => {
      if (--file.users || file.url && file.size <= KEPT) return
      if (file.url) URL.revokeObjectURL(file.url)
      files.delete(address)
    }
  }

  const subscribe = (changed: () => void) => {
    watchers.add(changed)
    return () => void watchers.delete(changed)
  }

  comeBy({
    away: true,
    open: openWire,
    hello: () => ({ paired: true }),
    useFile(address) {
      useEffect(() => (address ? want(address) : undefined), [address])
      return useSyncExternalStore(subscribe, () => (address ? files.get(address)?.url : undefined))
    },
    async piece(url, i) {
      const found = await ask(url, i)
      if (found.total === undefined) throw new Error("That file isn’t there.")
      return found.bytes.slice().buffer
    },
  })

  open(mac, {
    state(next) {
      there = next
      stir()
    },
    ready(sealed) {
      line = sealed
      // Until the page's line takes it over, its end is all there is to hear.
      sealed.onclose = () => { if (line === sealed) line = undefined }
      for (const file of files.values()) file.gone = false // a new line: it may be there now
      again() // the page's line may be resting between two tries
      waiting()
      pull()
    },
  })

  return { there: () => there, watch: subscribe }
}
