// A browser's side: pairing with a code, and a sealed line that comes back by itself when there is a reason to.
// While the page is hidden it sends nothing of its own. It looks again when the page is shown or the network is back.
import { newSigning, type Signing } from "./sign.ts"
import { b64, newKeys, passOf, printOf, readCode, say, seal, unb64, type Keys, type Sealed } from "./seal.ts"

/** What a browser keeps for one Mac. It has keys of its own for each. as and of: it is there to say a second yes, for this person. */
export type Paired = { at: string; meet: string; mac: string; me: { secret: string; public: string }; pass: string; sign: Signing; as?: "second" | "friend"; of?: string; account?: true; known?: true; tie?: string; claimed?: true } // account: it came in by signing in, with no code. known: a friend's, who confirmed an invitation. tie: it came by this browser's account, under that link with the Mac's person. claimed: made before there were such links, and its account has been told: these are the keys it is let into a job with, and outside a visit that Mac turns it away

export type Socket = {
  readonly readyState: number
  binaryType: BinaryType
  send(data: string | Uint8Array<ArrayBuffer>): void
  close(): void
  onmessage: ((event: MessageEvent) => void) | null
  onclose: ((event: CloseEvent) => void) | null
  onerror: ((event: Event) => void) | null
}
type Dial = (url: string, protocols: string[]) => Socket
export type Page = { hidden(): boolean; watch(look: () => void): () => void }
type Later = (ms: number, done: () => void) => () => void

const PATIENCE = 1500
const AGAIN = [0, 1000, 2000, 5000, 15_000]
// A socket that closes says no more than that, so this can't be sure of the reason.
const NO_GOOD = "That code has been used or is too old. Ask your Mac for a new one."
const OFFLINE = "You're offline. Connect, then ask your Mac for a new code."
const AWAY = "Your Mac is away. Check that it is on and online, then ask it for a new code."
const DROPPED = "The line to your Mac dropped. Ask your Mac for a new code."

const browserSocket: Dial = (url, protocols) => new WebSocket(url, protocols)
const lineTo = (at: string, meet: string) => `${at.replace(/^http/, "ws")}/line/${meet}`

/** me: keys made beforehand, for a code whose Mac is told the key some other way and then compares no words. */
export function pair(at: string, code: string, about: { name: string }, o: { words(three: number[]): void; socket?: Dial; me?: Keys }): Promise<Paired> {
  return new Promise((done, fail) => {
    const c = readCode(code)
    if (!c) return fail(new Error("That isn’t a code from Pact."))
    const me = o.me ?? newKeys(), sign = newSigning(), pass = b64(crypto.getRandomValues(new Uint8Array(32))), meet = b64(c.meet)
    const ws = (o.socket ?? browserSocket)(lineTo(at, meet), ["pact.1", passOf(c.secret)])
    ws.binaryType = "arraybuffer"
    let feed: ((packet: Uint8Array) => void) | undefined, over = false
    const stop = (why: string) => {
      if (over) return
      over = true
      fail(new Error(why))
      ws.close()
    }
    ws.onmessage = event => {
      if (over) return
      if (typeof event.data !== "string") return feed?.(new Uint8Array(event.data))
      if (feed) return stop(DROPPED) // the Mac went, or came back with new keys: it has forgotten the code
      if (event.data === "away") return stop(AWAY)
      if (event.data !== "here") return
      feed = seal({
        pattern: "XKpsk3", role: "initiator", me, them: c.mac, secret: c.secret, meet: c.meet,
        hello: new TextEncoder().encode(JSON.stringify({ print: printOf(pass), name: about.name, sign: sign.key })),
        put: packet => { if (!over) ws.send(packet as Uint8Array<ArrayBuffer>) },
        broken: () => stop(DROPPED),
        ready(line, { words }) {
          line.onmessage = (_, data) => {
            let told: { paired?: unknown; as?: unknown; of?: unknown; known?: unknown } = {}
            try { told = Object(JSON.parse(say(data))) } catch { /* not a yes */ }
            if (told.paired !== true) return stop("The Mac said no.")
            over = true
            done({ at, meet, mac: b64(c.mac), pass, me: { secret: b64(me.secret), public: b64(me.public) }, sign,
              ...((told.as === "second" || told.as === "friend") && { as: told.as, of: typeof told.of === "string" ? told.of : "" }),
              ...(told.as === "friend" && told.known === true && { known: true as const }) })
            ws.close()
          }
          o.words(words!)
        },
      })
    }
    ws.onerror = () => {}
    ws.onclose = () => stop(globalThis.navigator?.onLine === false ? OFFLINE : NO_GOOD)
  })
}

/** Whether that Mac has this browser on its list just now and is there: for a friend, that they are let into a job.
 *  Only the meeting point is asked, and the line is closed before anything is said on it. */
