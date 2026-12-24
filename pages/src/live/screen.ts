// Shows live pictures on a canvas, whichever line their pieces come over. Each piece has u8 flags (1: the picture can be
// shown by itself, 2: its last piece), u32 the picture's number and f64 ms in front of its H.264. Pictures are shown in
// the order of their numbers, so that moving from one line to another neither repeats nor loses one.
const HEAD = 13
const EARLY = 12 // this many later pictures and the missing one isn't coming: a whole one is asked for

export function screen(canvas: HTMLCanvasElement, o: { arrived(n: number, over: string): void; lost(): void; drawn(n: number): void }) {
  const context = canvas.getContext("2d", { alpha: false })!
  const parts: Record<string, { n: number; all: Uint8Array[] }> = {}, early = new Map<number, [boolean, number, Uint8Array]>()
  let decoder: VideoDecoder | undefined, next = 0, closed = false
  const decoding: number[] = [] // the numbers of what the decoder has, in the order they come out

  function broken() {
    decoder = undefined
    decoding.length = 0
    if (!closed) o.lost()
  }
  function show(fresh: boolean, ms: number, data: Uint8Array, n: number) {
    if (!decoder || decoder.state === "closed") {
      if (!fresh) return o.lost()
      decoder = new VideoDecoder({
        error: broken,
        output(frame) {
          if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
            canvas.width = frame.displayWidth
            canvas.height = frame.displayHeight
            canvas.style.aspectRatio = `${frame.displayWidth} / ${frame.displayHeight}`
            canvas.parentElement!.style.setProperty("--shape", String(frame.displayWidth / frame.displayHeight))
          }
          context.drawImage(frame, 0, 0)
          frame.close()
          o.drawn(decoding.shift()!)
        },
      })
      // The profile and level, from the sequence parameters that stand first in a whole picture.
      decoder.configure({ codec: "avc1." + [...data.subarray(5, 8)].map((x) => x.toString(16).padStart(2, "0")).join(""), optimizeForLatency: true })
    }
    try {
      decoding.push(n)
      decoder.decode(new EncodedVideoChunk({ type: fresh ? "key" : "delta", timestamp: ms * 1000, data: data as Uint8Array<ArrayBuffer> }))
    } catch {
      broken()
    }
  }

  return {
    piece(bytes: Uint8Array, over: string) {
      if (bytes.length <= HEAD) return
      const view = new DataView(bytes.buffer, bytes.byteOffset), flags = bytes[0]!, n = view.getUint32(1), ms = view.getFloat64(5)
      let held = parts[over]
      if (held?.n !== n) held = parts[over] = { n, all: [] } // what was left of another is no use
      held.all.push(bytes.slice(HEAD))
      if (!(flags & 2)) return
      delete parts[over]
      const data = new Uint8Array(held.all.reduce((sum, part) => sum + part.length, 0))
      let at = 0
      for (const part of held.all) (data.set(part, at), (at += part.length))
      o.arrived(n, over)
      // A whole one needs nothing before it.
      if (flags & 1 && n >= next) {
        for (const earlier of early.keys()) if (earlier < n) early.delete(earlier)
        next = n
      }
      if (n < next) return
      early.set(n, [(flags & 1) === 1, ms, data])
      for (let one; (one = early.get(next)); next++) (early.delete(next), show(...one, next))
      if (early.size > EARLY) (early.clear(), o.lost())
    },
    close() {
      closed = true
      if (decoder && decoder.state !== "closed") decoder.close()
    },
  }
}
