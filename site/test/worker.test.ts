import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import worker, { type Env } from "../worker.ts"

const HOME = "https://pact.example"
const IP = "192.0.2.7"

type Kept = { to: string; init: RequestInit }

/** Stands in for the list, so nothing is sent. kept is what reached it. */
function list(t: TestContext) {
  const made = { kept: [] as Kept[], status: 204, unreachable: null as Error | null }
  t.mock.method(globalThis, "fetch", async (to: string | URL | Request, init: RequestInit = {}) => {
    made.kept.push({ to: to instanceof Request ? to.url : String(to), init })
    if (made.unreachable) throw made.unreachable
    return new Response(null, { status: made.status })
  })
  return made
}

/** What Cloudflare hands the Worker. tries is what the limiter was asked about. */
function env({ room = true, broken = false } = {}) {
  const tries: string[] = []
  const given: Env = {
    SUPABASE_URL: "https://list.example",
    SUPABASE_KEY: "public",
    LIMIT: {
      limit: async ({ key }) => {
        tries.push(key)
        if (broken) throw new Error("the limiter is down")
        return { success: room }
      },
    },
    ASSETS: { fetch: async () => new Response("the 404 page", { status: 404 }) },
  }
  return { tries, given }
}

type Sent = Record<string, string> | string
/** Posts the form. A header given as undefined is left out. */
function send(
  fields: Sent,
  headers: Record<string, string | undefined> = {},
  given: Env = env().given,
  method = "POST",
) {
  const all = {
    "content-type": "application/x-www-form-urlencoded",
    "sec-fetch-site": "same-origin",
    "cf-connecting-ip": IP,
    ...headers,
  }
  const body = typeof fields === "string" ? fields : new URLSearchParams(fields).toString()
  const request = new Request(`${HOME}/interest`, {
    method,
    headers: Object.entries(all).filter((one): one is [string, string] => one[1] !== undefined),
    ...(method === "POST" && { body }),
  })
  return worker.fetch(request, given)
}

const good = { email: "mum@example.com" }
/** A form that is exactly this many characters long, with a good address in it. */
const long = (length: number) => "email=a%40b.co&x=".padEnd(length, "y")

test("an email goes on the list, and nothing else does", async t => {
  const made = list(t)
  const { tries, given } = env()
  const answer = await send(
    { email: " mum@example.com ", website: "", name: "Mum" },
    undefined,
    given,
  )
  assert.equal(answer.status, 204)
  assert.equal(answer.headers.get("cache-control"), "no-store")
  assert.equal(made.kept.length, 1)
  const [{ to, init }] = made.kept as [Kept]
  assert.equal(new URL(to).pathname, "/rest/v1/rpc/pact_interest")
  assert.equal(init.method, "POST")
  assert.equal(new Headers(init.headers).get("apikey"), "public")
  assert.deepEqual(JSON.parse(init.body as string), { p_email: "mum@example.com" })
  assert.ok(init.signal instanceof AbortSignal)
  assert.deepEqual(tries, [IP])
})

type Row = {
  name: string
  method?: string
  fields?: Sent
  headers?: Record<string, string | undefined>
  room?: boolean
  broken?: boolean
  listStatus?: number
  unreachable?: boolean
  unset?: boolean
  unbound?: boolean
  atOnce?: boolean
  status: number
  allow?: string
  kept: number
  asked: boolean
}

const answers: Row[] = [
  { name: "a GET", method: "GET", status: 405, allow: "POST", kept: 0, asked: false },
  {
    name: "another site",
    headers: { "sec-fetch-site": "cross-site" },
    status: 403,
    kept: 0,
    asked: false,
  },
  {
    name: "an older browser, with no sec-fetch-site",
    headers: { "sec-fetch-site": undefined },
    status: 204,
    kept: 1,
    asked: true,
  },
  { name: "4096 characters", fields: long(4096), status: 204, kept: 1, asked: true },
  { name: "4097 characters", fields: long(4097), status: 413, kept: 0, asked: false },
  {
    name: "the hidden box filled in",
    fields: { ...good, website: "https://robot.example" },
    status: 204,
    kept: 0,
    asked: false,
  },
  { name: "the limiter says no", room: false, status: 429, kept: 0, asked: true },
  { name: "the list answers 500", listStatus: 500, status: 503, kept: 1, asked: true },
  { name: "the list answers 429", listStatus: 429, status: 503, kept: 1, asked: true },
  { name: "the list can't be reached", unreachable: true, status: 503, kept: 1, asked: true },
  { name: "no SUPABASE_URL", unset: true, status: 503, kept: 0, asked: true },
  { name: "the limiter itself fails", broken: true, status: 503, kept: 0, asked: true },
  { name: "the limiter throws at once", atOnce: true, status: 503, kept: 0, asked: false },
  { name: "no LIMIT", unbound: true, status: 503, kept: 0, asked: false },
]

