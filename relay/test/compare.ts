// The live picture over a bad network, as a person would get it: the Mac's own encoder, the service's live picture and
// direct line, and the page's own way of showing it. Prints how old each picture was in the frame it was shown in.
//   node relay/test/compare.ts [chromium|webkit] [seconds] [only the networks with this in their name]
// The age is read back from the clock drawn into the picture. A new page comes every 12 s: its one large picture is
// the longest gap where the speed is limited. The bad network is relay/test/pipe.ts on the direct line,
// 20 ms each way. The other line, a plain WebSocket, stands in for the meeting point, and is slowed only where the
// network's name says so. webkit is this
// Mac's Safari engine, in a window of its own that is kept off the screen (swift/page.swift).
import { execFileSync, spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import { stripTypeScriptTypes } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { WebSocketServer } from "ws"
import type { Wire } from "../../service/src/line.ts"
import { everything } from "../../service/src/reach.ts"
import { openViewing } from "../../service/src/viewing.ts"
import { cleanup } from "../../service/src/direct.ts"
import { buildCamera, camera } from "./camera.ts"
import { pipe } from "./pipe.ts"

const [engine = "chromium", seconds = "20", only = ""] = process.argv.slice(2)
const RUNS = [
  { name: "no limit", bps: 0, loss: 0 },
  { name: "meeting point, 5 Mbit", bps: 5_000_000, loss: 0, meeting: true },
  { name: "meeting point, 1 Mbit", bps: 1_000_000, loss: 0, meeting: true },
  { name: "5 Mbit", bps: 5_000_000, loss: 0, half: 60, most: 300 },
  { name: "5 Mbit, 2% lost", bps: 5_000_000, loss: 0.02, half: 60, most: 300 },
  { name: "1 Mbit", bps: 1_000_000, loss: 0, half: 80, most: 300 },
  { name: "5 Mbit, direct line silent for 3 s", bps: 5_000_000, loss: 0, cut: true },
]

const PAGE = `<!doctype html><canvas></canvas><script type="module">
import { screen } from "/screen.js"
import { openDirect } from "/direct.js"
const socket = new WebSocket("ws://" + location.host)
socket.binaryType = "arraybuffer"
const canvas = document.querySelector("canvas"), direct = openDirect()
const sealed = { send: (kind, text) => socket.send(JSON.stringify({ signal: text })) }
const number = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b }
const answer = (b, over) => over === "direct" ? direct.send(b) : socket.readyState === 1 && socket.send(b)
let came = "line", twice = 0
// Each picture has its own time of drawing, so a time decoded again is a picture shown again.
const decoded = new Set(), decode = VideoDecoder.prototype.decode
VideoDecoder.prototype.decode = function (chunk) { twice += decoded.has(chunk.timestamp); decoded.add(chunk.timestamp); return decode.call(this, chunk) }
const one = screen(canvas, {
  arrived: (n, over) => { came = over; answer(number(n), over) },
  lost: () => answer(new Uint8Array(1), "line"),
  drawn() {
    const strip = new OffscreenCanvas(960, 1).getContext("2d", { willReadFrequently: true })
    strip.drawImage(canvas, 0, 12, 960, 1, 0, 0, 960, 1)
    const pixels = strip.getImageData(0, 0, 960, 1).data
    let low = 0
    for (let i = 0; i < 32; i++) low = low * 2 + (pixels[(i * 24 + 12) * 4 + 1] > 128 ? 1 : 0)
    const age = (Math.round(performance.timeOrigin + performance.now()) % 4294967296 - low + 4294967296) % 4294967296
    socket.send(JSON.stringify({ age, came, twice }))
  },
})
const to = { onpicture: (piece, over) => one.piece(piece, over) }
socket.onmessage = ({ data }) => typeof data === "string" ? direct.heard(to, sealed, data) : one.piece(new Uint8Array(data), "line")
setInterval(() => answer(new Uint8Array(0), "line"), 500)
</script>`

const folder = mkdtempSync(join(tmpdir(), "pact-compare-"))
const program = buildCamera(folder)
if (engine !== "chromium") execFileSync("swiftc", ["-O", fileURLToPath(new URL("swift/page.swift", import.meta.url)), "-o", join(folder, "page")], { stdio: "pipe" })
const served = (path: string) => stripTypeScriptTypes(readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8"))
const scripts: Record<string, string> = { "/screen.js": served("../../pages/src/live/screen.ts"), "/direct.js": served("../../pages/src/portal/direct.ts") }

type Shown = { age: number; came: string; twice: number; t: number }
async function run(o: (typeof RUNS)[number]) {
  const source = camera(program, { mode: "mixed" })
  const viewing = openViewing({ hands: source.hands, jobs: { window: () => 7, onWindow: () => () => {}, onEnded: () => () => {} }, direct: { stun: [], bind: "127.0.0.1" } })
  const http = createServer((request, response) => {
    const script = scripts[request.url!]
    response.setHeader("content-type", script ? "text/javascript" : "text/html").end(script ?? PAGE)
  })
  const sockets = new WebSocketServer({ server: http })
  await new Promise<void>((done) => http.listen(0, "127.0.0.1", done))
  const shown: Shown[] = []
  let net: Awaited<ReturnType<typeof pipe>> | undefined, began = 0, close = () => {}
  sockets.on("connection", (socket) => {
    let queue = Promise.resolve()
    // What the Mac says about the direct line goes by way of the bad network: its address becomes the network's.
    const signal = (text: string) => void (queue = queue.then(async () => {
      const said = JSON.parse(text) as { offer?: string; candidate?: string; mid?: string }
      const through = async (line: string) => {
        const parts = line.split(" ")
        net ??= await pipe({ host: "127.0.0.1", port: +parts[5]!, bps: o.bps, loss: o.loss, delay: 20 })
        parts[5] = String(net.port)
        return parts.join(" ")
      }
      if (said.candidate && / udp /i.test(said.candidate)) said.candidate = await through(said.candidate)
      if (said.offer) {
        const lines = said.offer.split("\r\n")
        for (const [at, line] of lines.entries()) if (line.startsWith("a=candidate") && / udp /i.test(line)) lines[at] = await through(line)
        said.offer = lines.join("\r\n")
      }
      socket.send(JSON.stringify(said))
    }))
    // Over the meeting point there is one line in order: the same speed and the same 20 ms, but nothing lost.
    let free = 0
    const slowed = (piece: Uint8Array) => {
      const now = performance.now()
      free = Math.max(now, free) + (o.bps ? piece.length * 8000 / o.bps : 0)
      setTimeout(() => socket.readyState === 1 && socket.send(piece), free - now + 20)
    }
    const wire = "meeting" in o ? { behind: false, picture: slowed } : { behind: false, picture: (piece: Uint8Array) => socket.send(piece), signal }
    const viewer = viewing(wire as unknown as Wire, everything)
    socket.on("message", (data, binary) => {
      if (binary) return void ("meeting" in o ? setTimeout(() => viewer.heard(data as Buffer), 20) : viewer.heard(data as Buffer))
      const message = JSON.parse(String(data)) as { signal?: string } & Partial<Shown>
      if (message.signal) {
        const said = JSON.parse(message.signal) as { answer?: string; candidate?: string }
        // The browser's own addresses are left out, so that all it sends comes through the network.
        if (said.answer) viewer.signal(JSON.stringify({ answer: said.answer.split("\r\n").filter((line) => !line.startsWith("a=candidate")).join("\r\n") }))
      } else if (message.age !== undefined) shown.push({ ...(message as Shown), t: performance.now() - began })
    })
    began = performance.now()
    void viewer.live({ job: "one", on: true })
    if (o.cut) setTimeout(() => { net?.cut(true); setTimeout(() => net?.cut(false), 3000) }, 6000)
    close = () => viewer.close()
  })
  const url = `http://127.0.0.1:${(http.address() as { port: number }).port}/`
  let stop: () => Promise<unknown>
  if (engine === "chromium") {
    const browser = await chromium.launch()
    await (await browser.newPage({ viewport: { width: 1280, height: 850 } })).goto(url)
    stop = () => browser.close()
  } else {
    const child = spawn(join(folder, "page"), [url, String(+seconds + 10), "1280", "850"], { stdio: "ignore" })
    stop = async () => child.kill()
  }
  await new Promise((done) => setTimeout(done, +seconds * 1000))
  close()
  await stop()
  source.stop()
  await new Promise((done) => setTimeout(done, 800)) // what the network still holds back is let through first
  net?.close()
  sockets.close()
  http.closeAllConnections()
  http.close()

  // The first two seconds are the line being opened.
  const after = shown.filter((one) => one.t > 2000)
  const ages = after.map((one) => one.age).sort((a, b) => a - b), at = (share: number) => ages[Math.min(ages.length - 1, Math.floor(ages.length * share))]
  const gaps = after.slice(1).map((one, i) => Math.round(one.t - after[i]!.t))
  return {
    network: o.name, shown: after.length, "a second": +(after.length / (+seconds - 2)).toFixed(1), "half under (ms)": at(0.5), "95% under (ms)": at(0.95),
    "longest gap (ms)": Math.max(...gaps, 0), twice: after.at(-1)?.twice ?? 0, direct: after.filter((one) => one.came === "direct").length,
    ...(o.half && { "wanted": `${o.half} / ${o.most}`, met: (at(0.5) ?? Infinity) < o.half && (at(0.95) ?? Infinity) < o.most! }),
  }
}

const rows = []
for (const one of RUNS.filter((run) => run.name.includes(only))) rows.push(await run(one))
console.log(`Engine: ${engine}, ${seconds} s each`)
console.table(rows)
rmSync(folder, { recursive: true, force: true })
cleanup()
process.exit(0)
