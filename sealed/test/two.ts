// Two ends of a sealed line with a queue between them that the test carries by hand.
import { newKeys, seal, type Keys, type Sealed } from "../src/seal.ts"

export const meet = new Uint8Array(16).fill(3)
type About = { them: Uint8Array; hello: Uint8Array; words?: [number, number, number] }
type Side = { line?: Sealed; about?: About; broken: number; closed: number; got: [number, Uint8Array][]; out: Uint8Array[]; feed(packet: Uint8Array): void }

export function two(o: { pattern?: "XKpsk3" | "KK"; secrets?: [Uint8Array, Uint8Array]; who?: [string, string]; hello?: Uint8Array; most?: number; heard?: () => void; now?: () => number; later?: (ms: number, done: () => void) => () => void } = {}) {
  const pattern = o.pattern ?? "KK", keys: [Keys, Keys] = [newKeys(), newKeys()]
  const queue: [to: 0 | 1, packet: Uint8Array][] = []
  const side = (n: 0 | 1): Side => ({ broken: 0, closed: 0, got: [], out: [], feed: () => {} })
  const A = side(0), B = side(1), sides = [A, B] as const
  function start(n: 0 | 1) {
    const me = sides[n]
    me.feed = seal({
      pattern, role: n ? "responder" : "initiator", me: keys[n], them: pattern === "XKpsk3" && n ? undefined : keys[1 - n]!.public,
      secret: pattern === "XKpsk3" ? (o.secrets?.[n] ?? new Uint8Array(16).fill(5)) : undefined,
      meet, who: o.who?.[n], hello: n ? undefined : o.hello, most: o.most, now: o.now, later: o.later,
      put: packet => { me.out.push(packet); queue.push([(1 - n) as 0 | 1, packet]) },
      broken: () => { me.broken++ },
      ready: (line, about) => {
        me.line = line
        me.about = about
        line.onmessage = (kind, data) => { me.got.push([kind, data]); o.heard?.() }
        line.onclose = () => { me.closed++ }
      },
    })
  }
  start(1)
  start(0)
  const carry = () => { while (queue.length) { const [to, packet] = queue.shift()!; sides[to].feed(packet) } }
  return { A, B, queue, keys, carry }
}
