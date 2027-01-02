// Nothing here logs, and no email address is read or kept.
import { limits, minutes, shown } from "../../engine/src/limits.ts"
import { execFile } from "node:child_process"
import { chmodSync, existsSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { WebSocket } from "ws"
import { accountOf, begin, end, exchange, mailsAt, managesAt, random, renew, signsAs, usable, type Account, type Project, type Tokens } from "../../sealed/src/passport.ts"
import type { Browser, Commands, Views as Seen } from "./contract.ts"
import { writeSafe } from "./keys.ts"
import { Sorry } from "./line.ts"
import { readAbout, type About } from "./together.ts"

type Kept = Account & { tokens: Tokens; since?: number }
export type OnAccount = { meet: string; line: string; name: string; about?: About }
type Portal = {
  proof(): { meet: string; line: string; authorization: string }
  admit(said: { print: string; key: string; sign: string; name: string }): Promise<string | undefined>
  list(): Browser[]
  end(id: string): void
}

const ASKED_LASTS = minutes(limits.relay.signInMinutes)
const EARLY = 300_000
const AGAIN = [1000, 5000, 15_000, 60_000]
const PING = 45_000
const UNAVAILABLE = "Signing in isn't available right now. Check that this Mac is online, then try again."
const NOT_FINISHED = "Signing in didn't finish. Try again."
const WRONG_CODE = "That code isn't right, or its time is over. Check the code on the portal page and type it again."
const TOO_MANY = `Too many wrong codes. Get a new code at the portal in ${shown(limits.relay.signInMinutes)} minutes.`
const OTHER_ACCOUNT = "That was a different account from the one that showed the code, so this Mac wasn't linked. Sign in with the same account there, then get a new code."

export function openAccount(o: {
  home: string
  at: string
  now(): number
  later(ms: number, done: () => void): () => void
  mac(): string
  portal: Portal
  changed(): void
  added(browser: string): void
  /** since: when this Mac signed in. Not known from before that was kept. */
  about(since: number | undefined): About
}): {
  others(): OnAccount[]
  since(): number | undefined
  /** Tells the other Macs on the account what this one is now. */
  tell(): void
  seen(): Seen["account"]
  ask(details: Commands["account"][0], here: boolean): Promise<Commands["account"][1]>
  linked(said: { state?: unknown; code?: unknown }): void
  mails(): boolean
  /** Comes to another Mac on this account the way a browser that signed in does. */
  enter(meet: string, as: { print: string; key: string; sign: string; name: string }): Promise<OnAccount | undefined>
  id(): string | undefined
  signs(): string | undefined
  invite(action: "invite" | "look" | "waiting" | "cancel" | "untie" | "way" | "adopt", details: Record<string, unknown>): Promise<{ status: number; said: Record<string, unknown> }>
  close(): void
} {
  const path = join(o.home, "account.json"), back = `${o.at}/`
  const show = (address: string) => void execFile("/usr/bin/open", [address], () => {})
  let project: Project | undefined, asking: Promise<Project | undefined> | undefined
  let kept: Kept | undefined
  let asked: { state: string; verifier: string; until: number; account?: string } | undefined
  let why: string | undefined
  let tried = 0
  let others: OnAccount[] = []
  let ws: WebSocket | undefined, closed = false, tries = 0
  let again: (() => void) | undefined, fresh: (() => void) | undefined, ping: (() => void) | undefined

  if (existsSync(path)) {
    chmodSync(path, 0o600)
    try {
      const read = JSON.parse(readFileSync(path, "utf8")) as Kept
      if (typeof read.id === "string" && typeof read.tokens?.access === "string" && typeof read.tokens.refresh === "string") kept = read
    } catch { /* signed out: signing in again makes it anew */ }
  }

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

  function hear(macs: unknown[]) {
    const own = o.portal.proof().meet, text = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 100
    const next = macs.map(one => Object(one) as Partial<OnAccount>).flatMap(({ meet, line, name, about }) => text(meet) && text(line) && text(name) && meet !== own ? [{ meet, line, name, ...readAbout(about) && { about: readAbout(about)! } }] : [])
    if (JSON.stringify(next) === JSON.stringify(others)) return
    others = next
    o.changed()
  }

  let toldAbout = ""
  function tell() {
    if (!kept || ws?.readyState !== WebSocket.OPEN) return
    const about = JSON.stringify({ about: o.about(kept.since) })
    if (about === toldAbout) return
    toldAbout = about
    ws.send(about)
  }

  /** keep: the person signed out themselves, which ends no pairing. An account that is refused or changed takes its browsers along. */
  function out(keep?: "browsers") {
    const was = kept
    others = []
    kept = asked = undefined
    fresh?.()
    again?.()
    ping?.()
    const old = ws
    ws = undefined
    old?.terminate()
    rmSync(path, { force: true })
    if (!keep) for (const browser of o.portal.list()) if (browser.by === "account") o.portal.end(browser.id)
    o.changed()
    return was
  }

  function keepFresh() {
    fresh?.()
    if (!kept || closed) return
    fresh = o.later(Math.max(0, kept.tokens.until - EARLY - o.now()), async () => {
      const mine = kept, with_ = await config()
      if (!mine || !with_) return void (fresh = o.later(60_000, keepFresh))
      try {
        const tokens = await renew(with_, mine.tokens.refresh)
        if (kept !== mine) return
        if (!tokens) return void out()
        save({ ...mine, tokens })
        keepFresh()
        if (!ws) connect()
      } catch {
        fresh = o.later(60_000, keepFresh)
      }
    })
  }

  function connect() {
    again?.()
    again = undefined
    if (!kept || closed || kept.tokens.until <= o.now()) return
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
    socket.on("open", () => { if (socket === ws) { tries = 0; toldAbout = ""; tell(); look() } })
    socket.on("pong", () => { answered = true })
    socket.on("message", (data: Buffer, binary) => {
      if (socket !== ws || binary) return
      let said: { enter?: unknown; macs?: unknown }
      try { said = Object(JSON.parse(String(data))) } catch { return }
      if (said.enter) void enter(socket, Object(said.enter))
      if (Array.isArray(said.macs)) hear(said.macs)
    })
    socket.on("error", () => {}) // "close" follows
    socket.on("close", code => {
      if (socket !== ws) return
      ws = undefined
      ping?.()
      if (!closed) hear([])
      if (closed || !kept || code === 4409) return // another service with the same keys has taken its place
      again = o.later(AGAIN[Math.min(tries++, AGAIN.length - 1)]!, connect)
    })
  }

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

  async function request() {
    const with_ = await config()
    if (!with_) throw new Sorry(UNAVAILABLE)
    const state = `mac.${o.portal.proof().meet}.${random()}`
    return { state, ...await begin(with_, back, state) }
  }

  async function signIn(here: boolean) {
    const { state, url, verifier } = await request()
    asked = { state, verifier, until: o.now() + ASKED_LASTS }
    why = undefined
    o.changed()
    if (!here) return { link: url }
    show(url)
    return {}
  }

  async function byCode(typed: string) {
    const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, "")
    if (code.length !== 6) throw new Sorry(WRONG_CODE)
    const { state, url, verifier } = await request()
    const { meet, authorization } = o.portal.proof()
    const response = await fetch(`${o.at}/account/code/${meet}`, {
      method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify({ code, url }), signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined)
    if (response?.status === 400 || response?.status === 404) throw new Sorry(WRONG_CODE)
    if (response?.status === 429) throw new Sorry(TOO_MANY)
    const said = response?.ok ? Object(await response.json().catch(() => undefined)) as { account?: unknown } : {}
    if (typeof said.account !== "string") throw new Sorry(UNAVAILABLE)
    asked = { state, verifier, until: o.now() + ASKED_LASTS, account: said.account }
    why = undefined
    o.changed()
    return {}
  }

  async function finish(code: string, verifier: string, only?: string) {
    try {
      const with_ = await config()
      const tokens = with_ && await exchange(with_, back, code, verifier)
      const who = tokens && await accountOf(tokens.access, with_!)
      if (!tokens || !who) throw new Error()
      if (only !== undefined && who.id !== only) {
        void end(with_!, tokens.access)
        why = OTHER_ACCOUNT
        return o.changed()
      }
      if (kept && kept.id !== who.id) out()
      save({ ...who, tokens, since: kept?.since ?? o.now() })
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
    others: () => others,
    since: () => kept?.since,
    tell,
    seen() {
      const manage = managesAt(project), called = { ...typeof project?.name === "string" && { with: project.name.slice(0, 40) }, ...manage !== undefined && { manage } }
      if (kept) return { name: kept.name || "Your account", ...called, ...others.length > 0 && { macs: others.map(({ meet, name, about }) => ({ meet, name, ...!about ? { older: true as const } : (about.as === "off" || about.as === "main") && { off: true as const } })) } }
      if (!project) {
        if (o.now() - tried > 60_000) void config()
        return null
      }
      return { ...asked && o.now() <= asked.until && { asked: true as const }, ...why !== undefined && { why }, ...called }
    },
    async ask(details, here) {
      const said = Object(details) as { in?: unknown; out?: unknown; code?: unknown }
      if (said.out === true) {
        const was = out("browsers")
        if (was && project) void end(project, was.tokens.access)
        return {}
      }
      if (typeof said.code === "string" && said.code.length <= 40) return byCode(said.code)
      if (said.in !== true) throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
      return signIn(here)
    },
    linked(said) {
      const mine = asked
      // Only the answer to what this Mac itself asked, once, while it is still waited for.
      if (!mine || said.state !== mine.state || o.now() > mine.until || typeof said.code !== "string") return
      asked = undefined
      void finish(said.code, mine.verifier, mine.account)
    },
    async enter(meet, as) {
      const mac = others.find(one => one.meet === meet)
      if (!mac || !kept) return
      const response = await fetch(`${o.at}/account/enter`, {
        method: "POST", signal: AbortSignal.timeout(15_000), body: JSON.stringify({ meet, ...as }),
        headers: { origin: o.at, authorization: `Bearer ${kept.tokens.access}`, "content-type": "application/json" },
      }).catch(() => undefined)
      return response?.status === 204 ? mac : undefined
    },
    mails: () => !!kept && !!mailsAt(project),
    id: () => kept?.id,
    signs: () => signsAs(project),
    async invite(action, details) {
      const to = mailsAt(await config()), mine = kept
      if (!to || !mine) return { status: 0, said: {} }
      const response = await fetch(to, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(action === "invite" ? 45_000 : 15_000), // several mails go one after the other
        headers: { apikey: project!.key, authorization: `Bearer ${mine.tokens.access}`, "content-type": "application/json" },
        body: JSON.stringify({ action, ...details }),
      }).catch(() => undefined)
      return { status: response?.status ?? 0, said: response ? Object(await response.json().catch(() => undefined)) as Record<string, unknown> : {} }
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
