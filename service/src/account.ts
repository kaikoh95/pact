// This Mac's sign-in to the person's kaikoh.io account, the same one that kaikoh.io and Luma use. The Mac signs in for
// itself, in the default browser, and keeps its own sign-in in account.json. While it is signed in it holds a line to
// the portal, which is how a browser that is signed in to the same account finds it. Before such a browser is let in,
// the Mac asks the sign-in server itself whose it is. Nothing here logs, and no email address is read or kept.
import { execFile } from "node:child_process"
import { chmodSync, existsSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { WebSocket } from "ws"
import { accountOf, begin, end, exchange, random, renew, usable, type Account, type Project, type Tokens } from "../../sealed/src/passport.ts"
import type { Browser, Commands, Views as Seen } from "./contract.ts"
import { writeSafe } from "./keys.ts"
import { Sorry } from "./line.ts"

type Kept = Account & { tokens: Tokens }
type Portal = {
  proof(): { meet: string; line: string; authorization: string }
  admit(said: { print: string; key: string; sign: string; name: string }): Promise<string | undefined>
  list(): Browser[]
  end(id: string): void
}

const ASKED_LASTS = 600_000
const EARLY = 300_000 // a new pair of tokens this long before the old one ends
const AGAIN = [1000, 5000, 15_000, 60_000]
const PING = 45_000
const UNAVAILABLE = "Signing in isn't available right now. Check that this Mac is online, then try again."
const NOT_FINISHED = "Signing in didn't finish. Try again."

export function openAccount(o: {
  home: string
  at: string // the portal's address
  now(): number
  later(ms: number, done: () => void): () => void
  mac(): string // this Mac's name, as the person's browsers show it
  portal: Portal
  changed(): void // what windows see of the account is different now
  added(browser: string): void // a browser was let in by sign-in: for the person's record
  show?(address: string): void // opens it in the default browser
}): {
  seen(): Seen["account"]
  /** here: asked at the Mac itself, where the default browser opens. Elsewhere the asking browser gets the address. */
  ask(details: Commands["account"][0], here: boolean): Promise<Commands["account"][1]>
  linked(said: { state?: unknown; code?: unknown }): void
  close(): void
} {
  const path = join(o.home, "account.json"), back = `${o.at}/`
  const show = o.show ?? (address => void execFile("/usr/bin/open", [address], () => {}))
  let project: Project | undefined, asking: Promise<Project | undefined> | undefined
  let kept: Kept | undefined
  let asked: { state: string; verifier: string; until: number } | undefined
  let why: string | undefined
  let tried = 0 // when the portal was last asked for the sign-in server's values
  let ws: WebSocket | undefined, closed = false, tries = 0
  let again: (() => void) | undefined, fresh: (() => void) | undefined, ping: (() => void) | undefined

  if (existsSync(path)) {
    chmodSync(path, 0o600)
    try {
      const read = JSON.parse(readFileSync(path, "utf8")) as Kept
      if (typeof read.id === "string" && typeof read.tokens?.access === "string" && typeof read.tokens.refresh === "string") kept = read
    } catch { /* signed out: signing in again makes it anew */ }
  }

  /** The sign-in server's public values, which the portal has. Asked again until they have come once. */
  const config = () => project ? Promise.resolve(project) : asking ??= fetch(`${o.at}/account/config`, { signal: AbortSignal.timeout(10_000) })
    .then(async response => {
      const said = response.ok ? await response.json() as Partial<Project> : undefined
      if (usable(said)) project = said
      return project
    })
    .catch(() => undefined)
    .finally(() => { asking = undefined; tried = o.now(); o.changed() })

  function save(next: Kept) {
    kept = next
    writeSafe(path, JSON.stringify(next))
    o.changed()
  }

  /** Signed out here: nothing of the sign-in stays, and whoever came in by it is removed. */
  function out() {
    const was = kept
    kept = asked = undefined
    fresh?.()
    again?.()
    ping?.()
    const old = ws
    ws = undefined
    old?.terminate()
    rmSync(path, { force: true })
    for (const browser of o.portal.list()) if (browser.by === "account") o.portal.end(browser.id)
    o.changed()
    return was
  }

  /** A new pair of tokens before the old one ends, for as long as the sign-in server gives one. */
  function keepFresh() {
    fresh?.()
    if (!kept || closed) return
    fresh = o.later(Math.max(0, kept.tokens.until - EARLY - o.now()), async () => {
      const mine = kept, with_ = await config()
      if (!mine || !with_) return void (fresh = o.later(60_000, keepFresh))
      try {
        const tokens = await renew(with_, mine.tokens.refresh)
        if (kept !== mine) return
        if (!tokens) return void out() // signed out at kaikoh.io, or taken back
        save({ ...mine, tokens })
        keepFresh()
        if (!ws) connect()
      } catch {
        fresh = o.later(60_000, keepFresh) // offline: it is tried again
      }
    })
  }

  // ---------- The line to the portal ----------

  function connect() {
    again?.()
    again = undefined
    if (!kept || closed || kept.tokens.until <= o.now()) return // with new tokens it is tried again
    const { meet, line, authorization } = o.portal.proof()
    const url = new URL(`${o.at.replace(/^http/, "ws")}/account/mac/${meet}`)
    url.search = String(new URLSearchParams({ line, name: o.mac().slice(0, 100) || "Mac" }))
    const socket = ws = new WebSocket(url, { headers: { authorization, "x-pact-account": kept.tokens.access }, perMessageDeflate: false, maxPayload: 64 * 1024, handshakeTimeout: 10_000 })
    let answered = true
    const look = () => {
      ping = o.later(PING, () => {
        if (socket !== ws) return
        if (!answered) return socket.terminate()
        answered = false
        socket.ping()
        look()
      })
    }
    socket.on("open", () => { if (socket === ws) { tries = 0; look() } })
    socket.on("pong", () => { answered = true })
    socket.on("message", (data: Buffer, binary) => {
      if (socket !== ws || binary) return
      let said: { enter?: unknown }
      try { said = Object(JSON.parse(String(data))) } catch { return }
      if (said.enter) void enter(socket, Object(said.enter))
    })
    socket.on("error", () => {}) // "close" follows
    socket.on("close", code => {
      if (socket !== ws) return
      ws = undefined
      ping?.()
      if (closed || !kept || code === 4409) return // another service with the same keys has taken its place
      again = o.later(AGAIN[Math.min(tries++, AGAIN.length - 1)]!, connect)
    })
  }

  /** A browser that the portal says is signed in to this account. The Mac asks the sign-in server itself, with the browser's own token. */
  async function enter(socket: WebSocket, e: { n?: unknown; token?: unknown; print?: unknown; key?: unknown; sign?: unknown; name?: unknown }) {
    const answer = (yes: boolean) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(yes ? { entered: e.n } : { refused: e.n })) }
    try {
      const { token, print, key, sign, name } = e, mine = kept, with_ = await config()
      if (!mine || !with_ || ![token, print, key, sign, name].every(one => typeof one === "string")) return answer(false)
      const who = await accountOf(token as string, with_)
      if (who?.id !== mine.id || kept !== mine) return answer(false)
      const id = await o.portal.admit({ print: print as string, key: key as string, sign: sign as string, name: name as string })
      if (id === undefined) return answer(false)
      o.added(id)
      answer(true)
    } catch {
      answer(false)
    }
  }

  // ---------- Signing in ----------

  async function signIn(here: boolean) {
    const with_ = await config()
    if (!with_) throw new Sorry(UNAVAILABLE)
    // The Mac's meeting point is in it, so that the portal's page knows which Mac to hand the answer to.
    const state = `mac.${o.portal.proof().meet}.${random()}`
    const { url, verifier } = await begin(with_, back, state)
    asked = { state, verifier, until: o.now() + ASKED_LASTS }
    why = undefined
    o.changed()
    if (!here) return { link: url }
    show(url)
    return {}
  }

  async function finish(code: string, verifier: string) {
    try {
      const with_ = await config()
      const tokens = with_ && await exchange(with_, back, code, verifier)
      const who = tokens && await accountOf(tokens.access, with_!)
      if (!tokens || !who) throw new Error()
      if (kept && kept.id !== who.id) out() // another account: whoever came in by the old one goes
      save({ ...who, tokens })
      keepFresh()
      ws?.terminate()
      ws = undefined
      connect()
    } catch {
      why = NOT_FINISHED
      o.changed()
    }
  }

  void config()
  keepFresh()
  connect()

  return {
    seen() {
      const called = typeof project?.name === "string" && { with: project.name.slice(0, 40) }
      if (kept) return { name: kept.name || "Your account", ...called }
      if (!project) {
        if (o.now() - tried > 60_000) void config() // the Mac was offline when it started: asked again while somebody looks
        return null
      }
      return { ...asked && o.now() <= asked.until && { asked: true as const }, ...why !== undefined && { why }, ...called }
    },
    async ask(details, here) {
      const said = Object(details) as { in?: unknown; out?: unknown }
      if (said.out === true) {
        const was = out()
        if (was && project) void end(project, was.tokens.access)
        return {}
      }
      if (said.in !== true) throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
      return signIn(here)
    },
    linked(said) {
      const mine = asked
      // Only the answer to what this Mac itself asked, once, while it is still waited for.
      if (!mine || said.state !== mine.state || o.now() > mine.until || typeof said.code !== "string") return
      asked = undefined
      void finish(said.code, mine.verifier)
    },
    close() {
      closed = true
      fresh?.()
      again?.()
      ping?.()
      const old = ws
      ws = undefined
      if (old?.readyState === WebSocket.OPEN) old.close(1001)
      else old?.terminate()
    },
  }
}
