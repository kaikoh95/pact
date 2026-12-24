// An AI that follows a script, and for what a browser can't do, a tiny pair of pretend hands that answers
// from a list of windows over the real line. Tests wait for the news of a thing, never for time to pass.
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync, StatementSync } from "node:sqlite"
import type { TestContext } from "node:test"
import { WebSocket } from "ws"
import type { Entry } from "../../engine/src/types.ts"
import type { Brain, Got, News, Use } from "../src/brains/brain.ts"
import type { Ai, Commands, Patch, Views } from "../src/contract.ts"
import type { Control, Do, Request, Told, Window } from "../src/hand.ts"
import { start } from "../src/main.ts"

const secret = "the-apps-own-secret-32-characters"

// ---------- The scripted AI ----------

export type Script = (ai: {
  call(tool: string, details?: unknown): Promise<Got>
  brief: string
  wish: string
  told?: string // what Pact said after it stopped by itself
}) => Promise<string | void>

export type Scripted = Brain & {
  runs: { job: string; brief: string; wish: string; model?: string; told: string[]; stopped: boolean; news(n: News): void; use: Use; signal: AbortSignal }[]
  calls: { tool: string; details: any; got: Got }[]
  failed: unknown[] // a script that threw: the test should say so
  look(): Promise<Ai>
  is: Ai["state"]
  ran(times: number): Promise<void> // resolves when it has been started this often
}

// An AI is told only what changed, and remembers the rest. So do these.
const numbered = (window: string) => window.split("\n").filter(line => /^\d+ /.test(line))
const known = new WeakMap<Got, string[]>() // the lines with a number, as far as the AI knows them once it has this
function remember(calls: { got: Got }[], got: Got) {
  const before = calls.length ? known.get(calls.at(-1)!.got) ?? [] : []
  if (got.window === undefined) return void known.set(got, before)
  const lines = numbered(got.window)
  if (!got.window.includes("\nThe same as before, except:")) return void known.set(got, lines)
  const went = /\nNo longer (?:there|in view): (.*)/.exec(got.window)?.[1] ?? ""
  const gone: string[] = went.replace(/“[^”]*”/g, "").match(/\d+/g) ?? []
  const told = new Set(lines.map(line => line.split(" ")[0]!))
  known.set(got, [...before.filter(line => !told.has(line.split(" ")[0]!) && !gone.includes(line.split(" ")[0]!)), ...lines])
}

export function scripted(script: Script, o: { id?: string; name?: string; local?: boolean } = {}): Scripted {
  const id = o.id ?? "claude", name = o.name ?? "Claude Code"
  const starts = new Set<() => void>()
  const brain: Scripted = {
    id, name, local: o.local ?? false, runs: [], calls: [], failed: [], is: "ready",
    ran: times => new Promise(done => {
      const look = () => { if (brain.runs.length >= times) { starts.delete(look); done() } }
      starts.add(look)
      look()
    }),
    async look() { return { id, name, about: "Found on this Mac", state: brain.is, local: brain.local } },
    run(given) {
      const stop = new AbortController()
      const run = { job: given.job, brief: given.brief, wish: given.wish, model: given.model, told: [] as string[], stopped: false, news: given.news, use: given.use, signal: stop.signal }
      brain.runs.push(run)
      for (const look of starts) look()
      const go = async (told?: string) => {
        const call = async (tool: string, details: unknown = {}) => {
          if (stop.signal.aborted) throw new Stopped()
          const got = await given.use(tool, details, stop.signal)
          remember(brain.calls, got)
          brain.calls.push({ tool, details, got })
          return got
        }
        try {
          const words = await script({ call, brief: given.brief, wish: given.wish, told })
          if (!stop.signal.aborted && !brain.calls.at(-1)?.got.ended) given.news({ is: "quiet", words: words ?? undefined })
        } catch (error) {
          if (!(error instanceof Stopped)) brain.failed.push(error)
        }
      }
      setImmediate(go)
      return {
        tell(words) { run.told.push(words); setImmediate(go, words) },
        async stop() { run.stopped = true; stop.abort() },
      }
    },
  }
  return brain
}
class Stopped extends Error {}

/** An AI that does only what the test tells it to, one call or several at once. */
export function puppet(o: { id?: string; name?: string } = {}) {
  let started!: () => void
  const running = new Promise<void>(done => { started = done })
  const brain = scripted(() => { started(); return new Promise<void>(() => {}) }, o)
  return {
    brain,
    running,
    async call(tool: string, details: unknown = {}): Promise<Got> {
      await running
      const run = brain.runs.at(-1)!
      const got = await run.use(tool, details, run.signal)
      remember(brain.calls, got)
      brain.calls.push({ tool, details, got })
      return got
    },
  }
}

