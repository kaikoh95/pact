// This browser's sign-in to the person's account, and what it is for: finding the Macs that are signed in to
// the same account and are here now, and being let in to one as a paired browser of the person's own, with no code.
// The portal keeps no account and no list. A Mac that is off or asleep just isn't found.
import { limits, minutes } from "../../../engine/src/limits.ts"
import { ed25519 } from "@noble/curves/ed25519.js"
import type { Paired } from "../../../sealed/src/browser.ts"
import { openCard, readCircleWay, readWay, type Seen } from "../../../sealed/src/invite.ts"
import { forget, forgetFriend, forgetSignedIn, forgetTie, keep, keepTie, kept, keptAsFriend, keptTies, keepSignedIn, signedIn, type Keyset, type SignedIn } from "../../../sealed/src/keep.ts"
import { begin, mailsAt, random, usable, type Project } from "../../../sealed/src/passport.ts"
import { b64, newKeys, printOf } from "../../../sealed/src/seal.ts"
import { newSigning } from "../../../sealed/src/sign.ts"
import { nameOfThis } from "./name.ts"

export type Mac = { meet: string; line: string; name: string }
/** What came back in the address from signing in. mac: it was a Mac that asked, and this page hands it the answer. */
export type Returned = { mac: { meet: string; state: string; code: string } } | { code: string; state: string } | { failed: true }

const ASKED = "pact.signin" // only for this tab, until the answer is back
const ADDING = "pact.adding" // only for this tab: the Mac that "Add a Mac" is linking, then that it was handed its answer
const INVITED = "pact.invite" // only for this tab: the token of an invitation, while its person signs in
const LASTS = minutes(limits.relay.signInMinutes)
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

/** Off to the account's site to sign in or make an account. It comes back to this page. */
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
    if (!next) return void (await forgetSignedIn()) // signed out at the account's site
    await keepSignedIn(next)
    return next.tokens.access
  }
  return navigator.locks ? navigator.locks.request("pact.account", renewed) : renewed()
}

async function ask(what: "macs" | "enter" | "out" | "invite", body: unknown) {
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
  // The keys this browser left under its account go: no Mac lets it in for that account any more.
  const ties = await keptTies().catch(() => [])
  const keys = ties.flatMap((one) => [one.friend.me.public, one.second.me.public, ...(one.circle ? [one.circle.public] : [])])
  for (let i = 0; i < keys.length; i += 60) await ask("invite", { action: "forget", keys: keys.slice(i, i + 60) }).catch(() => {})
  for (const one of ties) await forgetTie(one.tie).catch(() => {})
  for (const mac of await kept().catch(() => [])) if (mac.tie !== undefined) await forget(mac.meet)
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

/** The token of an invitation, kept in this tab across signing in. Given one, it is kept; null forgets it. */
export function invited(token?: string | null): string | undefined {
  try {
    if (token === null) sessionStorage.removeItem(INVITED)
    else if (token !== undefined) sessionStorage.setItem(INVITED, token)
    return sessionStorage.getItem(INVITED) ?? undefined
  } catch {
    return token ?? undefined
  }
}

/** Whether there are invitations at this portal at all. */
export const mails = async () => !!mailsAt(await config())

/** Asks the place that keeps invitations, through the portal, as whoever is signed in here. Nothing: signed out. */
async function inviting(action: "see" | "confirm" | "decline" | "ties" | "register" | "forget" | "claim", body: Record<string, unknown> = {}): Promise<{ status: number; said: Record<string, unknown> } | undefined> {
  const response = await ask("invite", { action, ...body })
  if (!response) return
  if (response.status === 401) return void (await forgetSignedIn())
  return { status: response.status, said: response.ok ? (Object(await response.json().catch(() => undefined)) as Record<string, unknown>) : {} }
}

/** What an invitation is, for whoever holds its link and is signed in: its card, opened here with the link's token,
 *  and whether it is theirs to confirm. "signed out", or "over": used by someone else, taken back, or too old. */
export async function seeInvitation(token: string): Promise<Seen | "signed out" | "over"> {
  const got = await inviting("see", { token })
  if (!got) return "signed out"
  if (got.status === 404 || got.status === 400) return "over"
  if (got.status !== 200) throw new Error("Pact couldn’t open the invitation just now. Check that you are online, then try again.")
  const { state, card, circle, second, link, fits, self, tie } = got.said
  const opened = typeof card === "string" ? openCard(token, card) : undefined
  if ((state !== "open" && state !== "confirmed" && state !== "declined") || !opened) return "over"
  return { state, card: opened, circle: circle === true, second: second === true, link: link === true, fits: fits === true, self: self === true, ...(typeof tie === "string" && { tie }) }
}

/** Confirm, as whoever is signed in here. Only now is anything theirs. This browser then leaves its keys for whoever
 *  invited. "other": it was mailed to another address. "self": it is their own. */
export async function confirmInvitation(token: string): Promise<{ tie: string } | "signed out" | "other" | "over" | "self"> {
  const got = await inviting("confirm", { token })
  if (!got) return "signed out"
  if (got.status === 403) return "other"
  if (got.status === 404) return "over"
  if (got.status === 400) return got.said.why === "self" ? "self" : "over"
  if (got.status !== 200 || typeof got.said.tie !== "string") throw new Error("Pact couldn’t confirm just now. Check that you are online, then try again.")
  await sync().catch(() => {})
  return { tie: got.said.tie }
}

/** Decline: the invitation is over, for everything it asked. The account stays as it is. */
export async function declineInvitation(token: string): Promise<"ok" | "signed out" | "other" | "over"> {
  const got = await inviting("decline", { token })
  if (!got) return "signed out"
  if (got.status === 403) return "other"
  if (got.status === 404 || got.status === 400) return "over"
  if (got.status !== 200) throw new Error("Pact couldn’t decline just now. Check that you are online, then try again.")
  return "ok"
}

const newKeyset = (): Keyset => {
  const me = newKeys()
  return { pass: b64(crypto.getRandomValues(new Uint8Array(32))), me: { secret: b64(me.secret), public: b64(me.public) }, sign: newSigning() }
}
const left = (use: "friend" | "second", keys: Keyset) => ({ use, key: keys.me.public, print: printOf(keys.pass), sign: keys.sign.key })
const unhex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16))

