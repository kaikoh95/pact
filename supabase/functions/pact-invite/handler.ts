// Pact's invitations. One kind: whoever confirms it becomes a friend of whoever sent it, and may besides be asked
// into a circle or to say a second yes. The owner's Mac makes one (invite), as a mail to an address or as a link, and
// looks at what became of it (look). The invited person, signed in, sees it (see) and confirms or declines. Nothing
// is granted here: confirming ties their account to the owner, and from then on any browser signed in to that
// account leaves its own public keys (register) for the owner's Mac, which alone decides what those keys open.
//
// It acts for nobody but a signed-in caller with a confirmed address, whom the sign-in server itself names. An
// address is used to send the mail and to tell the inviting Mac who confirmed, sealed to that Mac's key. It is
// neither stored in the clear nor logged. What is kept: the hash of a link's token, that hash with the invited
// address, a hash of an account's id, public keys, and sealed words that nothing in the database can open again. A mailed
// invitation's token is kept sealed with a key that this function makes from its own secret and the address, and is given
// only to a caller who is signed in with that address (waiting). No provider message is returned or logged.
import { invitation, isAvatar, shown } from "./mail.ts"

type Environment = (name: string) => string | undefined
type Fetch = typeof fetch

const MAX_BODY = 32_768
const TOKEN = /^[\w-]{86}$/
const KEY = /^[\w-]{43}$/
const HEX = /^[a-f0-9]{64}$/
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const ORIGIN = /^https:\/\/[a-z0-9.-]+(?::\d+)?$/
const SEALED = /^[\w-]{24,2048}$/
const USES = ["friend", "second", "circle"]
const MOST = 10
const PAUSE = 550 // ms between two mails of one call, for the provider's own limit

const reply = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...(body !== undefined && { "Content-Type": "application/json" }),
    },
  })

async function bodyOf(
  request: Request,
): Promise<Record<string, unknown> | null> {
  const reader = request.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder()
  let raw = "", bytes = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > MAX_BODY) {
      await reader.cancel()
      return null
    }
    raw += decoder.decode(value, { stream: true })
  }
  const data = JSON.parse(raw + decoder.decode())
  return data && typeof data === "object" && !Array.isArray(data) ? data : null
}

const text = new TextEncoder()
const b64 = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(Array.from(new Uint8Array(bytes as ArrayBuffer), (n) => String.fromCharCode(n)).join("")).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
const unb64 = (s: string) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0))
const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (pair) => parseInt(pair, 16))

async function sha(said: string) {
  const digest = await crypto.subtle.digest("SHA-256", text.encode(said))
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("")
}
const bind = (token: string, address: string) => sha(token + "\n" + address.trim().toLowerCase())
export const accountHash = (id: string) => sha("pact/1 account\n" + id)

export async function sealFor(to: string, said: string): Promise<string> {
  const pair = await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]) as CryptoKeyPair
  const theirs = await crypto.subtle.importKey("raw", unb64(to), { name: "X25519" }, false, [])
  const shared = await crypto.subtle.deriveBits({ name: "X25519", public: theirs }, pair.privateKey, 256)
  const once = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))
  const base = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"])
  const salt = new Uint8Array([...once, ...unb64(to)])
  const key = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: text.encode("pact/1 who") }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt"])
  // The key is used once, so the nonce is all zeroes.
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv: new Uint8Array(12) }, key, text.encode(said))
  return b64(new Uint8Array([...once, ...new Uint8Array(sealed)]))
}

/** What this place says, signed with its own key if it was given one (32 bytes, as PACT_INVITE_SIGNING). A Mac that
 *  knows the public half takes nothing unsigned, so whoever can only write rows can't make up who confirmed. */