test("every answer it can give", async t => {
  const made = list(t)
  for (const row of answers) {
    made.kept = []
    made.status = row.listStatus ?? 204
    made.unreachable = row.unreachable ? new TypeError("fetch failed") : null
    const { tries, given } = env({ room: row.room, broken: row.broken })
    if (row.unset) delete (given as Partial<Env>).SUPABASE_URL
    if (row.unbound) delete (given as Partial<Env>).LIMIT
    if (row.atOnce)
      given.LIMIT.limit = () => {
        throw new Error("the limiter is down")
      }
    const answer = await send(row.fields ?? good, row.headers, given, row.method)
    assert.equal(answer.status, row.status, row.name)
    assert.equal(answer.headers.get("allow"), row.allow ?? null, row.name)
    assert.equal(made.kept.length, row.kept, row.name)
    assert.deepEqual(tries, row.asked ? [IP] : [], row.name)
  }
})

test("what isn't an email is turned away", async t => {
  const made = list(t)
  const rows: { name: string; fields: Sent }[] = [
    { name: "empty", fields: { email: "" } },
    { name: "no field", fields: {} },
    { name: "no @", fields: { email: "mum" } },
    { name: "no dot", fields: { email: "mum@example" } },
    { name: "a one-letter ending", fields: { email: "mum@example.c" } },
    { name: "a space", fields: { email: "a b@example.com" } },
    { name: "a second line", fields: { email: "mum@example.com\nbcc@example.com" } },
    { name: "255 long", fields: { email: `${"m".repeat(243)}@example.com` } },
  ]
  for (const row of rows) {
    const { tries, given } = env()
    const answer = await send(row.fields, undefined, given)
    assert.equal(answer.status, 400, row.name)
    assert.deepEqual(tries, [], row.name)
  }
  assert.equal(made.kept.length, 0)
  assert.equal((await send({ email: `${"m".repeat(242)}@example.com` })).status, 204, "254 long")
})

const navigate = { "sec-fetch-mode": "navigate" }

test("without scripts, a yes goes to the page's own thank you", async t => {
  list(t)
  const answer = await send(good, navigate)
  assert.equal(answer.status, 303)
  assert.equal(answer.headers.get("location"), "/#thanks")
  assert.equal(answer.headers.get("cache-control"), "no-store")
})

test("without scripts, a no says to go back", async t => {
  const made = list(t)
  const rows: Omit<Row, "kept" | "asked">[] = [
    { name: "not an email", fields: { email: "mum" }, status: 400 },
    { name: "another site", headers: { "sec-fetch-site": "cross-site" }, status: 403 },
    { name: "a GET", method: "GET", status: 405 },
    { name: "too long", fields: long(4097), status: 413 },
    { name: "too many tries", room: false, status: 429 },
    { name: "the list is down", listStatus: 500, status: 503 },
  ]
  for (const row of rows) {
    made.status = row.listStatus ?? 204
    const { given } = env({ room: row.room })
    const headers = { ...navigate, ...row.headers }
    const answer = await send(row.fields ?? good, headers, given, row.method)
    assert.equal(answer.status, row.status, row.name)
    assert.match(answer.headers.get("content-type") ?? "", /^text\/plain/, row.name)
    assert.match(await answer.text(), /Please go back and try again/, row.name)
    assert.equal(answer.headers.get("location"), null, row.name)
  }
})

test("with scripts, the answer has no body", async t => {
  list(t)
  const rows = [
    { name: "a yes", fields: good, status: 204 },
    { name: "a no", fields: { email: "mum" }, status: 400 },
  ]
  for (const row of rows) {
    const answer = await send(row.fields)
    assert.equal(answer.status, row.status, row.name)
    assert.equal(await answer.text(), "", row.name)
  }
})

test("no email is ever logged", async t => {
  const made = list(t)
  const said: unknown[][] = []
  for (const name of Object.keys(console) as "log"[])
    if (typeof console[name] === "function")
      t.mock.method(console, name, (...words: unknown[]) => void said.push(words))
  const answered: Response[] = []

  answered.push(await send(good))
  answered.push(await send({ email: "mum@example" }))
  answered.push(await send({ ...good, website: "https://robot.example" }))
  answered.push(await send(good, undefined, env({ room: false }).given))
  made.status = 500
  answered.push(await send(good))
  made.unreachable = new Error("couldn't keep mum@example.com")
  answered.push(await send(good))
  answered.push(await send(good, navigate))
  answered.push(await send(good, undefined, env({ broken: true }).given))

  assert.equal(said.length, 0, "something was logged")
  for (const answer of answered) {
    const whole = JSON.stringify([...answer.headers]) + (await answer.text())
    assert.ok(!whole.includes("mum@"), `a ${answer.status} answer names the address`)
  }
})

test("everything else is not found", async () => {
  const answer = await worker.fetch(new Request(`${HOME}/nothing`), env().given)
  assert.equal(answer.status, 404)
  assert.equal(await answer.text(), "the 404 page")
})
