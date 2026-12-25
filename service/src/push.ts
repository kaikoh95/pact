// A push carries no contents, and a chat notice's few words are sealed to the browser's own keys (RFC 8291).
// The push service still sees this Mac's address, which phone is meant, and when.
import { createCipheriv, createECDH, createHmac, createPrivateKey, generateKeyPairSync, randomBytes, sign } from "node:crypto"

// One pair for each browser, so that two of them can't be linked.
export type PushKeys = { private: JsonWebKey; public: string }
export type SealTo = { p256dh: string; auth: string }
export type Subscriber = { id: string; endpoint: string; keys: PushKeys; to?: SealTo }
export type Said = "sent" | "gone" | "later"

const AGAIN = 60_000
const LEFT_OPEN = 2 * 60_000

// Apple's, Google's, Mozilla's and Microsoft's. The Mac calls no other address, whatever a browser says is its own.
const SERVICES = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/]

// pretend: for tests. Only code can give it: no setting or variable does.
export function pushAllowed(endpoint: string, pretend?: string): boolean {
  if (endpoint.length > 1000 || !URL.canParse(endpoint)) return false
  const url = new URL(endpoint)
  if (pretend && url.origin === pretend) return true
  return url.protocol === "https:" && !url.port && !url.username && !url.password && SERVICES.some(one => one.test(url.hostname))
}

export function newPushKeys(): PushKeys {
  const pair = generateKeyPairSync("ec", { namedCurve: "P-256" }), jwk = pair.privateKey.export({ format: "jwk" })
  return { private: jwk, public: Buffer.concat([Buffer.of(4), Buffer.from(jwk.x!, "base64url"), Buffer.from(jwk.y!, "base64url")]).toString("base64url") }
}

const MOST = 3000 // bytes of a sealed notice: push services take about 4000

export const sealable = (to: unknown): to is SealTo => {
  const given = Object(to) as Record<string, unknown>, bytes = (value: unknown, length: number) => typeof value === "string" && /^[\w-]+$/.test(value) && Buffer.from(value, "base64url").length === length
  return bytes(given.p256dh, 65) && bytes(given.auth, 16)
}

// One record of aes128gcm, as RFC 8291 has it.
export function sealFor(to: SealTo, words: string): Buffer {
  const theirs = Buffer.from(to.p256dh, "base64url"), text = Buffer.from(words)
  if (text.length > MOST) throw new Error("too long")
  const mine = createECDH("prime256v1"), ours = mine.generateKeys(), salt = randomBytes(16)
  const hmac = (key: Buffer, ...parts: (Buffer | string)[]) => { const made = createHmac("sha256", key); for (const part of parts) made.update(part); return made.digest() }
  const first = hmac(Buffer.from(to.auth, "base64url"), mine.computeSecret(theirs))
  const second = hmac(salt, hmac(first, "WebPush: info\0", theirs, ours, "\x01"))
  const key = hmac(second, "Content-Encoding: aes128gcm\0\x01").subarray(0, 16), nonce = hmac(second, "Content-Encoding: nonce\0\x01").subarray(0, 12)
  const cipher = createCipheriv("aes-128-gcm", key, nonce), sealed = Buffer.concat([cipher.update(Buffer.concat([text, Buffer.of(2)])), cipher.final(), cipher.getAuthTag()])
  const size = Buffer.alloc(4)
  size.writeUInt32BE(4096)
  return Buffer.concat([salt, size, Buffer.of(ours.length), ours, sealed])
}

// contact: where the push service may complain. It is the portal's address, never the person's.
export async function wake(endpoint: string, keys: PushKeys, o: { contact: string; now: number; sealed?: { to: SealTo; words: string; topic: string } }): Promise<Said> {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")
  const said = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(o.now / 1000) + 3600, sub: o.contact })}`
  const signature = sign("sha256", Buffer.from(said), { key: createPrivateKey({ key: keys.private, format: "jwk" }), dsaEncoding: "ieee-p1363" })
  const answer = await fetch(endpoint, {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(10_000),
    headers: {
      authorization: `vapid t=${said}.${signature.toString("base64url")}, k=${keys.public}`, ttl: "600", urgency: "high", topic: o.sealed?.topic ?? "pact",
      ...o.sealed && { "content-encoding": "aes128gcm", "content-type": "application/octet-stream" },
    },
    ...o.sealed && { body: new Uint8Array(sealFor(o.sealed.to, o.sealed.words)) },
  }).catch(() => undefined)
  if (answer?.ok) return "sent"
  return answer && (answer.status === 404 || answer.status === 410) ? "gone" : "later"
}

export function openNotices(o: {
  subscribers(): Subscriber[]
  forget(id: string): void
  contact: string
  now(): number
  later(ms: number, done: () => void): () => void
  send?(endpoint: string, keys: PushKeys): Promise<Said>
}) {
  const send = o.send ?? ((endpoint: string, keys: PushKeys) => wake(endpoint, keys, { contact: o.contact, now: o.now() }))
  const showing = new Map<object, boolean>()
  const told = new Map<string, { off?: () => void }>()
  const unknown = new Set<string>()
  let waiting = new Set<string>()
  let soon: (() => void) | undefined

  function stop() {
    soon?.()
    soon = undefined
  }

  function come() {
    stop()
    unknown.clear()
    for (const one of told.values()) one.off?.()
    told.clear()
  }

  async function tell({ id, endpoint, keys }: Subscriber, again: boolean) {
    const mine: { off?: () => void } = {}
    told.set(id, mine)
    const said = await send(endpoint, keys)
    if (said === "gone") o.forget(id)
    if (told.get(id) !== mine) return
    if (said === "gone") told.delete(id)
    else if (said === "later" && again) {
      mine.off = o.later(AGAIN, () => {
        const one = o.subscribers().find(one => one.id === id)
        if (one) void tell(one, false)
      })
    }
  }

  function tellAll() {
    stop()
    if (!unknown.size) return
    unknown.clear()
    for (const one of o.subscribers()) if (!told.has(one.id)) void tell(one, true)
  }

  function look() {
    if (!unknown.size) return stop()
    if (!showing.size) return tellAll()
    soon ??= o.later(LEFT_OPEN, tellAll)
  }

  const phone = () => [...showing.values()].includes(false)

  return {
    asks(ids: string[]) {
      for (const id of ids) if (!waiting.has(id) && !phone()) unknown.add(id)
      waiting = new Set(ids)
      for (const id of unknown) if (!waiting.has(id)) unknown.delete(id)
      if (!ids.length) return come()
      look()
    },
    showing(window: object, yes: boolean, mac = false) {
      if (yes) showing.set(window, mac)
      else showing.delete(window)
      if (yes && !mac) return come()
      look()
    },
    came: come,
    close: come,
  }
}

export type ChatPush = { chat: { circle: string; room: string; by: string[]; job: boolean } }
const short = (name: string) => [...name.replace(/\s+/g, " ").trim()].slice(0, 60).join("")
export const chatPush = (o: { circle: string; room: string; by: string[]; job: boolean }): ChatPush =>
  ({ chat: { circle: o.circle.slice(0, 64), room: short(o.room), by: o.by.slice(0, 3).map(short), job: o.job } })

export type PromisePush = { promise: { title: string } }
export const promisePush = (o: { title: string }): PromisePush => ({ promise: { title: short(o.title) } })

// A push service's topic is 32 signs at most.
export const topicOf = (circle: string) => `pact-${Buffer.from(circle).toString("base64url").replace(/[^\w-]/g, "").slice(0, 27)}`
