// One Pact over all of a person's Macs. Each Mac keeps its own jobs. Each says to the main Mac how it is and what goes on
// there, and the main Mac tells the others. Everything else of another Mac is shown and done over a sealed line straight to
// it (hop.ts). Nothing of a job is stored on a Mac that doesn't hold it.
import { limits, seconds } from "../../engine/src/limits.ts"
import type { Recipe } from "../../engine/src/types.ts"
import type { Commands, ForMac, Friend, MacStamp, Pause, Job, JobLine, MacCard, MacHas, MacLine, MacPact, On, Question, Views as Seen } from "./contract.ts"
import { farId, farOf } from "./mac-id.ts"
import { Sorry, words } from "./line.ts"
import { farCall } from "./hop.ts"
import { NOTHING, type Needs } from "./pick-mac.ts"
import { farPath, KEPT, LISTS, ONE } from "./all-kept.ts"
import { parts } from "./newer.ts"

export const MAIN = "main"
const ALONE = "this"
const AGAIN = 2000
const WAITS = 3000 // ms
export { farId, farOf }
export { NOTHING, pickMac, type Needs } from "./pick-mac.ts"

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const over = (job: Pick<JobLine, "state">) => job.state === "done" || job.state === "stopped" || job.state === "failed"
const newest = (a: JobLine, b: JobLine) => b.started - a.started

// What the main Mac passes on by itself. The way in comes before there is a line, and only the main Mac knows who asks for
// it. An update has to reach a Mac whose Pact is too old for the line.
const PASSED = new Set<unknown>(["letMac", "update"])

export function lineOf(id: string, card: MacCard, o: { main?: boolean; here?: boolean; gone?: boolean; paired?: number } = {}): MacLine {
  return {
    id, name: card.name, ...(o.main && { main: true as const }), ...(o.here && { here: true as const }),
    reach: o.gone || !card.hands ? "away" : card.awake ? "here" : "asleep", ...(card.locked && { locked: true as const }), ...(o.paired !== undefined && { paired: o.paired }),
    running: card.jobs.filter(job => !over(job) && !job.promise?.asleep).length, has: card.has, ...(card.meet !== undefined && { meet: card.meet }),
    ...(card.pact && { pact: card.pact }), ...(card.stamp && { stamp: card.stamp }), ...(card.display && { display: card.display }), ...(card.login !== undefined && { login: card.login }), jobs: card.jobs, asks: card.asks,
  }
}

/** The person is at the Mac whose window they typed in, and at none in a browser. */
export function seenFrom(view: Seen["myMacs"] | null | undefined, at: string | undefined): Seen["myMacs"] | null | undefined {
  if (!view) return view
  return { ...view, macs: view.macs.map(({ here: _, ...mac }) => (mac.id === at ? { ...mac, here: true as const } : mac)) }
}

export const forMacOf = (all: unknown, mac: string): ForMac | null => {
  const mine = isRecord(all) ? all[mac] : undefined
  return isRecord(mine) ? mine as ForMac : null
}

const text = (value: unknown, most: number): string => (typeof value === "string" ? value.slice(0, most) : "")
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter(one => typeof one === "string").slice(0, 2000) : [])

const STEPS = ["downloading", "checking", "going"] as const
function readPact(said: unknown): MacPact | undefined {
  if (!isRecord(said) || typeof said.version !== "string" || !parts(said.version)) return
  const at = STEPS.find(step => step === said.at)
  return {
    version: said.version, ...(typeof said.newer === "string" && parts(said.newer) && { newer: said.newer }), ...(said.updates === true && { updates: true as const }),
    ...(at && { at }), ...(typeof said.said === "string" && said.said && { said: said.said.slice(0, 300) }),
  }
}

/** The day a time can be at the latest, in any calendar here. */
const LAST = 8.64e15
export const readPause = (said: unknown): Pause | undefined =>
  isRecord(said) && typeof said.on === "boolean" && Number.isSafeInteger(said.at) && (said.at as number) >= 0 && (said.at as number) < LAST ? { on: said.on, at: said.at as number } : undefined
