// The Mac's side of the meeting point: who may come, pairing, and a sealed line for each browser that is there. A circle
// has a meeting point of its own, run by the same rules, and there the other Macs of the circle come in as browsers do.
// Nothing the meeting point says is trusted. It can only carry packets that it can't open, or not carry them.
//
// To look at it by hand, with a meeting point on this Mac only:  node service/src/portal.ts --try
import { randomBytes } from "node:crypto"
import { chmodSync, existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { ed25519 } from "@noble/curves/ed25519.js"
import { wordlist } from "@scure/bip39/wordlists/english.js"
import { WebSocket } from "ws"
import { b64, meetOf, newKeys, passOf, printOf, say, seal, threeOf, unb64, writeCode, type Keys, type Sealed } from "../../sealed/src/seal.ts"
import type { Browser } from "./contract.ts"
import { newId, writeSafe } from "./keys.ts"
import { Sorry } from "./line.ts"
import { newPushKeys, type PushKeys, type Subscriber } from "./push.ts"

export type Visit = { what: "mine" } | { what: "second"; cents: number; name: string } | { what: "friend"; job: string; may: "watch" | "control"; minutes: number } | { what: "circle"; by?: string } // by: who was asked to bring them
export type { Browser }
export type Asking = { id: string; name: string; words: string[]; by?: string } // a browser or a person that waits for a yes
export type Member = { id: string; print: string; key: string } // another Mac of a circle: who may come in beside the browsers
/** Someone who came with a circle's code. letIn: the person said yes, and the line is theirs to go on with. */
export type Guest = { name: string; letIn(line: Sealed): void }

type Kept = { id: string; print: string; key: string; name: string; sign: string; what: Browser["what"]; seen: number; called?: string; job?: string; may?: "watch" | "control"; until?: number; push?: PushKeys; endpoint?: string }
type Code = { secret: Uint8Array; until: number; visit: Visit }
type Saved = { me: { secret: string; public: string }; meet: string; browsers: Kept[]; codes?: { secret: string; until: number; visit: Visit }[] } // codes: only those that outlast a restart
type Line = { print: string; feed(packet: Uint8Array): void; browser?: string; member?: string; sealed?: Sealed; here?: boolean; ask?: string }

const CODE_LASTS = 120_000
const ASK_LASTS = 120_000
const CODES = 5
const LINES = 32
const BROWSERS = 100 // as many as the meeting point keeps
const MOST_SAID = 1024 * 1024 // as much as a window on the Mac may say at once
const PING = 45_000
const PATIENCE = 1500
const ANSWERED = 10_000
const AGAIN = [0, 1000, 2000, 5000, 15_000]
const UNREACHED = "Pact can't reach its meeting point. Check that this Mac is online, then try again."

function load(path: string): Saved {
  if (!existsSync(path)) {
    const me = newKeys()
    const made: Saved = { me: { secret: b64(me.secret), public: b64(me.public) }, meet: b64(ed25519.utils.randomSecretKey()), browsers: [] }
    writeSafe(path, JSON.stringify(made))
    return made
  }
  chmodSync(path, 0o600)
  try {
    const saved = JSON.parse(readFileSync(path, "utf8")) as Saved
    const key = (s: unknown) => typeof s === "string" && unb64(s).length === 32
    if (![saved.me.secret, saved.me.public, saved.meet].every(key) || !saved.browsers.every(b => b.id && b.print && key(b.key))) throw new Error()
    if (!(saved.codes ?? []).every(c => typeof c.secret === "string" && unb64(c.secret).length === 16 && Number.isFinite(c.until) && c.visit?.what)) throw new Error()
    return saved
  } catch {
    // New keys in its place would be another Mac to every browser, so it is left as it is.
    throw new Error("Pact's list of paired browsers can't be read. Restore portal.json in Pact's folder from a backup.")
  }
}

/** A name that someone else chose, as it can be shown: it can't reorder or swamp what is around it. */
export const plain = (name: string): string => [...name.replace(/[\p{Cc}\p{Zl}\p{Zp}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")].slice(0, 60).join("").trim()

/** What a browser says about itself while it pairs. */
function aboutOf(hello: Uint8Array) {
  const { print, name, sign } = JSON.parse(say(hello)) as { print?: unknown; name?: unknown; sign?: unknown }
  if (typeof print !== "string" || !/^[\w-]{43}$/.test(print) || typeof name !== "string" || typeof sign !== "string" || !/^[0-9a-f]{64}$/.test(sign)) throw new Error("not a browser")
  return { print, sign, name: plain(name) || "A browser" }
}

export function openPortal(o: {
  home: string
  at: string // the portal's address
  now(): number
  later?(ms: number, done: () => void): () => void
  owner?(): string // the person's name, for a browser that is there to say a second yes for them
  paired?(browser: { id: string; key: string; name: string }, visit: Visit): void // someone was let in. key: the one they sign with
  lasts?: number // how long a code works, when it is longer than usual. It is then kept across a restart
  guest?(hello: Uint8Array, visit: Extract<Visit, { what: "circle" }>): Guest // needed for a circle's codes
}) {
  const path = join(o.home, "portal.json")
  const saved = load(path)
  const later = o.later ?? ((ms: number, done: () => void) => { const timer = setTimeout(done, ms); return () => clearTimeout(timer) })
  const me: Keys = { secret: unb64(saved.me.secret), public: unb64(saved.me.public) }
  const sign = unb64(saved.meet), signer = ed25519.getPublicKey(sign), meet = meetOf(signer)

  const lines = new Map<number, Line>() // by the number the meeting point gave
  const codes = new Map<string, Code>((saved.codes ?? []).map(c => [printOf(passOf(unb64(c.secret))), { ...c, secret: unb64(c.secret) }])) // by the fingerprint of the pass
  let members: Member[] = []
  const comers = new Set<(member: string, line: Sealed) => void>()
  const known = new Map<string, (there: boolean) => void>() // codes the meeting point hasn't said it knows yet
  const asks = new Map<string, Asking & { until: number; off(): void; yes(): void; no(): void }>()
  const changes = new Set<() => void>()
  const listeners = new Set<(who: Browser, line: Sealed) => void>()
  const ends = new Map<string, () => void>() // a friend's id → stops the clock on their visit

  let ws: WebSocket | undefined, closed = false, tries = 0
  let again: (() => void) | undefined, ping: (() => void) | undefined, patience: (() => void) | undefined

  const changed = () => { for (const look of [...changes]) look() }
  const reached = () => ws?.readyState === WebSocket.OPEN
  const tell = (message: unknown) => { if (reached()) ws!.send(JSON.stringify(message)) }
  const put = (n: number, packet: Uint8Array) => {
    if (!reached()) return
    const out = Buffer.alloc(4 + packet.length)
    out.writeUInt32BE(n)
    out.set(packet, 4)
    ws!.send(out)
  }

  /** Writes down what is in memory. For what may wait until the next time: a full disk must not stop a line. */
  function note() {
    try { writeSafe(path, JSON.stringify(saved)) }
    catch (error) { console.error(`Pact couldn't write down its paired browsers: ${error instanceof Error ? error.name : "unknown"}`) }
  }

  const listed = (b: Kept): Browser => ({
    id: b.id, name: b.name, what: b.what, here: [...lines.values()].some(l => l.here && l.browser === b.id), seen: b.seen,
    ...b.what === "second" && { called: b.called },
    ...b.what === "friend" && { job: b.job, may: b.may, until: b.until },
  })

  // ---------- Who may come ----------

  const letIn = () => tell({ let: [...saved.browsers, ...members].map(one => one.print) })

  /** Codes that outlast a restart are written down as they are now. */
  function noteCodes() {
    if (o.lasts === undefined) return
    saved.codes = [...codes.values()].filter(c => o.now() <= c.until).map(c => ({ ...c, secret: b64(c.secret) }))
    note()
  }

  /** Takes these off the list, tells the meeting point, and ends their lines. */
  function remove(who: (b: Kept) => boolean) {
    const gone = saved.browsers.filter(who)
    if (!gone.length) return false
    saved.browsers = saved.browsers.filter(b => !gone.includes(b))
    letIn()
    for (const b of gone) {
      ends.get(b.id)?.()
      ends.delete(b.id)
      for (const [n, line] of lines) if (line.browser === b.id) shut(n)
    }
    changed()
    return true
  }

  /** A friend's visit that is over is not remembered. */
  function expire() {
    if (remove(b => b.until !== undefined && b.until <= o.now())) note()
  }

  function watchClock(b: Kept) {
    if (b.until !== undefined) ends.set(b.id, later(Math.max(0, b.until - o.now()), expire))
  }

  // ---------- Lines ----------

  /** The line is gone at the meeting point already. */
  function forget(n: number) {
    const line = lines.get(n)
    if (!line) return
    lines.delete(n)
    line.sealed?.close()
  }
  function shut(n: number) {
    if (!lines.has(n)) return
    tell({ close: n })
    forget(n)
  }

  function came(n: number, print: string) {
    forget(n)
    expire()
    if (lines.size >= LINES) return tell({ close: n })
    const browser = saved.browsers.find(b => b.print === print)
    const member = browser ? undefined : members.find(m => m.print === print)
    const code = browser || member ? undefined : codes.get(print)
    if (codes.delete(print)) noteCodes() // a code works once
    if (!browser && !member && !(code && o.now() <= code.until)) return tell({ close: n })

    const line: Line = { print, browser: browser?.id, member: member?.id, feed: () => {} }
    lines.set(n, line)
    const shared = {
      me, meet, role: "responder" as const, most: MOST_SAID, later: o.later,
      put: (packet: Uint8Array) => put(n, packet),
      broken: () => { if (lines.get(n) === line) shut(n) },
    }
    line.feed = browser
      ? seal({ ...shared, pattern: "KK", them: unb64(browser.key), who: print, ready: sealed => hand(line, browser, sealed) })
      : member
      ? seal({ ...shared, pattern: "KK", them: unb64(member.key), who: print, ready: sealed => { line.sealed = sealed; for (const listen of [...comers]) listen(member.id, sealed) } })
      : seal({ ...shared, pattern: "XKpsk3", secret: code!.secret, ready: (sealed, about) => ask(n, line, sealed, about, code!.visit) })
  }

  /** A line to a paired browser, given to whoever serves it. */
  function hand(line: Line, browser: Kept, sealed: Sealed) {
    line.sealed = sealed
    const theirs: Sealed = { send: sealed.send, close: sealed.close, onmessage: () => {}, onclose: () => {}, ondrain: () => {}, get behind() { return sealed.behind }, get piece() { return sealed.piece }, set piece(bytes) { sealed.piece = bytes } }
    sealed.ondrain = () => theirs.ondrain()
    sealed.onmessage = (kind, data) => {
      // The first packet of a line can be an old one played again. One that opens after the Mac's answer can't be.
      if (!line.here) {
        line.here = true
        browser.seen = o.now()
        note()
        changed()
      }
      theirs.onmessage(kind, data)
    }
    sealed.onclose = () => {
      if (line.here) {
        browser.seen = o.now()
        if (saved.browsers.includes(browser)) note()
        changed()
      }
      theirs.onclose()
    }
    for (const listen of [...listeners]) listen(listed(browser), theirs)
  }

  // ---------- Pairing ----------

  function ask(n: number, line: Line, sealed: Sealed, about: { them: Uint8Array; hello: Uint8Array; hash: Uint8Array }, visit: Visit) {
    const id = newId(), words = threeOf(about.hash).map(i => wordlist[i]!)
    const done = () => {
      const waiting = asks.get(id)
      if (!waiting) return false
      asks.delete(id)
      waiting.off()
      return true
    }
    const no = () => {
      done()
      sealed.send(0, JSON.stringify({ paired: false }))
      shut(n)
    }
    // what each kind of visit is shown as, and what a yes does
    let name: string, by: string | undefined, yes: () => void
    if (visit.what === "circle") {
      const guest = o.guest!(about.hello, visit)
      name = guest.name
      by = visit.by
      yes = () => {
        done()
        try { guest.letIn(sealed) }
        catch (error) {
          no()
          throw error
        }
      }
    } else {
      const said = aboutOf(about.hello)
      if (saved.browsers.some(b => b.print === said.print)) throw new Error("a pass that another browser has")
      name = said.name
      yes = () => {
        const browser: Kept = {
          id, ...said, key: b64(about.them), what: visit.what, seen: o.now(),
          ...visit.what === "friend" && { job: visit.job, may: visit.may, until: o.now() + visit.minutes * 60_000 },
          ...visit.what === "second" && { called: visit.name },
        }
        try {
          writeSafe(path, JSON.stringify({ ...saved, browsers: [...saved.browsers, browser] }))
        } catch (error) {
          no() // what can't be written down isn't let in
          throw error
        }
        saved.browsers.push(browser)
        watchClock(browser)
        o.paired?.({ id: browser.id, key: browser.sign, name: browser.name }, visit)
        letIn() // before the browser hears of it, so that it can come at once
        done()
        sealed.send(0, JSON.stringify({ paired: true, ...visit.what === "second" && { as: "second", of: o.owner?.() } }))
      }
    }
    line.sealed = sealed
    line.ask = id
    sealed.onclose = () => { if (done()) changed() }
    asks.set(id, { id, name, words, ...by !== undefined && { by }, until: o.now() + ASK_LASTS, off: later(ASK_LASTS, () => answer(id, false)), yes, no })
    changed()
  }

  function answer(id: string, yes: boolean) {
    const waiting = asks.get(id)
    if (!waiting) return // it left, or was answered in another window
    try {
      if (yes && o.now() <= waiting.until) waiting.yes()
      else waiting.no()
    } finally {
      changed()
    }
  }

  // ---------- The meeting point ----------

  function connect() {
    again?.()
    again = undefined
    const url = new URL(`${o.at.replace(/^http/, "ws")}/mac/${b64(meet)}`), at = o.now()
    const signature = ed25519.sign(new TextEncoder().encode(`pact/1 meet ${url.host} ${b64(meet)} ${at}`), sign)
    const socket = ws = new WebSocket(url, {
      headers: { authorization: `Pact ${b64(signer)}.${at}.${b64(signature)}` }, perMessageDeflate: false, maxPayload: 128 * 1024, handshakeTimeout: 10_000,
    })
    socket.on("open", () => {
      if (socket !== ws) return
      letIn()
      changed()
    })
    socket.on("message", (data: Buffer, binary) => {
      if (socket !== ws) return
      const text = binary ? undefined : String(data)
      if (patience) text === "!" ? hush() : wait()
      if (text === undefined) {
        if (data.length >= 4) lines.get(data.readUInt32BE(0))?.feed(new Uint8Array(data.subarray(4)))
        return
      }
      if (text === "!") return changed()
      try {
        heard(JSON.parse(text))
      } catch {
        console.error("Pact's meeting point said something that isn't understood.")
      }
    })
    socket.on("error", () => {}) // "close" follows
    socket.on("close", code => { if (socket === ws) lost(code) })
  }

  function heard(message: unknown) {
    const m = Object(message) as { lines?: unknown; came?: unknown; print?: unknown; gone?: unknown; once?: unknown }
    const number = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 0xffffffff
    if (typeof m.once === "string") known.get(m.once)?.(true)
    if (number(m.came) && typeof m.print === "string") came(m.came, m.print)
    if (number(m.gone)) forget(m.gone)
    if (Array.isArray(m.lines)) {
      tries = 0
      for (const [n, print] of m.lines.filter(Array.isArray)) if (number(n) && typeof print === "string") came(n, print)
    }
  }

  function lost(code: number) {
    ws = undefined
    hush()
    for (const n of [...lines.keys()]) forget(n)
    for (const answer of [...known.values()]) answer(false)
    changed()
    if (closed || code === 4409) return // another service with the same keys has taken its place
    again = later(AGAIN[Math.min(tries++, AGAIN.length - 1)]!, connect)
  }

  function drop() {
    const old = ws
    if (!old) return
    lost(1006)
    old.terminate()
  }

  /** Whether the line to the meeting point still works. For when there is a reason to doubt it, such as the Mac waking. */
  function check() {
    if (closed) return
    if (!ws) return connect()
    if (!reached() || patience) return
    ws.send("?")
    wait()
  }

  function hush() {
    patience?.()
    patience = undefined
  }
  /**
   * Only the answer shows that the line lives: anything else may have been on its way since before the Mac slept.
   * It gives the line more time, though: on a slow one the answer can stand behind a lot.
   */
  function wait() {
    hush()
    patience = later(PATIENCE, () => {
      patience = undefined
      drop()
    })
  }

  function look() {
    ping = later(PING, () => {
      if (ws) check() // one that was told to stay away stays away
      look()
    })
  }

  for (const b of saved.browsers) watchClock(b)
  connect()
  look()

  return {
    /** Shown only once the meeting point knows it, so that a quick scan never finds it closed. */
    async code(visit: Visit): Promise<{ code: string; until: number }> {
      expire()
      if (visit.what !== "circle" && saved.browsers.length >= BROWSERS) throw new Sorry("Too many browsers are paired. Remove one first.")
      // Just started, or between two tries: the person asked, so it is tried now and waited for.
      if (!ws && !closed) connect()
      const trying = ws
      if (trying?.readyState === WebSocket.CONNECTING) await new Promise<void>(done => { trying.once("open", () => done()); trying.once("close", () => done()) })
      if (!reached()) throw new Sorry(UNREACHED)
      const secret = new Uint8Array(randomBytes(16)), print = printOf(passOf(secret)), until = o.now() + (o.lasts ?? CODE_LASTS)
      codes.set(print, { secret, until, visit })
      while (codes.size > CODES) codes.delete(codes.keys().next().value!)
      const there = new Promise<boolean>(done => {
        const off = later(ANSWERED, () => known.get(print)?.(false))
        known.set(print, yes => {
          known.delete(print)
          off()
          done(yes)
        })
      })
      tell({ once: { print, until } })
      if (!await there) {
        codes.delete(print)
        throw new Sorry(UNREACHED)
      }
      noteCodes()
      return { code: writeCode({ meet, mac: me.public, secret }), until }
    },
    answer,
    end(id: string): void {
      if (asks.has(id)) return answer(id, false)
      if (remove(b => b.id === id)) writeSafe(path, JSON.stringify(saved)) // out already, even if this fails
    },
    /** The key this browser subscribes to notices with, made the first time it is wanted. */
    pushKey(id: string): string | undefined {
      const browser = saved.browsers.find(b => b.id === id)
      if (!browser) return
      if (!browser.push) {
        browser.push = newPushKeys()
        note()
      }
      return browser.push.public
    },
    /** Where this browser's push service wakes it, or nothing: it wants no notices. */
    notices(id: string, endpoint: string | null): void {
      const browser = saved.browsers.find(b => b.id === id)
      if (!browser || (browser.endpoint ?? null) === endpoint) return
      if (endpoint === null) delete browser.endpoint
      else browser.endpoint = endpoint
      writeSafe(path, JSON.stringify(saved))
    },
    /** The key this browser signs with. */
    signsWith: (id: string) => saved.browsers.find(b => b.id === id)?.sign,
    subscribers: (what: "mine" | "second" = "mine"): Subscriber[] => saved.browsers.flatMap(b => b.what === what && b.push && b.endpoint ? [{ id: b.id, endpoint: b.endpoint, keys: b.push }] : []),
    list(): Browser[] {
      expire()
      return saved.browsers.map(listed)
    },
    asks: (): Asking[] => [...asks.values()].map(({ id, name, words, by }) => ({ id, name, words, ...by !== undefined && { by } })),
    /** The codes that still work, and taking one back. The meeting point may still open a line for it, which is then shut. */
    codes: (): { id: string; until: number }[] => [...codes].filter(([, c]) => o.now() <= c.until).map(([id, c]) => ({ id, until: c.until })),
    drop(id?: string): void {
      if (id === undefined) codes.clear()
      else codes.delete(id)
      noteCodes()
      changed()
    },
    /** What another Mac needs to reach this one: the key of its sealed lines and its meeting point. */
    own: (): { line: string; meet: string; me: { secret: string; public: string } } => ({ line: saved.me.public, meet: b64(meet), me: saved.me }),
    /** The other Macs of the circle, whole each time. Whoever isn't among them any more is shown out at once. */
    members(all: Member[]): void {
      members = [...all]
      letIn()
      for (const [n, line] of lines) if (line.member !== undefined && !all.some(m => m.id === line.member && m.print === line.print)) shut(n)
    },
    onMember(listen: (member: string, line: Sealed) => void): () => void {
      comers.add(listen)
      return () => comers.delete(listen)
    },
    onLine(listen: (who: Browser, line: Sealed) => void): () => void {
      listeners.add(listen)
      return () => listeners.delete(listen)
    },
    onChange(listen: () => void): () => void {
      changes.add(listen)
      return () => changes.delete(listen)
    },
    reached,
    check,
    close(): void {
      if (closed) return
      closed = true
      again?.()
      ping?.()
      hush()
      for (const off of ends.values()) off()
      for (const n of [...lines.keys()]) forget(n)
      for (const answer of [...known.values()]) answer(false)
      const old = ws
      ws = undefined
      if (!old) return
      if (old.readyState === WebSocket.OPEN) old.close(1001)
      else old.terminate()
    },
  }
}

// Not awaited: the try imports this file, which would then wait for itself.
if (import.meta.main && process.argv.includes("--try")) void import("../../relay/test/try.ts").then(it => it.run())