async function signer(seed: string | undefined): Promise<(...lines: string[]) => Promise<string>> {
  if (!seed || !KEY.test(seed)) return () => Promise.resolve("")
  const wrapped = new Uint8Array([...unhex("302e020100300506032b657004220420"), ...unb64(seed)])
  const key = await crypto.subtle.importKey("pkcs8", wrapped, { name: "Ed25519" }, false, ["sign"])
  return async (...lines) => b64(await crypto.subtle.sign("Ed25519", key, text.encode(lines.join("\n"))))
}

/** For one address: what its invitations are found by, and the key their tokens are sealed with. Both come from this
 *  place's own secret, so without one nothing is kept, and an invitation is opened from its mail alone. */
async function keptFor(seed: string | undefined, address: string) {
  if (!seed || !KEY.test(seed)) return
  const base = await crypto.subtle.importKey("raw", unb64(seed), "HKDF", false, ["deriveBits", "deriveKey"])
  const from = (what: string) => ({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: text.encode(`pact/1 ${what}\n${address}`) })
  const whose = Array.from(new Uint8Array(await crypto.subtle.deriveBits(from("waiting whose"), base, 256)), (n) => n.toString(16).padStart(2, "0")).join("")
  const key = await crypto.subtle.deriveKey(from("waiting token"), base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
  return {
    whose,
    async close(token: string) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      return b64(new Uint8Array([...iv, ...new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, text.encode(token)))]))
    },
    async open(sealed: string) {
      const all = unb64(sealed)
      return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12) }, key, all.slice(12)))
    },
  }
}

