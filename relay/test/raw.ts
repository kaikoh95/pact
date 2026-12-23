// A Mac and a browser as bare sockets, to see exactly what the meeting point does.
import { randomBytes } from "node:crypto"
import { request } from "node:http"
import { ed25519 } from "@noble/curves/ed25519.js"
import { WebSocket } from "ws"
import { b64, meetOf, printOf } from "../../sealed/src/seal.ts"

export function macKeys() {
  const secret = ed25519.utils.randomSecretKey(), key = ed25519.getPublicKey(secret)
  return { secret, key, meet: b64(meetOf(key)) }
}
export type MacKeys = ReturnType<typeof macKeys>

export function authorization(keys: { key: Uint8Array; secret: Uint8Array }, host: string, meet: string, at = Date.now()) {
  return `Pact ${b64(keys.key)}.${at}.${b64(ed25519.sign(new TextEncoder().encode(`pact/1 meet ${host} ${meet} ${at}`), keys.secret))}`
}

export const newPass = () => b64(randomBytes(32))
export { printOf }

export type Peer = {
  ws: WebSocket
  protocol: string
  text(): Promise<string> // the next text message, in order
  json(): Promise<any>
  binary(): Promise<Buffer>
  closed: Promise<number> // as soon as the other side says so
  heard(): number // how many messages have come, of either kind
}

/** A socket, or the status it was refused with. */
export function dial(url: string, o: { protocols?: string[]; headers?: Record<string, string>; origin?: string } = {}): Promise<Peer | number> {
  const ws = new WebSocket(url, o.protocols ?? [], { headers: o.headers, origin: o.origin, perMessageDeflate: false })
  const queue = <T>() => {
    const had: T[] = [], want: ((value: T) => void)[] = []
    return { put: (value: T) => { const next = want.shift(); if (next) next(value); else had.push(value) }, take: () => new Promise<T>(done => had.length ? done(had.shift()!) : want.push(done)) }
  }
  const texts = queue<string>(), binaries = queue<Buffer>()
  let heard = 0
  ws.on("message", (data: Buffer, binary) => { heard++; if (binary) binaries.put(data); else texts.put(String(data)) })
  // Cloudflare's local tool ends the connection itself only ten seconds after it closes another line, so this hears the frame.
  const closed = new Promise<number>(done => ws.once("open", () => (ws as unknown as { _receiver: NodeJS.EventEmitter })._receiver.once("conclude", (code: number) => done(code))))
  return new Promise((done, fail) => {
    ws.once("unexpected-response", (_, response) => { done(response.statusCode!); ws.terminate() })
    ws.once("error", fail)
    ws.once("open", () => done({ ws, protocol: ws.protocol, text: texts.take, json: async () => JSON.parse(await texts.take()), binary: binaries.take, closed, heard: () => heard }))
  })
}

export async function open(url: string, o?: Parameters<typeof dial>[1]): Promise<Peer> {
  const peer = await dial(url, o)
  if (typeof peer === "number") throw new Error(`refused with ${peer}`)
  return peer
}

export const macDial = (local: { at: string; ws: string }, keys: MacKeys, header = authorization(keys, new URL(local.at).host, keys.meet)) =>
  dial(`${local.ws}/mac/${keys.meet}`, { headers: { authorization: header } })

export async function macOpen(local: { at: string; ws: string }, keys: MacKeys): Promise<Peer> {
  const peer = await macDial(local, keys)
  if (typeof peer === "number") throw new Error(`refused with ${peer}`)
  return peer
}

export const lineDial = (local: { at: string; ws: string }, meet: string, pass: string, origin = local.at) =>
  dial(`${local.ws}/line/${meet}`, { protocols: ["pact.1", pass], origin })

/** How a line was turned away: 403 at the door, or let in for a moment and closed, without a word either way. */
export async function refused(dialled: Promise<Peer | number>): Promise<number> {
  const got = await dialled
  if (typeof got === "number") return got
  const code = await got.closed
  if (got.heard()) throw new Error("it was told something first")
  return code
}

/** A program that gets a line and then never answers anything, not even a close. The status, or a way to hang up. */
export function stubborn(local: { at: string }, meet: string, pass: string): Promise<number | { hangUp(): void }> {
  return new Promise((done, fail) => {
    const r = request(`${local.at}/line/${meet}`, { headers: { connection: "Upgrade", upgrade: "websocket", origin: local.at, "sec-websocket-version": "13", "sec-websocket-key": randomBytes(16).toString("base64"), "sec-websocket-protocol": `pact.1, ${pass}` } })
    r.once("upgrade", (_, socket) => { socket.on("error", () => {}); socket.resume(); done({ hangUp: () => socket.destroy() }) })
    r.once("response", response => { response.resume(); done(response.statusCode!) })
    r.once("error", fail)
    r.end()
  })
}

/** An upgrade with the protocol header written by hand, for how different clients write it. Returns the status. */
export function upgrade(local: { at: string }, path: string, headers: Record<string, string>): Promise<number> {
  return new Promise((done, fail) => {
    const r = request(`${local.at}${path}`, { headers: { connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": randomBytes(16).toString("base64"), ...headers } })
    r.once("upgrade", (response, socket) => { socket.destroy(); done(response.statusCode!) })
    r.once("response", response => { response.resume(); done(response.statusCode!) })
    r.once("error", fail)
    r.end()
  })
}

export const packet = (line: number, data: Uint8Array | string) => {
  const head = Buffer.alloc(4)
  head.writeUInt32BE(line)
  return Buffer.concat([head, Buffer.from(data)])
}
