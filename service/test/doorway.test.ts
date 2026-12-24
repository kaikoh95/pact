// The clean window's only way out. A stranger's page tries to get from it to this Mac and the network around it.
import assert from "node:assert/strict"
import { createServer } from "node:http"
import { connect, createServer as createTcp, type AddressInfo, type Socket } from "node:net"
import { networkInterfaces } from "node:os"
import { after, test } from "node:test"
import { isNear, openDoorway } from "../src/doorway.ts"

const closing: (() => void)[] = []
after(() => closing.forEach(one => one()))

/** A server that counts who got as far as connecting. */
async function server(answer = "far") {
  let connections = 0
  const sockets = new Set<Socket>()
  const one = createServer((request, reply) => reply.end(`${answer} ${request.method} ${request.headers.host}${request.url}`))
  one.on("connection", socket => { connections++; sockets.add(socket); socket.on("close", () => sockets.delete(socket)) })
  await new Promise<void>(done => one.listen(0, "0.0.0.0", done))
  closing.push(() => { one.close(); sockets.forEach(socket => socket.destroy()) })
  return { port: (one.address() as AddressInfo).port, get connections() { return connections } }
}

/** A doorway whose far addresses lead to our own servers. `asked`: every address it went to dial. */
async function doorway(sites: Record<string, number> = {}, names: Record<string, string[] | (() => string[])> = {}, lookup = true) {
  const asked: string[] = []
  const one = await openDoorway({
    ...(lookup && { lookup: async (name: string) => { const all = names[name]; return typeof all === "function" ? all() : all ?? [] } }),
    dial: (address, port) => { asked.push(`${address}:${port}`); return { host: "127.0.0.1", port: sites[address] ?? 1 } },
  })
  closing.push(() => one.close())
  return { ...one, asked }
}

/** What comes back for one thing said to the doorway. */
const say = (port: number, words: string, then = "") => new Promise<string>(done => {
  let got = ""
  const socket = connect(port, "127.0.0.1", () => socket.write(words))
  socket.setTimeout(3000, () => socket.destroy())
  socket.on("data", data => {
    got += data
    if (then && got.includes("\r\n\r\n")) { socket.write(then); then = "" }
  })
  socket.on("error", () => {})
  socket.on("close", () => done(got))
})
const through = (port: number, to: string) => say(port, `CONNECT ${to} HTTP/1.1\r\nHost: ${to}\r\n\r\n`, "GET /x HTTP/1.1\r\nHost: in\r\nConnection: close\r\n\r\n")
const plain = (port: number, address: string) => say(port, `GET ${address} HTTP/1.1\r\nHost: ${new URL(address).host}\r\nConnection: close\r\n\r\n`)

const own = Object.values(networkInterfaces()).flat().map(one => one!.address)
const NEAR = [
  "0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "127.255.0.9", "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.0.0.170", "192.168.1.1",
  "198.18.0.1", "224.0.0.251", "255.255.255.255", "::", "::1", "::ffff:127.0.0.1", "::ffff:192.168.1.1", "::ffff:7f00:1", "0:0:0:0:0:ffff:a00:1",
  "::127.0.0.1", "64:ff9b::7f00:1", "64:ff9b:1::a00:1", "2002:7f00:1::", "2001:0:4136:e378:8000:63bf:3fff:fdd2", "fc00::1", "fd12:3456::1",
  "fe80::1", "fe80::1%lo0", "fec0::1", "ff02::fb", "100::1", "2001:db8::1", "not an address", "", "127.1", "2130706433",
]

test("an address of this Mac, of its network, or one that only stands for such a one, is near", () => {
  for (const one of NEAR) assert.equal(isNear(one), true, one)
  for (const one of own) assert.equal(isNear(one), true, "one of this Mac's own")
  for (const one of ["1.1.1.1", "93.184.216.34", "172.32.0.1", "100.128.0.1", "::ffff:93.184.216.34", "2606:4700::1111", "2a00:1450:4009::200e"]) assert.equal(isNear(one), false, one)
})

test("goes to a far address, by the very address it looked up", async () => {
  const site = await server()
  const door = await doorway({ "93.184.216.34": site.port }, { "shop.example": ["93.184.216.34"] })
  assert.match(await through(door.port, "shop.example:80"), /200[\s\S]*far GET in\/x/)
  assert.match(await plain(door.port, "http://shop.example/a?b=1"), /200[\s\S]*far GET shop\.example\/a\?b=1/)
  assert.deepEqual(door.asked, ["93.184.216.34:80", "93.184.216.34:80"])
})

