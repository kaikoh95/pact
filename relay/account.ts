// Signing in at the portal. The account is the shared kaikoh.io one: the sign-in server says whose a token is, and
// nothing about any account is stored here. Each signed-in Mac holds a line open here, and those lines, grouped by the
// account they were checked for, are all there is: a signed-in browser asks which of its Macs are here now and is
// put through to one. That Mac checks the account itself before it lets the browser in. Nothing here logs.
import { DurableObject } from "cloudflare:workers"
import { accountOf, end, exchange, mailsAt, renew, usable, type Project } from "../sealed/src/passport.ts"

export type AccountEnv = {
  PORTAL: string
  SUPABASE_URL?: string; SUPABASE_KEY?: string; PASSPORT_CLIENT?: string // public values: the sign-in server, and this app's own registration there
  SIGN_IN_NAME?: string // what the pages call the sign-in, if anything
  INVITE_URL?: string // where an invitation to say a second yes, or to a circle, is mailed from, if anywhere: supabase/functions/pact-invite
  ACCOUNT: DurableObjectNamespace
  MEETING: DurableObjectNamespace
}
type Mac = { meet: string; line: string; name: string } // what a browser needs to reach it through its meeting point

const MEET = /^[\w-]{22}$/, KEY = /^[\w-]{43}$/, PAIR = /^[\w-]{86}$/ // PAIR: a code to pair with
// "Add a Mac": a signed-in page shows a code, and the Mac that is given it sends its own sign-in address to that page.
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", CODE = /^[A-HJKMNP-Z2-9]{6}$/ // none that reads as another
const CODE_LASTS = 600_000
const TRIES = 5 // wrong codes from one Mac, while the meeting point is awake
const ADD = "add" // the one Account that holds the pages that wait with a code. No account is called that
const ANSWERED = 10_000
const OPEN = 1
const refuse = (status: number) => new Response(null, { status })
const answer = (value: unknown) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json", "cache-control": "no-store" } })
const short = (value: unknown, most: number): value is string => typeof value === "string" && value.length > 0 && value.length <= most
const protocols = (request: Request) => (request.headers.get("sec-websocket-protocol") ?? "").split(",").map(one => one.trim())
function newCode() {
  let code = ""
  while (code.length < 6) {
    const n = crypto.getRandomValues(new Uint8Array(1))[0]!
    if (n < 248) code += LETTERS[n % 31] // each letter as likely as the next
  }
  return code
}

/** One account's Macs that are here now. It keeps nothing: when the last line closes, nothing is left of it.
 *  The one called "add" holds instead the signed-in pages that wait with a code for a Mac: the code and the account are
 *  with the page's open line and nowhere else, so both are gone when the line closes, the code is used or its time is over. */
export class Account extends DurableObject<AccountEnv> {
  #asked = new Map<number, (yes: boolean) => void>() // browsers that wait for a Mac's answer, while their request is open
  #tried = new Map<string, { n: number; until: number }>() // wrong codes, by the Mac that sent them. In memory only

