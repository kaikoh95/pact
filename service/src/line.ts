// The line to the windows: who is let in, what they watch and what they ask for. A window on the Mac comes over a
// WebSocket. A paired browser comes over a sealed line, and is told and may ask only what reach.ts allows it.
import { limits } from "../../engine/src/limits.ts"
import type { Calls } from "./call.ts"
import type { Server } from "node:http"
import { WebSocketServer, type WebSocket } from "ws"
import { filePiece, readFileAsk } from "../../sealed/src/files.ts"
import type { Commands, Tell } from "./contract.ts"
import type { openFiles } from "./files.ts"
import { ours, type Door } from "./keys.ts"
import { COMMANDS, everything, type Reach } from "./reach.ts"
import { SOUND } from "./sound.ts"
import type { Views } from "./views.ts"
import type { Viewing } from "./viewing.ts"

/** A failure whose words are plain and safe to show to the person. */
export class Sorry extends Error {
  override name = "Sorry"
}

/** Words that are too long are turned down with what they are and how much fits. */
export function fits(value: unknown, most: number, what: string): void {
  if (typeof value === "string" && value.length > most) throw new Sorry(`${what} is too long. Up to ${most.toLocaleString("en-US")} letters fit.`)
}

export type Handlers = { [K in keyof Commands]: (details: Commands[K][0]) => Promise<Commands[K][1]> }

const MOST_SAID = limits.app.saidBytes // no window has this much to say
const MOST_UNREAD = limits.app.unreadBytes // beyond this a window is not reading, and gets the views again when it comes back
const AT_ONCE = limits.app.commandsAtOnce // commands of one window under way
const AT_THE_MAC = "You can do that only on your Mac."
const BY_ITSELF = ["live", "look", "notices"] // commands a page also sends with nobody there

/** What carries one window's words. The line sets the four that begin with "on"; whoever carries them calls them. */
export type Wire = {
  send(text: string): void
  file?(data: Uint8Array): void // only where a file can't be fetched by its address
  picture?(piece: Uint8Array): void // of a live picture
  signal?(text: string): void // about a direct line: only for a window that isn't on this Mac
  sound?(message: Uint8Array): void // of a call
  together?: number // how many packets of sound go in one message of this line. Unless said, one
  spread?(bits: number): void // keep what isn't sound to this many bits a second, or with 0 as fast as it goes
  onsound?: (message: Uint8Array) => void
  onpicture?: (data: Buffer) => void
  onsignal?: (text: string) => void
  readonly behind: boolean // it hasn't taken what it was sent: views wait until it has
  close(code: number): void
  enter(hello: unknown): { key: string } | null
  onmessage(text: string): void
  onfile(data: Uint8Array): void
  ondrain(): void
  onclose(): void
}

