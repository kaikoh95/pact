// Pact's invitations by email: "A second yes", a circle's, and the plain one that makes someone a friend. The owner's Mac asks for one to be mailed (send), the
// invited person accepts it signed in with that very address (accept), and the Mac then sees which browser accepted
// (state, or waiting for a circle's) and clears up (cancel). It sends for nobody but a signed-in caller, only its own
// words with a link to the portal named in its own settings, within the limits. An address is used once, to send the
// mail, and is neither stored nor logged: what is kept is a hash of the code, and one of the code with the address.
// Nothing a caller sends is trusted for the link or the words of the mail. No provider message is returned or logged.
//
// A circle's mail carries a token that opens nothing. The accepting browser gives a public key, the inviting Mac seals
// the circle's real invitation to that key (offer), and the browser fetches the sealed words (take). They pass through
// here and can't be opened here: no secret of a circle is ever sent to this function.
import { invitation, isAvatar, shown } from "./mail.ts"

type Environment = (name: string) => string | undefined
type Fetch = typeof fetch

const MAX_BODY = 8192 // ten addresses, each with its token
const CODE = /^[\w-]{86}$/ // a Pact code: meeting point, the Mac's key and a secret
const KEY = /^[\w-]{43}$/
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const ORIGIN = /^https:\/\/[a-z0-9.-]+(?::\d+)?$/
const SEALED = /^[\w-]{48,1024}$/
const MOST = 10 // mails in one call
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

async function sha(text: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  )
  return Array.from(
    new Uint8Array(digest),
    (n) => n.toString(16).padStart(2, "0"),
  )
    .join("")
}
/** The code with the one address that may accept it. Neither can be read back. */
const bind = (code: string, address: string) => sha(code + "\n" + address.trim().toLowerCase())

