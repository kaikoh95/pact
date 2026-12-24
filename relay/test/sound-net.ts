// A call's sound over a bad network, there and back: a page's microphone, the line to the Mac, a Mac that sends every
// packet straight back, and the page's loudspeaker. Pictures of a job go to the same browser meanwhile.
//   node relay/test/sound-net.ts [chromium|webkit] [seconds] [only the runs with this in their name]
// The direct line goes through relay/test/pipe.ts, 20 ms each way. The meeting point is a line that carries the Mac's
// words at the speed given, 20 ms each way. webkit is this Mac's Safari engine, in a window kept off the screen. Nothing
// is heard: the microphone is a tone the page makes itself, and nothing reaches the loudspeaker.
// Gaps: the share of the time, from the first sound on, in which the loudspeaker was silent.
import { execFileSync, spawn } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { build } from "vite"
import { WebSocketServer } from "ws"
import { b64, newKeys, seal, type Sealed } from "../../sealed/src/seal.ts"
import { wireOf } from "../../service/src/browsers.ts"
import { cleanup } from "../../service/src/direct.ts"
import type { Hands } from "../../service/src/hands.ts"
import { everything } from "../../service/src/reach.ts"
import { eachOnce, readPacket } from "../../service/src/sound.ts"
import { openViewing } from "../../service/src/viewing.ts"
import { pipe } from "./pipe.ts"

const [engine = "chromium", seconds = "14", only = ""] = process.argv.slice(2)
// direct: whether a picture is watched, which is when there is a direct line. move: it is watched only for a while.
type Run = { name: string; direct: boolean; bps: number; loss: number; pictures?: boolean; move?: boolean; aim: boolean }
const RUNS: Run[] = [
  { name: "direct, 5 Mbit", direct: true, bps: 5_000_000, loss: 0, aim: true },
  { name: "direct, 5 Mbit, 2% lost", direct: true, bps: 5_000_000, loss: 0.02, aim: true },
  { name: "direct, 1 Mbit, pictures", direct: true, bps: 1_000_000, loss: 0, pictures: true, aim: true },
  { name: "meeting point, 1 Mbit, pictures", direct: false, bps: 1_000_000, loss: 0, pictures: true, aim: true },
  { name: "direct, 5 Mbit, 2% lost, pictures too", direct: true, bps: 5_000_000, loss: 0.02, pictures: true, aim: false },
  { name: "to the direct line and back", direct: true, bps: 5_000_000, loss: 0, move: true, aim: false },
]

const folder = mkdtempSync(join(tmpdir(), "pact-sound-net-"))
await build({ configFile: false, logLevel: "error", base: "/", build: { outDir: folder, assetsInlineLimit: 0, modulePreload: false, rollupOptions: { input: fileURLToPath(new URL("sound-page.ts", import.meta.url)), output: { entryFileNames: "page.js" } } } })
if (engine !== "chromium") execFileSync("swiftc", ["-O", fileURLToPath(new URL("swift/page.swift", import.meta.url)), "-o", join(folder, "safari")], { stdio: "pipe" })

/** Hands that make a picture 67 ms after one is asked for: a large one where all of it is needed, else a small one. */
function pictures(moving: boolean) {
  let listen: (picture: Buffer) => void = () => {}, fresh = true, made = 0, window: number | null = null
  const hands = {
    here: true,
    onPicture: (l: (picture: Buffer) => void) => ((listen = l), () => {}),
    onHere: () => () => {},
    async ask(what: string, details: { window?: number | null; fresh?: boolean }) {
      if (what === "live") { window = details.window ?? null; fresh = true }
      if (what === "liveChange" && details.fresh) fresh = true
      if (what !== "liveNext" || !moving) return // a window that stands still is watched for its direct line alone
      setTimeout(() => {
        if (window === null) return
        const whole = fresh || made++ % 60 === 59, picture = Buffer.alloc(14 + (whole ? 80_000 : 6000), 7)
        fresh = false
        picture[0] = +whole
        picture[1] = 0
        picture.writeUInt32BE(window, 2)
        picture.writeDoubleBE(Date.now(), 6)
        listen(picture)
      }, 67)
    },
  } as unknown as Hands
  return hands
}

/** Sends one thing after the other at the speed of the line, and each arrives 20 ms later, in the order it was sent. */
function slowed(bps: number, put: (one: Uint8Array) => void) {
  let free = 0
  const under: [due: number, one: Uint8Array][] = [] // timers of their own could fire out of order
  function arrive() {
    while (under.length && under[0]![0] <= performance.now()) put(under.shift()![1])
    if (under.length) setTimeout(arrive, Math.max(0, under[0]![0] - performance.now()))
  }
  return (one: Uint8Array) => {
    const now = performance.now()
    free = Math.max(now, free) + (bps ? one.length * 8000 / bps : 0)
    under.push([free + 20, one])
    if (under.length === 1) setTimeout(arrive, free + 20 - now)
  }
}

type Report = { late: number[]; quiet: number; blocks: number; missing: number; packets: number; troubles: string[] }

