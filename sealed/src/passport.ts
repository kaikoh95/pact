// Signing in with the shared kaikoh.io account ("Passport"): the same sign-in that kaikoh.io and Luma use. A browser, the
// Mac and the meeting point each use this file, and none of them keeps a list of accounts: the account is whoever the
// sign-in server says a token belongs to. Nothing here logs, and no email address is read or kept.

/** The sign-in server, by its public values. client: this app's own registration there. */
export type Project = { url: string; key: string; client: string; name?: string; invite?: string; inviteKey?: string } // name: what the pages call it, if anything. invite: see mailsAt. inviteKey: see signsAs
/** What one signed-in place holds. until: when the short one ends. The long one gets a new pair, and is then used up. */
export type Tokens = { access: string; refresh: string; until: number }
export type Account = { id: string; name: string } // name: as the person wrote it at kaikoh.io, or empty

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const WAIT = 12_000
const b64 = (bytes: Uint8Array) => btoa(Array.from(bytes, n => String.fromCharCode(n)).join("")).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
export const random = () => b64(crypto.getRandomValues(new Uint8Array(32)))

/** Whether these are a sign-in server's values at all. Without a registration there is no signing in. */
export const usable = (p: Partial<Project> | undefined): p is Project =>
  !!p && /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(p.url ?? "") && /^sb_publishable_[\w-]{8,128}$/.test(p.key ?? "") && UUID.test(p.client ?? "")

/** Where invitations are made and mailed, if this portal has such a place: an address that takes a signed-in
 *  person's token. Without one nobody is invited by account: a second yes and a circle are a code the person shows. */
export const mailsAt = (p: Partial<Project> | null | undefined): string | undefined =>
  typeof p?.invite === "string" && p.invite.length <= 300 && /^https:\/\/[\w.-]+\/[\w./-]*$/.test(p.invite) ? p.invite : undefined

/** The public key that place signs what it says with, if the portal names one. A Mac that knows it takes nothing
 *  unsigned from there. */
export const signsAs = (p: { inviteKey?: unknown } | null | undefined): string | undefined =>
  typeof p?.inviteKey === "string" && /^[\w-]{43}$/.test(p.inviteKey) ? p.inviteKey : undefined

/** The address to sign in at, and the secret that only whoever asked can finish with. back: where the answer comes to. */
export async function begin(project: Project, back: string, state: string): Promise<{ url: string; verifier: string }> {
  const verifier = random()
  const challenge = b64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))))
  const url = new URL("/auth/v1/oauth/authorize", project.url)
  url.search = String(new URLSearchParams({
    client_id: project.client, redirect_uri: back, response_type: "code", scope: "openid email profile", state,
    code_challenge: challenge, code_challenge_method: "S256",
  }))
  return { url: url.href, verifier }
}

async function tokens(project: Project, body: Record<string, string>): Promise<Tokens | null> {
  const response = await fetch(`${project.url}/auth/v1/oauth/token`, {
    method: "POST", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(WAIT),
    body: new URLSearchParams({ client_id: project.client, ...body }),
  })
  if ([400, 401, 403].includes(response.status)) return null
  if (!response.ok) throw new Error("The sign-in server didn't answer.")
  const got = Object(await response.json()) as { access_token?: unknown; refresh_token?: unknown }
  const read = typeof got.access_token === "string" ? claims(got.access_token, project, Date.now()) : null
  if (!read || typeof got.refresh_token !== "string" || !got.refresh_token) throw new Error("The sign-in server's answer wasn't understood.")
  return { access: got.access_token as string, refresh: got.refresh_token, until: read.until }
}

/** The answer that came back, for the pair of tokens. Only whoever holds the verifier can do this. */
export const exchange = (project: Project, back: string, code: string, verifier: string): Promise<Tokens | null> =>
  tokens(project, { grant_type: "authorization_code", redirect_uri: back, code, code_verifier: verifier })

/** A new pair for the old long one. Nothing: it is signed out, there or everywhere. */
export const renew = (project: Project, refresh: string): Promise<Tokens | null> => tokens(project, { grant_type: "refresh_token", refresh_token: refresh })

/** What a token says about itself, if it is one of this app's for a signed-in person and its time isn't over. Not yet checked with the server. */
export function claims(token: string, project: Project, now: number): { id: string; until: number } | null {
  try {
    const [, body, , ...more] = token.split(".")
    if (!body || more.length || token.length > 10_000) return null
    const p = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(body.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0)))) as Record<string, unknown>
    const audience = Array.isArray(p.aud) && p.aud.length === 1 ? p.aud[0] : p.aud
    if (p.iss !== `${project.url}/auth/v1` || p.client_id !== project.client || audience !== "authenticated" || p.role !== "authenticated" || p.is_anonymous !== false) return null
    if (typeof p.sub !== "string" || !UUID.test(p.sub) || typeof p.exp !== "number" || p.exp * 1000 <= now) return null
    return { id: p.sub, until: p.exp * 1000 }
  } catch {
    return null
  }
}

const shown = (value: unknown, most: number) => (typeof value === "string" ? [...value.replace(/\p{Cc}/gu, "")].slice(0, most).join("").trim() : "")

/** Whose token this is: the sign-in server itself is asked, so one that was taken back counts for nothing. */
export async function accountOf(token: string, project: Project): Promise<Account | null> {
  const said = claims(token, project, Date.now())
  if (!said) return null
  const response = await fetch(`${project.url}/auth/v1/user`, {
    redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(WAIT),
    headers: { apikey: project.key, authorization: `Bearer ${token}`, accept: "application/json" },
  })
  if (response.status === 401 || response.status === 403) return null
  if (!response.ok) throw new Error("The sign-in server didn't answer.")
  const user = Object(await response.json()) as { id?: unknown; role?: unknown; is_anonymous?: unknown; email_confirmed_at?: unknown; user_metadata?: Record<string, unknown> }
  if (user.id !== said.id || user.role !== "authenticated" || user.is_anonymous !== false || typeof user.email_confirmed_at !== "string") return null
  const about = Object(user.user_metadata) as Record<string, unknown>
  return { id: said.id, name: shown(about.full_name ?? about.name, 60) }
}

/** Signed out at the sign-in server too, for this one place. It is tried once, and what stays here is deleted anyway. */
export async function end(project: Project, access: string): Promise<void> {
  await fetch(`${project.url}/auth/v1/logout?scope=local`, {
    method: "POST", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(WAIT), headers: { apikey: project.key, authorization: `Bearer ${access}` },
  }).catch(() => {})
}