export async function handleSecond(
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
    // Whose token this is: the sign-in server is asked, so one taken back counts for nothing.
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

    const { action, code } = said
    if (action === "cancel" && code === undefined) {
      await rpc("invite_cancel", { p_owner: user.id, p_code: null })
      return reply(200, {})
    }
    // The inviting Mac: which of its circle invitations were accepted, and with which key.
    if (action === "waiting") {
      return reply(200, { waiting: await rpc("invite_waiting", { p_owner: user.id }) })
    }

    /** One mail. Whether the provider took it. */
    const post = async (to: string, mail: { subject: string; html: string; text: string }, key: string, from: string) => {
      const sent = await send("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from, to, ...mail }),
        signal: AbortSignal.timeout(10_000),
        redirect: "error",
      }).catch(() => null)
      await sent?.body?.cancel().catch(() => {})
      return !!sent?.ok
    }
    const mine = user.email.toLowerCase()
    const name = shown(about.display_name ?? about.full_name ?? about.name) ||
      shown(user.email.split("@")[0])
    const good = (to: unknown): to is string =>
      typeof to === "string" && to.length <= 254 && ADDRESS.test(to) && to === to.trim().toLowerCase()

    // A circle's, or a plain one: one mail to each address, each with a code of its own. A circle's name is the only
    // word of the caller's in it, cut and escaped as their own name is. A plain one has no word of theirs at all.
    if (action === "send" && (said.kind === "circle" || said.kind === "friend")) {
      const kind = said.kind
      const key = env("RESEND_API_KEY"), from = env("PACT_INVITE_FROM")
      const portal = env("PACT_PORTAL")?.replace(/\/$/, "")
      if (!key || !from || !portal || !ORIGIN.test(portal)) return reply(503)
      const circle = kind === "circle" ? shown(said.circle) : "", invites = said.invites
      if ((kind === "circle" && !circle) || !Array.isArray(invites) || invites.length < 1 || invites.length > MOST) return reply(400)
      const all = invites.map((one) => Object(one) as { to?: unknown; code?: unknown })
      if (
        !all.every((one) => good(one.to) && typeof one.code === "string" && CODE.test(one.code)) ||
        new Set(all.map((one) => one.to)).size !== all.length || new Set(all.map((one) => one.code)).size !== all.length
      ) return reply(400)
      const each = all as { to: string; code: string }[]
      // Both are for other people.
      if (each.some((one) => one.to === mine)) return reply(400, { why: "self" })
      const avatar = isAvatar(said.avatar) ? said.avatar : undefined
      const hashes = await Promise.all(each.map((one) => sha(one.code)))
      const stood = await rpc("invite_send_many", {
        p_owner: user.id,
        p_kind: kind,
        p_codes: hashes,
        p_bounds: await Promise.all(each.map((one) => bind(one.code, one.to))),
      })
      if (stood !== "ok") return reply(429, { why: stood })
      const sent: boolean[] = []
      for (const [i, one] of each.entries()) {
        if (i) await pause(PAUSE)
        const went = await post(one.to, invitation(kind === "circle" ? { kind, name, circle, portal, code: one.code, avatar } : { kind, name, portal, code: one.code, avatar }), key, from)
        sent.push(went)
        // Nothing went out, so nothing waits to be accepted.
        if (!went) await rpc("invite_cancel", { p_owner: user.id, p_code: hashes[i] }).catch(() => {})
      }
      return reply(200, { sent })
    }

    if (typeof code !== "string" || !CODE.test(code)) return reply(400)
    const hashed = await sha(code)

    if (action === "send") {
      const { to, cents, currency, kind } = said
      if (kind !== "second") return reply(400)
      const key = env("RESEND_API_KEY"), from = env("PACT_INVITE_FROM")
      const portal = env("PACT_PORTAL")?.replace(/\/$/, "")
      if (!key || !from || !portal || !ORIGIN.test(portal)) return reply(503)
      if (
        !good(to) ||
        !Number.isSafeInteger(cents) || (cents as number) < 0 ||
        typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)
      ) return reply(400)
      // A second yes is someone else's.
      if (to === mine) return reply(400, { why: "self" })
      let mail
      try {
        mail = invitation({
          kind,
          name,
          cents: cents as number,
          currency,
          portal,
          code,
          // The sender's avatar only picks among the mail's own colours. An older Mac names none.
          avatar: isAvatar(said.avatar) ? said.avatar : undefined,
        })
      } catch {
        return reply(400) // no such currency
      }
      const stood = await rpc("invite_send", {
        p_owner: user.id,
        p_kind: kind,
        p_code: hashed,
        p_bound: await bind(code, to),
      })
      if (stood !== "ok") return reply(429, { why: stood })
      if (!await post(to, mail, key, from)) {
        // Nothing went out, so nothing waits to be accepted.
        await rpc("invite_cancel", { p_owner: user.id, p_code: hashed })
          .catch(() => {})
        return reply(502)
      }
      return reply(200, {})
    }

    // The inviting Mac leaves what it sealed to the key that accepted, or says that what it left is over.
    if (action === "offer") {
      const { key, offer } = said
      if (typeof key !== "string" || !KEY.test(key) || (offer !== null && (typeof offer !== "string" || !SEALED.test(offer)))) {
        return reply(400)
      }
      const left = await rpc("invite_offer", { p_owner: user.id, p_code: hashed, p_key: key, p_offer: offer })
      return left ? reply(200, {}) : reply(404)
    }

    // The invited person, signed in with the invited address, asks for what was sealed to their browser's key.
    if (action === "take") {
      const row = Object(await rpc("invite_take", { p_code: hashed, p_bound: await bind(code, user.email) }))
      if (row.state === "ok") {
        return reply(200, { ...typeof row.offer === "string" && typeof row.key === "string" && { key: row.key, offer: row.offer } })
      }
      return row.state === "other" ? reply(403, { why: "other" }) : reply(404)
    }

    if (action === "accept") {
      if (typeof said.key !== "string" || !KEY.test(said.key)) {
        return reply(400)
      }
      const stood = await rpc("invite_accept", {
        p_code: hashed,
        p_bound: await bind(code, user.email),
        p_key: said.key,
        p_name: shown(about.full_name ?? about.name),
      })
      if (stood === "ok") return reply(200, {})
      return stood === "other" ? reply(403, { why: "other" }) : reply(404)
    }

    if (action === "state") {
      const row = await rpc("invite_state", {
        p_owner: user.id,
        p_code: hashed,
      })
      return row ? reply(200, row) : reply(404)
    }

    if (action === "cancel") {
      await rpc("invite_cancel", { p_owner: user.id, p_code: hashed })
      return reply(200, {})
    }
    return reply(400)
  } catch {
    return reply(503)
  }
}