export async function handle(
  request: Request,
  env: Environment,
  send: Fetch = fetch,
  pause: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Promise<Response> {
  if (request.method !== "POST") return reply(405)
  const said = await bodyOf(request).catch(() => null)
  if (!said || typeof said.action !== "string") return reply(400)
  const modern = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}").default
  const service = modern || env("SUPABASE_SERVICE_ROLE_KEY")
  const publishable = JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS") || "{}").default ||
    env("SUPABASE_PUBLISHABLE_KEY") || env("SUPABASE_ANON_KEY")
  const project = env("SUPABASE_URL")
  if (!service || !publishable || !project) return reply(503)

  async function rpc(name: string, params: Record<string, unknown>) {
    const response = await send(new URL("/rest/v1/rpc/" + name, project), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Profile": "pact", // the functions live in Pact's own schema, not in public
        apikey: service,
        ...(!modern && { Authorization: "Bearer " + service }),
      },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(6000),
      redirect: "error",
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      throw Error("Unable to reach the invitations")
    }
    const result = await response.text()
    return result ? JSON.parse(result) : null
  }

  try {
    const token = (request.headers.get("authorization") ?? "").replace(
      /^Bearer /,
      "",
    )
    if (!token || token.length > 10_000) return reply(401)
    const asked = await send(new URL("/auth/v1/user", project), {
      headers: {
        apikey: publishable,
        Authorization: "Bearer " + token,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(6000),
      redirect: "error",
    })
    if (asked.status === 401 || asked.status === 403) {
      await asked.body?.cancel().catch(() => {})
      return reply(401)
    }
    if (!asked.ok) return reply(503)
    const user = Object(await asked.json())
    if (
      typeof user.id !== "string" || !UUID.test(user.id) ||
      typeof user.email !== "string" || !ADDRESS.test(user.email) ||
      typeof user.email_confirmed_at !== "string" || user.is_anonymous !== false
    ) return reply(401)
    const about = Object(user.user_metadata)
    const mine = user.email.toLowerCase()
    const name = shown(about.display_name ?? about.full_name ?? about.name) || shown(user.email.split("@")[0])
    const them = await accountHash(user.id)
    const sign = await signer(env("PACT_INVITE_SIGNING"))
    const who = async (owner: string, seal: string) =>
      sealFor(seal, JSON.stringify({ address: mine, name, sig: await sign("pact/1 tie", owner, them, mine, name) }))

    const { action } = said

    if (action === "invite") {
      const invites = said.invites, seal = said.seal
      if (!Array.isArray(invites) || invites.length < 1 || invites.length > MOST || typeof seal !== "string" || !KEY.test(seal)) return reply(400)
      const all = invites.map((one) => Object(one) as { to?: unknown; token?: unknown; card?: unknown })
      const good = (to: unknown): to is string => typeof to === "string" && to.length <= 254 && ADDRESS.test(to) && to === to.trim().toLowerCase()
      if (
        !all.every((one) => (one.to === undefined || good(one.to)) && typeof one.token === "string" && TOKEN.test(one.token) && typeof one.card === "string" && SEALED.test(one.card)) ||
        new Set(all.map((one) => one.token)).size !== all.length ||
        new Set(all.filter((one) => one.to !== undefined).map((one) => one.to)).size !== all.filter((one) => one.to !== undefined).length
      ) return reply(400)
      const each = all as { to?: string; token: string; card: string }[]
      if (each.some((one) => one.to === mine)) return reply(400, { why: "self" })
      const circle = said.circle === undefined ? undefined : shown(said.circle)
      const asks = said.second === undefined ? undefined : Object(said.second) as { cents?: unknown; currency?: unknown }
      if (circle === "" || (asks && (!Number.isSafeInteger(asks.cents) || (asks.cents as number) < 0 || typeof asks.currency !== "string" || !/^[A-Z]{3}$/.test(asks.currency)))) return reply(400)
      const second = asks && { cents: asks.cents as number, currency: asks.currency as string }
      const mailed = each.some((one) => one.to !== undefined)
      const key = env("RESEND_API_KEY"), from = env("PACT_INVITE_FROM")
      const portal = env("PACT_PORTAL")?.replace(/\/$/, "")
      if (mailed && (!key || !from || !portal || !ORIGIN.test(portal))) return reply(503)
      const avatar = isAvatar(said.avatar) ? said.avatar : undefined
      let mails: ({ subject: string; html: string; text: string } | undefined)[]
      try {
        mails = each.map((one) => one.to === undefined ? undefined : invitation({ name, portal: portal!, token: one.token, avatar, circle, rooms: said.rooms, second }))
      } catch {
        return reply(400)
      }
      const hashes = await Promise.all(each.map((one) => sha(one.token)))
      const stood = await rpc("invitation_send", {
        p_owner: user.id,
        p_codes: hashes,
        p_bounds: await Promise.all(each.map((one) => one.to === undefined ? null : bind(one.token, one.to))),
        p_cards: each.map((one) => one.card),
        p_circle: circle !== undefined,
        p_second: second !== undefined,
        p_seal: seal,
      })
      if (stood !== "ok") return reply(429, { why: stood })
      // A mail that can't also be listed in Pact still goes.
      await (async () => {
        const codes: string[] = [], whose: string[] = [], tokens: string[] = []
        for (const [i, one] of each.entries()) {
          const theirs = one.to === undefined ? undefined : await keptFor(env("PACT_INVITE_SIGNING"), one.to)
          if (theirs) codes.push(hashes[i]!), whose.push(theirs.whose), tokens.push(await theirs.close(one.token))
        }
        if (codes.length) await rpc("invitation_keep", { p_owner: user.id, p_codes: codes, p_whose: whose, p_tokens: tokens })
      })().catch(() => {})
      const sent: boolean[] = []
      let posted = 0
      for (const [i, one] of each.entries()) {
        if (one.to === undefined) {
          sent.push(true)
          continue
        }
        if (posted++) await pause(PAUSE)
        const went = await send("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: one.to, ...mails[i] }),
          signal: AbortSignal.timeout(10_000),
          redirect: "error",
        }).catch(() => null)
        await went?.body?.cancel().catch(() => {})
        sent.push(!!went?.ok)
        if (!went?.ok) await rpc("invitation_cancel", { p_owner: user.id, p_code: hashes[i] }).catch(() => {})
      }
      return reply(200, { sent })
    }

    if (action === "look") return reply(200, await rpc("invitation_look", { p_owner: user.id }))

    // Taken back, or done with. An older Mac calls this too, with a code of the kinds that are no more.
    if (action === "cancel") {
      if (said.code === undefined) {
        await rpc("invite_cancel", { p_owner: user.id, p_code: null }) // an older Mac's open second yes, which is no more
        return reply(200, {})
      }
      if (typeof said.code !== "string" || !TOKEN.test(said.code)) return reply(400)
      await rpc("invitation_cancel", { p_owner: user.id, p_code: await sha(said.code) })
      return reply(200, {})
    }

    if (action === "untie") {
      if (typeof said.them !== "string" || !HEX.test(said.them)) return reply(400)
      await rpc("tie_end", { p_owner: user.id, p_them: said.them })
      return reply(200, {})
    }

    if (action === "way") {
      const { key, way } = said
      if (typeof said.them !== "string" || !HEX.test(said.them) || typeof key !== "string" || !KEY.test(key) || (way !== null && (typeof way !== "string" || !SEALED.test(way)))) return reply(400)
      return await rpc("device_way", { p_owner: user.id, p_them: said.them, p_key: key, p_way: way }) ? reply(200, {}) : reply(404)
    }

    if (action === "adopt") {
      const lists = [said.friends, said.seconds].map((list) => Array.isArray(list) ? list : [])
      if (typeof said.seal !== "string" || !KEY.test(said.seal) || lists.flat().length > 100 || !lists.flat().every((one) => typeof one === "string" && HEX.test(one))) return reply(400)
      await rpc("adopt_put", { p_owner: user.id, p_friends: lists[0], p_seconds: lists[1], p_seal: said.seal })
      return reply(200, {})
    }

    if (action === "waiting") {
      const theirs = await keptFor(env("PACT_INVITE_SIGNING"), mine)
      if (!theirs) return reply(200, { waiting: [] })
      const rows = (await rpc("invitation_waiting", { p_whose: theirs.whose, p_caller: user.id }) as unknown[] ?? []).map((one) => Object(one) as { code: string; token: string; card: string; until: number })
      const waiting = []
      for (const { code, token: sealed, card, until } of rows) {
        const token = await theirs.open(sealed).catch(() => "")
        if (TOKEN.test(token) && await sha(token) === code) waiting.push({ token, card, until })
      }
      return reply(200, { waiting })
    }

    if (action === "see" || action === "confirm" || action === "decline") {
      if (typeof said.token !== "string" || !TOKEN.test(said.token)) return reply(400)
      const code = await sha(said.token), bound = await bind(said.token, mine)
      if (action === "decline") {
        const stood = await rpc("invitation_decline", { p_code: code, p_bound: bound })
        return stood === "ok" ? reply(200, {}) : stood === "other" ? reply(403, { why: "other" }) : reply(404)
      }
      const row = Object(await rpc("invitation_see", { p_code: code, p_bound: bound, p_them: them, p_caller: user.id }))
      if (typeof row.state !== "string" || row.state === "gone") return reply(404)
      if (action === "see") {
        const { state, card, circle, second, link, fits, self, tie } = row
        return reply(200, { state, card, circle, second, link, fits, self, ...typeof tie === "string" && { tie } })
      }
      if (row.self === true) return reply(400, { why: "self" })
      if (row.fits !== true) return reply(403, { why: "other" })
      const done = Object(await rpc("invitation_confirm", {
        p_code: code,
        p_bound: bound,
        p_them: them,
        p_caller: user.id,
        p_who: await who(row.owner, row.seal),
        p_sig: await sign("pact/1 confirm", row.owner, code, them),
      }))
      if (done.state === "ok") return reply(200, { tie: done.tie })
      return done.state === "other" ? reply(403, { why: "other" }) : done.state === "self" ? reply(400, { why: "self" }) : reply(404)
    }

    // What the caller's account is tied to. The owner's id stays here: a tie is named by its own id.
    const ties = async () =>
      (await rpc("tie_mine", { p_them: them }) as unknown[] ?? []).map((one) => Object(one) as { tie: string; owner: string; devices: unknown[] })

    if (action === "ties") {
      return reply(200, { ties: (await ties()).map(({ tie, devices }) => ({ tie, devices })) })
    }

    if (action === "register") {
      const devices = said.devices
      if (typeof said.tie !== "string" || !UUID.test(said.tie) || !Array.isArray(devices) || devices.length < 1 || devices.length > 3) return reply(400)
      const all = devices.map((one) => Object(one) as { use?: unknown; key?: unknown; print?: unknown; sign?: unknown })
      if (
        !all.every((one) =>
          USES.includes(one.use as string) && typeof one.key === "string" && KEY.test(one.key) &&
          (one.use === "circle" ? one.print === undefined && one.sign === undefined : typeof one.print === "string" && KEY.test(one.print) && typeof one.sign === "string" && HEX.test(one.sign))
        )
      ) return reply(400)
      const tie = (await ties()).find((one) => one.tie === said.tie)
      if (!tie) return reply(404)
      for (const one of all as { use: string; key: string; print?: string; sign?: string }[]) {
        const stood = await rpc("device_put", {
          p_them: them,
          p_tie: tie.tie,
          p_use: one.use,
          p_key: one.key,
          p_print: one.print ?? null,
          p_sign: one.sign ?? null,
          p_name: shown(said.name),
          p_sig: await sign("pact/1 device", tie.owner, them, one.use, one.key, one.print ?? "", one.sign ?? ""),
        })
        if (stood !== "ok") return reply(404)
      }
      return reply(200, {})
    }

    if (action === "forget") {
      const keys = said.keys
      if (!Array.isArray(keys) || keys.length > 64 || !keys.every((one) => typeof one === "string" && KEY.test(one))) return reply(400)
      await rpc("device_forget", { p_them: them, p_keys: keys })
      return reply(200, {})
    }

    if (action === "claim") {
      const { sign: theirs, proof, key, print } = said
      if (
        typeof theirs !== "string" || !HEX.test(theirs) || typeof proof !== "string" || !/^[\w-]{86}$/.test(proof) ||
        typeof key !== "string" || !KEY.test(key) || typeof print !== "string" || !KEY.test(print)
      ) return reply(400)
      const verify = await crypto.subtle.importKey("raw", unhex(theirs), { name: "Ed25519" }, false, ["verify"])
      if (!await crypto.subtle.verify("Ed25519", verify, unb64(proof), text.encode(`pact/1 claim\n${user.id}\n${key}\n${print}`))) return reply(403)
      const waiting = (await rpc("adopt_see", { p_sign: theirs }) as unknown[] ?? []).map((one) => Object(one) as { owner: string; use: string; seal: string })
      const made: string[] = []
      for (const one of waiting) {
        if (one.owner === user.id) continue
        const done = Object(await rpc("adopt_claim", {
          p_sign: theirs,
          p_owner: one.owner,
          p_them: them,
          p_who: await who(one.owner, one.seal),
          p_key: key,
          p_print: print,
          p_name: shown(said.name),
          p_sig: await sign("pact/1 device", one.owner, them, one.use, key, print, theirs),
        }))
        if (done.state === "ok" && typeof done.tie === "string") made.push(done.tie)
      }
      return reply(200, { ties: made })
    }

    // What a Mac that hasn't been updated still asks. Its invitations are no more: it is told that none went, in the
    // way it understands, and nothing of the old kinds is accepted any longer.
    if (action === "waiting") return reply(200, { waiting: [] })
    if (action === "send") return reply(410, { why: "old" })
    if (action === "state" || action === "offer" || action === "take" || action === "accept") return reply(404)
    return reply(400)
  } catch {
    return reply(503)
  }
}
