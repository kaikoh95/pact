// A Mac's portal and browsers that visit it, for the tests of both.
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { WebSocket } from "ws"
import { open, pair, type Paired, type Socket } from "../../sealed/src/browser.ts"
import { say, type Sealed } from "../../sealed/src/seal.ts"
import { openPortal, type Visit } from "../../service/src/portal.ts"

/** Sends the Origin a browser would, which Node's own WebSocket doesn't. */
export const socketFor = (at: string) => (url: string, protocols: string[]) => new WebSocket(url, protocols, { origin: at, perMessageDeflate: false }) as unknown as Socket

export type Clock = ReturnType<typeof clock>
/** A time and timers that the test holds. */
export function clock() {
  let now = Date.now()
  const timers: { at: number; ms: number; done: () => void; off: boolean }[] = []
  return {
    now: () => now,
    later: (ms: number, done: () => void) => { const t = { at: now + ms, ms, done, off: false }; timers.push(t); return () => { t.off = true } },
    waiting: () => timers.filter(t => !t.off).map(t => t.ms),
    /** The time of the next timer of this length comes, and only it goes off. */
    fire(ms: number) {
      const next = timers.find(t => !t.off && t.ms === ms)
      if (!next) throw new Error(`nothing waits ${ms} ms`)
      next.off = true
      now = Math.max(now, next.at)
      next.done()
    },
    jump(ms: number) { now += ms }, // without any timer firing, as when the Mac slept
  }
}

/** A promise that each of a portal's changes may settle. */
export function changed(portal: ReturnType<typeof openPortal>, what: () => unknown): Promise<void> {
  if (what()) return Promise.resolve()
  return new Promise(done => {
    const stop = portal.onChange(() => { if (what()) { stop(); done() } })
  })
}

export function macAt(at: string, o: { home?: string; now?: () => number; later?: Clock["later"] } = {}) {
  const home = o.home ?? mkdtempSync(join(tmpdir(), "pact-portal-"))
  const portal = openPortal({ home, at, now: o.now ?? Date.now, later: o.later })
  return { portal, home, close: () => portal.close(), remove: () => { portal.close(); rmSync(home, { recursive: true, force: true }) } }
}

/** Asks for a code, waiting first until the portal has reached its meeting point. */
export async function codeFor(portal: ReturnType<typeof openPortal>, visit: Visit = { what: "mine" }) {
  await changed(portal, () => portal.reached())
  return portal.code(visit)
}

/** A browser scans the code, and the person on the Mac says yes or no. */
export async function visit(portal: ReturnType<typeof openPortal>, at: string, o: { name?: string; yes?: boolean; visit?: Visit } = {}) {
  const { code } = await codeFor(portal, o.visit)
  let onPhone: number[] = []
  const done = pair(at, code, { name: o.name ?? "Phone", sign: "" }, { socket: socketFor(at), words: three => { onPhone = three } })
  done.catch(() => {}) // the caller looks at it, once the Mac has answered
  await changed(portal, () => portal.asks().length)
  const asked = portal.asks()[0]!
  portal.answer(asked.id, o.yes ?? true)
  return { done, asked, code, onPhone: () => onPhone }
}

/** A line that stays open, with everything it has heard. */
export function talk(p: Paired, at: string) {
  const got: string[] = [], states: string[] = [], lines: Sealed[] = [], ended: number[] = []
  const watchers = new Set<() => void>()
  const stir = () => { for (const look of watchers) look() }
  const port = open(p, {
    socket: socketFor(at),
    state: s => { states.push(s); stir() },
    ready: line => {
      const n = lines.push(line) - 1
      line.onmessage = (_, d) => { got.push(say(d)); stir() }
      line.onclose = () => { ended.push(n); stir() }
      stir()
    },
  })
  return {
    ...port, got, states, lines, ended,
    say: (words: string) => lines.at(-1)!.send(0, words),
    until(what: () => unknown) {
      if (what()) return Promise.resolve()
      return new Promise<void>(done => {
        const look = () => { if (what()) { watchers.delete(look); done() } }
        watchers.add(look)
      })
    },
  }
}

/** Everything the Mac hears on any of its lines, and the lines themselves. */
export function listen(portal: ReturnType<typeof openPortal>, reply?: (words: string) => string) {
  const heard: string[] = [], lines: Sealed[] = [], who: string[] = [], ended: number[] = []
  const watchers = new Set<() => void>()
  const stir = () => { for (const look of watchers) look() }
  portal.onLine((browser, line) => {
    const n = lines.push(line) - 1
    who.push(browser.name)
    line.onmessage = (_, d) => {
      heard.push(say(d))
      if (reply) line.send(0, reply(say(d)))
      stir()
    }
    line.onclose = () => { ended.push(n); stir() }
    stir()
  })
  return {
    heard, lines, who, ended,
    until(what: () => unknown) {
      if (what()) return Promise.resolve()
      return new Promise<void>(done => {
        const look = () => { if (what()) { watchers.delete(look); done() } }
        watchers.add(look)
      })
    },
  }
}