/** The number a window as text gives the control that has these words, such as 'button "Add to basket"'. */
export function number(got: Got, what: string): number {
  const line = (known.get(got) ?? numbered(got.window ?? "")).find(one => one.slice(one.indexOf(" ") + 1).startsWith(what))
  if (!line) throw new Error(`no ${what} in:\n${got.window ?? got.words}`)
  return Number(line.split(" ")[0])
}

// ---------- The pretend hands ----------

export const control = (role: Control["role"], name: string, more: Partial<Control> = {}): Control => ({ mark: name, role, name, at: [10, 10, 100, 30], after: 0, ...more })
export type Page = { title: string; url?: string; controls: Control[]; words: string[]; figures?: Do["see"][1]["figures"] }
export type Pretend = Page & { window: Window; shows: Record<string, string> } // shows: what is really drawn on a control, by its mark
export type Asked = { [K in keyof Do]: { do: K; with: Do[K][0] } }[keyof Do]
type Answering<K extends keyof Do> = (details: Do[K][0], usual: () => Do[K][1]) => Do[K][1] | Promise<Do[K][1]>

export const safari = { name: "Safari", bundle: "com.apple.Safari" }
export const mail = { name: "Mail", bundle: "com.apple.mail" }

export function pretendHands(pages: Record<string, () => Page>) {
  const windows = new Map<number, Pretend>()
  const asked: Asked[] = []
  const answering: { [K in keyof Do]?: Answering<K> } = {}
  const heard = new Set<() => void>()
  let socket: WebSocket, ids = 0
  // a test names its controls with marks of its own. On the line each has a plain number, as the real hands give them
  let numbers = new Map<string, string>()
  const number = (mark: string) => numbers.get(mark) ?? numbers.set(mark, `${numbers.size + 1}`).get(mark)!

  function add(bundle: string, app: string, page: Page): Pretend {
    const id = ++ids
    const window: Window = { id, app, bundle, title: page.title, url: page.url, frame: [0, 0, 800, 600], front: true }
    const made: Pretend = { ...structuredClone(page), window, shows: {} }
    windows.set(id, made)
    return made
  }
  function load(at: Pretend, url: string) {
    const page = pages[url]?.() ?? { title: url, url, controls: [], words: [] }
    Object.assign(at, structuredClone(page), { shows: {} })
    Object.assign(at.window, { title: page.title, url: page.url ?? url })
  }
  const found = (window: number) => {
    const at = windows.get(window)
    if (!at) throw new Error("That window has closed.")
    return at
  }
  const done = () => ({ did: true as const, how: "press" as const })

  const usual: { [K in keyof Do]: (details: Do[K][0]) => Do[K][1] } = {
    switches: () => ({ see: true, click: true, mic: false }),
    apps: () => ({ apps: [{ ...safari, running: true }, { ...mail, running: true }], browser: safari.bundle }),
    windows: ({ bundle }) => ({ windows: [...windows.values()].map(one => one.window).filter(one => !bundle || one.bundle === bundle) }),
    open: ({ url, bundle, window }) => {
      if (url !== undefined) {
        const at = window === undefined ? add(safari.bundle, safari.name, { title: url, url, controls: [], words: [] }) : found(window)
        load(at, url)
        return { window: at.window }
      }
      const at = window !== undefined ? found(window) : [...windows.values()].find(one => one.window.bundle === bundle) ?? add(bundle!, "Mail", pages[bundle!]?.() ?? { title: "Inbox", controls: [], words: [] })
      return { window: at.window }
    },
    see: ({ window, picture }) => {
      const at = found(window)
      return structuredClone({ window: at.window, controls: at.controls, words: at.words, ...(at.figures && { figures: at.figures }), more: { up: false, down: false }, scale: 1, ...(picture && { picture: "cGljdHVyZQ==" }) })
    },
    glance: ({ window, at }) => {
      const page = found(window)
      const hit = page.controls.find(one => one.at.join() === at.join())
      return { words: hit ? page.shows[hit.mark] ?? hit.name : "" }
    },
    press: done, choose: done, point: done, drag: done, keys: done, scroll: done, front: done,
    type: ({ window, mark, words, clear }) => {
      const hit = found(window).controls.find(one => one.mark === mark)
      if (hit) hit.value = clear ? words : `${hit.value ?? ""}${words}`
      return { did: true, how: "keys" }
    },
    watch: () => {}, stage: () => {}, openSwitch: () => {}, recordNext: () => {}, reveal: () => {},
    live: () => {}, liveNext: () => {}, liveChange: () => {}, // no picture: the live tests bring hands of their own
    record: () => ({ started: 0 }), recordEnd: () => ({ seconds: 0, bytes: 0 }),
    still: () => ({ picture: "c3RpbGw=" }), icon: () => ({ picture: "aWNvbg==" }), trash: () => ({ bytes: 0 }), cleanEnd: () => {},
  }

  async function answer(request: Request) {
    const given = request.with as { mark?: string; windows?: number[] }
    if (given.mark !== undefined) given.mark = [...numbers].find(([, one]) => one === given.mark)?.[0] ?? given.mark
    if (request.do === "watch" && !given.windows!.length) numbers = new Map()
    asked.push({ do: request.do, with: request.with } as Asked)
    for (const one of heard) one()
    const own = answering[request.do] as Answering<typeof request.do> | undefined
    const plain = () => (usual[request.do] as (details: unknown) => never)(request.with)
    try {
      const got = own ? await own(request.with as never, plain) : plain()
      const sight = request.do === "see" ? got as Do["see"][1] : undefined
      const sent = sight ? { ...sight, controls: sight.controls.map(one => ({ ...one, mark: number(one.mark) })) } : got
      socket.send(JSON.stringify({ id: request.id, ok: true, got: sent ?? null }))
    } catch (error) {
      socket.send(JSON.stringify({ id: request.id, ok: false, why: (error as Error).message }))
    }
  }

  return {
    windows, asked, pages, add, load,
    on<K extends keyof Do>(what: K, how: Answering<K> | undefined) { (answering as any)[what] = how },
    count: (what: keyof Do) => asked.filter(one => one.do === what).length,
    /** What was asked of the hands that touches a window. */
    acts: () => asked.filter(one => ["press", "choose", "point", "type", "keys", "scroll"].includes(one.do)) as { do: keyof Do; with: any }[],
    /** Resolves when the hands have been asked this so many times. */
    heard(what: keyof Do, times = 1) {
      return new Promise<any>(resolve => {
        const look = () => {
          const all = asked.filter(one => one.do === what)
          if (all.length >= times) { heard.delete(look); resolve(all[times - 1]!.with) }
        }
        heard.add(look)
        look()
      })
    },
    tell(told: Told) { socket.send(JSON.stringify(told)) },
    async connect(address: string) {
      socket = new WebSocket(address.replace("http", "ws") + "/hand")
      socket.on("error", () => {})
      socket.on("message", data => void answer(JSON.parse(String(data)) as Request))
      await new Promise<void>(open => socket.on("open", () => open()))
      socket.send(JSON.stringify({ hello: { secret, mac: "A Mac", system: "26.0" } }))
    },
    drop() { socket?.terminate() },
  }
}
export type PretendHands = ReturnType<typeof pretendHands>

