// The page's microphone and loudspeaker, in a real browser. The microphone is a tone that the page makes itself, and the
// browser is muted: nothing is heard or played, and nothing asks for a permission.
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, afterEach, before, test } from "node:test"
import { chromium, type Browser, type Page } from "playwright"
import { build } from "vite"

const out = mkdtempSync(join(tmpdir(), "pact-sound-"))
let browser: Browser, server: Server, page: Page, address: string
const troubles: string[] = []

before(async () => {
  await build({ configFile: false, logLevel: "error", base: "/", build: { outDir: out, assetsInlineLimit: 0, modulePreload: false, rollupOptions: { input: new URL("./sound-page.ts", import.meta.url).pathname, output: { entryFileNames: "page.js" } } } })
  server = createServer((request, response) => {
    // as strict as the service's own pages: nothing from elsewhere, and nothing written into the page
    response.setHeader("content-security-policy", "default-src 'self'")
    const name = (request.url ?? "/").slice(1)
    if (!name) return void response.setHeader("content-type", "text/html").end('<!doctype html><meta charset=utf-8><script type="module" src="/page.js"></script>')
    const found = name === "page.js" ? join(out, name) : readdirSync(join(out, "assets")).filter(file => `assets/${file}` === name).map(() => join(out, name))[0]
    if (!found) return void response.writeHead(404).end()
    response.setHeader("content-type", "text/javascript").end(readFileSync(found))
  })
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  address = `http://127.0.0.1:${(server.address() as { port: number }).port}/`
  browser = await chromium.launch({ args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"] })
})
after(async () => {
  await browser.close()
  server.close()
  rmSync(out, { recursive: true, force: true })
})
afterEach(async () => {
  await page.context().close()
  assert.deepEqual(troubles.splice(0), [], "the page had script or security errors")
})

/** A page whose microphone is a 440 Hz tone, or refuses as told, and whose loudspeaker is listened to. */
async function open(microphone: "tone" | "NotAllowedError" | "NotFoundError" = "tone") {
  const context = await browser.newContext()
  page = await context.newPage()
  page.on("pageerror", error => troubles.push(String(error)))
  page.on("console", message => { if (message.type() === "error") troubles.push(message.text()) })
  await page.addInitScript(microphone => {
    const w = window as any
    w.asked = []
    navigator.mediaDevices.getUserMedia = async wanted => {
      w.asked.push(wanted)
      if (microphone !== "tone") throw new DOMException("no", microphone)
      const context = new AudioContext({ sampleRate: 48_000 }), tone = context.createOscillator(), out = context.createMediaStreamDestination()
      tone.frequency.value = 440
      tone.connect(out)
      tone.start()
      await context.resume()
      w.track = out.stream.getAudioTracks()[0]
      return out.stream
    }
    // whatever goes to the loudspeaker is also measured: [the time in seconds, the loudest sample] for every 256 samples
    w.played = []
    const connect = AudioNode.prototype.connect as (...all: any[]) => any
    AudioNode.prototype.connect = function (this: AudioNode, to: any, ...rest: any[]) {
      if (to instanceof AudioDestinationNode && !w.tapped) {
        w.tapped = to.context
        const tap = (to.context as AudioContext).createScriptProcessor(256, 1, 1)
        tap.onaudioprocess = event => {
          const sound = event.inputBuffer.getChannelData(0)
          w.played.push([(to.context as AudioContext).currentTime, sound.reduce((most, x) => Math.max(most, Math.abs(x)), 0)])
          event.outputBuffer.getChannelData(0).set(sound)
        }
        connect.call(tap, to)
        w.tap = tap
      }
      return connect.call(this, to instanceof AudioDestinationNode ? w.tap : to, ...rest) as any
    } as never
  }, microphone)
  await page.goto(address)
  await page.waitForFunction(() => "openSound" in window)
  await page.evaluate(() => {
    const w = window as any
    w.sent = []
    w.levels = []
    w.troubles = []
    w.loop = false // whether what is sent comes straight back
    w.twice = false
    w.sound = w.openSound({
      send: (p: Uint8Array) => { w.sent.push(p.slice()); if (w.loop) w.sound.take(p) },
      loud: (voice: number, level: number) => w.levels.push([voice, level]),
      trouble: (words: string) => w.troubles.push(words),
      twice: () => w.twice,
    })
  })
  return page
}
const run = <T>(body: () => T | Promise<T>) => page.evaluate(body)
const wait = (ms: number) => page.waitForTimeout(ms)
/** The loudest that was played in the next stretch of time. */
const loudest = async (ms: number) => {
  await run(() => { (window as any).played.length = 0 })
  await wait(ms)
  return run(() => Math.max(0, ...(window as any).played.map((one: number[]) => one[1]!)))
}
const started = async () => { await run(() => (window as any).sound.start()) }

test("the microphone is asked for with echo cancelling, and every 20 ms becomes a numbered packet", async () => {
  await open()
  await started()
  await wait(600)
  const got = await run(() => {
    const w = window as any
    return { asked: w.asked, numbers: w.sent.map((p: Uint8Array) => new DataView(p.buffer).getUint32(1)), sizes: w.sent.map((p: Uint8Array) => p.length), voices: [...new Set(w.sent.map((p: Uint8Array) => p[0]))] }
  })
  assert.deepEqual(got.asked, [{ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }])
  assert.ok(got.numbers.length >= 20, `${got.numbers.length} packets`)
  assert.deepEqual(got.numbers, got.numbers.map((_: number, i: number) => got.numbers[0] + i))
  assert.deepEqual(got.voices, [0])
  assert.ok(Math.max(...got.sizes) < 200)
})
test("what comes in is played, and its loudness is told", async () => {
  await open()
  await started()
  assert.equal(await loudest(200), 0)
  await run(() => { (window as any).loop = true })
  await wait(400)
  assert.ok(await loudest(300) > 0.3)
  const levels = await run(() => (window as any).levels.filter((one: number[]) => one[0] === 0).map((one: number[]) => one[1]!))
  assert.ok(Math.max(...levels) > 0.3 && levels.length > 10)
})
test("with the one before in each packet, a lost packet leaves no gap", async () => {
  await open()
  await started()
  await run(() => {
    const w = window as any
    w.twice = true
    let n = 0
    w.sound2 = w.sound
    w.loop = false
    const send = w.sent.push.bind(w.sent)
    w.sent.push = (p: Uint8Array) => { if (++n % 10) w.sound.take(p); return send(p) }
  })
  await wait(600)
  await run(() => { (window as any).played.length = 0 })
  await wait(1000)
  const quiet = await run(() => (window as any).played.filter((one: number[]) => one[1]! < 0.05).length)
  assert.ok(quiet <= 2, `${quiet} stretches of 5 ms were silent`)
})
for (const how of ["hush", "a packet of no length"] as const) {
  test(`${how} drops what is held: silence within 40 ms`, async () => {
    await open()
    await started()
    await wait(600)
    const took = await run(async () => {
      const w = window as any
      const held = w.sent.slice(-12)
      for (const p of held) w.sound.take(p)
      await new Promise(done => setTimeout(done, 80))
      w.played.length = 0
      const at = w.tapped.currentTime
      return { at, held: held.length }
    })
    assert.equal(took.held, 12)
    await page.evaluate(how => {
      const w = window as any
      if (how === "hush") return w.sound.hush(0)
      const last = new DataView(w.sent.at(-1).buffer).getUint32(1)
      const packet = new Uint8Array(7)
      new DataView(packet.buffer).setUint32(1, last + 1)
      for (let i = 0; i < 3; i++) w.sound.take(packet)
    }, how)
    await wait(300)
    const last = await run(() => (window as any).played.filter((one: number[]) => one[1]! > 0.02).at(-1)?.[0] ?? 0)
    assert.ok(last - took.at < 0.04, `still loud ${Math.round((last - took.at) * 1000)} ms later`)
  })
}
test("the tone is short and soft, and isn't played while Pact speaks", async () => {
  await open()
  await started()
  await run(() => { const w = window as any; w.played.length = 0; w.sound.tone() })
  await wait(300)
  const played = await run(() => (window as any).played as number[][])
  const loud = played.filter(one => one[1]! > 0.005)
  const most = Math.max(...loud.map(one => one[1]!))
  assert.ok(most > 0.02 && most < 0.1, `loudest ${most}`)
  const length = (loud.at(-1)![0]! - loud[0]![0]!) * 1000
  assert.ok(length > 30 && length < 80, `${length} ms`)
  // what Pact says is made silent here, so that a tone beside it would be heard
  await run(() => { const w = window as any; w.sound.mute(true); w.loop = true })
  await wait(600)
  await run(() => { const w = window as any; w.played.length = 0; w.sound.tone() })
  assert.ok(await loudest(200) < 0.005)
})
test("muted, the numbers go on and there is only silence in them", async () => {
  await open()
  await started()
  await run(() => (window as any).sound.mute(true))
  await wait(300)
  await run(() => { const w = window as any; w.sent.length = 0 })
  await wait(300)
  const count = await run(() => (window as any).sent.length)
  assert.ok(count >= 8, `${count}`)
  await run(() => { const w = window as any; for (const p of w.sent) w.sound.take(p) })
  assert.ok(await loudest(300) < 0.02)
  await run(() => { const w = window as any; w.sound.mute(false); w.loop = true })
  await wait(400)
  assert.ok(await loudest(200) > 0.3)
})
for (const [name, words] of [["NotAllowedError", "Pact isn't allowed to use your microphone. Allow it in your browser, or type instead."], ["NotFoundError", "There's no microphone here. Type instead."]] as const) {
  test(`a microphone that gives ${name} is said in its own words`, async () => {
    await open(name)
    await started()
    assert.deepEqual(await run(() => (window as any).troubles), [words])
  })
}
test("a microphone that ends in the middle is said too, and stopping lets it go", async () => {
  await open()
  await started()
  await run(() => (window as any).track.dispatchEvent(new Event("ended")))
  assert.deepEqual(await run(() => (window as any).troubles), ["Your microphone stopped. Type instead."])
  await run(() => (window as any).sound.stop())
  assert.equal(await run(() => (window as any).track.readyState), "ended")
  await run(() => { (window as any).sent.length = 0 })
  await wait(200)
  assert.equal(await run(() => (window as any).sent.length), 0)
})
test("hanging up straight away, while the call is still starting, ends quietly", async () => {
  await open()
  const failed = await run(async () => {
    const w = window as any
    const starting = w.sound.start()
    w.sound.stop()
    return starting.then(() => "", (error: Error) => String(error))
  })
  assert.equal(failed, "")
  await wait(300)
  assert.deepEqual(await run(() => [(window as any).asked.length, (window as any).sent.length]), [0, 0])
})
