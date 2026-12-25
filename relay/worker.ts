// The meeting point: one for each Mac. It passes sealed packets between the Mac and its paired browsers, and can't open them.
// Text is for the meeting point, binary for the other side. At the Mac's end a packet has the browser's line number in front.
// It keeps fingerprints of passes, the end of a code, which codes work again and that there has been a list, and nothing else. Nothing here logs.
import { DurableObject } from "cloudflare:workers"
import { limits } from "../engine/src/limits.ts"
import { account, type AccountEnv } from "./account.ts"
export { Account } from "./account.ts"

type Env = AccountEnv & {
  PORTAL: string // the portal's own address
  MEETING: DurableObjectNamespace
  ASSETS?: { fetch(request: Request): Promise<Response> }
  LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> }
}
// seq: which line came first. waits: came with a code while the Mac was away, and until when that code is good
type Line = { n: number; print: string; once: boolean; seq: number; shut?: true; waits?: number }

const LINES = limits.lines // of one Mac, from limits.json
const PACKET = limits.relay.packetBytes // never more than the longest a Noise message can be
const PASSES = limits.relay.passes
const TURNED = limits.relay.turnedAway // turned away and still there, at once
const OPEN = 1

const text = new TextEncoder()
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(Array.from(new Uint8Array(b as ArrayBuffer), n => String.fromCharCode(n)).join("")).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
const unb64 = (s: string) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0))
const sha = async (b: Uint8Array<ArrayBuffer>) => new Uint8Array(await crypto.subtle.digest("SHA-256", b))
const refuse = (status: number) => new Response(null, { status })

/** Whoever holds the key that the meeting point is named after is its Mac. Nothing is stored for that. */
async function isMac(request: Request, meet: string, host: string) {
  try {
    const [key, at, signature, ...more] = (request.headers.get("authorization") ?? "").replace(/^Pact /, "").split(".")
    if (!key || !at || !signature || more.length) return false
    if (!(Math.abs(Date.now() - Number(at)) <= 60_000)) return false
    if (b64((await sha(unb64(key))).slice(0, 16)) !== meet) return false
    const verify = await crypto.subtle.importKey("raw", unb64(key), "Ed25519", false, ["verify"])
    return await crypto.subtle.verify("Ed25519", verify, unb64(signature), text.encode(`pact/1 meet ${host} ${meet} ${at}`))
  } catch {
    return false
  }
}

/** The browser's two WebSocket protocols: pact.1 and its pass, so that the pass is in no address and no log. */
const protocols = (request: Request) => (request.headers.get("sec-websocket-protocol") ?? "").split(",").map(one => one.trim())