let syncing: Promise<{ friends: number }> | undefined
/**
 * This browser and its person's account: for each person who invited the account, this browser has keys of its own
 * and leaves their public halves, so that the person's Mac can let it in. What that Mac sealed to them says where the
 * Mac is and what the keys are for: to come into a job as a friend when let in, or to say a second yes. It is kept
 * as a pairing is, and nothing else is needed on a new device than to sign in. No token goes to anybody's Mac.
 * circle: the tie whose circle invitation this browser asks for, with a key made for that.
 */
export function sync(circle?: string): Promise<{ friends: number }> {
  return (syncing ??= run(circle).finally(() => (syncing = undefined)))
}
async function run(circle?: string): Promise<{ friends: number }> {
  const who = await signedIn().catch(() => undefined)
  if (!who || !(await mails())) return { friends: 0 }
  // A pairing from before there were accounts here: this browser proves that it holds its key, once, and its person's
  // account is linked with whoever invited them then.
  for (const old of [...(await keptAsFriend().catch(() => [])), ...(await kept().catch(() => [])).filter((one) => one.as === "second")]) {
    if (old.tie !== undefined || old.claimed) continue
    const print = printOf(old.pass), proof = b64(ed25519.sign(new TextEncoder().encode(`pact/1 claim\n${who.id}\n${old.me.public}\n${print}`), unhex(old.sign.secret)))
    const got = await inviting("claim", { sign: old.sign.key, proof, key: old.me.public, print, name: nameOfThis() })
    if (!got) return { friends: 0 }
    if (got.status !== 200) continue
    const ties = Array.isArray(got.said.ties) ? got.said.ties.filter((tie): tie is string => typeof tie === "string") : []
    const keys: Keyset = { pass: old.pass, me: old.me, sign: old.sign }
    for (const tie of ties) {
      const before = (await keptTies()).find((one) => one.tie === tie)
      await keepTie({ ...(before ?? { tie, friend: newKeyset(), second: newKeyset() }), ...(old.as === "second" ? { second: keys } : { friend: keys }) })
    }
    await keep({ ...old, claimed: true, ...(ties[0] !== undefined && { tie: ties[0] }) })
  }
  const got = await inviting("ties")
  if (!got || got.status !== 200 || !Array.isArray(got.said.ties)) return { friends: 0 }
  const theirs = got.said.ties.map((one) => Object(one) as { tie?: unknown; devices?: unknown }).filter((one): one is { tie: string; devices: unknown } => typeof one.tie === "string")
  const mine = await keptTies()
  // Whoever ended the link ended what this browser kept for it.
  for (const gone of mine.filter((one) => !theirs.some((tie) => tie.tie === one.tie))) {
    await forgetTie(gone.tie)
    for (const mac of await keptAsFriend()) if (mac.tie === gone.tie) await forgetFriend(mac.meet)
    for (const mac of await kept()) if (mac.tie === gone.tie) await forget(mac.meet)
  }
  let friends = 0
  for (const { tie, devices } of theirs) {
    let keys = mine.find((one) => one.tie === tie)
    const there = (Array.isArray(devices) ? devices : []).map((one) => Object(one) as { use?: unknown; key?: unknown; way?: unknown })
    const has = (key: string) => there.some((one) => one.key === key)
    if (!keys) await keepTie((keys = { tie, friend: newKeyset(), second: newKeyset() }))
    if (circle === tie && !keys.circle) {
      const made = newKeys()
      await keepTie((keys = { ...keys, circle: { secret: b64(made.secret), public: b64(made.public) } }))
    }
    const missing = [...(has(keys.friend.me.public) ? [] : [left("friend", keys.friend)]), ...(has(keys.second.me.public) ? [] : [left("second", keys.second)]), ...(keys.circle && circle === tie && !has(keys.circle.public) ? [{ use: "circle", key: keys.circle.public }] : [])]
    if (missing.length) await inviting("register", { tie, devices: missing, name: nameOfThis() })
    for (const use of ["friend", "second"] as const) {
      const set = keys[use], sealed = there.find((one) => one.key === set.me.public && one.use === use)?.way
      const way = typeof sealed === "string" ? readWay(set.me, tie, use, sealed) : undefined
      const before = use === "friend" ? (await keptAsFriend()).find((one) => one.tie === tie) : (await kept()).find((one) => one.tie === tie)
      if (!way) {
        // Not let in as that, or no longer: a second yes that was taken away is forgotten here too.
        if (before && use === "second" && there.some((one) => one.key === set.me.public)) await forget(before.meet)
        continue
      }
      if (use === "friend") friends++
      if (before && before.meet === way.meet && before.mac === way.mac && before.of === way.name) continue
      // Never in the place of this browser's pairing with a Mac of its person's own.
      if (use === "second" && (await kept()).some((one) => one.meet === way.meet && !one.as)) continue
      await keep({ at: location.origin, meet: way.meet, mac: way.mac, pass: set.pass, me: set.me, sign: set.sign, as: use, of: way.name, tie, ...(use === "friend" && { known: true as const }) })
    }
  }
  return { friends }
}