async function run(o: Run) {
  const mac = newKeys(), browser = newKeys()
  let net: Awaited<ReturnType<typeof pipe>> | undefined, report: Report | undefined, close = () => {}
  const viewing = openViewing({ hands: pictures(!!o.pictures), jobs: { window: () => 7, onWindow: () => () => {}, onEnded: () => () => {} }, direct: { stun: [], bind: "127.0.0.1" } })
  const came = new Set<number>()

  const http = createServer((request, response) => {
    if (request.url === "/report") {
      let body = ""
      request.on("data", chunk => (body += chunk)).on("end", () => { report = JSON.parse(body); response.end() })
      return
    }
    if (request.url === "/wrong") {
      let body = ""
      request.on("data", chunk => (body += chunk)).on("end", () => { console.log("page:", body.slice(0, 300)); response.end() })
      return
    }
    const name = request.url === "/" ? undefined : request.url!.slice(1)
    if (!name) return void response.setHeader("content-type", "text/html").end(`<!doctype html><meta charset=utf-8><script>
const wrong = what => fetch("/wrong", { method: "POST", body: String(what) })
addEventListener("error", event => wrong(event.message + " " + event.filename + ":" + event.lineno))
addEventListener("unhandledrejection", event => wrong(event.reason))
</script><script type="module" src="/page.js"></script>`)
    const file = name === "page.js" ? name : readdirSync(join(folder, "assets")).map(one => `assets/${one}`).find(one => one === name)
    if (!file) return void response.writeHead(404).end()
    response.setHeader("content-type", "text/javascript").end(readFileSync(join(folder, file)))
  })
  const sockets = new WebSocketServer({ server: http })
  await new Promise<void>(done => http.listen(0, "127.0.0.1", done))

  sockets.on("connection", socket => {
    // Only the meeting point is slow: with a direct line these words take another way than pictures and sound.
    const down = slowed(o.direct ? 0 : o.bps, one => socket.send(one))
    const feed = seal({
      pattern: "KK", role: "responder", me: mac, them: browser.public, meet: new Uint8Array(16),
      put: down, broken: () => {},
      ready(sealed: Sealed) {
        const wire = wireOf(sealed)
        let queue = Promise.resolve()
        // What the Mac says about the direct line goes by way of the bad network: its address becomes the network's.
        const signal = wire.signal!
        wire.signal = text => void (queue = queue.then(async () => {
          const said = JSON.parse(text) as { offer?: string; candidate?: string }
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
          signal(JSON.stringify(said))
        }))
        const viewer = viewing(wire, everything)
        const fresh = eachOnce()
        viewer.listen(packet => {
          const read = readPacket(packet)
          if (!read) return
          for (const [number] of fresh(read)) came.add(number)
          viewer.speak(packet)
        })
        wire.onpicture = data => viewer.heard(data)
        wire.onsignal = text => {
          const said = JSON.parse(text) as { answer?: string }
          // The browser's own addresses are left out, so that all it sends comes through the network.
          if (said.answer) viewer.signal(JSON.stringify({ answer: said.answer.split("\r\n").filter(line => !line.startsWith("a=candidate")).join("\r\n") }))
        }
        wire.onsound = message => viewer.sounded(message)
        wire.ondrain = () => viewer.drained()
        sealed.onclose = () => viewer.close()
        viewer.call(true)
        const watch = (on: boolean) => void viewer.live({ job: "one", on })
        if (o.move) {
          setTimeout(() => watch(true), 4000)
          setTimeout(() => watch(false), 9000)
        } else watch(true)
        // "meeting point": the picture is watched, and the direct line is never answered
        if (!o.direct) wire.signal = () => {}
        close = () => viewer.close()
      },
    })
    socket.on("message", data => void setTimeout(() => feed(new Uint8Array(data as Buffer)), 20))
  })

  const url = `http://127.0.0.1:${(http.address() as { port: number }).port}/#${btoa(JSON.stringify({ me: [b64(browser.secret), b64(browser.public)], them: b64(mac.public) }))}`
  let stop: () => Promise<unknown>
  if (engine === "chromium") {
    const one = await chromium.launch({ args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"] })
    await (await one.newPage()).goto(url)
    stop = () => one.close()
  } else {
    const child = spawn(join(folder, "safari"), [url, String(+seconds + 10), "400", "400"], { stdio: "ignore" })
    stop = async () => child.kill()
  }
  await new Promise(done => setTimeout(done, +seconds * 1000))
  const got = report
  close()
  await stop()
  await new Promise(done => setTimeout(done, 800))
  net?.close()
  sockets.close()
  http.closeAllConnections()
  http.close()

  const times = (got?.late ?? []).slice(1).sort((a, b) => a - b), at = (share: number) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * share))] ?? -1)
  const all = [...came], gaps = got?.blocks ? +(100 * got.quiet / got.blocks).toFixed(1) : -1
  return {
    run: o.name, clicks: times.length, "half (ms)": at(0.5), "95% (ms)": at(0.95), "gaps %": gaps,
    "missing at the Mac": all.length ? Math.max(...all) - Math.min(...all) + 1 - all.length : -1, "missing at the page": got?.missing ?? -1, packets: got?.packets ?? 0,
    ...(o.aim && { met: at(0.5) >= 0 && at(0.5) < 170 && gaps >= 0 && gaps < 1.5 }),
    ...(got?.troubles.length && { troubles: got.troubles.join("; ") }),
  }
}

const rows = []
for (const one of RUNS.filter(run => run.name.includes(only))) rows.push(await run(one))
console.log(`Engine: ${engine}, ${seconds} s each`)
console.table(rows)
rmSync(folder, { recursive: true, force: true })
cleanup()
process.exit(0)