  constructor(ctx: DurableObjectState, env: AccountEnv) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("?", "!"))
  }

  #macs() { return this.ctx.getWebSockets().filter(ws => ws.readyState === OPEN) }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url), what = url.pathname.slice(1)
    if (what === "mac") {
      const mac: Mac = { meet: url.searchParams.get("meet")!, line: url.searchParams.get("line")!, name: url.searchParams.get("name")! }
      for (const old of this.ctx.getWebSockets(mac.meet)) old.close(4409, "another took its place")
      const pair = new WebSocketPair()
      this.ctx.acceptWebSocket(pair[1], [mac.meet])
      pair[1].serializeAttachment(mac)
      return new Response(null, { status: 101, webSocket: pair[0] })
    }
    if (what === "macs") return answer({ macs: this.#macs().map(ws => ws.deserializeAttachment() as Mac) })
    if (what === "add") {
      const id = url.searchParams.get("id")!
      for (const old of this.ctx.getWebSockets(id)) old.close(4409, "another took its place") // one code for an account at a time
      let code = newCode()
      while (this.ctx.getWebSockets(code).length) code = newCode()
      const until = Date.now() + CODE_LASTS, pair = new WebSocketPair()
      this.ctx.acceptWebSocket(pair[1], [code, id])
      pair[1].serializeAttachment({ id, until })
      pair[1].send(JSON.stringify({ code }))
      return new Response(null, { status: 101, webSocket: pair[0], headers: { "sec-websocket-protocol": "pact.add" } })
    }
    if (what === "code") {
      const mac = await request.json() as { code: string; meet: string; url: string }
      const now = Date.now(), tried = this.#tried.get(mac.meet)
      if (tried && tried.until > now && tried.n >= TRIES) return refuse(429)
      // Nothing is awaited from here to the end, so a code can't be used twice in the same moment.
      const page = this.ctx.getWebSockets(mac.code).find(ws => ws.readyState === OPEN)
      const waits = page?.deserializeAttachment() as { id: string; until: number } | undefined
      if (!page || !waits || waits.until <= now) {
        // A wrong code and one whose time is over are refused the same way.
        if (this.#tried.size > 10_000) this.#tried.clear()
        this.#tried.set(mac.meet, tried && tried.until > now ? { ...tried, n: tried.n + 1 } : { n: 1, until: now + CODE_LASTS })
        page?.close(1000)
        return refuse(404)
      }
      page.send(JSON.stringify({ meet: mac.meet, url: mac.url }))
      page.close(1000) // it works once
      return answer({ account: waits.id }) // the Mac takes the sign-in only if it is for this account
    }
    if (what !== "enter") return refuse(404)
    const browser = await request.json() as { meet: string }
    const mac = this.ctx.getWebSockets(browser.meet).find(ws => ws.readyState === OPEN)
    if (!mac) return refuse(404)
    const n = crypto.getRandomValues(new Uint32Array(1))[0]!
    const yes = await new Promise<boolean>(done => {
      const late = setTimeout(() => done(false), ANSWERED)
      this.#asked.set(n, said => { clearTimeout(late); done(said) })
      mac.send(JSON.stringify({ enter: { ...browser, n } }))
    })
    this.#asked.delete(n)
    return refuse(yes ? 204 : 403)
  }

  webSocketMessage(_: WebSocket, data: ArrayBuffer | string) {
    if (typeof data !== "string") return
    let said: { entered?: unknown; refused?: unknown }
    try { said = Object(JSON.parse(data)) } catch { return }
    if (typeof said.entered === "number") this.#asked.get(said.entered)?.(true)
    if (typeof said.refused === "number") this.#asked.get(said.refused)?.(false)
  }

  webSocketClose(ws: WebSocket) {
    try { ws.close(1000) } catch { /* answered already */ }
  }
}

/** Everything under /account. isMac: whoever holds the key that a meeting point is named after. */
export async function account(request: Request, env: AccountEnv, isMac: (request: Request, meet: string, host: string) => Promise<boolean>): Promise<Response> {
  const url = new URL(request.url), [, , what, meet, ...more] = url.pathname.split("/"), portal = new URL(env.PORTAL)
  const project: Partial<Project> = { url: env.SUPABASE_URL, key: env.SUPABASE_KEY, client: env.PASSPORT_CLIENT, ...short(env.SIGN_IN_NAME, 40) && { name: env.SIGN_IN_NAME }, ...mailsAt({ invite: env.INVITE_URL }) && { invite: env.INVITE_URL } }
  if (more.length) return refuse(404)
  // Without a sign-in server and this app's registration there nobody signs in, and the pages offer pairing with a code only.
  if (what === "config" && request.method === "GET") return answer(usable(project) ? project : null)
  if (!usable(project)) return refuse(503)
  const whose = async (token: string) => {
    try { return await accountOf(token, project) } catch { return undefined } // undefined: the sign-in server couldn't be asked
  }
  const of = (id: string) => env.ACCOUNT.get(env.ACCOUNT.idFromName(id))

  if (what === "mac") {
    if (!MEET.test(meet ?? "")) return refuse(404)
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return refuse(426)
    const line = url.searchParams.get("line"), name = url.searchParams.get("name")
    if (!KEY.test(line ?? "") || !short(name, 100) || !await isMac(request, meet!, portal.host)) return refuse(403)
    const who = await whose(request.headers.get("x-pact-account") ?? "")
    if (!who) return refuse(who === null ? 401 : 503)
    const to = new URL("https://account/mac")
    to.search = String(new URLSearchParams({ meet: meet!, line: line!, name }))
    return of(who.id).fetch(new Request(to, request))
  }

  // "Add a Mac", the page's side: a signed-in page waits with a code. A browser can't send a header with a WebSocket,
  // so its token is the second protocol, which is in no address and no log.
  if (what === "add") {
    if (meet !== undefined || request.headers.get("origin") !== portal.origin || protocols(request)[0] !== "pact.add") return refuse(403)
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return refuse(426)
    const who = await whose(protocols(request)[1] ?? "")
    if (!who) return refuse(who === null ? 401 : 503)
    return of(ADD).fetch(new Request(`https://account/add?id=${who.id}`, request))
  }

  // The Mac's side: it was given the code, and sends its own sign-in address for the page that shows it. Only an
  // address at the sign-in server that comes back to this portal for that Mac is passed on.
  if (what === "code") {
    if (!MEET.test(meet ?? "") || request.method !== "POST") return refuse(404)
    if (!(Number(request.headers.get("content-length")) <= 16_384)) return refuse(413)
    if (!await isMac(request, meet!, portal.host)) return refuse(403)
    let mac: { code?: unknown; url?: unknown }
    try { mac = Object(await request.json()) } catch { return refuse(400) }
    if (typeof mac.code !== "string" || !CODE.test(mac.code) || !short(mac.url, 2000) || !URL.canParse(mac.url)) return refuse(400)
    const asks = new URL(mac.url), sent = asks.searchParams
    if (asks.origin + asks.pathname !== `${project.url}/auth/v1/oauth/authorize` || sent.get("client_id") !== project.client || sent.get("redirect_uri") !== `${portal.origin}/`
      || !new RegExp(`^mac\\.${meet}\\.[\\w-]{43}$`).test(sent.get("state") ?? "")) return refuse(400)
    return of(ADD).fetch(new Request("https://account/code", { method: "POST", body: JSON.stringify({ code: mac.code, meet, url: mac.url }) }))
  }

  if (meet !== undefined || request.method !== "POST" || request.headers.get("origin") !== portal.origin) return refuse(403)
  if (!(Number(request.headers.get("content-length")) <= 16_384)) return refuse(413)
  let body: Record<string, unknown>
  try { body = Object(await request.json()) } catch { return refuse(400) }

  // The Mac's own sign-in comes back to a page of the portal, which hands the answer on to that Mac. Only the Mac that
  // asked can do anything with it: it holds the other half.
  if (what === "link") {
    if (!MEET.test(String(body.meet)) || !short(body.state, 200) || !short(body.code, 1024)) return refuse(400)
    return env.MEETING.get(env.MEETING.idFromName(body.meet as string)).fetch(new Request("https://meeting/link", { method: "POST", body: JSON.stringify({ state: body.state, code: body.code }) }))
  }

  // A browser's own sign-in: its pages ask nobody but the portal, so the sign-in server is asked from here. Nothing of it is kept.
  if (what === "token") {
    try {
      const tokens = short(body.refresh, 2000) ? await renew(project, body.refresh)
        : short(body.code, 1024) && short(body.verifier, 200) ? await exchange(project, `${portal.origin}/`, body.code, body.verifier) : null
      const who = tokens && await accountOf(tokens.access, project)
      return who ? answer({ ...who, tokens }) : refuse(401)
    } catch {
      return refuse(503)
    }
  }

  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "")
  if (what === "out") {
    await end(project, token)
    return refuse(204)
  }
  // Someone accepts a mailed invitation to say a second yes. It is only passed on, with their own token: whether their
  // address is the invited one is for whoever sent the mail to say. Nothing of it is kept or read here.
  if (what === "second") {
    const to = mailsAt(project)
    if (!to || !PAIR.test(String(body.code)) || !KEY.test(String(body.key))) return refuse(to ? 400 : 404)
    const said = await fetch(to, {
      method: "POST", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(ANSWERED),
      headers: { apikey: project.key, authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ action: "accept", code: body.code, key: body.key }),
    }).catch(() => undefined)
    return refuse(said?.ok ? 204 : [401, 403, 404].includes(said?.status ?? 0) ? said!.status : 503)
  }
  // Someone accepts a mailed invitation to a circle, with a key made in their browser, or asks for what the inviting
  // Mac sealed to that key. Passed on in the same way. What comes back is sealed, and nothing here can open it.
  if (what === "circle") {
    const to = mailsAt(project), take = body.take === true
    if (!to || !PAIR.test(String(body.code)) || (!take && !KEY.test(String(body.key)))) return refuse(to ? 400 : 404)
    const said = await fetch(to, {
      method: "POST", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(ANSWERED),
      headers: { apikey: project.key, authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(take ? { action: "take", code: body.code } : { action: "accept", code: body.code, key: body.key }),
    }).catch(() => undefined)
    if (!said?.ok) return refuse([401, 403, 404].includes(said?.status ?? 0) ? said!.status : 503)
    if (!take) return refuse(204)
    const { key, offer } = Object(await said.json().catch(() => undefined)) as { key?: unknown; offer?: unknown }
    return answer(short(key, 43) && short(offer, 1024) ? { key, offer } : {})
  }
  const who = await whose(token)
  if (!who) return refuse(who === null ? 401 : 503)
  if (what === "macs") return of(who.id).fetch(new Request("https://account/macs"))
  if (what === "enter") {
    const { print, key, sign, name } = body
    if (!MEET.test(String(body.meet)) || !KEY.test(String(print)) || !KEY.test(String(key)) || !/^[0-9a-f]{64}$/.test(String(sign)) || !short(name, 100)) return refuse(400)
    // The token goes along, so that the Mac asks the sign-in server itself and takes nobody's word for the account.
    return of(who.id).fetch(new Request("https://account/enter", { method: "POST", body: JSON.stringify({ meet: body.meet, print, key, sign, name, token }) }))
  }
  return refuse(404)
}
