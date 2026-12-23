// The line to the windows: who is let in, what they watch and what they ask for.
import type { Server } from "node:http"
import { WebSocketServer, type WebSocket } from "ws"
import type { Commands, Tell } from "./contract.ts"
import { ours, type Door } from "./keys.ts"
import type { Views } from "./views.ts"

/** A failure whose words are plain and safe to show to the person. */
export class Sorry extends Error {
  override name = "Sorry"
}

export type Handlers = { [K in keyof Commands]: (details: Commands[K][0]) => Promise<Commands[K][1]> }

const MOST_SAID = 1024 * 1024 // no window has this much to say
const MOST_UNREAD = 32 * 1024 * 1024 // beyond this a window is not reading, and gets the views again when it comes back
const AT_ONCE = 50 // commands of one window under way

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

export function openLine(o: { server: Server; door: Door; views: Views; commands: Partial<Handlers> }): { close(): void; idle(): Promise<void> } {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MOST_SAID })
  const busy = new Set<Promise<void>>()

  function talk(ws: WebSocket) {
    const watching = new Map<string, () => void>()
    let welcome = false, asked = 0
    const late = setTimeout(() => ws.close(4401), 10_000)
    const tell = (message: Tell | { welcome: { key: string } }) => {
      if (ws.readyState !== ws.OPEN) return
      if (ws.bufferedAmount > MOST_UNREAD) return ws.terminate()
      ws.send(JSON.stringify(message))
    }

    function watch(wanted: unknown) {
      if (!isRecord(wanted)) return false
      const all = Object.entries(wanted)
      if (all.length > 100 || !all.every(([name, v]) => name.length <= 100 && Number.isSafeInteger(v) && (v as number) >= 0)) return false
      for (const [name, stop] of watching) if (!Object.hasOwn(wanted, name)) { stop(); watching.delete(name) }
      for (const [name, v] of all as [string, number][]) {
        const old = watching.get(name)
        // Already watched: all it has been sent is on its way, so it is sent again only if the window dropped it.
        if (old && v !== 0) continue
        // Join before leaving, so a live view isn't stopped and started in between.
        watching.set(name, o.views.watch(name, v, message => tell(message)))
        old?.()
      }
      return true
    }

    async function ask(id: number, name: string, details: unknown) {
      const command = Object.hasOwn(o.commands, name) ? o.commands[name as keyof Commands] as (details: unknown) => Promise<unknown> : undefined
      if (!command) return tell({ id, ok: false, why: "Not in this version yet" })
      if (!isRecord(details)) return tell({ id, ok: false, why: "Pact didn't understand that." })
      if (asked >= AT_ONCE) return tell({ id, ok: false, why: "Pact is still busy with the last things you asked. Try again in a moment." })
      asked++
      try {
        tell({ id, ok: true, got: await command(details) ?? null })
      } catch (error) {
        tell({ id, ok: false, why: words(error) })
      } finally {
        asked--
      }
    }

    ws.on("error", () => {}) // too much at once, or a broken line: it closes
    ws.on("close", () => {
      clearTimeout(late)
      for (const stop of watching.values()) stop()
      watching.clear()
    })
    ws.on("message", data => {
      if (ws.readyState !== ws.OPEN) return
      let message: unknown
      try { message = JSON.parse(String(data)) } catch { /* not for us */ }
      if (!welcome) {
        const let_in = isRecord(message) ? o.door.enter(message.hello) : null
        if (!let_in) return ws.close(4401)
        clearTimeout(late)
        welcome = true
        return tell({ welcome: let_in })
      }
      if (!isRecord(message)) return ws.close(1008)
      if (Object.hasOwn(message, "watch")) { if (!watch(message.watch)) ws.close(1008); return }
      if (!Number.isSafeInteger(message.id) || typeof message.do !== "string") return ws.close(1008)
      const work = ask(message.id as number, message.do, message.with)
      busy.add(work)
      void work.finally(() => busy.delete(work))
    })
  }

  o.server.on("upgrade", (request, socket, head) => {
    if (request.url !== "/line") return
    if (!ours(request)) { socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n"); return }
    sockets.handleUpgrade(request, socket, head, talk)
  })

  return {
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
