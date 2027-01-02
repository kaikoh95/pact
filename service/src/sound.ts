// A packet: whose voice it is (0: the person, or their Pact, else a number given in the room), its number, the length
// of the Opus packet, the Opus packet, then the one before it or nothing. Numbers are big endian and grow by one for
// every 20 ms, also through silence. The page uses this too, so it uses nothing of Node.

export type Packet = { voice: number; number: number; opus: Uint8Array; before?: Uint8Array }

// On a window's own line, where pictures also come as they are, a packet of sound begins with this: no piece of a picture does.
export const SOUND = 128
export const TOGETHER = 3

const HEAD = 7
const MOST = 1500 // bytes of one packet: more is not sound of 20 ms

export function writePacket({ voice, number, opus, before }: Packet): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(HEAD + opus.length + (before?.length ?? 0))
  const head = new DataView(out.buffer)
  head.setUint8(0, voice)
  head.setUint32(1, number)
  head.setUint16(5, opus.length)
  out.set(opus, HEAD)
  if (before) out.set(before, HEAD + opus.length)
  return out
}

/** An Opus packet of no length means: hush this voice, and drop what is held of it. */
export function readPacket(b: Uint8Array): Packet | null {
  if (b.length < HEAD || b.length > MOST) return null
  const head = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const end = HEAD + head.getUint16(5)
  if (end > b.length) return null
  return { voice: head.getUint8(0), number: head.getUint32(1), opus: b.subarray(HEAD, end), ...(end < b.length && { before: b.subarray(end) }) }
}

export function bundle(packets: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(packets.reduce((all, one) => all + one.length, 0))
  let at = 0
  for (const one of packets) { out.set(one, at); at += one.length }
  return out
}

/** A bundle has no room for the one before. */
export function alone(packet: Uint8Array): Uint8Array {
  const read = readPacket(packet)
  return read ? packet.subarray(0, HEAD + read.opus.length) : packet.subarray(0, 0)
}

export function unbundle(message: Uint8Array): Uint8Array[] {
  const packets: Uint8Array[] = []
  for (let at = 0; at < message.length;) {
    const end = at + HEAD <= message.length ? at + HEAD + new DataView(message.buffer, message.byteOffset + at).getUint16(5) : Infinity
    if (end > message.length || end - at > MOST) return []
    packets.push(message.subarray(at, end))
    at = end
  }
  return packets
}

export function soundWay(o: { send(message: Uint8Array): void; together: number }) {
  let direct: ((packet: Uint8Array) => void) | undefined
  let held: Uint8Array[] = []
  function flush() {
    if (held.length) o.send(bundle(held))
    held = []
  }
  return {
    send(packet: Uint8Array): void {
      if (direct) return direct(packet)
      const read = readPacket(packet)
      if (!read) return
      held.push(alone(packet))
      if (held.length >= o.together || !read.opus.length) flush()
    },
    over(next: ((packet: Uint8Array) => void) | undefined): void {
      flush()
      direct = next
    },
  }
}

export function eachOnce() {
  const voices = new Map<number, Set<number>>()
  return ({ voice, number, opus, before }: Packet): [number: number, opus: Uint8Array][] => {
    let seen = voices.get(voice)
    if (!seen) voices.set(voice, (seen = new Set()))
    const all: [number, Uint8Array][] = before && number ? [[number - 1, before], [number, opus]] : [[number, opus]]
    return all.filter(([n]) => {
      if (seen.has(n)) return false
      seen.add(n)
      if (seen.size > 500) seen.delete(seen.values().next().value!)
      return true
    })
  }
}
