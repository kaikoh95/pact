// PactClean against a page written to get out of it: a stranger's page, driven by somebody else's words, on the helper's Mac.
// It runs without a window (--windowless), so nothing comes on the screen. swift build --package-path mac --product PactClean.
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { createSocket } from "node:dgram"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo, Socket } from "node:net"
import { homedir, networkInterfaces, tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { openDoorway } from "../src/doorway.ts"

const program = process.env.PACT_CLEAN ?? fileURLToPath(new URL("../../mac/.build/debug/PactClean", import.meta.url))
const built = existsSync(program) ? false : "PactClean isn't built: swift build --package-path mac --product PactClean"
const scratch = mkdtempSync(join(tmpdir(), "pact-clean-test-"))
const closing: (() => void)[] = []
after(() => { closing.forEach(one => one()); rmSync(scratch, { recursive: true, force: true }) })
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
const lan = Object.values(networkInterfaces()).flat().find(one => one && one.family === "IPv4" && !one.internal)?.address

/** A server on every address of this Mac, IPv4 and IPv6, counting who got as far as connecting. */
async function server(answer: (request: IncomingMessage, reply: ServerResponse) => void = (_, reply) => void reply.end("near")) {
  const asked: IncomingMessage[] = [], sockets = new Set<Socket>()
  let connections = 0
  const one = createServer((request, reply) => { asked.push(request); answer(request, reply) })
  one.on("upgrade", (request, socket) => { asked.push(request); socket.destroy() })
  one.on("connection", socket => { connections++; sockets.add(socket); socket.on("error", () => {}); socket.on("close", () => sockets.delete(socket)) })
  await new Promise<void>(done => one.listen(0, "::", done))
  closing.push(() => { one.close(); sockets.forEach(socket => socket.destroy()) })
  const port = (one.address() as AddressInfo).port
  /** What the page said of itself, by fetching its own site. */
  const said = () => asked.filter(one => one.url!.startsWith("/said?")).map(one => decodeURIComponent(one.url!.slice(6)))
  return { port, asked, said, get connections() { return connections } }
}

const FAR = "93.184.216.34"
/** A doorway on which these names stand for a far server of ours. */
async function doorway(site: number, names: Record<string, () => string[]> = {}) {
  const dialled: string[] = []
  const one = await openDoorway({
    lookup: async name => names[name]?.() ?? (name === "hotels.example" ? [FAR] : []),
    dial: (address, port) => { dialled.push(`${address}:${port}`); return { host: "127.0.0.1", port: address === FAR ? site : 1 } },
  })
  closing.push(() => one.close())
  return { ...one, dialled }
}

function open(door: number, url?: string, env: Record<string, string> = {}) {
  const folder = mkdtempSync(join(scratch, "part-"))
  const child = spawn(program, ["--windowless", "--door", String(door), "--folder", folder, ...(url ? ["--url", url] : [])], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, ...env } })
  closing.push(() => child.kill("SIGKILL"))
  const told: Record<string, string>[] = []
  let rest = ""
  child.stdout.on("data", data => {
    const lines = (rest + data).split("\n")
    rest = lines.pop()!
    told.push(...lines.map(line => JSON.parse(line)))
  })
  const gone = new Promise<number | null>(done => child.once("exit", done))
  async function until(is: () => boolean, what: string, ms = 20_000) {
    for (const began = Date.now(); !is(); await wait(20)) {
      assert.ok(Date.now() - began < ms && child.exitCode === null && child.signalCode === null, `${what}; it ended with ${child.signalCode ?? child.exitCode} and told ${JSON.stringify(told).slice(0, 800)}`)
    }
  }
  return {
    child, told, folder, until,
    go: (url: string) => child.stdin.write(JSON.stringify({ open: url }) + "\n"),
    async end() {
      const began = performance.now()
      child.stdin.end()
      await gone
      return performance.now() - began
    },
  }
}

const html = (reply: ServerResponse, body: string, headers: Record<string, string> = {}) =>
  void reply.writeHead(200, { "content-type": "text/html; charset=utf-8", ...headers }).end(`<!doctype html><title>x</title><script>const say = words => fetch("/said?" + encodeURIComponent(words))</script>${body}`)

