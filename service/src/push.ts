// "Pact needs you" on a locked phone. The Mac asks the phone's own push service to wake the page, and sends no contents
// at all: what the phone then shows is written in the page's worker. The push service still sees this Mac's address,
// which phone is meant, and when.
import { createPrivateKey, generateKeyPairSync, sign } from "node:crypto"

/** One pair for each browser, so that two of them can't be linked. */
export type PushKeys = { private: JsonWebKey; public: string }
export type Subscriber = { id: string; endpoint: string; keys: PushKeys }
export type Said = "sent" | "gone" | "later"

const AGAIN = 60_000

// Apple's, Google's, Mozilla's and Microsoft's. The Mac calls no other address, whatever a browser says is its own.
const SERVICES = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/]

/** pretend: the origin of a push service on this Mac, for tests. Only code can give it: no setting or variable does. */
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

/** contact: where the push service may complain. It is the portal's address, never the person's. */
export async function wake(endpoint: string, keys: PushKeys, o: { contact: string; now: number }): Promise<Said> {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")
  const said = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(o.now / 1000) + 3600, sub: o.contact })}`
  const signature = sign("sha256", Buffer.from(said), { key: createPrivateKey({ key: keys.private, format: "jwk" }), dsaEncoding: "ieee-p1363" })
  const answer = await fetch(endpoint, {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(10_000),
    headers: { authorization: `vapid t=${said}.${signature.toString("base64url")}, k=${keys.public}`, ttl: "600", urgency: "high", topic: "pact" },
  }).catch(() => undefined)
  if (answer?.ok) return "sent"
  return answer && (answer.status === 404 || answer.status === 410) ? "gone" : "later"
}

/** Says when a browser is told: a question waits, no page of theirs is showing, and it wasn't told since they last came. */
export function openNotices(o: {
  subscribers(): Subscriber[]
  forget(id: string): void
  contact: string
  now(): number
  later(ms: number, done: () => void): () => void
  send?(endpoint: string, keys: PushKeys): Promise<Said>
}) {
  const send = o.send ?? ((endpoint: string, keys: PushKeys) => wake(endpoint, keys, { contact: o.contact, now: o.now() }))
  const showing = new Set<object>()
  const told = new Map<string, { off?: () => void }>() // by browser
  let waiting = new Set<string>()

  function come() {
    for (const one of told.values()) one.off?.()
    told.clear()
  }

  async function tell({ id, endpoint, keys }: Subscriber, again: boolean) {
    const mine: { off?: () => void } = {}
    told.set(id, mine)
    const said = await send(endpoint, keys)
    if (said === "gone") o.forget(id)
    if (told.get(id) !== mine) return // they came while it was on its way
    if (said === "gone") told.delete(id)
    else if (said === "later" && again) {
      mine.off = o.later(AGAIN, () => {
        const one = o.subscribers().find(one => one.id === id)
        if (one) void tell(one, false)
      })
    }
  }

  return {
    /** The questions that wait now. */
    asks(ids: string[]) {
      const fresh = ids.some(id => !waiting.has(id))
      waiting = new Set(ids)
      if (!ids.length) return come() // answered elsewhere
      if (!fresh || showing.size) return
      for (const one of o.subscribers()) if (!told.has(one.id)) void tell(one, true)
    },
    /** Whether a window of theirs shows Pact now. */
    showing(window: object, yes: boolean) {
      if (!yes) return void showing.delete(window)
      showing.add(window)
      come()
    },
    close: come,
  }
}
