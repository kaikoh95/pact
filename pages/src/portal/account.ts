// This browser's sign-in to the person's kaikoh.io account, and what it is for: finding the Macs that are signed in to
// the same account and are here now, and being let in to one as a paired browser of the person's own, with no code.
// The portal keeps no account and no list. A Mac that is off or asleep just isn't found.
import { pair, type Paired } from "../../../sealed/src/browser.ts"
import { forget, forgetFriend, forgetSignedIn, keep, kept, keptAsFriend, keepSignedIn, signedIn, type SignedIn } from "../../../sealed/src/keep.ts"
import { begin, mailsAt, random, usable, type Project } from "../../../sealed/src/passport.ts"
import { b64, newKeys, printOf, unb64 } from "../../../sealed/src/seal.ts"
import { newSigning } from "../../../sealed/src/sign.ts"
import { nameOfThis } from "./name.ts"

export type Mac = { meet: string; line: string; name: string }
/** What came back in the address from signing in. mac: it was a Mac that asked, and this page hands it the answer. */
export type Returned = { mac: { meet: string; state: string; code: string } } | { code: string; state: string } | { failed: true }

const ASKED = "pact.signin" // only for this tab, until the answer is back
const ADDING = "pact.adding" // only for this tab: the Mac that "Add a Mac" is linking, then that it was handed its answer
const INVITED = { second: "pact.second", circle: "pact.circle", friend: "pact.friend" } // only for this tab: the code of a mailed invitation, while its person signs in
const SEALED_TO = "pact.circle.key" // only for this tab: the key a circle's invitation is sealed to, with the token it is for
const LASTS = 600_000
const home = () => `${location.origin}/`

let asking: Promise<Project | null> | undefined
/** The sign-in server's public values. Nothing: there is no signing in here, and pairing with a code is the way. */
export const config = () => asking ??= fetch("/account/config", { cache: "no-store" })
  .then(async (response) => {
    const said = response.ok ? ((await response.json()) as Partial<Project>) : undefined
    return usable(said) ? said : null
  })
  .catch(() => null)

/** Read once, as the page opens. It leaves the address at once, so it stays out of history. */
export function returned(): Returned | undefined {
  const query = new URLSearchParams(location.search)
  if (!["code", "state", "error"].some((name) => query.has(name))) return
  history.replaceState(history.state, "", location.pathname)
  const code = query.get("code"), state = query.get("state")
  if (!code || !state || code.length > 1024 || state.length > 200) return { failed: true }
  const mac = /^mac\.([\w-]{22})\.[\w-]{43}$/.exec(state)
  return mac ? { mac: { meet: mac[1]!, state, code } } : { code, state }
}

/** Off to kaikoh.io to sign in or make an account. It comes back to this page. */
export async function start(): Promise<void> {
  const project = await config()
  if (!project) throw new Error("Signing in isn’t available right now. Pair with a code instead.")
  const state = random(), { url, verifier } = await begin(project, home(), state)
  try {
    sessionStorage.setItem(ASKED, JSON.stringify({ state, verifier, until: Date.now() + LASTS }))
  } catch {
    throw new Error("Allow this browser to keep data for Pact, then try again.")
  }
  location.assign(url)
}

/** The answer belongs to what this tab asked, or it counts for nothing. */
export async function finish(back: { code: string; state: string }): Promise<SignedIn> {
  const failed = new Error("Signing in didn’t finish. Start again in this tab.")
  let asked: { state?: string; verifier?: string; until?: number } = {}
  try {
    asked = Object(JSON.parse(sessionStorage.getItem(ASKED) ?? "{}"))
    sessionStorage.removeItem(ASKED)
  } catch { /* nothing was asked */ }
  const project = await config()
  if (!project || !asked.verifier || asked.state !== back.state || !(Date.now() <= (asked.until ?? 0))) throw failed
  const account = await tokens({ code: back.code, verifier: asked.verifier }).catch(() => null)
  if (!account) throw failed
  await keepSignedIn(account)
  return account
}

