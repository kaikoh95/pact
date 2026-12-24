// The clean window's only way out: a small proxy of the service. A stranger's page is behind it, so it looks every name up
// itself and connects to exactly the address it looked at, never to one of this Mac or of the network around it.
import { lookup } from "node:dns/promises"
import { createServer, request, type IncomingMessage, type ServerResponse } from "node:http"
import { BlockList, connect, isIP, type AddressInfo, type Socket } from "node:net"
import { networkInterfaces } from "node:os"
import type { Duplex } from "node:stream"

const PORTS = new Set([80, 443])

// IPv4: everything that is not a host on the open internet.
const near = new BlockList()
for (const [address, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) near.addSubnet(address, bits, "ipv4")

// IPv6 the other way round: only global unicast is far, less what carries an IPv4 address inside it (Teredo, 6to4) and
// what is for documents. So ::1, fe80::, fc00::, NAT64 (64:ff9b::) and whatever is thought of next are near.
const global = new BlockList(), special = new BlockList(), mapped = new BlockList()
global.addSubnet("2000::", 3, "ipv6")
for (const [address, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) special.addSubnet(address, bits, "ipv6")
mapped.addSubnet("::ffff:0:0", 96, "ipv6")

/** This Mac's own addresses and the networks it stands in, as they are now: a home's IPv6 addresses are global ones. */
function ours() {
  const list = new BlockList()
  for (const one of Object.values(networkInterfaces()).flat()) {
    if (!one) continue
    const family = one.family === "IPv4" ? "ipv4" : "ipv6"
    list.addAddress(one.address, family)
    const bits = Number(one.cidr?.split("/")[1])
    if (bits >= (family === "ipv4" ? 8 : 32)) list.addSubnet(one.address, bits, family)
  }
  return list
}

/** Anything that isn't plainly an address far from here is near. */
export function isNear(address: string): boolean {
  const kind = isIP(address)
  if (!kind || address.includes("%")) return true
  const family = kind === 4 ? "ipv4" : "ipv6"
  if (ours().check(address, family)) return true
  if (kind === 4) return near.check(address, "ipv4")
  if (mapped.check(address, "ipv6")) {
    const [high, low] = new URL(`http://[${address}]`).hostname.slice(1, -1).split(":").slice(-2).map(part => parseInt(part, 16)) as [number, number]
    return isNear([high >> 8, high & 255, low >> 8, low & 255].join("."))
  }
  return !global.check(address, "ipv6") || special.check(address, "ipv6")
}

export type Doorway = { port: number; close(): void }

export async function openDoorway(o: {
  lookup?(name: string): Promise<string[]>
  /** For tests, which have no far server: where the connection to an address that passed really goes. */
  dial?(address: string, port: number): { host: string; port: number }
} = {}): Promise<Doorway> {
  const look = o.lookup ?? (async (name: string) => (await lookup(name, { all: true })).map(one => one.address))
  const dial = o.dial ?? ((host: string, port: number) => ({ host, port }))
  const open = new Set<Duplex>()
  let closed = false
  const keep = (socket: Duplex) => {
    if (closed) socket.destroy()
    open.add(socket)
    socket.on("error", () => socket.destroy())
    socket.on("close", () => open.delete(socket))
  }

  /** A connection to this host, or nothing: every address its name stands for has to be far. */
  async function reach(host: string, port: number): Promise<Socket | undefined> {
    if (!host || !PORTS.has(port)) return
    const all = isIP(host) ? [host] : await look(host).catch(() => [])
    if (!all.length || all.some(isNear)) return
    for (const address of all) {
      const out = await new Promise<Socket | undefined>(done => {
        const socket = connect(dial(address, port))
        keep(socket)
        socket.setTimeout(10_000, () => socket.destroy())
        socket.once("connect", () => { socket.setTimeout(0); done(socket) })
        socket.once("close", () => done(undefined))
      })
      if (out) return out
    }
  }

  async function tunnel({ url }: IncomingMessage, socket: Duplex, head: Buffer) {
    const [, host, port] = /^(\[[^\]]+\]|[^:[\]@/]+):(\d{1,5})$/.exec(url ?? "") ?? []
    const out = await reach(host?.replace(/^\[|\]$/g, "") ?? "", Number(port))
    if (!out) return socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
    socket.write("HTTP/1.1 200 OK\r\n\r\n")
    out.write(head)
    out.pipe(socket)
    socket.pipe(out)
    out.on("close", () => socket.destroy())
    socket.on("close", () => out.destroy())
  }

  async function forward(asked: IncomingMessage, reply: ServerResponse) {
    const no = () => reply.writeHead(403, { connection: "close" }).end()
    const url = URL.parse(asked.url ?? "")
    if (url?.protocol !== "http:" || url.username || url.password) return no()
    const out = await reach(url.hostname.replace(/^\[|\]$/g, ""), Number(url.port || 80))
    if (!out) return no()
    const headers = Object.fromEntries(Object.entries(asked.headers).filter(([name]) => !name.startsWith("proxy-") && name !== "connection"))
    // What a far site answers, or a request asks for, can be something Node throws on. Only this one exchange ends with it.
    const drop = () => { out.destroy(); reply.destroy() }
    try {
      const onward = request({ createConnection: () => out, method: asked.method, path: url.pathname + url.search, headers: { ...headers, host: url.host, connection: "close" } }, answer => {
        try {
          reply.writeHead(answer.statusCode ?? 502, answer.headers)
          answer.pipe(reply)
        } catch { drop() }
      })
      onward.on("error", drop)
      reply.on("close", () => out.destroy())
      asked.pipe(onward)
    } catch { drop() }
  }

  const server = createServer((asked, reply) => void forward(asked, reply).catch(() => reply.destroy()))
  server.on("connection", keep)
  server.on("connect", (asked, socket, head) => void tunnel(asked, socket, head).catch(() => socket.destroy()))
  await new Promise<void>((done, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", done) })
  return {
    port: (server.address() as AddressInfo).port,
    close() {
      closed = true
      server.close()
      for (const socket of open) socket.destroy()
    },
  }
}
