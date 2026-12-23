// Sound as it goes between a page and the person's Mac, on either line. A packet is whose voice it is (0: the person,
// or their Pact, else a number given in the room), its number, the length of the Opus packet, the Opus packet, and then
// the one before it or nothing. Numbers are big endian and grow by one for every 20 ms, also through silence.
// The page uses this too, so it uses nothing of Node.

/** before: the packet with the number before this one, sent along where the line can lose some. */
export type Packet = { voice: number; number: number; opus: Uint8Array; before?: Uint8Array }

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

/** Nothing if it is no packet. An Opus packet of no length means: hush this voice, and drop what is held of it. */
export function readPacket(b: Uint8Array): Packet | null {
  if (b.length < HEAD || b.length > MOST) return null
  const head = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const end = HEAD + head.getUint16(5)
  if (end > b.length) return null
  return { voice: head.getUint8(0), number: head.getUint32(1), opus: b.subarray(HEAD, end), ...(end < b.length && { before: b.subarray(end) }) }
}

/** A packet from a line, only if that line is the one the call is on. From any other it is not even read. */
export const packetFrom = (who: string, on: string | undefined, b: Uint8Array): Packet | null => (who === on ? readPacket(b) : null)