export const readPauses = (said: unknown): Record<string, Pause> =>
  isRecord(said) ? Object.fromEntries(Object.entries(said).flatMap(([meet, one]) => { const pause = readPause(one); return pause ? [[meet, pause]] : [] })) : {}
function readStamp(said: unknown): MacStamp | undefined {
  const pause = readPause(said), print = (said as { print?: unknown } | undefined)?.print
  return pause && typeof print === "string" && print.length <= 40 ? { ...pause, print } : undefined
}

/** A card comes from another Mac of the person. Its shape is still checked, so a broken one can't break the lists here. */
export function readCard(said: unknown): MacCard | undefined {
  if (!isRecord(said) || !isRecord(said.has) || !Array.isArray(said.jobs) || !Array.isArray(said.asks)) return
  const jobs = said.jobs.filter((job): job is JobLine => isRecord(job) && typeof job.id === "string" && !farOf(job.id) && typeof job.started === "number" && typeof job.state === "string" && typeof job.title === "string" && typeof job.line === "string")
  const asks = said.asks.filter((ask): ask is Question => isRecord(ask) && typeof ask.id === "string" && typeof ask.job === "string" && !farOf(ask.id) && !farOf(ask.job) && typeof ask.at === "number" && typeof ask.title === "string" && Array.isArray(ask.lines))
  const pact = readPact(said.pact), stamp = readStamp(said.stamp)
  return {
    name: text(said.name, 100) || "Mac", awake: said.awake === true, locked: said.locked === true, hands: said.hands === true,
    has: { recipes: texts(said.has.recipes), apps: texts(said.has.apps), sites: texts(said.has.sites) },
    ...(typeof said.meet === "string" && said.meet.length <= 200 && { meet: said.meet }), ...(pact && { pact }), ...(stamp && { stamp }), jobs, asks,
    ...(isRecord(said.display) && { display: { on: said.display.on === true, ...(said.display.promises === true && { promises: true as const }) } }), ...(typeof said.login === "boolean" && { login: said.login }),
  }
}

const mark = (mac: Pick<MacLine, "id" | "name" | "reach">): On => ({ mac: mac.id, name: mac.name, ...(mac.reach === "away" && { away: true as const }) })

// A picture, an icon, a shared job and a recipe are kept by the Mac that holds the job: their addresses mean nothing here.
function farLine<J extends JobLine>(job: J, mac: Pick<MacLine, "id" | "name" | "reach">): Omit<J, "picture" | "room" | "app" | "from"> & JobLine {
  const { picture: _, room: __, app, from, ...rest } = job
  return { ...rest, id: farId(mac.id, job.id), ...(app && { app: { name: app.name } }), ...(from && { from: { name: from.name, how: from.how } }), on: mark(mac) }
}
function farAsk(ask: Question, mac: Pick<MacLine, "id" | "name" | "reach">): Question {
  const { spot: _, keep: __, ...rest } = ask
  return { ...rest, id: farId(mac.id, ask.id), job: farId(mac.id, ask.job), on: mark(mac) }
}
/** lend: an address here for a file that Mac has. */
export type Lend = (mac: string, url: string) => string
export function farJob(job: Job, mac: Pick<MacLine, "id" | "name" | "reach">, lend?: Lend): Job {
  const { list, recipe, ...rest } = job
  const lent = (url: string) => lend?.(mac.id, url)
  const picture = job.picture && lent(job.picture)
  return {
    ...farLine(rest, mac), ...farPath(rest, mac), ...(picture && { picture }), ...(recipe && { recipe: farId(mac.id, recipe) }), ...(list && { list: { ...list, id: farId(mac.id, list.id), ...(list.job !== undefined && { job: farId(mac.id, list.job) }) } }), questions: job.questions.map(ask => farAsk(ask, mac)),
    recordings: job.recordings.flatMap(film => { const url = lent(film.url); return url ? [{ ...film, url }] : [] }),
  }
}