/** The addresses of files anywhere in what a window is told. */
function addresses(value: unknown, into: Set<string>) {
  if (typeof value === "string") { if (value.startsWith("/file/")) into.add(value) }
  else if (typeof value === "object" && value !== null) for (const one of Object.values(value)) addresses(one, into)
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** The words for a failure. What went wrong inside is never shown: it could hold something the person wrote. */
export function words(error: unknown): string {
  if (error instanceof Sorry) return error.message
  const { code, errcode } = (error ?? {}) as { code?: unknown; errcode?: number }
  const kind = errcode! & 0xff // SQLite's own, without the detail
  if (code === "ENOSPC" || kind === 13) return "Your Mac is out of space. Free some up, then try again."
  if (kind === 8 || kind === 10 || kind === 14) return "Pact can't write to its folder on this Mac. Check that the disk is there and has room."
  console.error(`Pact: a command failed: ${error instanceof Error ? error.name : "unknown"} ${typeof code === "string" ? code : ""}`)
  return "Something went wrong in Pact. Try again."
}

export function openLine(o: {
  server: Server; door: Door; views: Views; commands: Partial<Handlers>; files?: ReturnType<typeof openFiles>
  viewing?: Viewing // "live" and what comes with it, which belong to the window that asked
  calls?: Pick<Calls, "window" | "gone">
  seen?(window: object, showing: boolean, mac: boolean): void // whether a window shows Pact's pages now
  came?(): void // something was done in a window of the Mac's own: the person is there
}): { close(): void; idle(): Promise<void>; serve(wire: Wire, reach: Reach, own?: Partial<Handlers>, who?: string): void } {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MOST_SAID })
  const busy = new Set<Promise<void>>()

  /** own: commands that mean this window and no other. */
  function talk(wire: Wire, reach: Reach, more: Partial<Handlers> = {}, mac = false, who?: string) {
    const viewer = o.viewing?.(wire, reach)
    const own: Partial<Handlers> = { ...more, ...(viewer && who !== undefined && o.calls?.window(who, viewer)) }
    const watching = new Map<string, () => void>()
    const stale = new Set<string>() // views with changes that weren't sent: the next one sent is whole
    const shown = new Set<string>() // the files it has been told of
    let welcome = false, asked = 0, gone = false
    let on: string | undefined // the views it last watched, by name
    const late = setTimeout(() => wire.close(4401), 10_000)

    const tell = (message: Tell | { welcome: { key: string } }) => { if (!gone) wire.send(JSON.stringify(message)) }

    function show(message: Tell, value: unknown) {
      if (!("view" in message)) return tell(message)
      const name = message.view
      if (wire.behind) return void stale.add(name)
      const seen = reach.show(name, value)
      let out = message
      if (seen !== value) out = { view: name, v: message.v, all: seen }
      else if (stale.has(name) && !("all" in message)) return
      stale.delete(name)
      if (wire.file) addresses("all" in out ? out.all : out.set, shown)
      tell(out)
    }

    /** Watches one view, sending it whole if have is 0. */
    function start(name: string, have: number) {
      const old = watching.get(name)
      // Join before leaving, so a live view isn't stopped and started in between.
      watching.set(name, o.views.watch(name, have, (message, value) => show(message, value)))
      old?.()
      // One that missed nothing is sent nothing, but it still has the addresses it was told of before.
      if (wire.file) addresses(reach.show(name, o.views.value(name)), shown)
    }

    function watch(wanted: unknown) {
      if (!isRecord(wanted)) return false
      const all = Object.entries(wanted)
      if (all.length > 100 || !all.every(([name, v]) => name.length <= 100 && Number.isSafeInteger(v) && (v as number) >= 0)) return false
      for (const [name, stop] of watching) if (!Object.hasOwn(wanted, name)) { stop(); watching.delete(name); stale.delete(name) }
      for (const [name, v] of all as [string, number][]) {
        if (!reach.view(name)) { tell({ view: name, v: 1, all: null }); continue }
        // Already watched: all it has been sent is on its way, so it is sent again only if the window dropped it.
        if (watching.has(name) && v !== 0) continue
        start(name, v)
      }
      return true
    }

    async function ask(id: number, name: string, details: unknown) {
      const command = name === "live" && viewer ? (details: unknown) => viewer.live(details as Commands["live"][0])
        // a friend's finger is their own command, and names its picture in the same way
        : name === "touch" && own.touch ? (details: unknown) => (own.touch as (details: unknown, seen: number | undefined) => Promise<void>)(details, viewer?.drawn((details as { picture?: unknown }).picture))
        : Object.hasOwn(own, name) ? own[name as keyof Commands] as (details: unknown) => Promise<unknown>
        // A finger names the picture it was on by this line's own number for it.
        : name === "touch" && o.commands.touch ? (details: unknown) => (o.commands.touch as (details: unknown, seen: number | undefined) => Promise<void>)(details, viewer?.drawn((details as { picture?: unknown }).picture))
        : Object.hasOwn(o.commands, name) ? o.commands[name as keyof Commands] as (details: unknown) => Promise<unknown> : undefined
      // what this window may never ask says so, whether or not this version has it
      if (!command && Object.hasOwn(COMMANDS, name) && !reach.may(name as keyof Commands, isRecord(details) ? details : {})) return tell({ id, ok: false, why: reach.no?.() ?? AT_THE_MAC })
      if (!command) return tell({ id, ok: false, why: "Not in this version yet" })
      if (!isRecord(details)) return tell({ id, ok: false, why: "Pact didn't understand that." })
      if (!reach.may(name as keyof Commands, details)) return tell({ id, ok: false, why: reach.no?.() ?? AT_THE_MAC })
      if (asked >= AT_ONCE) return tell({ id, ok: false, why: "Pact is still busy with the last things you asked. Try again in a moment." })
      if (mac && !BY_ITSELF.includes(name)) o.came?.()
      asked++
      try {
        tell({ id, ok: true, got: await command(details) ?? null })
      } catch (error) {
        tell({ id, ok: false, why: words(error) })
      } finally {
        asked--
      }
    }

    /** A fault here ends this window and nothing else. Its words could hold what was said, so only its kind is printed. */
    function failed(error: unknown) {
      console.error(`Pact: a window's message couldn't be used: ${error instanceof Error ? error.name : "unknown"}`)
      try { wire.close(1011) } catch { /* gone already */ }
    }
    const under = (work: Promise<void>) => {
      const safe = work.catch(failed)
      busy.add(safe)
      void safe.finally(() => busy.delete(safe))
    }

    function heard(text: string) {
      let message: unknown
      try { message = JSON.parse(text) } catch { /* not for us */ }
      if (!welcome) {
        const let_in = isRecord(message) ? wire.enter(message.hello) : null
        if (!let_in) return wire.close(4401)
        clearTimeout(late)
        welcome = true
        return tell({ welcome: let_in })
      }
      if (!isRecord(message)) return wire.close(1008)
      if (Object.hasOwn(message, "watch")) {
        if (!watch(message.watch)) return wire.close(1008)
        // The layer over other apps isn't a page: it shows while Pact works, whether anybody is there or not.
        const names = [...watching.keys()].sort().join("\n")
        const shows = message.hidden !== true && [...watching.keys()].some(name => name !== "stage")
        if (mac && shows && on !== undefined && on !== names) o.came?.() // somebody went to another page
        on = names
        return o.seen?.(wire, shows, mac)
      }
      if (!Number.isSafeInteger(message.id) || typeof message.do !== "string") return wire.close(1008)
      under(ask(message.id as number, message.do, message.with))
    }

    wire.onmessage = text => { try { heard(text) } catch (error) { failed(error) } }
    wire.onfile = data => {
      try {
        const wanted = welcome ? readFileAsk(data) : null
        if (!wanted) return wire.close(1008)
        const { id, get, piece, size, part, stamp } = wanted
        const may = shown.has(get)
        if (size === undefined) return wire.file?.(filePiece(id, may ? o.files?.piece(get, piece) : undefined))
        under((async () => {
          const found = may ? await o.files?.film(get, piece, { size, part, stamp }) : undefined
          if (!gone) wire.file?.(filePiece(id, found))
        })())
      } catch (error) { failed(error) }
    }
    wire.onpicture = data => { try { if (welcome) viewer?.heard(data) } catch (error) { failed(error) } }
    wire.onsound = message => { try { if (welcome) viewer?.sounded(message) } catch (error) { failed(error) } }
    wire.onsignal = text => { try { if (welcome) viewer?.signal(text) } catch (error) { failed(error) } }
    wire.ondrain = () => {
      try {
        viewer?.drained()
        for (const name of [...stale]) {
          if (wire.behind) return
          if (watching.has(name)) start(name, 0)
        }
      } catch (error) { failed(error) }
    }
    wire.onclose = () => {
      gone = true
      o.seen?.(wire, false, mac)
      if (viewer) o.calls?.gone(viewer)
      viewer?.close()
      clearTimeout(late)
      for (const stop of watching.values()) stop()
      watching.clear()
    }
  }

  /** A window on the Mac. */
  function local(ws: WebSocket) {
    const wire: Wire = {
      behind: false,
      send(text) {
        if (ws.readyState !== ws.OPEN) return
        if (ws.bufferedAmount > MOST_UNREAD) return ws.terminate()
        ws.send(text)
      },
      picture: piece => { if (ws.readyState === ws.OPEN) ws.send(piece) },
      sound: packet => { if (ws.readyState === ws.OPEN) ws.send(Buffer.concat([Buffer.of(SOUND), packet])) },
      close: code => ws.close(code),
      enter: hello => o.door.enter(hello),
      onmessage: () => {}, onfile: () => {}, ondrain: () => {}, onclose: () => {},
    }
    talk(wire, everything, {}, true, "mac")
    ws.on("error", () => {}) // too much at once, or a broken line: it closes
    ws.on("close", () => wire.onclose())
    ws.on("message", (data, binary) => {
      if (ws.readyState !== ws.OPEN) return
      // What is said about a picture is 4 bytes at most, so sound can't be taken for it.
      if (binary) (data as Buffer).length > 4 && (data as Buffer)[0] === SOUND ? wire.onsound?.((data as Buffer).subarray(1)) : wire.onpicture?.(data as Buffer)
      else wire.onmessage(String(data))
    })
  }

  o.server.on("upgrade", (request, socket, head) => {
    if (request.url !== "/line") return
    if (!ours(request)) { socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n"); return }
    sockets.handleUpgrade(request, socket, head, local)
  })

  return {
    serve: (wire, reach, own, who) => talk(wire, reach, own, false, who),
    close() {
      for (const ws of sockets.clients) {
        const silent = setTimeout(() => ws.terminate(), 500) // one that doesn't answer is not waited for
        ws.once("close", () => clearTimeout(silent))
        ws.close(1001)
      }
      sockets.close()
    },
    async idle() {
      while (busy.size) await Promise.allSettled([...busy])
    },
  }
}
