// The site is plain files, and Cloudflare sends those without running this.
// All this does is take an email from the form and add it to the list. It keeps nothing itself.
const WHOLE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** What Cloudflare hands the Worker: where the list is, the limit on how often one address may ask, and the static files. */
export type Env = {
  SUPABASE_URL: string
  SUPABASE_KEY: string
  LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> }
  ASSETS: { fetch(request: Request): Promise<Response> }
}

async function add(email: string, env: Env): Promise<boolean> {
  try {
    const answer = await fetch(new URL("/rest/v1/rpc/pact_interest", env.SUPABASE_URL), {
      method: "POST",
      headers: { apikey: env.SUPABASE_KEY, "content-type": "application/json" },
      body: JSON.stringify({ p_email: email }),
      signal: AbortSignal.timeout(8000),
    })
    return answer.ok
  } catch {
    return false
  }
}

// The status that says how it went.
async function interest(request: Request, env: Env): Promise<number> {
  if (request.method !== "POST") return 405
  if ((request.headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin") return 403
  const text = await request.text()
  if (text.length > 4096) return 413

  const form = new URLSearchParams(text)
  const email = (form.get("email") ?? "").trim()
  // Nobody can see this box, so only a robot fills it in.
  if (form.get("website")) return 204
  if (email.length > 254 || !WHOLE.test(email)) return 400

  // With no answer from the limit nothing goes on the list, and as everywhere here nothing is logged.
  const key = request.headers.get("cf-connecting-ip") ?? ""
  const limit = await env.LIMIT.limit({ key }).catch(() => null)
  if (!limit) return 503
  if (!limit.success) return 429
  return (await add(email, env)) ? 204 : 503
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname !== "/interest") return env.ASSETS.fetch(request) // the 404 page
    const status = await interest(request, env)
    const headers = { "cache-control": "no-store", ...(status === 405 && { allow: "POST" }) }
    // Without scripts the browser shows whatever comes back, so it goes to the page's own thank you.
    if (request.headers.get("sec-fetch-mode") !== "navigate")
      return new Response(null, { status, headers })
    if (status === 204)
      return new Response(null, { status: 303, headers: { ...headers, location: "/#thanks" } })
    return new Response("That didn’t go through. Please go back and try again.", {
      status,
      headers: { ...headers, "content-type": "text/plain; charset=utf-8" },
    })
  },
}
