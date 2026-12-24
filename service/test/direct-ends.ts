// A program that opens a direct line with its sound channel to a real browser, ends it, and has nothing else to do.
// direct.test.ts sees that it then ends by itself. It never calls cleanup().
//   node direct-ends.ts mac|browser   (which side ends the line)
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { chromium } from "playwright"
import { openDirect, type Told } from "../src/direct.ts"

const server = createServer((_, response) => response.end("<p>"))
await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
const browser = await chromium.launch()
const page = await browser.newPage()
await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)

let opened: () => void, ended: () => void, ready = false
const open = new Promise<void>(done => { opened = done }), closed = new Promise<void>(done => { ended = done })
const waiting: Told[] = []
async function carry(told: Told) {
  if ("offer" in told) {
    const answer = await page.evaluate(async offer => {
      const w = window as any
      const pc = w.pc = new RTCPeerConnection()
      pc.onicecandidate = (e: any) => e.candidate && w.found(e.candidate.candidate, e.candidate.sdpMid)
      pc.ondatachannel = () => {}
      await pc.setRemoteDescription({ type: "offer", sdp: offer })
      await pc.setLocalDescription()
      return pc.localDescription!.sdp as string
    }, told.offer)
    line.answer(answer)
    ready = true
    for (const one of waiting.splice(0)) await carry(one)
  } else if (!ready) waiting.push(told)
  else await page.evaluate(([candidate, mid]) => (window as any).pc.addIceCandidate({ candidate, sdpMid: mid }).catch(() => {}), [told.candidate, told.mid])
}
await page.exposeFunction("found", (candidate: string, mid: string) => line.candidate(candidate, mid))
const line = openDirect({ stun: [], bind: "127.0.0.1", tell: told => void carry(told), open: () => {}, heard: () => {}, closed: () => ended(), sound: { open: () => opened(), heard: () => {} } })
await open
if (process.argv[2] === "browser") await page.evaluate(() => (window as any).pc.close())
else line.close()
await closed
await browser.close()
server.close()
console.log("done")
