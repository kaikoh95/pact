// A meeting point of the attacker's own. It sees every packet and may do anything with them. Without a trick it only passes them on,
// which also makes it a stand-in that tests can watch and steer.
import { createHash } from "node:crypto"
import { createServer, type IncomingMessage } from "node:http"
import type { AddressInfo } from "node:net"
import { WebSocket, WebSocketServer } from "ws"
import { packet } from "./raw.ts"

/** What to pass on instead of a packet: each with the line it goes to. i counts packets in this direction, from 1. */
export type Trick = (packet: Buffer, i: number, line: number) => [line: number, packet: Buffer][]

export async function liar() {
  const http = createServer(), sockets = new WebSocketServer({ server: http, handleProtocols: () => "pact.1" })
  const phones = new Map<number, WebSocket>(), watchers = new Set<() => void>()
  const seen: Buffer[] = [], up: [line: number, packet: Buffer][] = [], down: [line: number, packet: Buffer][] = []
  const said: any[] = [], greetings: IncomingMessage[] = []
  let mac: WebSocket | undefined, count = 0, pings = 0, ups = 0, downs = 0
  const stir = () => { for (const look of watchers) look() }
  const state = {
    tricks: {} as { up?: Trick; down?: Trick },
    deaf: false, // hears nothing and answers nothing, as a line that died without a word
    mute: false, // never says that it knows a code
  }

  function toPhone(n: number, p: Buffer) { phones.get(n)?.send(p) }
  function toMac(n: number, p: Buffer) { mac?.send(packet(n, p)) }

  sockets.on("connection", (socket, request) => {
    if (request.url!.startsWith("/mac/")) {
      mac = socket
      greetings.push(request)
      socket.on("message", (data: Buffer, binary) => {
        if (state.deaf) return
        if (binary) {
          const n = data.readUInt32BE(0), p = data.subarray(4)
          seen.push(p)
          down.push([n, p])
          for (const [to, what] of (state.tricks.down ?? ((p, _, n) => [[n, p]]))(p, ++downs, n)) toPhone(to, what)
        } else if (String(data) === "?") {
          pings++
          socket.send("!")
        } else {
          const m = JSON.parse(String(data))
          said.push(m)
          if (m.once && !state.mute) socket.send(JSON.stringify({ once: m.once.print }))
          if (m.close !== undefined) phones.get(m.close)?.close(4401)
        }
        stir()
      })
      socket.send(JSON.stringify({ lines: [] }))
      return stir()
    }
    const n = ++count, pass = String(request.headers["sec-websocket-protocol"]).split(",")[1]!.trim()
    phones.set(n, socket)
    socket.on("message", (data: Buffer, binary) => {
      if (!binary) return void socket.send("!")
      seen.push(data)
      up.push([n, data])
      for (const [to, what] of (state.tricks.up ?? ((p, _, n) => [[n, p]]))(data, ++ups, n)) toMac(to, what)
      stir()
    })
    socket.on("close", () => {
      phones.delete(n)
      mac?.send(JSON.stringify({ gone: n }))
      stir()
    })
    mac?.send(JSON.stringify({ came: n, print: createHash("sha256").update(pass).digest("base64url") }))
    socket.send(mac ? "here" : "away")
    stir()
  })
  await new Promise<void>(done => http.listen(0, "127.0.0.1", done))

  return Object.assign(state, {
    at: `http://127.0.0.1:${(http.address() as AddressInfo).port}`,
    seen, up, down, said, greetings, toMac, toPhone,
    pings: () => pings,
    lines: () => [...phones.keys()],
    mac: () => mac,
    /** Says something to the Mac as the meeting point. */
    tell: (message: string | Buffer) => mac?.send(message),
    /** Waits until it has seen enough to make this true. */
    until(what: () => unknown) {
      if (what()) return Promise.resolve()
      return new Promise<void>(done => {
        const look = () => { if (what()) { watchers.delete(look); done() } }
        watchers.add(look)
      })
    },
    close() {
      for (const s of sockets.clients) s.terminate()
      http.close()
    },
  })
}
export type Liar = Awaited<ReturnType<typeof liar>>
