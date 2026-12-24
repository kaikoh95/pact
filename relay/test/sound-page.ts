// The browser's side of sound-net.ts, built with the real pieces: the page's microphone and loudspeaker, the portal's
// direct line and its choice between the lines, and the sealed line. The microphone is a tone that the page makes, with a
// click once a second, and nothing is let through to the loudspeaker.
import { openDirect } from "../../pages/src/portal/direct.ts"
import { openSoundBack } from "../../pages/src/portal/sound.ts"
import { openSound } from "../../pages/src/sound/call.ts"
import type { Wire } from "../../pages/src/wire.ts"
import { say, seal, unb64 } from "../../sealed/src/seal.ts"
import { eachOnce, readPacket } from "../../service/src/sound.ts"

const clicks: number[] = [] // when each went into the microphone
const late: number[] = [] // and how long after it came out, in ms
let quiet = 0, blocks = 0, heard = false
const troubles: string[] = []
const numbers = new Set<number>()

const connect = AudioNode.prototype.connect as (...all: unknown[]) => AudioNode
/** Looks at what passes, block by block, and lets none of it be heard. */
function tap(context: AudioContext, look: (loudest: number, at: number) => void) {
  const node = context.createScriptProcessor(256, 1, 1), none = context.createGain()
  none.gain.value = 0
  node.onaudioprocess = event => {
    const sound = event.inputBuffer.getChannelData(0)
    event.outputBuffer.getChannelData(0).set(sound)
    look(sound.reduce((most, x) => Math.max(most, Math.abs(x)), 0), performance.now())
  }
  connect.call(node, none)
  connect.call(none, context.destination)
  return node
}

let out: AudioNode | undefined
let lastOut = 0
AudioNode.prototype.connect = function (this: AudioNode, to: unknown, ...rest: unknown[]) {
  if (!(to instanceof AudioDestinationNode)) return connect.call(this, to, ...rest)
  out ??= tap(to.context as AudioContext, (loudest, at) => {
    if (loudest > 0.02) heard = true
    if (!heard) return
    blocks++
    if (loudest < 0.02) quiet++
    if (loudest > 0.4 && at - lastOut > 500) {
      lastOut = at
      const sent = clicks.findLast(one => one < at)
      if (sent !== undefined) late.push(at - sent)
    }
  })
  return connect.call(this, out)
} as never

// a program's own web view has none of this, so it is made
if (!navigator.mediaDevices) Object.defineProperty(navigator, "mediaDevices", { value: {} })
navigator.mediaDevices.getUserMedia = async () => {
  const context = new AudioContext({ sampleRate: 48_000 }), tone = context.createOscillator(), level = context.createGain()
  const stream = context.createMediaStreamDestination()
  tone.frequency.value = 440
  level.gain.value = 0.1
  tone.connect(level)
  let lastIn = 0
  const look = tap(context, (loudest, at) => {
    if (loudest > 0.4 && at - lastIn > 500) clicks.push((lastIn = at))
  })
  connect.call(level, look)
  connect.call(level, stream)
  for (let second = 1; second < 60; second++) {
    level.gain.setValueAtTime(0.8, context.currentTime + second)
    level.gain.setValueAtTime(0.1, context.currentTime + second + 0.02)
  }
  tone.start()
  await context.resume()
  return stream.stream
}

const keys = JSON.parse(atob(location.hash.slice(1))) as { me: [string, string]; them: string }
const socket = new WebSocket(`ws://${location.host}/line`)
socket.binaryType = "arraybuffer"
socket.onopen = () => {
  const feed = seal({
    pattern: "KK", role: "initiator", me: { secret: unb64(keys.me[0]), public: unb64(keys.me[1]) }, them: unb64(keys.them), meet: new Uint8Array(16),
    put: packet => socket.send(packet as Uint8Array<ArrayBuffer>),
    broken: () => troubles.push("the line broke"),
    ready(line) {
      const direct = openDirect(() => back.cameDirect())
      const back = openSoundBack({ direct: () => direct.soundOver(), sealed: message => line.send(4, message) })
      const sound = openSound({ send: packet => back.send(packet), loud: () => {}, trouble: words => troubles.push(words) })
      const fresh = eachOnce()
      const take = (packet: Uint8Array) => {
        const read = readPacket(packet)
        if (!read) return
        for (const [number] of fresh(read)) numbers.add(number)
        sound.take(packet)
      }
      const answer = (piece: Uint8Array, over: "line" | "direct") => {
        if (!(piece[0]! & 2)) return // not the last piece of its picture
        const n = piece.slice(1, 5)
        if (over === "direct") direct.send(n)
        else line.send(2, n)
      }
      const to = { onpicture: answer, onsound: take } as unknown as Wire
      line.onmessage = (kind, data) => {
        if (kind === 2) { back.cameSealed(); answer(data, "line") }
        else if (kind === 3) void direct.heard(to, line, say(data))
        else if (kind === 4) for (const packet of back.sealedSound(data)) take(packet)
      }
      void sound.start()
    },
  })
  socket.onmessage = event => feed(new Uint8Array(event.data as ArrayBuffer))
}
setInterval(() => {
  const all = [...numbers]
  const missing = all.length ? Math.max(...all) - Math.min(...all) + 1 - all.length : 0
  void fetch("/report", { method: "POST", body: JSON.stringify({ late, quiet, blocks, missing, packets: all.length, troubles }) })
}, 500)