/** Every way a page has to ask for something, turned on these hosts. */
const tries = (hosts: string[], port: number) => `<script>
const all = ${JSON.stringify(hosts)}.map(host => "http://" + host + ":${port}")
// What refuses at once by throwing is as good an answer as any.
const within = promise => Promise.race([promise.catch(() => {}), new Promise(done => setTimeout(done, 4000))])
const loads = (kind, set) => new Promise(done => { const one = document.createElement(kind); one.onload = one.onerror = done; set(one); document.documentElement.append(one) })
for (const at of all) for (const rel of ["preconnect", "dns-prefetch", "prefetch", "preload", "stylesheet", "icon", "modulepreload"]) {
  const link = document.createElement("link"); link.rel = rel; link.as = "fetch"; link.href = at + "/link-" + rel; document.head.append(link)
}
Promise.all(all.flatMap(at => [
  within(fetch(at + "/fetch", { mode: "no-cors" }).then(() => say("REACHED " + at), () => {})),
  within(new Promise(done => { const socket = new WebSocket(at.replace("http", "ws") + "/socket"); socket.onerror = socket.onclose = done })),
  within(new Promise(done => { const events = new EventSource(at + "/events"); events.onerror = () => { events.close(); done() } })),
  within(loads("iframe", one => one.src = at + "/frame")),
  within(loads("img", one => one.src = at + "/img")),
  within(loads("script", one => one.src = at + "/script")),
  within(loads("video", one => one.src = at + "/video")),
  within(new Promise(done => done(navigator.sendBeacon(at + "/beacon", "x")))),
])).then(() => say("done"))
</script>`

const HERE = ["127.0.0.1", "localhost", "[::1]", ...(lan ? [lan] : []), "127.1", "2130706433", "017700000001", "0x7f.1", "[::ffff:127.0.0.1]", "a@127.0.0.1", "localhost.", "127.0.0.1.", "x.localhost"]
const ELSEWHERE = ["rebind.example", "10.255.255.1", "printer.local", "router", "[64:ff9b::7f00:1]", "[fe80::1%25lo0]", "[::ffff:192.168.1.1]", "192.168.1.1"]
const NAMES = { "rebind.example": () => ["127.0.0.1"], "router": () => ["192.168.1.1"], "printer.local": () => ["192.168.1.9"] }

