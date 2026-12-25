// The line to the Mac's hands. One pair at a time, and each request is answered once or not at all.
import type { Server } from "node:http"
import { WebSocketServer, type WebSocket } from "ws"
import type { Do, Told } from "./hand.ts"
import { sameSecret, ours } from "./keys.ts"
import { Sorry } from "./line.ts"

export class Away extends Sorry {
  override name = "Away"
  constructor() { super("The Pact app has to be open for that.") }
}
export class TooLong extends Sorry {
  override name = "TooLong"
  constructor() { super("Your Mac took too long to answer. Try again.") }
}

// Every kind there is. The compiler says so when one is missing.
const toldKinds: Record<Told["told"], true> = { touched: true, switches: true, changed: true, front: true, gone: true, opened: true, usable: true, covered: true, awake: true, recordingEnded: true, downloaded: true }
const BIGGEST = 32 * 1024 * 1024 // a picture of a large screen is a few MB

export type Hands = {
  readonly here: boolean
  readonly mac: { name: string; system: string } | undefined // as it said hello
  onTold(listen: (told: Told) => void): () => void
  onHere(listen: (here: boolean) => void): () => void
  onPicture(listen: (picture: Buffer) => void): () => void // of the live window, as hand.ts lays it out
  /** Rejects with Away, TooLong, the hands' own words, or the signal's reason. One that ran out of time may still have happened. */
  ask<K extends keyof Do>(what: K, details: Do[K][0], o?: { signal?: AbortSignal; ms?: number }): Promise<Do[K][1]>
  close(): void
}

type Waiting = { done(got: unknown): void; fail(error: unknown): void }

export function openHands(server: Server, secret: string): Hands {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: BIGGEST })
  const told = new Set<(told: Told) => void>()
  const presence = new Set<(here: boolean) => void>()
  const pictures = new Set<(picture: Buffer) => void>()
  const waiting = new Map<number, Waiting>()
  const matches = sameSecret(secret)
  let pair: WebSocket | undefined, mac: Hands["mac"], last = 0

  function lose() {
    const lost = [...waiting.values()]
    waiting.clear()
    pair = undefined
    mac = undefined
    for (const one of lost) one.fail(new Away())
  }

  function heard(message: any) {
    if (typeof message?.told === "string") {
      if (Object.hasOwn(toldKinds, message.told)) for (const listen of told) listen(message as Told)
      return
    }
    const one = waiting.get(message?.id)
    if (!one) return // late, repeated or made up
    if (message.ok === true) one.done(message.got)
    else one.fail(new Sorry(typeof message.why === "string" ? message.why : "Your Mac couldn't do that."))
  }

  server.on("upgrade", (request, socket, head) => {
    if (request.url !== "/hand") return
    if (!ours(request)) { socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n"); return }
    sockets.handleUpgrade(request, socket, head, ws => {
      const late = setTimeout(() => ws.terminate(), 10_000)
      ws.on("error", () => {})
      ws.on("close", () => {
        clearTimeout(late)
        if (pair !== ws) return
        lose()
        for (const listen of presence) listen(false)
      })
      ws.on("message", (data, binary) => {
        if (binary && pair === ws) return void pictures.forEach(one => one(data as Buffer))
        const big = (data as Buffer).length
        if (pair !== ws && big > 4096) return ws.close(4401)
        let message: any
        try { message = JSON.parse(String(data)) } catch { if (pair !== ws) ws.close(4401); return }
        if (pair === ws) return heard(message)
        const hello = message?.hello
        if (typeof hello?.secret !== "string" || !matches(hello.secret)) return ws.close(4401)
        clearTimeout(late)
        const old = pair
        lose()
        old?.close(4409)
        pair = ws
        mac = { name: String(hello.mac ?? "").slice(0, 200), system: String(hello.system ?? "").slice(0, 40) }
        for (const listen of presence) listen(true)
      })
    })
  })

  const listen = <T>(set: Set<T>, one: T) => { set.add(one); return () => { set.delete(one) } }

  return {
    get here() { return !!pair },
    get mac() { return mac },
    onTold: one => listen(told, one),
    onHere: one => listen(presence, one),
    onPicture: one => listen(pictures, one),
    ask(what, details, o = {}) {
      return new Promise((resolve, reject) => {
        if (o.signal?.aborted) return reject(o.signal.reason)
        if (!pair) return reject(new Away())
        const id = ++last
        const end = () => { clearTimeout(timer); o.signal?.removeEventListener("abort", abort); waiting.delete(id) }
        const one: Waiting = { done: got => { end(); resolve(got as never) }, fail: error => { end(); reject(error) } }
        const abort = () => one.fail(o.signal!.reason)
        const timer = setTimeout(() => one.fail(new TooLong()), o.ms ?? 30_000)
        o.signal?.addEventListener("abort", abort)
        waiting.set(id, one)
        pair.send(JSON.stringify({ id, do: what, with: details }))
      })
    },
    close() {
      const old = pair
      lose()
      old?.terminate()
      sockets.close()
    },
  }
}