export function listed(p: Pick<Paired, "at" | "meet" | "pass">, o: { socket?: Dial; later?: Later } = {}): Promise<boolean> {
  return new Promise(done => {
    const later: Later = o.later ?? ((ms, end) => { const timer = setTimeout(end, ms); return () => clearTimeout(timer) })
    let ws: Socket
    try { ws = (o.socket ?? browserSocket)(lineTo(p.at, p.meet), ["pact.1", p.pass]) } catch { return done(false) }
    const answer = (yes: boolean) => {
      off()
      ws.onmessage = ws.onclose = null
      ws.close()
      done(yes)
    }
    const off = later(5000, () => answer(false))
    ws.onmessage = event => answer(event.data === "here")
    ws.onerror = () => {}
    ws.onclose = () => answer(false)
  })
}

const thePage = (): Page => typeof document === "undefined" ? { hidden: () => false, watch: () => () => {} } : {
  hidden: () => document.visibilityState === "hidden",
  watch(look) {
    document.addEventListener("visibilitychange", look)
    addEventListener("online", look)
    return () => {
      document.removeEventListener("visibilitychange", look)
      removeEventListener("online", look)
    }
  },
}

export function open(p: Omit<Paired, "sign">, o: {
  ready(line: Sealed): void
  state(s: "here" | "away" | "gone" | "removed"): void
  socket?: Dial; page?: Page; later?: Later
}): { check(): void; close(): void } {
  const me: Keys = { secret: unb64(p.me.secret), public: unb64(p.me.public) }
  const page = o.page ?? thePage()
  const later: Later = o.later ?? ((ms, done) => { const timer = setTimeout(done, ms); return () => clearTimeout(timer) })
  let ws: Socket | undefined, line: Sealed | undefined, feed: ((packet: Uint8Array) => void) | undefined
  let era = 0, tries = 0, over = false, unanswered = 0 // questions this socket has yet to answer. It answers them in turn
  let retry: (() => void) | undefined, patience: (() => void) | undefined

  function drop() {
    era++
    const was = line
    line = feed = undefined
    was?.close()
  }
  function hush() {
    patience?.()
    patience = undefined
  }
  /**
   * Only the answer to the last question shows that the line lives: anything else may have been on its way since
   * before a phone slept. It gives the line more time, though: on a slow one the answer can stand behind a lot.
   */
  function wait() {
    hush()
    const asked = ws
    patience = later(PATIENCE, () => { if (asked === ws) replace() })
  }

  function dial() {
    retry?.()
    retry = undefined
    hush()
    unanswered = 0
    const socket = ws = (o.socket ?? browserSocket)(lineTo(p.at, p.meet), ["pact.1", p.pass])
    socket.binaryType = "arraybuffer"
    socket.onmessage = event => {
      if (socket !== ws) return
      if (event.data === "!" && unanswered) unanswered--
      if (patience) unanswered ? wait() : hush()
      if (event.data === "!") return
      if (event.data === "away") {
        drop()
        return o.state("away")
      }
      if (typeof event.data !== "string") return feed?.(new Uint8Array(event.data))
      if (event.data !== "here") return
      drop()
      const mine = era
      o.state("here")
      feed = seal({
        pattern: "KK", role: "initiator", me, them: unb64(p.mac), meet: unb64(p.meet), who: printOf(p.pass),
        put: packet => { if (socket.readyState === 1) socket.send(packet as Uint8Array<ArrayBuffer>) },
        broken: () => { if (mine === era) lost() },
        ready: sealed => {
          line = sealed
          tries = 0
          o.ready(sealed)
        },
      })
    }
    socket.onerror = () => {}
    socket.onclose = event => { if (socket === ws) lost(event.code) }
  }

  /** The line is over. The next one is dialled from here, without waiting to hear that this one has closed. */
  function lost(code?: number) {
    const old = ws
    ws = undefined
    drop()
    hush()
    old?.close()
    if (code === 4403) {
      stop()
      return o.state("removed")
    }
    o.state("gone")
    retry = later(AGAIN[Math.min(tries++, AGAIN.length - 1)]!, () => {
      retry = undefined
      if (!page.hidden()) dial()
    })
  }

  function replace() {
    patience = undefined
    const old = ws
    drop()
    o.state("gone")
    dial()
    old?.close()
  }

  /** Asked only when there is a reason to doubt. The meeting point answers a question mark without waking. */
  function check() {
    if (over || page.hidden()) return
    if (!ws) return dial()
    if (ws.readyState > 1) return replace()
    if (patience) return
    if (ws.readyState === 1) {
      ws.send("?")
      unanswered++
    }
    wait()
  }

  function stop() {
    over = true
    retry?.()
    hush()
    unwatch()
  }

  const unwatch = page.watch(() => {
    if (page.hidden()) hush()
    else check()
  })
  if (!page.hidden()) dial()

  return {
    check,
    close() {
      if (over) return
      stop()
      const old = ws
      ws = undefined
      drop()
      old?.close()
    },
  }
}