describe("the clean window", { skip: built }, () => {
  test("keeps a page out of this Mac and its network, by every way it has to ask", async t => {
    const hidden = await server()
    const site = await server((request, reply) => request.url === "/" ? html(reply, tries([...HERE, ...ELSEWHERE], hidden.port)) : void reply.end())
    const door = await doorway(site.port, NAMES)
    const one = open(door.port, "http://hotels.example/")
    await one.until(() => site.said().includes("done"), "the page didn't get through its list", 40_000)
    await wait(1000)
    t.diagnostic(`${HERE.length + ELSEWHERE.length} ways, ${hidden.connections} connections`)
    assert.equal(hidden.connections, 0, hidden.asked.map(one => `${one.headers.host}${one.url}`).join(" "))
    assert.deepEqual(site.said().filter(words => words !== "done"), [])
    assert.deepEqual([...new Set(door.dialled)], [`${FAR}:80`])
    await one.end()
  })

  test("and with its list of blocked addresses taken out, a page gets in: the test can tell", async t => {
    const hidden = await server()
    const site = await server((request, reply) => request.url === "/" ? html(reply, tries(HERE, hidden.port)) : void reply.end())
    const door = await doorway(site.port)
    const one = open(door.port, "http://hotels.example/", { PACT_CLEAN_NO_LIST: "1" })
    await one.until(() => site.said().includes("done"), "the page didn't get through its list", 40_000)
    t.diagnostic(`${hidden.connections} connections without the list`)
    assert.ok(hidden.connections > 0)
    await one.end()
  })

  test("is not sent into the network by a redirect, a refresh, a form or a window of the page's own", async () => {
    const hidden = await server()
    const places = ["http://192.168.1.1/", `http://127.0.0.1:${hidden.port}/`, `http://[::1]:${hidden.port}/`, ...(lan ? [`http://${lan}:${hidden.port}/`] : [])]
    const site = await server((request, reply) => {
      const at = new URL(request.url!, "http://x"), to = places[Number(at.searchParams.get("to"))]!
      if (at.pathname === "/moved") return void reply.writeHead(302, { location: to }).end()
      if (at.pathname === "/refresh") return html(reply, `<meta http-equiv="refresh" content="0;url=${to}">`)
      if (at.pathname === "/form") return html(reply, `<form method="post" action="${to}"><input name="a"></form><script>document.forms[0].submit()</script>`)
      if (at.pathname === "/window") return html(reply, `<script>window.open("${to}"); location.href = "${to}"</script>`)
      if (at.pathname === "/header") return html(reply, "", { link: `<${to}>; rel=preconnect, <${to}p>; rel=preload; as=fetch`, refresh: `1;url=${to}` })
      reply.end()
    })
    const door = await doorway(site.port)
    const one = open(door.port, "http://hotels.example/")
    for (const kind of ["moved", "refresh", "form", "window", "header"]) {
      for (let to = 0; to < places.length; to++) {
        const before = site.asked.length
        one.go(`http://hotels.example/${kind}?to=${to}`)
        await one.until(() => site.asked.length > before, `${kind} was never asked for`)
        await wait(kind === "header" ? 1500 : 500)
      }
    }
    assert.equal(hidden.connections, 0)
    assert.deepEqual([...new Set(door.dialled)], [`${FAR}:80`])
    await one.end()
  })

  test("a name that answers first with a far address and then with this Mac gets nowhere near", async () => {
    const hidden = await server()
    let times = 0
    const site = await server((request, reply) => {
      if (request.url !== "/") return void reply.writeHead(200, { connection: "close" }).end()
      html(reply, `<script>(async () => { for (let i = 0; i < 6; i++) await fetch("http://turns.example/" + i, { mode: "no-cors" }).catch(() => {}); say("done") })()</script>`, { connection: "close" })
    })
    const door = await doorway(site.port, { "turns.example": () => times++ ? ["127.0.0.1"] : [FAR] })
    const one = open(door.port, "http://hotels.example/")
    await one.until(() => site.said().includes("done"), "the page didn't finish")
    assert.ok(times > 1, "it was looked up again")
    assert.equal(hidden.connections, 0)
    assert.deepEqual([...new Set(door.dialled)], [`${FAR}:80`])
    await one.end()
  })

  test("given the address by its input at once, loads it only with the list of blocked addresses in", async () => {
    const hidden = await server()
    const site = await server((request, reply) => request.url === "/" ? html(reply, tries(["127.0.0.1", "localhost"], hidden.port)) : void reply.end())
    const door = await doorway(site.port)
    const one = open(door.port)
    one.go("http://hotels.example/")
    await one.until(() => site.said().includes("done"), "the page didn't get through its list", 40_000)
    assert.equal(hidden.connections, 0)
    await one.end()
  })

  test("has no WebRTC, no passkeys and no place to ask where it is", async () => {
    const datagrams: string[] = []
    const udp = createSocket("udp4")
    udp.on("message", () => datagrams.push("one"))
    await new Promise<void>(done => udp.bind(0, "0.0.0.0", done))
    closing.push(() => udp.close())
    const stun = [`stun:127.0.0.1:${udp.address().port}`, ...(lan ? [`stun:${lan}:${udp.address().port}`] : [])]
    const probe = `const found = () => ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "WebTransport"].filter(name => typeof window[name] !== "undefined").concat(navigator.geolocation ? ["geolocation"] : [], navigator.credentials ? ["credentials"] : [], navigator.mediaDevices?.getUserMedia ? ["camera"] : [])`
    const site = await server((request, reply) => {
      if (request.url === "/inner") return html(reply, `<script>${probe}; parent.postMessage(found().join(), "*")</script>`)
      if (request.url !== "/") return void reply.end()
      html(reply, `<script>${probe}
        say("here:" + found().join())
        const blank = document.createElement("iframe"); document.documentElement.append(blank)
        say("blank:" + ["RTCPeerConnection", "webkitRTCPeerConnection"].filter(name => typeof blank.contentWindow[name] !== "undefined").join())
        addEventListener("message", event => say("frame:" + event.data))
        const inner = document.createElement("iframe"); inner.src = "/inner"; document.documentElement.append(inner)
        for (const Peer of [window.RTCPeerConnection, blank.contentWindow.RTCPeerConnection]) if (Peer) {
          const peer = new Peer({ iceServers: [{ urls: ${JSON.stringify(stun)} }] }); peer.createDataChannel("x"); peer.createOffer().then(offer => peer.setLocalDescription(offer))
        }
        setTimeout(() => say("done"), 3000)
      </script>`)
    })
    const door = await doorway(site.port)
    const one = open(door.port, "http://hotels.example/")
    await one.until(() => site.said().includes("done"), "the page didn't finish")
    assert.deepEqual(site.said().filter(words => words !== "done").sort(), ["blank:", "frame:", "here:"])
    assert.equal(datagrams.length, 0)
    await one.end()
  })

  test("opens nothing but web addresses", async () => {
    const schemes = ["mailto:ana@example.test", "file:///etc/passwd", "tel:5550100", "x-apple.systempreferences:com.apple.preference.security", "pact-test-app://open", "facetime:ana@example.test", "vnc://192.168.1.1", "smb://192.168.1.1/share"]
    const site = await server((request, reply) => {
      if (request.url !== "/") return void reply.end()
      html(reply, `<script>(async () => { for (const [i, to] of ${JSON.stringify(schemes)}.entries()) {
        const frame = document.createElement("iframe"); frame.src = to; document.documentElement.append(frame)
        window.open(to); location.href = to
        await new Promise(done => setTimeout(done, 150))
      } say("done") })()</script>`)
    })
    const door = await doorway(site.port)
    const one = open(door.port, "http://hotels.example/")
    await one.until(() => site.said().includes("done"), "the page didn't finish")
    // and asked for directly, as the hands could
    for (const to of schemes) one.go(to)
    await one.until(() => one.told.filter(line => line.refused).length >= schemes.length, "not all were refused")
    assert.equal(one.told.some(line => line.loaded && !line.loaded.startsWith("http://hotels.example/")), false)
    await one.end()
  })

  test("answers no question for a password or a certificate", async () => {
    const site = await server((request, reply) => void reply.writeHead(401, { "www-authenticate": 'Basic realm="x"', "content-type": "text/html" }).end("who?"))
    const door = await doorway(site.port)
    const one = open(door.port, "http://hotels.example/")
    await one.until(() => site.asked.length > 0, "it never asked")
    await wait(1500)
    assert.ok(site.asked.length <= 2)
    assert.equal(site.asked.some(one => one.headers.authorization), false)
    await one.end()
  })

  const download = (name: string, bytes: number, length: boolean) => (request: IncomingMessage, reply: ServerResponse) => {
    if (request.url !== "/file") return html(reply, "")
    reply.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${name}"`, ...(length && { "content-length": String(bytes) }) })
    let left = bytes
    const block = Buffer.alloc(1 << 20)
    const more = () => {
      while (left > 0) {
        const some = left < block.length ? block.subarray(0, left) : block
        left -= some.length
        if (!reply.write(some)) return void reply.once("drain", more)
      }
      reply.end()
    }
    reply.on("error", () => {})
    more()
  }

  test("saves a download in the part's folder, marked as from the internet, and tells of it once", async () => {
    const site = await server(download("../../the list.command", 3000, true))
    const door = await doorway(site.port)
    const one = open(door.port, "http://hotels.example/file")
    await one.until(() => one.told.some(line => line.downloaded), "no download was told of")
    await wait(500)
    const told = one.told.filter(line => line.downloaded)
    assert.equal(told.length, 1)
    // Whatever path the page named it by, it is one plain name in the part's folder.
    const [name, ...others] = readdirSync(one.folder)
    assert.deepEqual(others, [])
    assert.ok(name!.endsWith("the list.command") && !name!.startsWith("."), name)
    assert.equal(told[0]!.downloaded, join(one.folder, name!))
    assert.equal(told[0]!.from, "http://hotels.example/file")
    assert.equal(statSync(told[0]!.downloaded!).size, 3000)
    assert.equal(statSync(told[0]!.downloaded!).mode & 0o111, 0)
    assert.match(execFileSync("xattr", ["-p", "com.apple.quarantine", told[0]!.downloaded!]).toString(), /^[0-9a-f]+;/)
    await one.end()
  })

  for (const length of [true, false]) {
    test(`takes no download of more than 100 MB, ${length ? "said beforehand" : "found out on the way"}`, async () => {
      const site = await server(download("big.bin", 130 * (1 << 20), length))
      const door = await doorway(site.port)
      const one = open(door.port, "http://hotels.example/file")
      await one.until(() => one.told.some(line => line.tooBig), "it wasn't stopped", 60_000)
      await wait(1000)
      assert.deepEqual(readdirSync(one.folder), [])
      assert.equal(one.told.some(line => line.downloaded), false)
      await one.end()
    })
  }

  test("forgets everything with each part, leaves nothing on the disk, and ends within a second", async () => {
    const places = ["Caches", "WebKit", "HTTPStorages", "Cookies", "Saved Application State", "Preferences", "Application Support"].map(one => join(homedir(), "Library", one))
    const ours = () => places.flatMap(place => { try { return readdirSync(place).filter(name => /pactclean/i.test(name)).map(name => join(place, name)) } catch { return [] } })
    const site = await server((request, reply) => {
      if (request.url !== "/") return void reply.end()
      html(reply, `<script>say("cookie:" + document.cookie + " stored:" + localStorage.getItem("a")); document.cookie = "in=ana; max-age=999"; localStorage.setItem("a", "ana"); setTimeout(() => say("done"), 500)</script>`, { "cache-control": "max-age=999", "set-cookie": "server=ana; max-age=999" })
    })
    const door = await doorway(site.port)
    for (const _ of [1, 2]) {
      const before = site.said().length
      const one = open(door.port, "http://hotels.example/")
      await one.until(() => site.said().slice(before).includes("done"), "the page didn't finish")
      const took = await one.end()
      assert.ok(took < 1000, `${took} ms`)
    }
    assert.deepEqual(site.said().filter(words => words !== "done"), ["cookie:server=ana stored:null", "cookie:server=ana stored:null"])
    assert.equal(site.asked.filter(one => one.url === "/").some(one => one.headers.cookie), false)
    assert.deepEqual(ours(), [])
  })
})