test("refuses every other port, also Pact's own", async () => {
  const door = await doorway({}, { "shop.example": ["93.184.216.34"] })
  for (const to of ["shop.example:4180", "shop.example:22", "shop.example:8080", "127.0.0.1:4180"]) assert.match(await through(door.port, to), /^HTTP\/1\.1 403/, to)
  assert.match(await plain(door.port, "http://shop.example:4180/"), /^HTTP\/1\.1 403/)
  assert.deepEqual(door.asked, [])
})

test("refuses a near address, and a name that stands for one", async () => {
  const names = {
    "router.example": ["192.168.1.1"], "home.example": ["127.0.0.1"], "six.example": ["::ffff:127.0.0.1"], "nat.example": ["64:ff9b::7f00:1"],
    "both.example": ["93.184.216.34", "127.0.0.1"], "nothing.example": [],
  }
  const door = await doorway({}, names)
  const to = [...Object.keys(names), "127.0.0.1", "192.168.1.1", "[::1]", "[::ffff:127.0.0.1]", "[64:ff9b::7f00:1]", "[fe80::1%25lo0]"]
  for (const host of to) {
    assert.match(await through(door.port, `${host}:80`), /^HTTP\/1\.1 403/, host)
    assert.match(await through(door.port, `${host}:443`), /^HTTP\/1\.1 403/, host)
  }
  assert.match(await plain(door.port, "http://router.example/"), /^HTTP\/1\.1 403/)
  assert.deepEqual(door.asked, [])
})

test("other spellings of a near address are read as the Mac reads them, and refused", async () => {
  const door = await doorway({}, {}, false) // the Mac's own way of looking up
  for (const host of ["2130706433", "017700000001", "0x7f000001", "127.1", "0", "0xc0.0xa8.1.1", "localhost", "localhost.", "[::ffff:7f00:1]"]) {
    assert.match(await through(door.port, `${host}:80`), /^HTTP\/1\.1 403/, host)
  }
  assert.deepEqual(door.asked, [])
})

test("a name that answers first with a far address and then with this Mac gets nowhere near", async () => {
  const site = await server(), hidden = await server("hidden")
  let times = 0
  const door = await doorway({ "93.184.216.34": site.port, "127.0.0.1": hidden.port }, { "turns.example": () => times++ ? ["127.0.0.1"] : ["93.184.216.34"] })
  assert.match(await through(door.port, "turns.example:80"), /far GET/)
  assert.match(await through(door.port, "turns.example:80"), /^HTTP\/1\.1 403/)
  assert.deepEqual(door.asked, ["93.184.216.34:80"])
  assert.equal(hidden.connections, 0)
})

test("what isn't a request for a web address is turned away, and it stays standing", async () => {
  const door = await doorway({}, { "shop.example": ["93.184.216.34"] })
  for (const words of ["GET /etc/passwd HTTP/1.1\r\nHost: x\r\n\r\n", "GET file:///etc/passwd HTTP/1.1\r\nHost: x\r\n\r\n", "GET ftp://shop.example/ HTTP/1.1\r\nHost: x\r\n\r\n",
    "CONNECT shop.example HTTP/1.1\r\n\r\n", "CONNECT :80 HTTP/1.1\r\n\r\n", "CONNECT user@127.0.0.1:80 HTTP/1.1\r\n\r\n", "nonsense\r\n\r\n"]) {
    assert.doesNotMatch(await say(door.port, words), /^HTTP\/1\.1 200/, words)
  }
  assert.deepEqual(door.asked, [])
})

test("closing it ends what goes through it", async () => {
  const held = createTcp(() => {})
  await new Promise<void>(done => held.listen(0, "127.0.0.1", done))
  closing.push(() => held.close())
  const door = await doorway({ "93.184.216.34": (held.address() as AddressInfo).port }, { "shop.example": ["93.184.216.34"] })
  const socket = connect(door.port, "127.0.0.1", () => socket.write("CONNECT shop.example:443 HTTP/1.1\r\n\r\n"))
  await new Promise(done => socket.once("data", done))
  const ended = new Promise(done => socket.once("close", done))
  door.close()
  await ended
})