/** The circle's real invitation, once the inviting Mac has sealed it to this browser's key. Nothing yet: that Mac
 *  hasn't looked, or is away. This browser asks for it by leaving a key made for that. */
export async function circleInvitation(tie: string): Promise<{ code: string; circle: string } | "signed out" | undefined> {
  await sync(tie)
  const keys = (await keptTies()).find((one) => one.tie === tie)
  if (!keys?.circle) return
  const got = await inviting("ties")
  if (!got) return "signed out"
  const mine = (Array.isArray(got.said.ties) ? got.said.ties : []).map((one) => Object(one) as { tie?: unknown; devices?: unknown }).find((one) => one.tie === tie)
  const sealed = (Array.isArray(mine?.devices) ? mine.devices : []).map((one) => Object(one) as { key?: unknown; way?: unknown }).find((one) => one.key === keys.circle!.public)?.way
  return typeof sealed === "string" ? readCircleWay(keys.circle, tie, sealed) : undefined
}
/** The key that asked for a circle's invitation has done its work, and is taken back from the place in between. */
export async function circleDone(tie: string): Promise<void> {
  const keys = (await keptTies()).find((one) => one.tie === tie)
  if (!keys?.circle) return
  await inviting("forget", { keys: [keys.circle.public] }).catch(() => {})
  const { circle: _, ...rest } = keys
  await keepTie(rest)
}