export function mergeNow(own: Seen["now"], others: MacLine[]): Seen["allNow"] {
  return {
    jobs: [...own.jobs, ...others.flatMap(mac => mac.jobs.map(job => farLine(job, mac)))].sort(newest),
    asks: [...own.asks, ...others.flatMap(mac => mac.asks.map(ask => farAsk(ask, mac)))].sort((a, b) => a.at - b.at),
  }
}

type History = Seen[`history/${string}`]
export function mergeHistory(own: History, others: { mac: MacLine; got: History | null | undefined }[], many: number): Seen[`allHistory/${string}`] {
  const away = others.filter(one => !one.got || one.mac.reach === "away").map(one => one.mac.name)
  return {
    jobs: [...own.jobs, ...others.flatMap(one => (one.got?.jobs ?? []).map(job => farLine(job, one.mac)))].sort(newest).slice(0, many),
    total: own.total + others.reduce((sum, one) => sum + (one.got?.total ?? 0), 0),
    ...(away.length > 0 && { away }),
  }
}

/** Where a command names a thing that stays on one Mac. It is done on the Mac that the thing is on. */
export const NAMED: Partial<Record<keyof Commands, string[]>> = {
  ...Object.fromEntries(["say", "take", "back", "touch", "keys", "enter", "unlock", "copy", "paste", "stop", "close", "carryOn", "live", "call", "hearIn", "saveRecipe", "forget", "saveProof", "joinFilm", "letFriendIn", "code", "getHelp"].map(name => [name, ["job"]])),
  answer: ["question"], give: ["job", "to"], keepShowing: ["job", "to"], showScreen: ["job", "to"], pair: ["id"], browser: ["id"],
  list: ["list"], help: ["list"], addFile: ["job", "list"], sendRecipe: ["recipe"], eyes: ["promise"], offer: ["job", "id"],
  like: ["id"], changeRecipe: ["id"], learn: ["remove"], changePromise: ["id"], steerPromise: ["id"], addPromise: ["id"], ask: ["after", "recipe"], promise: ["after", "recipe"],
}

/** The Mac that holds what a command is about, when that is another one, and the command as that Mac takes it. */
export function farIn(details: unknown, command: string): { mac: string; details: Record<string, unknown> } | undefined {
  const keys = Object.hasOwn(NAMED, command) ? NAMED[command as keyof Commands]! : []
  if (!isRecord(details)) return
  const mac = keys.map(key => farOf(details[key])?.mac).find(one => one !== undefined)
  if (mac !== undefined) return { mac, details: { ...details, ...Object.fromEntries(keys.flatMap(key => { const far = farOf(details[key]); return far ? [[key, far.id]] : [] })) } }
}

/** What another Mac answered names its own job: here that job is called by that Mac and its id. */
export const farGot = (got: unknown, mac: string): unknown =>
  isRecord(got) ? { ...got, ...(typeof got.job === "string" && { job: farId(mac, got.job) }), ...(typeof got.promise === "string" && { promise: farId(mac, got.promise) }), ...(typeof got.recipe === "string" && { recipe: farId(mac, got.recipe) }) } : got

const farFriend = <F extends { id: string; job?: string }>(one: F, mac: string): F => ({ ...one, id: farId(mac, one.id), ...(one.job !== undefined && { job: farId(mac, one.job) }) })
/** Views of another Mac with things in them that a command names. Those are called by that Mac's id and their own. */
const SHOWN: Record<string, (value: never, mac: string) => unknown> = {
  stage: (stage: NonNullable<Seen["stage"]>, mac) => ({ ...stage, job: farId(mac, stage.job) }),
  friends: ({ list }: Seen["friends"], mac) => ({ list: list.map((one: Friend) => farFriend(one, mac)) }),
  browsers: ({ list, asks, whole }: NonNullable<Seen["browsers"]>, mac) => ({ ...(whole && { whole }), list: list.map(one => farFriend(one, mac)), asks: (asks ?? []).map(one => farFriend(one, mac)) }),
  eyes: ({ rooms, promises }: Seen["eyes"], mac) => ({ rooms, promises: Object.fromEntries(Object.entries(promises).map(([id, one]) => [farId(mac, id), one])) }),
}
export const farView = (name: string, value: unknown, mac: string): unknown =>
  isRecord(value) && Object.hasOwn(SHOWN, name) ? SHOWN[name]!(value as never, mac) : value

