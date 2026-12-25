// The Mac's side of the meeting point: who may come, pairing, and a sealed line for each browser that is there. A circle
// has a meeting point of its own, run by the same rules, and there the other Macs of the circle come in as browsers do.
// Nothing the meeting point says is trusted. It can only carry packets that it can't open, or not carry them.
//
// To look at it by hand, with a meeting point on this Mac only:  node service/src/portal.ts --try
import { randomBytes } from "node:crypto"
import { chmodSync, existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { ed25519 } from "@noble/curves/ed25519.js"
import { WebSocket } from "ws"
import { limits, minutes, seconds, shown as figure } from "../../engine/src/limits.ts"
import { b64, meetOf, newKeys, passOf, printOf, say, seal, unb64, writeCode, type Keys, type Sealed } from "../../sealed/src/seal.ts"
import { words } from "../../sealed/src/words.ts"
import type { Browser } from "./contract.ts"
import { newId, writeSafe } from "./keys.ts"
import { showOut } from "./leaving.ts"
import { Sorry } from "./line.ts"
import { newPushKeys, type PushKeys, type SealTo, type Subscriber } from "./push.ts"

// home: a paired browser of the person's own asked for it over its sealed line, for its copy on the Home Screen
export type Visit = { what: "mine"; home?: true } | { what: "friend"; job: string; may: "watch" | "control"; minutes: number; name?: string } | { what: "circle"; by?: string; mail?: string } // by: who was asked to bring them. mail: the address whose person confirmed an invitation, for whom this code was made
/** The public keys of one browser, as it left them under its person's account: the fingerprint of its pass, the key of its lines and the key it signs with. */
export type Theirs = { print: string; key: string; sign: string; name: string }
export type { Browser }
export type Asking = { id: string; name: string; words: string[]; by?: string; mail?: string; note?: string } // a browser or a person that waits for a yes. note: what to say beside the question
export type Member = { id: string; print: string; key: string } // another Mac of a circle: who may come in beside the browsers
/** Someone who came with a circle's code. card: the fingerprint of what they showed. letIn: the person said yes to
 *  exactly that, and the line is theirs to go on with. open: whether the code is still good, to ask right before
 *  anything is written. used: they are in, so the code has done its work. */
export type Guest = { name: string; note?: string; card: string; letIn(line: Sealed, open: () => boolean, used: () => void): void }
  | { refused: string } // not someone who can come in, and what to say about it at the invitation

// account: it says a second yes as one browser of that account, which is its person. also: the other browsers of a
// friend who was let into a job. Whichever of them comes takes the visit.
type Kept = { id: string; print: string; key: string; name: string; sign: string; what: Browser["what"]; seen: number; by?: "account"; account?: string; also?: Omit<Theirs, "name">[]; called?: string; job?: string; may?: "watch" | "control"; until?: number; push?: PushKeys; endpoint?: string; pushTo?: SealTo }
// A circle's code stays until it is answered or its time is over. theirs: the key that opened it first, and nobody else
// comes in with it. shown: how often there were words for it. yes: the fingerprint of the card that was said yes to,
// which isn't asked about again. Another card gets nowhere.
type Code = { secret: Uint8Array; until: number; visit: Visit; theirs?: string; shown?: number; yes?: string; note?: string }
type Saved = { me: { secret: string; public: string }; meet: string; browsers: Kept[]; codes?: (Omit<Code, "secret"> & { secret: string })[] } // codes: only those that outlast a restart
// code: it came with a circle's code. off: it ends when that code does
type Line = { print: string; feed(packet: Uint8Array): void; browser?: string; member?: string; code?: string; off?(): void; sealed?: Sealed; here?: boolean; ask?: string }

const CODE_LASTS = seconds(limits.portal.codeSeconds)
/** How long a code works, by what it is for. The Home Screen's: ten minutes, to add the page and open it there. */
export const codeLasts = (visit: Visit, lasts?: number): number => (visit.what === "mine" && visit.home ? minutes(limits.portal.homeCodeMinutes) : lasts ?? CODE_LASTS)
/** Whether the person is asked to compare three words. Not for a code that came over a sealed line of their own. */
export const needsWords = (visit: Visit): boolean => !(visit.what === "mine" && visit.home === true)
/** Whether a code is still good after somebody came with it. A circle's: until they are let in or its time is over. */
export const worksAgain = (visit: Visit): boolean => visit.what === "circle"
const ASK_LASTS = seconds(limits.portal.askSeconds)
const CODES = limits.portal.codes // at once, of each kind
/** Whether a paired browser has that pass or one of those keys. A friend's keys are a friend's alone: a browser that is
 *  its person's own, or says a second yes, is never let into a job with the keys it has for that, nor the reverse. */
export const sharesKeys = (paired: { print: string; key: string; sign: string }[], them: Omit<Theirs, "name">): boolean => paired.some(b => b.print === them.print || b.key === them.key || b.sign === them.sign)
const VISITS = limits.portal.visitors // browsers of one account that are let in for it at once
const WORDS = limits.room.invitationWords // how often one circle's code can be opened by whoever opened it first
const LINES = limits.lines // as many as the meeting point gives one Mac, from limits.json
const BROWSERS = limits.portal.browsers // the meeting point keeps a pass for each: limits.json holds both numbers
const MOST_SAID = limits.app.saidBytes // as much as a window on the Mac may say at once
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
    // A code that was mailed under an older Pact is over: such invitations are no more. So is one that paired a
    // browser to say a second yes: that is asked by an invitation now. Whoever was paired that way stays.
    if (saved.codes) saved.codes = saved.codes.filter(c => (c.visit.what as string) !== "known" && (c.visit.what as string) !== "second")
    return saved
  } catch {
    // New keys in its place would be another Mac to every browser, so it is left as it is.
    throw new Error("Pact's list of paired browsers can't be read. Restore portal.json in Pact's folder from a backup.")
  }
}