/** The portal asks the sign-in server: these pages talk to nobody else. Nothing: it says no. */
async function tokens(body: { code: string; verifier: string } | { refresh: string }): Promise<SignedIn | null> {
  const response = await fetch("/account/token", { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (response.status === 401) return null
  if (!response.ok) throw new Error("Pact couldn’t reach the sign-in server. Check that you are online.")
  return (await response.json()) as SignedIn
}

/** A token that still counts, renewed when it is about to end. One tab at a time: the old one is used up by it. */
async function token(): Promise<string | undefined> {
  const renewed = async () => {
    const account = await signedIn()
    if (!account) return
    if (account.tokens.until - Date.now() > 60_000) return account.tokens.access
    const next = await tokens({ refresh: account.tokens.refresh })
    if (!next) return void (await forgetSignedIn()) // signed out at kaikoh.io
    await keepSignedIn(next)
    return next.tokens.access
  }
  return navigator.locks ? navigator.locks.request("pact.account", renewed) : renewed()
}

async function ask(what: "macs" | "enter" | "out" | "second" | "circle", body: unknown) {
  const access = await token()
  if (!access) return
  return fetch(`/account/${what}`, { method: "POST", cache: "no-store", headers: { authorization: `Bearer ${access}`, "content-type": "application/json" }, body: JSON.stringify(body) })
}

/** The account's Macs that are here now. Nothing: this browser is no longer signed in. */
export async function macs(): Promise<Mac[] | undefined> {
  const response = await ask("macs", {})
  if (!response) return
  if (response.status === 401) return void (await forgetSignedIn())
  if (!response.ok) throw new Error("Pact couldn’t look for your Mac. Check that you are online.")
  return ((await response.json()) as { macs: Mac[] }).macs
}

/** Let in to one Mac, with keys made here for it, and kept as a paired browser is. Nothing: the Mac didn't let it in. */
export async function enterMac(mac: Mac): Promise<Paired | undefined> {
  const me = newKeys(), sign = newSigning(), pass = b64(crypto.getRandomValues(new Uint8Array(32)))
  const response = await ask("enter", { meet: mac.meet, print: printOf(pass), key: b64(me.public), sign: sign.key, name: nameOfThis() })
  if (response?.status !== 204) return
  const paired: Paired = { at: location.origin, meet: mac.meet, mac: mac.line, pass, me: { secret: b64(me.secret), public: b64(me.public) }, sign, account: true }
  await keep(paired)
  return paired
}

/** Signed out in this browser: its sign-in goes, and so does its way to every Mac that it reached by signing in. */
export async function signOut(): Promise<void> {
  await ask("out", {}).catch(() => {}) // at the sign-in server too, tried once
  await forgetSignedIn()
  for (const mac of await kept()) if (mac.account) await forget(mac.meet)
  for (const mac of await keptAsFriend().catch(() => [])) await forgetFriend(mac.meet) // a friend's way in was made signed in, and goes with it
}

/** The answer to a Mac's own sign-in, handed to that Mac. Only it can use it. Whether the Mac was there to take it. */
export async function link(mac: { meet: string; state: string; code: string }): Promise<boolean> {
  const response = await fetch("/account/link", { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(mac) })
  return response.ok
}

/** "Add a Mac": a code for the person to type in Pact on that Mac. The Mac's own sign-in address comes back under it,
 *  once, and this tab goes there and returns to "Link this Mac?". show: the code, or nothing once it has ended or never
 *  came. What comes back ends the waiting. */
export function addMac(show: (code: string | undefined) => void): () => void {
  let ws: WebSocket | undefined, over = false
  const end = () => {
    if (!over) show(undefined)
    over = true
    clearTimeout(late)
    clearInterval(beat)
    ws?.close()
  }
  const late = setTimeout(end, LASTS)
  const beat = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send("?"), 30_000) // answered with "!", so the line isn't dropped as idle
  void (async () => {
    const access = await token(), project = await config()
    if (over || !access || !project) return end()
    ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/account/add`, ["pact.add", access])
    ws.onclose = end
    ws.onmessage = (event) => {
      if (over || event.data === "!") return
      const said = Object(JSON.parse(String(event.data))) as { code?: unknown; meet?: unknown; url?: unknown }
      if (typeof said.code === "string") return show(said.code)
      // Only to the sign-in server, whatever was sent.
      if (typeof said.meet !== "string" || typeof said.url !== "string" || !said.url.startsWith(`${project.url}/auth/v1/oauth/authorize?`)) return
      over = true
      try {
        sessionStorage.setItem(ADDING, said.meet)
      } catch { /* it still links, and the person looks for the Mac themselves */ }
      location.assign(said.url)
    }
  })().catch(end)
  return () => {
    over = true
    end()
  }
}

/** Whether this tab's "Add a Mac" is at that step: a Mac's meeting point while it is being linked, "linked" after. Read once. */
export function adding(step: string): boolean {
  try {
    const is = sessionStorage.getItem(ADDING) === step
    if (is) sessionStorage.removeItem(ADDING)
    return is
  } catch {
    return false
  }
}
export const addingDone = () => {
  try {
    sessionStorage.setItem(ADDING, "linked")
  } catch { /* the person looks for the Mac themselves */ }
}

/** The code of a mailed invitation, kept in this tab across signing in. Given one, it is kept; null forgets it. */
export function invited(code?: string | null, kind: keyof typeof INVITED = "second"): string | undefined {
  try {
    if (code === null) sessionStorage.removeItem(INVITED[kind])
    else if (code !== undefined) sessionStorage.setItem(INVITED[kind], code)
    return sessionStorage.getItem(INVITED[kind]) ?? undefined
  } catch {
    return code ?? undefined
  }
}

/** The keys that a circle's invitation is sealed to, made here for this one token and kept while the tab lives.
 *  before: they were there already, which means that this tab has accepted before. */
export function sealedTo(token: string): { me: { secret: string; public: string }; before: boolean } {
  try {
    const had = Object(JSON.parse(sessionStorage.getItem(SEALED_TO) ?? "{}")) as { token?: string; secret?: string; public?: string }
    if (had.token === token && had.secret && had.public) return { me: { secret: had.secret, public: had.public }, before: true }
  } catch { /* made anew */ }
  const made = newKeys(), me = { secret: b64(made.secret), public: b64(made.public) }
  try {
    sessionStorage.setItem(SEALED_TO, JSON.stringify({ token, ...me }))
  } catch { /* it lasts as long as this page */ }
  return { me, before: false }
}
export const forgetSealedTo = () => {
  try {
    sessionStorage.removeItem(SEALED_TO)
  } catch { /* nothing was kept */ }
}

/** Accepts a mailed invitation to a circle as whoever is signed in here, with the key that the inviting Mac is to seal
 *  the real invitation to. "signed out", "other" (it was sent to another address), "over", or "ok". */
export async function acceptCircle(token: string, key: string): Promise<"ok" | "signed out" | "other" | "over"> {
  const response = await ask("circle", { code: token, key })
  if (!response) return "signed out"
  if (response.status === 401) {
    await forgetSignedIn()
    return "signed out"
  }
  if (response.status === 403) return "other"
  if (response.status === 404 || response.status === 400) return "over"
  if (response.status !== 204) throw new Error("Pact couldn’t accept just now. Check that you are online, then try again.")
  return "ok"
}

/** What the inviting Mac sealed for this browser, once it has. Nothing yet: its Mac hasn't looked, or is away. */
export async function takeCircle(token: string): Promise<{ key: string; offer: string } | "signed out" | "other" | "over" | undefined> {
  const response = await ask("circle", { code: token, take: true })
  if (!response) return "signed out"
  if (response.status === 401) {
    await forgetSignedIn()
    return "signed out"
  }
  if (response.status === 403) return "other"
  if (response.status === 404 || response.status === 400) return "over"
  if (!response.ok) return undefined // tried again
  const { key, offer } = Object(await response.json().catch(() => undefined)) as { key?: unknown; offer?: unknown }
  return typeof key === "string" && typeof offer === "string" ? { key, offer } : undefined
}

/** With the code that came sealed beside a circle's invitation: the inviting Mac remembers this browser as a friend's,
 *  by the key it accepted with. It opens nothing there. A Mac that is away is not waited for long, and joining goes on. */
export async function befriendWith(code: string, me: { secret: string; public: string }): Promise<void> {
  const pairing = pair(location.origin, code, { name: nameOfThis() }, { words: () => {}, me: { secret: unb64(me.secret), public: unb64(me.public) } }).then(keep)
  await Promise.race([pairing, new Promise((wait) => setTimeout(wait, 8000))]).catch(() => {})
  pairing.catch(() => {})
}

/** For whoever says a second yes at that Mac and was invited by email: keys of this browser's own for being let into a
 *  job there as a friend, made here and told to the Mac over the line it has as the second yes. They are kept apart
 *  from that pairing and share nothing with it. tell: says them on that line. Nothing happens if there are some already. */
export async function alsoFriend(second: Paired, tell: (keys: { print: string; key: string; sign: string }) => Promise<unknown>): Promise<void> {
  if ((await keptAsFriend()).some((one) => one.meet === second.meet)) return
  const me = newKeys(), sign = newSigning(), pass = b64(crypto.getRandomValues(new Uint8Array(32)))
  await tell({ print: printOf(pass), key: b64(me.public), sign: sign.key })
  await keep({ at: second.at, meet: second.meet, mac: second.mac, pass, me: { secret: b64(me.secret), public: b64(me.public) }, sign, as: "friend", of: second.of ?? "", known: true })
}

/** Whether invitations are mailed at this portal at all. */
export const mails = async () => !!mailsAt(await config())

/** Accepts a mailed invitation as whoever is signed in here, with keys made for it, and then pairs with those keys: the
 *  Mac lets in only the browser that the invited address accepted with, so nobody compares words. A plain invitation,
 *  which makes a friend, is accepted in the same way: its Mac then knows these keys, and lets them in nowhere yet.
 *  "signed out", "other" (it was sent to another address), "over" (cancelled, used or too old), or the Mac it now reaches. */
export async function acceptSecond(code: string): Promise<Paired | "signed out" | "other" | "over"> {
  const me = newKeys()
  const response = await ask("second", { code, key: b64(me.public) })
  if (!response) return "signed out"
  if (response.status === 401) {
    await forgetSignedIn()
    return "signed out"
  }
  if (response.status === 403) return "other"
  if (response.status === 404 || response.status === 400) return "over"
  if (response.status !== 204) throw new Error("Pact couldn’t accept just now. Check that you are online, then try again.")
  const paired = await pair(location.origin, code, { name: nameOfThis() }, { words: () => {}, me })
  await keep(paired)
  return paired
}