export const needsOf = (recipe: Pick<Recipe, "id" | "name" | "needs"> | undefined): Needs =>
  recipe ? { recipe: { id: recipe.id, name: recipe.name }, apps: recipe.needs.apps, sites: recipe.needs.signedIn } : NOTHING
export const hasOf = (recipes: Pick<Recipe, "id" | "needs">[]): MacHas => ({
  recipes: recipes.map(recipe => recipe.id),
  apps: [...new Set(recipes.flatMap(recipe => recipe.needs.apps))],
  sites: [...new Set(recipes.flatMap(recipe => recipe.needs.signedIn))],
})

type Other = { name: string; here: boolean; paired?: number | undefined; card?: MacCard; asks: ForMac["asks"] }

export function openAllMacs(o: {
  later(ms: number, done: () => void): () => void
  main(): boolean
  mainName(): string | undefined
  card(): MacCard
  /** A view of this Mac alone. */
  own(name: string): unknown
  /** A way in or an update that the main Mac passed on. */
  run(what: string, details: Record<string, unknown>): Promise<unknown>
  /** The line straight to another Mac. heard: undefined takes back what was shown. */
  line: { ask<T>(mac: string, what: keyof Commands, details: unknown): Promise<T>; watch(mac: string, name: string, heard: (value: unknown) => void): () => void }
  toMain: { here(): boolean; ask<T>(what: string, details: unknown): Promise<T> }
  changed(name: string): void
  lend?: Lend
  /** What is known of a Mac that has said nothing since this one started. */
  kept?(mac: string): Pick<MacCard, "meet" | "stamp"> | undefined
  paused?(mac: MacLine): boolean
  /** What another Mac said of pauses, or of being revoked. */
  pauses?(said: Record<string, Pause>): void
  off?(mac: string, said: "asked" | "done"): void
}) {
  const others = new Map<string, Other>()
  const waiting = new Map<number, { mac: string; done(got: unknown): void; fail(why: Error): void; off(): void }>()
  let ids = 0

  let fromMain: MacLine[] | undefined
  let presented = false
  let me: string | undefined
  const begun = new Set<number>()
  let pushed: string | undefined
  const far = new Map<string, { value: unknown; users: number; stop(): void }>()

  const blank = (name: string): MacCard => ({ name, awake: false, locked: false, hands: false, has: { recipes: [], apps: [], sites: [] }, jobs: [], asks: [] })
  const self = () => (o.main() ? MAIN : me ?? ALONE)

  const lines = (): MacLine[] => known().map(({ paused: _, ...mac }) => (o.paused?.(mac) ? { ...mac, paused: true as const } : mac))
  function known(): MacLine[] {
    if (o.main()) {
      return [lineOf(MAIN, o.card(), { main: true, here: true }),
        ...[...others].map(([id, other]) => lineOf(id, other.card ?? { ...blank(other.name), ...o.kept?.(id) }, { gone: !other.here || !other.card, ...(other.paired !== undefined && { paired: other.paired }) })).sort((a, b) => a.name.localeCompare(b.name))]
    }
    const mine = lineOf(self(), o.card(), { here: true })
    const told = fromMain ?? [lineOf(MAIN, blank(o.mainName() ?? "Your main Mac"), { main: true, gone: true })]
    const rest = told.filter(mac => mac.id !== me).map(({ here: _, ...mac }): MacLine => (o.toMain.here() ? mac : { ...mac, reach: "away" }))
    return fromMain?.some(mac => mac.id === me) ? told.map(mac => (mac.id === me ? mine : rest.find(one => one.id === mac.id)!)) : [...rest, mine]
  }
  const elsewhere = () => lines().filter(mac => !mac.here)
  const nameOf = (mac: string) => lines().find(one => one.id === mac)?.name ?? "that Mac"

  function stir() {
    for (const name of ["myMacs", "allNow", "allHistory/", "job/", "on/", "my/", "call", "forMac", ...KEPT]) o.changed(name)
    for (const name of merged.keys()) follow(name)
  }

  function watchFar(mac: string, name: string): () => void {
    const key = `${mac}/${name}`
    let one = far.get(key)
    if (!one) {
      const mine = one = { value: undefined as unknown, users: 0, stop: () => {} }
      far.set(key, mine)
      mine.stop = o.line.watch(mac, name, value => { mine.value = value; stir() })
    }
    const watched = one
    watched.users++
    return () => {
      if (--watched.users) return
      watched.stop()
      far.delete(key)
    }
  }
  const farValue = (mac: string, name: string): unknown => far.get(`${mac}/${name}`)?.value

  // A view over all the Macs follows each other Mac for as long as it is watched, and takes up a Mac that comes later.
  const merged = new Map<string, { of: string; macs: Map<string, () => void>; late: boolean }>()
  function follow(name: string) {
    const all = merged.get(name)
    if (!all) return
    const now = new Set(elsewhere().map(mac => mac.id))
    for (const [mac, stop] of all.macs) if (!now.has(mac)) { stop(); all.macs.delete(mac) }
    for (const mac of now) if (!all.macs.has(mac)) all.macs.set(mac, watchFar(mac, all.of))
  }
  function live(name: string, of: string): () => void {
    const mine: NonNullable<ReturnType<typeof merged.get>> = { of, macs: new Map(), late: false }
    merged.set(name, mine)
    follow(name)
    const off = o.later(WAITS, () => { mine.late = true; o.changed(name) })
    return () => {
      off()
      for (const stop of merged.get(name)?.macs.values() ?? []) stop()
      merged.delete(name)
    }
  }

  /** A list says nothing until every Mac within reach has answered, or has had its time: half a list looks like the whole one. */
  const waits = (name: string, of: string) => merged.get(name)?.late === false && elsewhere().some(mac => mac.reach !== "away" && farValue(mac.id, of) === undefined)

  function callThere(): { mac: string; call: NonNullable<Seen["call"]> } | undefined {
    for (const mac of elsewhere()) {
      const call = mac.reach === "away" ? null : farCall(farValue(mac.id, "call") as Seen["call"] ?? null, mac)
      if (call) return { mac: mac.id, call }
    }
  }

  const pass = <T>(mac: string, what: keyof Commands, details: unknown): Promise<T> => o.line.ask<T>(mac, what, details)

  function byMain<T>(mac: string, what: "letMac" | "update", details: unknown, from = MAIN): Promise<T> {
    // Which Mac is let in is said by the main Mac, which knows who asks. The asking Mac can't name another.
    if (what === "letMac" && o.main()) details = { of: from }
    if (mac === self()) return o.run(what, Object(details) as Record<string, unknown>) as Promise<T>
    if (!o.main()) {
      if (!o.toMain.here()) return Promise.reject(new Sorry(`Pact can't reach ${nameOf(mac)} right now.`))
      return o.toMain.ask<T>("onMac", { mac, do: what, with: details })
    }
    const other = others.get(mac)
    if (!other?.here) return Promise.reject(new Sorry(`Pact can't reach ${nameOf(mac)} right now.`))
    const id = ++ids
    other.asks.push({ id, do: what, with: details })
    o.changed("forMac")
    return new Promise<T>((done, fail) => {
      const off = o.later(seconds(limits.app.macAnswerSeconds), () => settle(id, undefined, new Sorry(`${other.name} didn't answer. Try again.`)))
      waiting.set(id, { mac, done: done as (got: unknown) => void, fail, off })
    })
  }
  function settle(id: number, got: unknown, why?: Error) {
    const asked = waiting.get(id)
    if (!asked) return
    waiting.delete(id)
    asked.off()
    const other = others.get(asked.mac)
    if (other) other.asks = other.asks.filter(ask => ask.id !== id)
    o.changed("forMac")
    if (why) asked.fail(why)
    else asked.done(got)
  }

  function push() {
    if (o.main() || !o.toMain.here()) return
    const card = o.card(), now = JSON.stringify(card)
    if (pushed === now) return
    pushed = now
    void o.toMain.ask("macTells", { card }).catch(() => {
      if (pushed !== now) return
      pushed = undefined
      o.later(AGAIN, push)
    })
  }

  return {
    lines, self, nameOf, pass, byMain, callThere,
    far: {
      /** The person's other Macs, only from a list really heard: a line that is lost takes none off. */
      macs(): { id: string; away: boolean }[] | undefined {
        if (o.main()) return presented ? [...others].map(([id, other]) => ({ id, away: !other.here })) : undefined
        if (!fromMain?.some(mac => mac.id === me)) return
        return fromMain.filter(mac => mac.id !== me).map(mac => ({ id: mac.id, away: !o.toMain.here() || mac.reach === "away" }))
      },
      watch: watchFar,
      value: farValue,
    },
    /** A change on this Mac: to its jobs, to whether it is locked or asleep, or to its line to the main Mac. */
    stir() { stir(); push() },
    views: {
      myMacs: (): Seen["myMacs"] => ({ macs: lines(), self: self() }),
      allNow: (): Seen["allNow"] => mergeNow(o.own("now") as Seen["now"], elsewhere()),
      allHistory(name: string): Seen[`allHistory/${string}`] | null | undefined {
        const of = `history/${name.slice(name.indexOf("/") + 1)}`
        const own = o.own(of) as Seen[`history/${string}`] | null
        if (!own) return null
        if (waits(name, of)) return
        return mergeHistory(own, elsewhere().map(mac => ({ mac, got: farValue(mac.id, of) as Seen[`history/${string}`] | null | undefined })), Number(of.split("/")[1]))
      },
      liveHistory: (_: () => void, name: string) => live(name, `history/${name.slice(name.indexOf("/") + 1)}`),
      /** A job of another Mac. undefined: on its way. null: it isn't known here, and its Mac can't be asked now. */
      job(name: string): Job | null | undefined {
        const far = farOf(name.slice("job/".length))
        const mac = far && lines().find(one => one.id === far.mac)
        if (!far || !mac || mac.here) return null
        const got = farValue(far.mac, `job/${far.id}`) as Job | null | undefined
        return got ? farJob(got, mac, o.lend) : got === undefined && mac.reach !== "away" ? undefined : null
      },
      liveJob(_: () => void, name: string): () => void {
        const far = farOf(name.slice("job/".length))
        return far ? watchFar(far.mac, `job/${far.id}`) : () => {}
      },
      /** What every Mac keeps of a kind, in one list. */
      list(kind: string, name: string): unknown {
        const own = o.own(name)
        if (waits(name, name)) return
        return LISTS[kind]!(own as never, elsewhere().flatMap(mac => { const got = farValue(mac.id, name); return got ? [{ mac, got }] : [] }) as never, name)
      },
      liveList: (_: () => void, name: string) => live(name, name),
      one(kind: string, name: string): unknown {
        const far = farOf(name.slice(kind.length)), mac = far && lines().find(one => one.id === far.mac)
        if (!far) return o.own(name)
        if (!mac || mac.here) return null
        const got = farValue(far.mac, kind + far.id)
        return got ? ONE[kind]!(got as never, mac) : got === undefined && mac.reach !== "away" ? undefined : null
      },
      liveOne(kind: string, name: string): () => void {
        const far = farOf(name.slice(kind.length))
        return far ? watchFar(far.mac, kind + far.id) : () => {}
      },
      /** on/<mac>/<view>: a view of another Mac. undefined: on its way. */
      on(name: string): unknown {
        const [, id = "", ...of] = name.split("/"), view = of.join("/")
        const mac = lines().find(one => one.id === id)
        if (!mac || mac.here) return null
        const got = farValue(id, view)
        return got === undefined ? mac.reach === "away" ? null : undefined : farView(view, got, id)
      },
      liveOn(_: () => void, name: string): () => void {
        const [, mac = "", ...of] = name.split("/")
        return mac && of.length ? watchFar(mac, of.join("/")) : () => {}
      },
      /** The one call: on this Mac, or else on another. */
      call(): Seen["call"] {
        return o.own("call") as Seen["call"] ?? callThere()?.call ?? null
      },
      liveCall: () => live("call", "call"),
      forMac: (): Record<string, ForMac> | null => (o.main() ? Object.fromEntries([...others].map(([id, other]) => [id, { asks: other.asks, watch: [] as [] }])) : null),
    },

    /** On the main Mac: the Macs paired with it, and which of them are on its line now. */
    present(list: { id: string; name: string; here: boolean; paired?: number }[]) {
      presented = true
      const now = new Map(list.map(one => [one.id, one]))
      for (const [id, other] of others) {
        const one = now.get(id)
        if (one?.here) continue
        for (const [ask, asked] of waiting) if (asked.mac === id) settle(ask, undefined, new Sorry(`Pact can't reach ${other.name} right now.`))
        other.here = false
        if (!one) others.delete(id)
      }
      for (const one of list) {
        const other: Other = others.get(one.id) ?? { name: one.name, here: false, asks: [] }
        others.set(one.id, other)
        other.here = one.here
        other.paired = one.paired
      }
      stir()
    },
    /** On the main Mac: what another Mac of the person says of itself, or answers. */
    told(from: string, said: Commands["macTells"][0]) {
      if (isRecord(said) && "off" in said) return o.off?.(from, said.off === "done" ? "done" : "asked")
      const other = others.get(from)
      if (!other || !isRecord(said)) return
      if ("card" in said) {
        if (isRecord(said.card)) o.pauses?.(readPauses(said.card.pauses))
        const card = readCard(said.card)
        if (card) other.card = card
      } else if ("did" in said && isRecord(said.did) && typeof said.did.id === "number") {
        if (waiting.get(said.did.id)?.mac !== from) return
        return settle(said.did.id, said.did.got, said.did.ok === true ? undefined : new Sorry(text(said.did.why, 500) || `${other.name} said no.`))
      }
      stir()
    },
    /** On the main Mac: one Mac of the person asks another, or this one, for a way in or to update. */
    async onMac(from: string, details: Commands["onMac"][0]): Promise<unknown> {
      const { mac, do: what, with: more } = Object(details) as Partial<Commands["onMac"][0]>
      if (typeof mac !== "string" || !PASSED.has(what) || !isRecord(more) || mac === from) throw new Sorry("Pact didn't understand that.")
      if (!o.main()) throw new Sorry("This isn't your main Mac any more.")
      return byMain(mac, what as "letMac" | "update", more, from)
    },

    /** On another Mac: the main Mac's list of the person's Macs. */
    heardMacs(view: unknown) {
      const macs = isRecord(view) && Array.isArray(view.macs) ? view.macs as MacLine[] : undefined
      if (!macs) return
      fromMain = macs
      me = macs.find(mac => mac.here)?.id
      stir()
    },
    /** On another Mac: what the main Mac passes on to be done here. */
    heardForMac(slice: unknown) {
      if (!isRecord(slice) || !Array.isArray(slice.asks)) return
      const asks = slice.asks as ForMac["asks"]
      for (const id of begun) if (!asks.some(ask => ask.id === id)) begun.delete(id)
      for (const ask of asks) {
        if (begun.has(ask.id)) continue
        begun.add(ask.id)
        const did = (ok: boolean, more: object) => void o.toMain.ask("macTells", { did: { id: ask.id, ok, ...more } }).catch(() => {})
        const able = PASSED.has(ask.do) && isRecord(ask.with)
        void (able ? o.run(ask.do, ask.with as Record<string, unknown>) : Promise.reject(new Sorry("Pact didn't understand that."))).then(got => did(true, { got: got ?? null }), error => did(false, { why: words(error) }))
      }
    },
    /** On another Mac: its line to the main Mac is new, so the main Mac has nothing from it yet. */
    lineBack() {
      pushed = undefined
      begun.clear()
      push()
    },
  }
}