/** A name that someone else chose, as it can be shown: it can't reorder or swamp what is around it. */
export const plain = (name: string): string => [...name.replace(/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")].slice(0, limits.room.nameLetters).join("").trim()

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
  /** A browser is about to be shown out: no picture is theirs from here on. What comes back is called once their line is dropped and before the meeting point is told. */
  leaving?(id: string): (() => void) | void
  lasts?: number // how long a code works, when it is longer than usual. It is then kept across a restart
  guest?(hello: Uint8Array, visit: Extract<Visit, { what: "circle" }>, them: Uint8Array): Guest // needed for a circle's codes
  link?(said: { state?: unknown; code?: unknown }): void // the answer to this Mac's own sign-in, handed on by the portal's page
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
  const asks = new Map<string, Asking & { until: number; code?: string; off(): void; yes(): void; no(): void; drop(): void }>() // code: a circle's
  const changes = new Set<() => void>()
  const listeners = new Set<(who: Browser, line: Sealed) => void>()
  const ends = new Map<string, () => void>() // a friend's id → stops the clock on their visit
  const listed = new Set<(yes: boolean) => void>() // waiting to hear that the meeting point has the list as it is now

  let ws: WebSocket | undefined, closed = false, tries = 0
  let asking = 0 // invitations asked for and not made yet: their places are taken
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

  const shown = (b: Kept): Browser => ({
    id: b.id, name: b.name, what: b.what, here: [...lines.values()].some(l => l.here && l.browser === b.id), seen: b.seen,
    ...b.by && { by: b.by },
    ...b.what === "second" && { called: b.called },
    ...b.what === "friend" && { job: b.job, may: b.may, until: b.until },
  })

  // ---------- Who may come ----------

  const letIn = () => tell({ let: [...saved.browsers.flatMap(b => [b, ...b.also ?? []]), ...members].map(one => one.print) })

  /** Codes that outlast a restart are written down as they are now. */
  function noteCodes() {
    const keep = [...codes.values()].filter(c => o.now() <= c.until && o.lasts !== undefined)
    if (o.lasts === undefined && !keep.length && !saved.codes?.length) return
    saved.codes = keep.map(c => ({ ...c, secret: b64(c.secret) }))
    note()
  }

  /** Takes these off the list and ends their lines. In the order of showOut: the meeting point is told last. */
  function remove(who: (b: Kept) => boolean) {
    const gone = saved.browsers.filter(who)
    if (!gone.length) return false
    saved.browsers = saved.browsers.filter(b => !gone.includes(b))
    showOut({
      stop: () => {
        const written = gone.map(b => o.leaving?.(b.id))
        return () => { for (const write of written) write?.() }
      },
      drop() {
        for (const b of gone) {
          ends.get(b.id)?.()
          ends.delete(b.id)
          for (const [n, line] of lines) if (line.browser === b.id) shut(n)
        }
      },
      tell: letIn,
    })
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
    line.off?.()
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
    // Another browser of a friend who is let into a job: it takes the visit once it has shown that it holds its key.
    const other = browser ? undefined : saved.browsers.find(b => b.also?.some(one => one.print === print))
    const member = browser || other ? undefined : members.find(m => m.print === print)
    const code = browser || other || member ? undefined : codes.get(print)
    const circle = code?.visit.what === "circle"
    if (code && (!worksAgain(code.visit) || o.now() > code.until) && codes.delete(print)) noteCodes() // a browser's code works once
    if (!browser && !other && !member && !(code && o.now() <= code.until)) return tell({ close: n })

    const line: Line = { print, browser: browser?.id, member: member?.id, ...circle && { code: print }, feed: () => {} }
    lines.set(n, line)
    const shared = {
      me, meet, role: "responder" as const, most: MOST_SAID, later: o.later,
      put: (packet: Uint8Array) => put(n, packet),
      broken: () => { if (lines.get(n) === line) shut(n) },
    }
    line.feed = browser
      ? seal({ ...shared, pattern: "KK", them: unb64(browser.key), who: print, ready: sealed => hand(line, browser, sealed) })
      : other
      ? seal({ ...shared, pattern: "KK", them: unb64(other.also!.find(one => one.print === print)!.key), who: print, ready: sealed => {
        const moved = move(other, print)
        if (!moved) return shut(n)
        line.browser = moved.id
        hand(line, moved, sealed)
      } })
      : member
      ? seal({ ...shared, pattern: "KK", them: unb64(member.key), who: print, ready: sealed => { line.sealed = sealed; for (const listen of [...comers]) listen(member.id, sealed) } })
      : seal({
        ...shared, pattern: "XKpsk3", secret: code!.secret,
        ...circle && { admit: (them: Uint8Array) => codes.get(print) === code && o.now() <= code!.until && (code!.theirs ?? b64(them)) === b64(them) && (code!.shown ?? 0) < WORDS },
        ready: (sealed, about) => ask(n, line, sealed, about, code!, print),
      })
  }

  /** A friend's visit goes over to another browser of theirs, which has just shown its key. The one that had it is shown
   *  out as at any end, and this one comes in anew, with its own key in the job's record, for the time that is left.
   *  Nothing: the visit is over, or the browser that has it is there now, and one browser at a time is in a job. */
  function move(from: Kept, print: string): Kept | undefined {
    const next = from.also?.find(one => one.print === print)
    if (!next || !saved.browsers.includes(from) || from.what !== "friend" || from.until === undefined || from.until <= o.now()) return
    if ([...lines.values()].some(l => l.here && l.browser === from.id)) return
    const visit = { what: "friend" as const, job: from.job!, may: from.may!, minutes: (from.until - o.now()) / 60_000, name: from.name }
    const rest = [{ print: from.print, key: from.key, sign: from.sign }, ...from.also!.filter(one => one !== next)]
    remove(b => b === from)
    const browser: Kept = { id: newId(), ...next, name: from.name, what: "friend", seen: o.now(), job: from.job!, may: from.may!, until: from.until, also: rest }
    saved.browsers.push(browser)
    note()
    watchClock(browser)
    o.paired?.({ id: browser.id, key: browser.sign, name: browser.name }, visit)
    letIn()
    changed()
    return browser
  }

  /** A line to a paired browser, given to whoever serves it. */
  function hand(line: Line, browser: Kept, sealed: Sealed) {
    line.sealed = sealed
    const theirs: Sealed = { send: sealed.send, close: sealed.close, onmessage: () => {}, onclose: () => {}, ondrain: () => {}, get behind() { return sealed.behind }, get piece() { return sealed.piece }, set piece(bytes) { sealed.piece = bytes }, get pace() { return sealed.pace }, set pace(bits) { sealed.pace = bits } }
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
    for (const listen of [...listeners]) listen(shown(browser), theirs)
  }

  // ---------- Pairing ----------

  function ask(n: number, line: Line, sealed: Sealed, about: { them: Uint8Array; hello: Uint8Array; words?: number[] }, code: Code, print: string) {
    const id = newId(), three = about.words!.map(i => words[i]!), { visit } = code
    const done = () => {
      const waiting = asks.get(id)
      if (!waiting) return false
      asks.delete(id)
      waiting.off()
      return true
    }
    const used = () => {
      if (codes.get(print) !== code) return
      codes.delete(print)
      noteCodes()
      tell({ forget: print })
      // whatever else came with it has nothing left to say
      for (const [other, one] of lines) if (one.code === print && other !== n) shut(other)
      changed()
    }
    const no = () => {
      done()
      if (visit.what === "circle") used()
      sealed.send(0, JSON.stringify({ paired: false }))
      shut(n)
    }
    // what each kind of visit is shown as, and what a yes does
    let name: string, by: string | undefined, mail: string | undefined, note: string | undefined, yes: () => void, until = o.now() + ASK_LASTS
    if (visit.what === "circle") {
      const guest = o.guest!(about.hello, visit, about.them) // first: whoever isn't someone leaves no trace on the code
      line.sealed = sealed
      if ("refused" in guest) {
        code.note = guest.refused
        noteCodes()
        shut(n)
        return changed()
      }
      code.theirs = b64(about.them)
      code.shown = (code.shown ?? 0) + 1
      noteCodes()
      // the line that they had before is over, whether or not anybody has noticed
      for (const before of [...asks.values()]) if (before.code === print) before.drop()
      if (code.yes !== undefined && code.yes !== guest.card) {
        sealed.send(0, JSON.stringify({ paired: false }))
        return shut(n)
      }
      const letIn = () => {
        done()
        line.off = later(Math.max(0, code.until - o.now()), () => shut(n))
        try { guest.letIn(sealed, () => codes.get(print) === code && o.now() <= code.until, used) }
        catch (error) {
          no()
          throw error
        }
      }
      if (code.yes !== undefined) return letIn() // said already, and the line dropped before they had it
      name = guest.name
      note = guest.note
      by = visit.by
      mail = visit.mail
      until = code.until
      yes = () => {
        code.yes = guest.card
        noteCodes()
        letIn()
      }
    } else {
      const said = aboutOf(about.hello)
      if (saved.browsers.some(b => b.print === said.print)) throw new Error("a pass that another browser has")
      name = said.name
      const pairAs = (visit: Exclude<Visit, { what: "circle" }>) => {
        const browser: Kept = {
          id, ...said, key: b64(about.them), what: visit.what, seen: o.now(),
          ...visit.what === "friend" && { job: visit.job, may: visit.may, until: o.now() + visit.minutes * 60_000 },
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
        sealed.send(0, JSON.stringify({ paired: true, ...visit.what === "friend" && { as: "friend", of: o.owner?.() } }))
      }
      yes = () => pairAs(visit)
    }
    line.sealed = sealed
    if (!needsWords(visit)) {
      yes() // the yes was theirs already, when they asked for the code
      return changed()
    }
    line.ask = id
    sealed.onclose = () => { if (done()) changed() }
    const drop = () => {
      done()
      shut(n)
    }
    asks.set(id, { id, name, words: three, ...by !== undefined && { by }, ...mail !== undefined && { mail }, ...note !== undefined && { note }, ...visit.what === "circle" && { code: print }, until, off: later(until - o.now(), () => answer(id, false)), yes, no, drop })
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
    const m = Object(message) as { lines?: unknown; came?: unknown; print?: unknown; gone?: unknown; once?: unknown; let?: unknown; link?: unknown }
    if (m.let === true) for (const heard of [...listed]) heard(true)
    if (m.link) o.link?.(Object(m.link))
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
    for (const heard of [...listed]) heard(false)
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
      const place = visit.what === "circle" ? 1 : 0, open = asking + [...codes.values()].filter(c => c.visit.what === "circle" && o.now() <= c.until).length
      if (visit.what === "circle" && open >= CODES) throw new Sorry(`${figure(CODES)} invitations are open. Take one back first.`)
      // Just started, or between two tries: the person asked, so it is tried now and waited for.
      if (!ws && !closed) connect()
      const trying = ws
      if (trying?.readyState === WebSocket.CONNECTING) {
        asking += place
        await new Promise<void>(done => { trying.once("open", () => done()); trying.once("close", () => done()) })
        asking -= place
      }
      if (!reached()) throw new Sorry(UNREACHED)
      const secret = new Uint8Array(randomBytes(16)), print = printOf(passOf(secret)), until = o.now() + codeLasts(visit, o.lasts)
      codes.set(print, { secret, until, visit })
      // a phone's oldest goes. A circle's was refused above, and those whose time is over go anyway
      for (const [old, c] of codes) if (codes.size > CODES && old !== print && (!worksAgain(c.visit) || o.now() > c.until) && (visit.what !== "circle" || o.now() > c.until) && codes.delete(old)) tell({ forget: old })
      const there = new Promise<boolean>(done => {
        const off = later(ANSWERED, () => known.get(print)?.(false))
        known.set(print, yes => {
          known.delete(print)
          off()
          done(yes)
        })
      })
      tell({ once: { print, until, ...worksAgain(visit) && { again: true } } })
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
    notices(id: string, endpoint: string | null, to?: SealTo): void {
      const browser = saved.browsers.find(b => b.id === id)
      if (!browser || ((browser.endpoint ?? null) === endpoint && browser.pushTo?.p256dh === to?.p256dh && browser.pushTo?.auth === to?.auth)) return
      if (endpoint === null) delete browser.endpoint
      else browser.endpoint = endpoint
      // to: what a notice is sealed with for this browser. A browser from before 0.1.14 gives none
      if (endpoint === null || !to) delete browser.pushTo
      else browser.pushTo = to
      writeSafe(path, JSON.stringify(saved))
    },
    /** The key this browser signs with. */
    signsWith: (id: string) => saved.browsers.find(b => b.id === id)?.sign,
    subscribers: (what: "mine" | "second" = "mine"): Subscriber[] => saved.browsers.flatMap(b => b.what === what && b.push && b.endpoint ? [{ id: b.id, endpoint: b.endpoint, keys: b.push, ...b.pushTo && { to: b.pushTo } }] : []),
    list(): Browser[] {
      expire()
      return saved.browsers.map(shown)
    },
    /**
     * A browser that the person signed in on, let in as a paired one of their own: the same list, the same reach. Whoever
     * calls this has checked the account. Its id comes back once the meeting point has the list, so that the browser finds the door open.
     */
    async admit(said: { print: string; key: string; sign: string; name: string }): Promise<string | undefined> {
      expire()
      const { print, key, sign } = said
      if (!reached() || saved.browsers.length >= BROWSERS || saved.browsers.some(b => b.print === print)) return
      if (!/^[\w-]{43}$/.test(print) || !/^[\w-]{43}$/.test(key) || !/^[0-9a-f]{64}$/.test(sign)) return
      const browser: Kept = { id: newId(), print, key, sign, name: plain(said.name) || "A browser", what: "mine", by: "account", seen: o.now() }
      writeSafe(path, JSON.stringify({ ...saved, browsers: [...saved.browsers, browser] }))
      saved.browsers.push(browser)
      const there = new Promise<boolean>(done => {
        const heard = (yes: boolean) => { listed.delete(heard); off(); done(yes) }
        const off = later(ANSWERED, () => heard(false))
        listed.add(heard)
      })
      letIn()
      changed()
      if (await there) return browser.id
      if (remove(b => b === browser)) note()
    },
    /**
     * A friend this Mac remembers is let into one job for a while, with the keys that the browsers of their account
     * left. Only from here on are those browsers on the list of who may come, and they are off it when the visit ends.
     * One of them is in the job at a time: the first named, until another of them comes while that one is away.
     * What it may see and do is the visit's, as for a friend who came with a code. Its id in the job's record comes back.
     */
    visit(theirs: Omit<Theirs, "name">[], name: string, visit: Extract<Visit, { what: "friend" }>): string {
      expire()
      if (!reached()) throw new Sorry(UNREACHED)
      if (saved.browsers.length >= BROWSERS) throw new Sorry("Too many browsers are paired. Remove one first.")
      const good = theirs.filter(them => [them.print, them.key].every(one => /^[\w-]{43}$/.test(one)) && /^[0-9a-f]{64}$/.test(them.sign)).slice(0, VISITS)
      if (good.some(them => saved.browsers.some(b => b.print === them.print || b.also?.some(one => one.print === them.print)))) throw new Sorry("They are in a job already. End that visit first.")
      // A friend's keys are a friend's alone: never the ones a browser is paired with as its person's own, or to say a second yes.
      const [them, ...also] = good.filter(them => !sharesKeys(saved.browsers, them))
      if (!them) throw new Sorry("Pact doesn't know a browser of theirs. Ask them to open Pact's portal, signed in.")
      const browser: Kept = { id: newId(), print: them.print, key: them.key, sign: them.sign, name: plain(name) || "Someone you let in", what: "friend", seen: o.now(), job: visit.job, may: visit.may, until: o.now() + visit.minutes * 60_000, ...also.length && { also } }
      writeSafe(path, JSON.stringify({ ...saved, browsers: [...saved.browsers, browser] }))
      saved.browsers.push(browser)
      watchClock(browser)
      o.paired?.({ id: browser.id, key: browser.sign, name: browser.name }, visit)
      letIn()
      changed()
      return browser.id
    },
    /**
     * The browsers of the account that says a second yes, whole each time: each is paired to say it, with the keys it
     * left under that account, and one that is no longer among them is shown out. Whoever calls this has asked the place
     * that checks the account. Nothing here says which of them is asked: that is whoever sets the second yes.
     */
    seconds(account: string, called: string, theirs: Omit<Theirs, "name">[]): void {
      expire()
      const good = theirs.filter(them => [them.print, them.key].every(one => /^[\w-]{43}$/.test(one)) && /^[0-9a-f]{64}$/.test(them.sign)).slice(0, VISITS)
      const gone = remove(b => b.what === "second" && b.account === account && !good.some(them => them.print === b.print))
      let came = false
      for (const them of good) {
        if (saved.browsers.length >= BROWSERS || saved.browsers.some(b => b.print === them.print) || sharesKeys(saved.browsers, them)) continue
        saved.browsers.push({ id: newId(), ...them, name: plain(called) || "A browser", what: "second", account, called: plain(called), seen: o.now() })
        came = true
      }
      if (!gone && !came) return
      writeSafe(path, JSON.stringify(saved))
      letIn()
      changed()
    },
    /** The browsers that say a second yes as that account, or as nobody's: one that was paired before there were accounts. */
    secondsOf: (account: string | undefined): { id: string; sign: string; here: boolean }[] =>
      saved.browsers.filter(b => b.what === "second" && b.account === account).map(b => ({ id: b.id, sign: b.sign, here: [...lines.values()].some(l => l.here && l.browser === b.id) })),
    /** Which account a browser that says a second yes belongs to, if it came by one. */
    accountOf: (id: string): string | undefined => saved.browsers.find(b => b.id === id)?.account,
    /** A browser that was paired before there were accounts is its account's from here on. */
    tag(sign: string, account: string): void {
      const browser = saved.browsers.find(b => b.what === "second" && b.sign === sign && b.account === undefined)
      if (!browser) return
      browser.account = account
      note()
    },
    /** Whether a paired browser has this pass or one of these keys already. A friend's are theirs alone, and no other role's. */
    uses: (them: Omit<Theirs, "name">): boolean => sharesKeys(saved.browsers, them),
    /** The paired browser that has this pass, or holds a visit that this pass may take: a friend who is in a job now. */
    byPrint: (print: string): string | undefined => saved.browsers.find(b => b.print === print || b.also?.some(one => one.print === print))?.id,
    /** What this Mac shows the portal to say which Mac it is, as at its meeting point. */
    proof(): { meet: string; line: string; authorization: string } {
      const at = o.now(), signature = ed25519.sign(new TextEncoder().encode(`pact/1 meet ${new URL(o.at).host} ${b64(meet)} ${at}`), sign)
      return { meet: b64(meet), line: saved.me.public, authorization: `Pact ${b64(signer)}.${at}.${b64(signature)}` }
    },
    asks: (): Asking[] => [...asks.values()].map(({ id, name, words, by, mail, note }) => ({ id, name, words, ...by !== undefined && { by }, ...mail !== undefined && { mail }, ...note !== undefined && { note } })),
    /** The codes that still work, and taking one back. The meeting point may still open a line for it, which is then shut. */
    codes: (): { id: string; until: number; note?: string }[] => [...codes].filter(([, c]) => o.now() <= c.until).map(([id, c]) => ({ id, until: c.until, ...c.note !== undefined && { note: c.note } })),
    drop(id?: string): void {
      for (const ask of [...asks.values()]) if (ask.code !== undefined && (id === undefined || ask.code === id)) ask.no()
      for (const [n, line] of lines) if (line.code !== undefined && (id === undefined || line.code === id)) shut(n)
      for (const print of id === undefined ? [...codes.keys()] : [id]) if (codes.delete(print)) tell({ forget: print })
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
