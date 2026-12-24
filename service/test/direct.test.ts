// The direct line from the Mac to a browser, with a real browser at the other end, both on this Mac's own loopback.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { fileURLToPath } from "node:url"
import test, { after, before } from "node:test"
import { chromium, type Browser, type Page } from "playwright"
import { cleanup, openDirect, type Told } from "../src/direct.ts"

const server = createServer((_, response) => response.end("<p>"))
let browser: Browser
before(async () => {
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  browser = await chromium.launch()
})
after(async () => { await browser.close(); server.close(); cleanup() })

/** The browser's side, as the portal's page does it, with the test carrying what passes over the sealed line. */
async function meet(page: Page, change: (answer: string) => string = answer => answer, sound?: Parameters<typeof openDirect>[0]["sound"]) {
  const got: Buffer[] = []
  let heard: (b: Buffer) => void = () => {}, opened: (send: (b: Uint8Array) => void) => void, ended: () => void
  const open = new Promise<(b: Uint8Array) => void>(done => { opened = done }), closed = new Promise<void>(done => { ended = done })
  await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
  const waiting: Told[] = []
  let ready = false
  const carry = async (told: Told) => {
    if ("offer" in told) {
      const answer = await page.evaluate(async offer => {
        const w = window as any
        const pc = w.pc = new RTCPeerConnection()
        pc.onicecandidate = (e: any) => e.candidate && w.found(e.candidate.candidate, e.candidate.sdpMid)
        pc.ondatachannel = ({ channel }: any) => {
          if (channel.label === "sound") {
            w.sound = channel
            channel.binaryType = "arraybuffer"
            channel.onmessage = (e: any) => w.soundThere([...new Uint8Array(e.data)])
            return
          }
          w.channel = channel; channel.binaryType = "arraybuffer"; channel.onmessage = (e: any) => w.heardThere([...new Uint8Array(e.data)]) }
        await pc.setRemoteDescription({ type: "offer", sdp: offer })
        await pc.setLocalDescription()
        return pc.localDescription!.sdp as string
      }, told.offer)
      direct.answer(change(answer))
      ready = true
      for (const one of waiting.splice(0)) await carry(one)
    } else if (!ready) waiting.push(told)
    else await page.evaluate(([candidate, mid]) => (window as any).pc.addIceCandidate({ candidate, sdpMid: mid }).catch(() => {}), [told.candidate, told.mid])
  }
  await page.exposeFunction("found", (candidate: string, mid: string) => direct.candidate(candidate, mid))
  await page.exposeFunction("heardThere", (bytes: number[]) => got.push(Buffer.from(bytes)))
  const direct = openDirect({ ...(sound && { sound }), stun: [], bind: "127.0.0.1", tell: told => void carry(told), open: send => opened(send), heard: b => heard(b), closed: () => ended() })
  return { direct, got, open, closed, hear: (listen: (b: Buffer) => void) => { heard = listen } }
}

test("it opens, and bytes go both ways", async t => {
  const page = await browser.newPage()
  t.after(() => page.close())
  const line = await meet(page)
  t.after(() => line.direct.close())
  const back = new Promise<Buffer>(line.hear)
  const send = await line.open
  send(new Uint8Array([1, 2, 3]))
  await page.waitForFunction(() => (window as any).channel?.readyState === "open")
  await page.evaluate(() => (window as any).channel.send(new Uint8Array([4, 5])))
  assert.deepEqual([...await back], [4, 5])
  while (!line.got.length) await new Promise(done => setImmediate(done))
  assert.deepEqual([...line.got[0]!], [1, 2, 3])
})

test("sound has a channel of its own beside the pictures', without order and never sent again", async t => {
  const page = await browser.newPage()
  t.after(() => page.close())
  const there: number[][] = [], here: number[][] = []
  await page.exposeFunction("soundThere", (bytes: number[]) => there.push(bytes))
  let opened: (send: (b: Uint8Array) => void) => void
  const open = new Promise<(b: Uint8Array) => void>(done => { opened = done })
  const line = await meet(page, answer => answer, { open: send => opened(send), heard: packet => void here.push([...packet]) })
  t.after(() => line.direct.close())
  const send = await open
  send(new Uint8Array([6, 7]))
  await page.waitForFunction(() => (window as any).sound?.readyState === "open")
  await page.evaluate(() => (window as any).sound.send(new Uint8Array([8])))
  while (!there.length || !here.length) await new Promise(done => setImmediate(done))
  assert.deepEqual([there, here, line.got], [[[6, 7]], [[8]], []])
  assert.deepEqual(await page.evaluate(() => [(window as any).sound.ordered, (window as any).sound.maxRetransmits]), [false, 0])
})

test("a line with another certificate never opens", async t => {
  const page = await browser.newPage()
  t.after(() => page.close())
  const line = await meet(page, answer => answer.replace(/a=fingerprint:sha-256 (\w\w)/, (_, two) => `a=fingerprint:sha-256 ${two === "AA" ? "BB" : "AA"}`))
  t.after(() => line.direct.close())
  const which = await Promise.race([line.open.then(() => "opened"), line.closed.then(() => "closed")])
  assert.equal(which, "closed")
})

for (const who of ["mac", "browser"]) test(`a program whose direct line the ${who} has ended ends by itself within 5 s`, async t => {
  const child = spawn(process.execPath, [fileURLToPath(new URL("direct-ends.ts", import.meta.url)), who], { stdio: ["ignore", "pipe", "inherit"] })
  t.after(() => child.kill("SIGKILL"))
  const ended = new Promise<number | null>(done => child.once("exit", done))
  await new Promise<void>((done, failed) => { child.stdout.once("data", () => done()); void ended.then(code => failed(new Error(`it ended early, with ${code}`))) })
  let late: NodeJS.Timeout | undefined
  const code = await Promise.race([ended, new Promise<string>(done => { late = setTimeout(done, 5000, "still running") })])
  clearTimeout(late)
  assert.equal(code, 0)
})