// ---------- A window of Pact's own ----------

function patch(view: any, set: Patch): any {
  for (const [path, ...rest] of set) {
    if (!path.length) { view = rest.length ? rest[0] : undefined; continue }
    let at = view
    for (const key of path.slice(0, -1)) at = at[key]
    const last = path.at(-1)!
    if (rest.length) at[last] = structuredClone(rest[0])
    else if (Array.isArray(at)) at.splice(last as number, 1)
    else delete at[last]
  }
  return view
}

export async function openWindow(address: string, code: string) {
  const socket = new WebSocket(address.replace("http", "ws") + "/line", { headers: { origin: address } })
  const views: Record<string, any> = {}
  const changed = new Set<() => void>()
  const waiting = new Map<number, (tell: any) => void>()
  const watching: Record<string, number> = {}
  let ids = 0
  let welcomed!: () => void
  const welcome = new Promise<void>(done => { welcomed = done })
  socket.on("error", () => {})
  socket.on("message", (data, binary) => {
    if (binary) return // sound and pictures
    const told = JSON.parse(String(data))
    if (told.welcome) return welcomed()
    if (told.view) {
      views[told.view] = "set" in told ? patch(views[told.view], told.set) : told.all
      watching[told.view] = told.v
      for (const one of changed) one()
    } else waiting.get(told.id)?.(told)
  })
  await new Promise<void>(done => socket.on("open", () => done()))
  socket.send(JSON.stringify({ hello: { code } }))
  await welcome

  /** Resolves with the view once it is as wanted. */
  function view<K extends keyof Views & string>(name: K, ready: (view: NonNullable<Views[K]>) => unknown = () => true): Promise<NonNullable<Views[K]>> {
    if (!(name in watching)) {
      watching[name] = 0
      socket.send(JSON.stringify({ watch: watching }))
    }
    return new Promise((resolve, reject) => {
      const look = () => {
        try {
          if (views[name] == null || !ready(views[name])) return
        } catch (error) { changed.delete(look); return reject(error) }
        changed.delete(look)
        resolve(structuredClone(views[name]))
      }
      changed.add(look)
      look()
    })
  }
  function ask<K extends keyof Commands>(command: K, details: Commands[K][0]): Promise<Commands[K][1]> {
    const id = ++ids
    socket.send(JSON.stringify({ id, do: command, with: details }))
    return new Promise((resolve, reject) => waiting.set(id, told => told.ok ? resolve(told.got) : reject(new Error(told.why))))
  }
  return { view, ask, socket, close: () => socket.terminate() }
}

