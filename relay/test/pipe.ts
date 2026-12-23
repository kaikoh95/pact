// A bad network on this Mac: passes UDP packets on with a delay, a loss and a speed limit, each way.
import { createSocket, type Socket } from "node:dgram"
export type Net = { bps?: number; loss?: number; delay?: number; queueMs?: number }
export async function pipe(o: Net & { host: string; port: number }) {
  const outside = createSocket("udp4"), inside = new Map<string, Socket>()
  const count = { down: 0, up: 0, lost: 0, full: 0, packets: 0 }
  let off = false, downKB = 0
  const lane = () => {
    let free = 0
    return (size: number, go: () => void) => {
      count.packets++
      if (off || Math.random() < (o.loss ?? 0)) { count.lost++; return }
      const now = performance.now(), start = Math.max(now, free)
      if (o.bps && start - now > (o.queueMs ?? 300)) { count.full++; return } // the router's queue is full
      free = start + (o.bps ? size * 8000 / o.bps : 0)
      const wait = free - now + (o.delay ?? 0)
      if (wait < 1) go(); else setTimeout(go, wait)
    }
  }
  const up = lane(), down = lane()
  outside.on("message", (m, from) => {
    const who = `${from.address}:${from.port}`
    let s = inside.get(who)
    if (!s) {
      s = createSocket("udp4"); inside.set(who, s)
      s.on("message", d => { count.down += d.length; down(d.length + 28, () => outside.send(d, from.port, from.address)) })
      s.on("error", () => {})
      s.bind(0, o.host)
    }
    count.up += m.length
    up(m.length + 28, () => s!.send(m, o.port, o.host))
  })
  await new Promise<void>(r => outside.bind(0, o.host, r))
  return { port: outside.address().port, count, cut: (yes: boolean) => { off = yes }, set: (n: Net) => Object.assign(o, n), close() { outside.close(); for (const s of inside.values()) s.close() } }
}