export class Meeting extends DurableObject<Env> {
  #turned = 0 // held in memory, which is safe: while one of them is there, the meeting point doesn't sleep
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("?", "!")) // answered without waking
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS passes(print TEXT PRIMARY KEY, until INTEGER) WITHOUT ROWID")
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS again(print TEXT PRIMARY KEY) WITHOUT ROWID") // codes that work until their end
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS listed(one INTEGER PRIMARY KEY)") // a row once a Mac has given its list
  }

  #macs() { return this.ctx.getWebSockets("mac").filter(ws => ws.readyState === OPEN) }
  #lines() { return this.ctx.getWebSockets("line").filter(ws => ws.readyState === OPEN) }
  #line(n: number) { return this.ctx.getWebSockets(String(n)).find(ws => ws.readyState === OPEN) }
  #tell(message: unknown) { this.#macs()[0]?.send(JSON.stringify(message)) }
  #about = (ws: WebSocket) => ws.deserializeAttachment() as Line | { mac: true }

  async fetch(request: Request): Promise<Response> {
    const side = new URL(request.url).pathname.split("/")[1]
    // The answer to the Mac's own sign-in, handed on by the portal's page. A Mac that isn't here hears nothing of it.
    if (side === "link") {
      const there = this.#macs().length > 0
      if (there) this.#tell({ link: await request.json() })
      return refuse(there ? 204 : 503)
    }
    const pair = new WebSocketPair()
    if (side === "mac") {
      for (const old of this.#macs()) old.close(4409, "another took its place")
      this.#give()
      this.ctx.acceptWebSocket(pair[1], ["mac"])
      pair[1].serializeAttachment({ mac: true })
      const here = this.#lines()
      for (const ws of here) ws.send("here") // the Mac is back: start again, with new keys
      pair[1].send(JSON.stringify({ lines: here.map(ws => { const line = this.#about(ws) as Line; return [line.n, line.print] }) }))
      return new Response(null, { status: 101, webSocket: pair[0] })
    }

    const print = b64(await sha(text.encode(protocols(request)[1] ?? "")))
    // Nothing is awaited from here to the end, so a code can't be used twice in the same moment.
    const row = this.ctx.storage.sql.exec<{ until: number | null }>("SELECT until FROM passes WHERE print = ?", print).toArray()[0]
    if (!row || (row.until !== null && row.until <= Date.now())) return this.#turnAway()
    const lines = this.#lines().map(ws => ({ ws, ...this.#about(ws) as Line }))
    // Whoever never agrees to a close stays connected. So one pass may have only so many shut and still there.
    const shut = this.ctx.getWebSockets("line").filter(ws => ws.readyState !== OPEN && (this.#about(ws) as Line).print === print).length
    if (shut >= LINES || lines.length >= LINES && !this.#makeRoom(lines, print)) return refuse(429)
    // A code works once, and is used when its Mac has it. People open an invitation while the other Mac sleeps.
    // An invitation to a circle works until its end: its Mac knows who opened it first, and lets nobody else in.
    const once = row.until !== null, waits = once && !this.#macs().length ? row.until! : undefined
    if (once && waits === undefined && !this.#again(print)) this.ctx.storage.sql.exec("DELETE FROM passes WHERE print = ?", print)
    const n = crypto.getRandomValues(new Uint32Array(1))[0]!
    this.ctx.acceptWebSocket(pair[1], ["line", String(n)])
    pair[1].serializeAttachment({ n, print, once, seq: Math.max(0, ...lines.map(line => line.seq)) + 1, ...waits !== undefined && { waits } } satisfies Line)
    if (waits !== undefined) this.#alarm()
    this.#tell({ came: n, print })
    pair[1].send(this.#macs().length ? "here" : "away")
    return new Response(null, { status: 101, webSocket: pair[0], headers: { "sec-websocket-protocol": "pact.1" } })
  }

  #again(print: string) { return !!this.ctx.storage.sql.exec("SELECT print FROM again WHERE print = ?", print).toArray().length }

  #waiting() {
    return this.#lines().map(ws => ({ ws, line: this.#about(ws) as Line })).filter(one => one.line.waits !== undefined).sort((a, b) => a.line.seq - b.line.seq)
  }

  /** The Mac has come. Of those who waited with one code that works once the first gets it, unless its time is over. */
  #give() {
    for (const { ws, line } of this.#waiting()) {
      const { waits, ...there } = line
      const row = this.ctx.storage.sql.exec<{ until: number }>("SELECT until FROM passes WHERE print = ?", line.print).toArray()[0]
      if (!row || row.until <= Date.now()) { this.#shut(ws, 4403); continue }
      if (!this.#again(line.print)) this.ctx.storage.sql.exec("DELETE FROM passes WHERE print = ?", line.print)
      ws.serializeAttachment(there)
    }
  }

  /** A code ends at its own time, also for one who waits with it, and nothing is kept of it after that. */
  #alarm() {
    const next = this.ctx.storage.sql.exec<{ until: number | null }>("SELECT MIN(until) AS until FROM passes").toArray()[0]?.until
    const ends = [...this.#waiting().map(one => one.line.waits!), ...typeof next === "number" ? [next] : []]
    if (ends.length) void this.ctx.storage.setAlarm(Math.min(...ends))
  }

  alarm() {
    for (const { ws, line } of this.#waiting()) if (line.waits! <= Date.now()) this.#shut(ws, 4403)
    this.ctx.storage.sql.exec("DELETE FROM passes WHERE until <= ?", Date.now())
    this.ctx.storage.sql.exec("DELETE FROM again WHERE print NOT IN (SELECT print FROM passes)")
    this.#alarm()
  }

  /**
   * Who isn't on the list is told that they were removed: a browser can't read why a door stayed shut. A meeting point
   * that was never given a list can't know that, so there the door stays shut and the browser tries again. The Mac hears of neither.
   */
  #turnAway() {
    if (!this.ctx.storage.sql.exec("SELECT one FROM listed").toArray().length) return refuse(403)
    if (this.#turned >= TURNED) return refuse(403) // one that never agrees to the close stays for a while
    const pair = new WebSocketPair()
    // Not one of the sockets that can be slept through: the local tool hangs those up ten seconds late when closed here.
    pair[1].accept()
    this.#turned++
    pair[1].addEventListener("close", () => { this.#turned-- }, { once: true })
    pair[1].close(4403)
    return new Response(null, { status: 101, webSocket: pair[0], headers: { "sec-websocket-protocol": "pact.1" } })
  }

  /** Whoever holds the most lines gives up their oldest, if that is more than the newcomer would hold. So nobody keeps the others out. */
  #makeRoom(lines: (Line & { ws: WebSocket })[], newcomer: string) {
    const held = new Map<string, number>()
    for (const line of lines) held.set(line.print, (held.get(line.print) ?? 0) + 1)
    const most = Math.max(...held.values())
    if (most <= (held.get(newcomer) ?? 0) + 1) return false
    const oldest = lines.filter(line => held.get(line.print) === most).sort((a, b) => a.seq - b.seq)[0]!
    this.#shut(oldest.ws, 4429)
    return true
  }

  webSocketMessage(ws: WebSocket, data: ArrayBuffer | string) {
    if (ws.readyState !== OPEN) return // shown out: whatever it still sends goes nowhere
    const from = this.#about(ws)
    if ("n" in from) {
      if (typeof data === "string") return this.#shut(ws, 1008)
      if (data.byteLength > PACKET) return this.#shut(ws, 1009)
      const out = new Uint8Array(4 + data.byteLength)
      new DataView(out.buffer).setUint32(0, from.n)
      out.set(new Uint8Array(data), 4)
      return void this.#macs()[0]?.send(out)
    }
    if (typeof data !== "string") {
      if (data.byteLength < 4) return
      const to = this.#line(new DataView(data).getUint32(0))
      // a packet that is too large closes its line, whichever side it comes from
      if (to && data.byteLength - 4 > PACKET) return this.#shut(to, 1009)
      to?.send(data.slice(4))
      return
    }
    let said: { let?: unknown; once?: { print?: unknown; until?: unknown; again?: unknown }; forget?: unknown; close?: unknown }
    try { said = Object(JSON.parse(data)) } catch { return }
    if (Array.isArray(said.let)) this.#let(said.let.filter((p): p is string => typeof p === "string").slice(0, PASSES))
    const { print, until, again } = said.once ?? {}
    if (typeof print === "string" && typeof until === "number" && Number.isFinite(until)) {
      this.ctx.storage.sql.exec("DELETE FROM passes WHERE until <= ?", Date.now())
      this.ctx.storage.sql.exec("INSERT OR REPLACE INTO passes VALUES (?, ?)", print, until)
      this.ctx.storage.sql.exec("DELETE FROM again WHERE print = ? OR print NOT IN (SELECT print FROM passes)", print)
      if (again === true) this.ctx.storage.sql.exec("INSERT INTO again VALUES (?)", print)
      this.#alarm()
      ws.send(JSON.stringify({ once: print }))
    }
    if (typeof said.forget === "string") this.#forget(said.forget)
    const shown = typeof said.close === "number" ? this.#line(said.close) : undefined
    if (shown) this.#shut(shown, 4401)
  }

  /** A code that was used up or taken back: nothing is kept of it. */
  #forget(print: string) {
    this.ctx.storage.sql.exec("DELETE FROM passes WHERE print = ? AND until IS NOT NULL", print)
    this.ctx.storage.sql.exec("DELETE FROM again WHERE print = ?", print)
    for (const { ws, line } of this.#waiting()) if (line.print === print) this.#shut(ws, 4403)
  }

  /** Everyone who may come, whole each time. Whoever isn't on it any more is shown out at once. */
  #let(prints: string[]) {
    this.ctx.storage.sql.exec("INSERT OR IGNORE INTO listed VALUES (1)")
    this.ctx.storage.sql.exec("DELETE FROM passes WHERE until IS NULL")
    for (const print of prints) this.ctx.storage.sql.exec("INSERT OR IGNORE INTO passes VALUES (?, NULL)", print)
    for (const ws of this.#lines()) {
      const line = this.#about(ws) as Line
      if (!line.once && !prints.includes(line.print)) this.#shut(ws, 4403)
    }
    this.#tell({ let: true }) // the Mac hears that the list counts from here on, before it tells a browser to come
  }

  /** The Mac hears at once, without waiting for the other side to agree that it is over. */
  #shut(ws: WebSocket, code: number) {
    const line = this.#about(ws) as Line
    ws.serializeAttachment({ ...line, shut: true })
    ws.close(code)
    this.#tell({ gone: line.n })
  }

  webSocketClose(ws: WebSocket) {
    try { ws.close(1000) } catch { /* answered already */ } // or the other side waits ten seconds for the end
    this.#left(ws)
  }
  webSocketError(ws: WebSocket) { this.#left(ws) }
  #left(ws: WebSocket) {
    const who = this.#about(ws)
    if ("n" in who) return void (who.shut || this.#tell({ gone: who.n }))
    if (this.#macs().some(other => other !== ws)) return
    for (const line of this.#lines()) line.send("away")
  }
}

/**
 * "/" is the landing page, and also where a sign-in comes back to: that address is registered at the sign-in server. So a
 * return goes on to the portal with what it brought. Under /portal every address that isn't a file is the portal's one page.
 */
async function pages(request: Request, env: Env): Promise<Response> {
  if (!env.ASSETS) return refuse(404)
  const url = new URL(request.url), query = url.searchParams
  if (url.pathname === "/" && ((query.has("code") && query.has("state")) || query.has("error"))) {
    return new Response(null, { status: 302, headers: { location: `/portal/${url.search}`, "cache-control": "no-store", "referrer-policy": "no-referrer" } })
  }
  const found = await env.ASSETS.fetch(request)
  if (found.status !== 404 || !url.pathname.startsWith("/portal/")) return found
  return env.ASSETS.fetch(new Request(new URL("/portal/", url), request))
}

/** What isn't a page: an account's addresses and the two sides of a meeting point. */
async function lines(request: Request, env: Env, side: string, meet: string | undefined, more: string[]): Promise<Response> {
  if (side === "account") {
    if (env.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get("cf-connecting-ip") ?? "" })).success) return refuse(429)
    return account(request, env, isMac)
  }
  if (!/^[\w-]{22}$/.test(meet ?? "") || more.length) return refuse(404)
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return refuse(426)
  const portal = new URL(env.PORTAL)
  if (side === "line" && (request.headers.get("origin") !== portal.origin || protocols(request)[0] !== "pact.1")) return refuse(403)
  if (env.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get("cf-connecting-ip") ?? "" })).success) return refuse(429)
  // Checked here, so that a stranger never wakes a meeting point or makes it keep anything.
  if (side === "mac" && !await isMac(request, meet!, portal.host)) return refuse(403)
  return env.MEETING.get(env.MEETING.idFromName(meet!)).fetch(request)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const [, side, meet, ...more] = new URL(request.url).pathname.split("/")
    if (side !== "account" && side !== "mac" && side !== "line") return pages(request, env)
    const answer = await lines(request, env, side, meet, more)
    if (answer.status === 101) return answer // a WebSocket, which is no page
    // None of these is for a search engine. The portal's pages say the same in their _headers.
    const kept = new Response(answer.body, answer)
    kept.headers.set("x-robots-tag", "noindex")
    return kept
  },
}