// ---------- A Pact of its own for each test ----------

export function folder(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-jobs-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  return home
}

const DAY = 86_400_000

/** A disk with no room: every change to a database fails until the returned function is called. */
export function fullDisk() {
  const { run, get } = StatementSync.prototype
  const refuse = <F extends (this: StatementSync, ...given: any[]) => any>(real: F) => function (this: StatementSync, ...given: any[]) {
    if (/^\s*(INSERT|UPDATE|DELETE)/i.test(this.sourceSQL)) throw Object.assign(new Error("database or disk is full"), { code: "ERR_SQLITE_ERROR", errcode: 13 })
    return real.apply(this, given)
  } as F
  Object.assign(StatementSync.prototype, { run: refuse(run), get: refuse(get) })
  return () => void Object.assign(StatementSync.prototype, { run, get })
}

/** Short waits pass at once. Long ones pass when a test says so. */
export function clock() {
  const held = new Set<{ ms: number; done: () => void }>()
  const wanted = new Set<() => void>()
  return {
    later(ms: number, done: () => void) {
      const one = { ms, done }
      if (ms <= 1000) {
        const soon = setImmediate(done)
        return () => clearImmediate(soon)
      }
      held.add(one)
      for (const look of wanted) look()
      return () => { held.delete(one) }
    },
    /** Waits for a long wait to begin, and lets it pass. */
    pass(atLeast = 0) {
      return new Promise<number>(resolve => {
        const look = () => {
          // the seven days every job has are only let pass by a test that asks for a day or more
          const one = [...held].find(item => item.ms >= atLeast && (item.ms < DAY || atLeast >= DAY))
          if (!one) return
          wanted.delete(look)
          held.delete(one)
          one.done()
          resolve(one.ms)
        }
        wanted.add(look)
        look()
      })
    },
  }
}

export async function pact(t: TestContext, o: { brains?: Brain[]; hands?: PretendHands | null; home?: string; now?: () => number; name?: boolean; portal?: string; pretendPush?: string; dishonest?: Parameters<typeof start>[0]["dishonest"]; room?: (folder: string) => Promise<{ free: number; total: number }> } = {}) {
  const home = o.home ?? folder(t)
  const time = clock()
  const service = await start({ home, port: 0, secret, brains: o.brains, later: time.later, now: o.now, room: o.room, portal: o.portal, pretendPush: o.pretendPush, dishonest: o.dishonest })
  const window = await openWindow(service.address, service.code)
  const hands = o.hands === undefined ? pretendHands({}) : o.hands
  t.after(async () => {
    window.close()
    await service.close()
    hands?.drop()
  })
  if (hands) await hands.connect(service.address)
  await window.view("me", me => me.mac.hands === !!hands)
  for (const brain of o.brains ?? []) await window.ask("ai", { id: brain.id, use: true })
  if (o.name !== false) await window.ask("me", { name: "Ana" })
  return { service, window, hands: hands!, home, time, close: () => service.close() }
}

export function entries(home: string, log: string): Entry[] {
  const db = new DatabaseSync(join(home, "record.sqlite"), { readOnly: true })
  try {
    return (db.prepare("SELECT entry FROM entries WHERE log = ? ORDER BY n").all(log) as { entry: string }[]).map(row => JSON.parse(row.entry))
  } finally {
    db.close()
  }
}
export const kinds = (list: Entry[]) => list.map(entry => entry.event.body.kind)
