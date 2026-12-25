// The way to the Mac from a browser that isn't on it: one sealed line that browser.ts keeps and brings back.
// The page's own line runs over it, and pictures and recordings come down it in the pieces that are asked for.
import { useEffect, useSyncExternalStore } from "react"
import { write } from "../../../engine/src/record.ts"
import { open, type Paired } from "../../../sealed/src/browser.ts"
import { askForFile, readFilePiece, FILM_PART, type FilmAsk } from "../../../sealed/src/files.ts"
import { say, type Sealed } from "../../../sealed/src/seal.ts"
import { keep, kept } from "../../../sealed/src/keep.ts"
import { newSigning, signEntry, type Signing } from "../../../sealed/src/sign.ts"
import { again } from "../line.ts"
import { openPlayer } from "../look/player.ts"
import { comeBy, NoFilm, type Phone, type PieceOptions, type Wire } from "../wire.ts"
import { openDirect } from "./direct.ts"
import { openSoundBack } from "./sound.ts"
import { noticesFor } from "./notices.ts"

export type There = "looking" | "here" | "away" | "gone" | "removed"

const AT_ONCE = 2 // files on their way
const KEPT = 1024 * 1024 // a file longer than this is let go once nothing shows it
// Parts of recordings on their way, over all of them. More would make a tap wait behind them.
const PARTS = 2

/** A key for each circle, beside the one for this Mac. told: the Mac has heard of it. */
type CircleKeys = Record<string, Signing & { told?: true }>
type Kept = Paired & { circles?: CircleKeys }
const nonce = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("")

class Dropped extends Error {
  constructor() {
    super("The line dropped.")
  }
}

export function enter(mac: Paired): { there(): There; watch(changed: () => void): () => void } {
  let there: There = "looking"
  let line: Sealed | undefined
  let wire: Wire | undefined
  const watchers = new Set<() => void>()
  const stir = () => watchers.forEach((look) => look())

  // ---------- The page's words ----------

  function attach(to: Wire, sealed: Sealed) {
    sound.cameDirect() // a new line begins on the direct one, once that is open
    sealed.onmessage = (kind, data) => {
      if (kind === 0) to.onmessage?.(say(data))
      else if (kind === 1) arrived(data)
      else if (kind === 2) { sound.cameSealed(); to.onpicture?.(data, "line") }
      else if (kind === 3) void direct.heard(to, sealed, say(data))
      else if (kind === 4) for (const packet of sound.sealedSound(data)) to.onsound?.(packet)
    }
    sealed.onclose = () => {
      direct.close()
      if (line === sealed) line = undefined
      for (const piece of asked.values()) piece.reject(new Dropped())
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
      sound: (packet) => sound.send(packet),
      onsound: null,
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

  const direct = openDirect(() => sound.cameDirect())
  const sound = openSoundBack({ direct: () => direct.soundOver(), sealed: (message) => line?.send(4, message) })

  // ---------- Files ----------

  const asked = new Map<number, { resolve(data: Uint8Array): void; reject(why: Error): void }>()
  let ids = 0

  function arrived(data: Uint8Array) {
    const { id } = readFilePiece(data)
    asked.get(id)?.resolve(data)
    asked.delete(id)
  }

  function ask(url: string, i: number, film?: FilmAsk) {
    return new Promise<ReturnType<typeof readFilePiece>>((resolve, reject) => {
      if (!line) return reject(new Dropped())
      const id = ++ids
      asked.set(id, { resolve: (data) => resolve(readFilePiece(data)), reject })
      line.send(1, askForFile(id, url, i, film))
    })
  }

  // ---------- Recordings, by their pieces ----------

  let flying = 0
  const turns: { spare(): boolean; go(): void }[] = []
  const onLine = new Set<() => void>() // what waits for the next line

  function turn(spare: () => boolean) {
    return new Promise<void>((go) => {
      turns.push({ spare, go })
      next()
    })
  }
  function next() {
    while (flying < PARTS && turns.length) {
      const at = turns.findIndex((one) => !one.spare())
      flying++
      turns.splice(Math.max(0, at), 1)[0]!.go()
    }
  }

  /** One part of one piece, asked for again if the line drops before it comes. */
  async function part(url: string, i: number, film: FilmAsk, o: PieceOptions) {
    for (;;) {
      await turn(o.spare ?? (() => false))
      try {
        if (!line) await new Promise<void>((back) => onLine.add(back))
        o.signal?.throwIfAborted() // while it waited, it may have stopped being needed
        const found = await ask(url, i, film)
        if (found.total === undefined) throw new NoFilm("gone")
        if (!found.total) throw new NoFilm(found.type === "changed" || found.type === "gone" ? found.type : "broken")
        return { total: found.total, bytes: found.bytes.slice() }
      } catch (error) {
        if (!(error instanceof Dropped)) throw error
      } finally {
        flying--
        next()
      }
    }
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

  // ---------- A key for each circle ----------

  const circles: CircleKeys = { ...(mac as Kept).circles }
  /** Written beside this Mac's other keys, onto what is kept now. Without storage the key lasts as long as the page. */
  async function keepCircles() {
    if (mac.known) return // a friend has no part in a circle here, and what is kept for the same Mac in another role is not theirs
    try {
      const now = (await kept()).find((one) => one.meet === mac.meet) as Kept | undefined
      if (now) await keep({ ...now, circles: { ...now.circles, ...circles } } as Kept)
    } catch {
      // The next visit makes a new key, and tells the Mac of it.
    }
  }
  async function phone(circle: string): Promise<Phone> {
    if (!circles[circle]) {
      circles[circle] = newSigning()
      await keepCircles()
    }
    const mine = circles[circle]!
    return {
      key: mine.key,
      told: !!mine.told,
      heard: () => ((mine.told = true), keepCircles()),
      write: (log, by, body, seen) => write(log, nonce(), by, body, mine.secret, seen),
    }
  }

  comeBy({
    away: true,
    sign: (log, by, body) => signEntry(mac.sign, log, by, body),
    phone,
    notices: noticesFor(mac.meet),
    open: openWire,
    hello: () => ({ paired: true }),
    useFile(address) {
      useEffect(() => (address ? want(address) : undefined), [address])
      return useSyncExternalStore(subscribe, () => (address ? files.get(address)?.url : undefined))
    },
    async piece(url, i, size, o = {}) {
      const film = (at: number): FilmAsk => ({ size, part: at, ...(o.stamp && { stamp: o.stamp }) })
      const first = await part(url, i, film(0), o)
      const whole = new Uint8Array(first.total)
      const take = (bytes: Uint8Array<ArrayBuffer>, at: number) => {
        o.signal?.throwIfAborted()
        whole.set(bytes, at * FILM_PART)
        o.part?.(bytes)
      }
      take(first.bytes, 0)
      const rest = Array.from({ length: Math.ceil(first.total / FILM_PART) - 1 }, (_, at) => part(url, i, film(at + 1), o))
      for (const one of rest) one.catch(() => {}) // each is looked at in its turn
      for (const [at, one] of rest.entries()) take((await one).bytes, at + 1)
      return whole.buffer
    },
    play: openPlayer,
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
      for (const back of onLine) back()
      onLine.clear()
      pull()
    },
  })

  return { there: () => there, watch: subscribe }
}
