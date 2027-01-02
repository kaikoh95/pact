// One Pact over all of a person's Macs. Each Mac keeps its own jobs. The main Mac passes what the others say of
// themselves and what they ask of each other, over the sealed line each of them paired with it: there is no other way
// between two Macs, and nothing of a job is stored on a Mac that doesn't hold it.
import { limits, seconds } from "../../engine/src/limits.ts"
import type { Recipe } from "../../engine/src/types.ts"
import type { Commands, ForMac, Job, JobLine, Machine, MacCard, MacHas, MacLine, MacPact, On, OnOther, Question, Views as Seen } from "./contract.ts"
import { farId, farOf } from "./mac-id.ts"
import { Sorry, words } from "./line.ts"
import { KEPT, LISTS, ONE } from "./all-kept.ts"
import { parts } from "./newer.ts"

export const MAIN = "main"
const ALONE = "this"
const LINGERS = 10_000, AGAIN = 2000
export { farId, farOf }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const over = (job: Pick<JobLine, "state">) => job.state === "done" || job.state === "stopped" || job.state === "failed"
const newest = (a: JobLine, b: JobLine) => b.started - a.started

// What isn't named here is never done for another Mac, and never shown to one.
// update: the Mac that updates still looks for the release, checks its signer and writes the yes down itself.
export const PASSED: Partial<Record<keyof Commands, true>> = { ask: true, promise: true, say: true, answer: true, stop: true, close: true, carryOn: true, update: true, settings: true, login: true, tidy: true, mac: true, forget: true, joinFilm: true, saveProof: true, filePart: true, saveRecipe: true, changeRecipe: true, like: true, learn: true, changePromise: true, steerPromise: true, addPromise: true }

// Of these only what a Mac's own card has is done for another Mac. Everything else in them stays with the Mac itself.
const OF_A_CARD: Record<OnOther, (details: Record<string, unknown>) => boolean> = {
  settings: ({ displayOn, ...more }) => typeof displayOn === "boolean" && !Object.keys(more).length,
  login: ({ on, ...more }) => typeof on === "boolean" && !Object.keys(more).length,
  tidy: () => true,
  mac: ({ main, ...more }) => main === true && !Object.keys(more).length,
}
export const mayPass = (what: unknown, details: unknown): what is keyof Commands =>
  typeof what === "string" && Object.hasOwn(PASSED, what) && isRecord(details) && (!Object.hasOwn(OF_A_CARD, what) || OF_A_CARD[what as OnOther](details))
export const ofCard = (what: unknown): what is OnOther => typeof what === "string" && Object.hasOwn(OF_A_CARD, what)
const RELAYED = /^(machine|likes|learnings|recipes|promises(\/[1-9]\d{0,6})?|(job|like|recipe|promise)\/[^/@]+|draft\/[^/@]+\/(steps|exact)|history\/[1-9]\d{0,6}(\/[^/]*)?)$/
export const relayed = (name: string): boolean => name.length <= 300 && RELAYED.test(name)

export function lineOf(id: string, card: MacCard, o: { main?: boolean; here?: boolean; gone?: boolean; paired?: number } = {}): MacLine {
  return {
    id, name: card.name, ...(o.main && { main: true as const }), ...(o.here && { here: true as const }),
    reach: o.gone || !card.hands ? "away" : card.awake ? "here" : "asleep", ...(card.locked && { locked: true as const }), ...(o.paired !== undefined && { paired: o.paired }),
    running: card.jobs.filter(job => !over(job) && !job.promise?.asleep).length, has: card.has, ...(card.meet !== undefined && { meet: card.meet }),
    ...(card.pact && { pact: card.pact }), ...(card.display && { display: card.display }), ...(card.login !== undefined && { login: card.login }), jobs: card.jobs, asks: card.asks,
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

/** A card comes from another Mac of the person. Its shape is still checked, so a broken one can't break the lists here. */
export function readCard(said: unknown): MacCard | undefined {
  if (!isRecord(said) || !isRecord(said.has) || !Array.isArray(said.jobs) || !Array.isArray(said.asks)) return
  const jobs = said.jobs.filter((job): job is JobLine => isRecord(job) && typeof job.id === "string" && !farOf(job.id) && typeof job.started === "number" && typeof job.state === "string" && typeof job.title === "string" && typeof job.line === "string")
  const asks = said.asks.filter((ask): ask is Question => isRecord(ask) && typeof ask.id === "string" && typeof ask.job === "string" && !farOf(ask.id) && !farOf(ask.job) && typeof ask.at === "number" && typeof ask.title === "string" && Array.isArray(ask.lines))
  const pact = readPact(said.pact)
  return {
    name: text(said.name, 100) || "Mac", awake: said.awake === true, locked: said.locked === true, hands: said.hands === true,
    has: { recipes: texts(said.has.recipes), apps: texts(said.has.apps), sites: texts(said.has.sites) },
    ...(typeof said.meet === "string" && said.meet.length <= 200 && { meet: said.meet }), ...(pact && { pact }), jobs, asks,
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
  const { list: _, part: __, recipe, ...rest } = job
  const lent = (url: string) => lend?.(mac.id, url)
  const picture = job.picture && lent(job.picture)
  return {
    ...farLine(rest, mac), ...(picture && { picture }), ...(recipe && { recipe: farId(mac.id, recipe) }), questions: job.questions.map(ask => farAsk(ask, mac)),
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

const NAMED: Partial<Record<keyof Commands, string[]>> = { like: ["id"], changeRecipe: ["id"], learn: ["remove"], changePromise: ["id"], steerPromise: ["id"], addPromise: ["id"], ask: ["after", "recipe"], promise: ["after", "recipe"] }

/** The Mac that holds what a command is about, when that is another one, and the command as that Mac takes it. */
export function farIn(details: unknown, command?: string): { mac: string; details: Record<string, unknown> } | undefined {
  if (!isRecord(details)) return
  const keys = NAMED[command as keyof Commands] ?? ["job", "question"]
  const mac = keys.map(key => farOf(details[key])?.mac).find(one => one !== undefined)
  if (mac !== undefined) return { mac, details: { ...details, ...Object.fromEntries(keys.flatMap(key => { const far = farOf(details[key]); return far ? [[key, far.id]] : [] })) } }
}

/** What another Mac answered names its own job: here that job is called by that Mac and its id. */
export const farGot = (got: unknown, mac: string): unknown =>
  isRecord(got) ? { ...got, ...(typeof got.job === "string" && { job: farId(mac, got.job) }), ...(typeof got.promise === "string" && { promise: farId(mac, got.promise) }), ...(typeof got.recipe === "string" && { recipe: farId(mac, got.recipe) }) } : got

export type Needs = { recipe?: { id: string; name: string }; apps: string[]; sites: string[] }
export const NOTHING: Needs = { apps: [], sites: [] }
export const needsOf = (recipe: Pick<Recipe, "id" | "name" | "needs"> | undefined): Needs =>
  recipe ? { recipe: { id: recipe.id, name: recipe.name }, apps: recipe.needs.apps, sites: recipe.needs.signedIn } : NOTHING
export const hasOf = (recipes: Pick<Recipe, "id" | "needs">[]): MacHas => ({
  recipes: recipes.map(recipe => recipe.id),
  apps: [...new Set(recipes.flatMap(recipe => recipe.needs.apps))],
  sites: [...new Set(recipes.flatMap(recipe => recipe.needs.signedIn))],
})

type Facts = Pick<MacLine, "id" | "name" | "main" | "here" | "reach" | "locked" | "running" | "has">
const cannot = (mac: Facts) => (mac.reach === "asleep" ? `${mac.name} is asleep` : `Pact can't reach ${mac.name}`)

/**
 * The Mac for a new ask, with no AI in it. A Mac counts when it is on, within reach and Pact is open there. A locked
 * one counts too: its Pact asks the person to unlock it, and never unlocks by itself.
 * forced: the person named the Mac for this one ask.
 */
export function pickMac(macs: Facts[], needs: Needs = NOTHING, forced?: string): { mac: string } | { no: string } {
  const lacks = (mac: Facts) => (needs.recipe && !mac.has.recipes.includes(needs.recipe.id) ? `${mac.name} doesn't have the recipe “${needs.recipe.name}”` : undefined)
  const why = (mac: Facts) => (mac.reach !== "here" ? cannot(mac) : lacks(mac))
  if (forced !== undefined) {
    const mac = macs.find(one => one.id === forced)
    if (!mac) return { no: "That Mac isn't one of yours any more. Pick another." }
    const no = why(mac)
    return no ? { no: `${no}, so it can't take this. Pick another Mac, or let Pact pick.` } : { mac: mac.id }
  }
  const able = macs.filter(mac => !why(mac))
  if (!able.length) return { no: `No Mac of yours can take this right now: ${macs.map(why).join(", ")}.` }
  const known = able.filter(mac => needs.apps.every(app => mac.has.apps.includes(app)) && needs.sites.every(site => mac.has.sites.includes(site)))
  const having = known.length ? known : able
  const unlocked = having.filter(mac => !mac.locked)
  const open = unlocked.length ? unlocked : having
  const fewest = Math.min(...open.map(mac => mac.running))
  const least = open.filter(mac => mac.running === fewest)
  const best = least.find(mac => mac.here) ?? least.find(mac => mac.main) ?? least.toSorted((a, b) => a.id.localeCompare(b.id))[0]!
  return { mac: best.id }
}

type Other = { name: string; here: boolean; paired?: number | undefined; card?: MacCard; shown: Map<string, unknown>; asks: ForMac["asks"]; watch: Map<string, number> }

export function openAllMacs(o: {
  later(ms: number, done: () => void): () => void
  main(): boolean
  mainName(): string | undefined
  card(): MacCard
  /** This Mac's own job/<id>, history/<n>/<search>, machine or now. */
  own(name: string): unknown
  /** Some of those are only worked out while somebody looks. */
  live(name: string, changed: () => void): () => void
  /** Something another Mac passed on, done here as the window of this Mac would. */
  run(what: string, details: Record<string, unknown>): Promise<unknown>
  toMain: { here(): boolean; ask<T>(what: string, details: unknown): Promise<T>; watch(name: string, heard: (value: unknown) => void): () => void }
  changed(name: string): void
  lend?: Lend
}) {
  const others = new Map<string, Other>()
  const waiting = new Map<number, { mac: string; done(got: unknown): void; fail(why: Error): void; off(): void }>()
  let ids = 0

  let fromMain: MacLine[] | undefined
  let me: string | undefined
  const begun = new Set<number>()
  let pushing: string[] = []
  const looking = new Map<string, () => void>()
  const pushed = new Map<string, string>()
  const viaMain = new Map<string, { value: unknown; users: number; stop(): void }>()

  const blank = (name: string): MacCard => ({ name, awake: false, locked: false, hands: false, has: { recipes: [], apps: [], sites: [] }, jobs: [], asks: [] })
  const self = () => (o.main() ? MAIN : me ?? ALONE)

  function lines(): MacLine[] {
    if (o.main()) {
      return [lineOf(MAIN, o.card(), { main: true, here: true }),
        ...[...others].map(([id, other]) => lineOf(id, other.card ?? blank(other.name), { gone: !other.here || !other.card, ...(other.paired !== undefined && { paired: other.paired }) })).sort((a, b) => a.name.localeCompare(b.name))]
    }
    const mine = lineOf(self(), o.card(), { here: true })
    const told = fromMain ?? [lineOf(MAIN, blank(o.mainName() ?? "Your main Mac"), { main: true, gone: true })]
    const rest = told.filter(mac => mac.id !== me).map(({ here: _, ...mac }): MacLine => (o.toMain.here() ? mac : { ...mac, reach: "away" }))
    return fromMain?.some(mac => mac.id === me) ? told.map(mac => (mac.id === me ? mine : rest.find(one => one.id === mac.id)!)) : [...rest, mine]
  }
  const elsewhere = () => lines().filter(mac => !mac.here)
  const nameOf = (mac: string) => lines().find(one => one.id === mac)?.name ?? "that Mac"

  function stir() {
    for (const name of ["myMacs", "allNow", "allHistory/", "job/", "at/", "macMachine/", "forMac", ...KEPT]) o.changed(name)
    for (const name of merged.keys()) follow(name)
  }

  function watchFar(mac: string, name: string): () => void {
    if (o.main()) {
      const other = others.get(mac)
      if (!other) return () => {}
      other.watch.set(name, (other.watch.get(name) ?? 0) + 1)
      o.changed("forMac")
      return () => {
        other.watch.set(name, Math.max(0, (other.watch.get(name) ?? 1) - 1))
        // Not at once: looked at again before that Mac noticed, it would never be sent again.
        o.later(LINGERS, () => {
          if (other.watch.get(name) !== 0) return
          other.watch.delete(name)
          other.shown.delete(name)
          o.changed("forMac")
        })
      }
    }
    const key = `at/${mac}/${name}`
    let via = viaMain.get(key)
    if (!via) {
      const mine = via = { value: undefined as unknown, users: 0, stop: () => {} }
      viaMain.set(key, mine)
      mine.stop = o.toMain.watch(key, value => { mine.value = value; stir() })
    }
    const watched = via
    watched.users++
    return () => {
      if (--watched.users) return
      watched.stop()
      viaMain.delete(key)
    }
  }
  const farValue = (mac: string, name: string): unknown => (o.main() ? others.get(mac)?.shown.get(name) : viaMain.get(`at/${mac}/${name}`)?.value)

  // A view over all the Macs follows each other Mac for as long as it is watched, and takes up a Mac that comes later.
  const merged = new Map<string, { of: string; macs: Map<string, () => void> }>()
  function follow(name: string) {
    const all = merged.get(name)
    if (!all) return
    const now = new Set(elsewhere().map(mac => mac.id))
    for (const [mac, stop] of all.macs) if (!now.has(mac)) { stop(); all.macs.delete(mac) }
    for (const mac of now) if (!all.macs.has(mac)) all.macs.set(mac, watchFar(mac, all.of))
  }
  function live(name: string, of: string): () => void {
    merged.set(name, { of, macs: new Map() })
    follow(name)
    return () => {
      for (const stop of merged.get(name)?.macs.values() ?? []) stop()
      merged.delete(name)
    }
  }

  function pass<T>(mac: string, what: keyof Commands, details: unknown): Promise<T> {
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
      const off = o.later(seconds(limits.app.macAnswerSeconds), () => settle(id, undefined, new Sorry(`${other.name} didn't answer. ${what === "update" ? "Try again." : "Look at the job before you try again."}`)))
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
    const tell = (name: string, value: unknown, details: Commands["macTells"][0]) => {
      const now = JSON.stringify(value) ?? "null"
      if (pushed.get(name) === now) return
      pushed.set(name, now)
      void o.toMain.ask("macTells", details).catch(() => {
        if (pushed.get(name) !== now) return
        pushed.delete(name)
        o.later(AGAIN, push)
      })
    }
    const card = o.card()
    tell("", card, { card })
    for (const name of pushing) {
      const all = o.own(name) ?? null
      tell(name, all, { shows: { name, all } })
    }
  }

  return {
    lines, self, nameOf, pass,
    /** A change on this Mac: to its jobs, to whether it is locked or asleep, or to its line to the main Mac. */
    stir() { stir(); push() },
    views: {
      myMacs: (): Seen["myMacs"] => ({ macs: lines(), self: self() }),
      allNow: (): Seen["allNow"] => mergeNow(o.own("now") as Seen["now"], elsewhere()),
      allHistory(name: string): Seen[`allHistory/${string}`] | null {
        const of = `history/${name.slice(name.indexOf("/") + 1)}`
        const own = o.own(of) as Seen[`history/${string}`] | null
        if (!own) return null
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
      at(name: string): unknown {
        const [, mac = "", ...rest] = name.split("/")
        const of = rest.join("/")
        if (!o.main() || !relayed(of)) return null
        return mac === MAIN ? o.own(of) ?? null : farValue(mac, of) ?? null
      },
      liveAt(_: () => void, name: string): () => void {
        const [, mac = "", ...rest] = name.split("/")
        const of = rest.join("/")
        if (!o.main() || !relayed(of)) return () => {}
        return mac === MAIN ? o.live(of, () => o.changed(name)) : watchFar(mac, of)
      },
      machine(name: string): Machine | null | undefined {
        const mac = lines().find(one => one.id === name.slice("macMachine/".length))
        if (!mac || mac.here || !mac.display) return null // one that says nothing of its display has an older Pact, and never answers this
        return farValue(mac.id, "machine") as Machine | null | undefined ?? undefined
      },
      liveMachine: (_: () => void, name: string) => watchFar(name.slice("macMachine/".length), "machine"),
      forMac: (): Record<string, ForMac> | null => (o.main() ? Object.fromEntries([...others].map(([id, other]) => [id, { asks: other.asks, watch: [...other.watch.keys()] }])) : null),
    },

    /** On the main Mac: the Macs paired with it, and which of them are on its line now. */
    present(list: { id: string; name: string; here: boolean; paired?: number }[]) {
      const now = new Map(list.map(one => [one.id, one]))
      for (const [id, other] of others) {
        const one = now.get(id)
        if (one?.here) continue
        for (const [ask, asked] of waiting) if (asked.mac === id) settle(ask, undefined, new Sorry(`Pact can't reach ${other.name} right now.`))
        other.here = false
        if (!one) others.delete(id)
      }
      for (const one of list) {
        const other: Other = others.get(one.id) ?? { name: one.name, here: false, shown: new Map(), asks: [], watch: new Map() }
        others.set(one.id, other)
        other.here = one.here
        other.paired = one.paired
      }
      stir()
    },
    /** On the main Mac: what another Mac of the person says of itself, shows of a job, or answers. */
    told(from: string, said: Commands["macTells"][0]) {
      const other = others.get(from)
      if (!other || !isRecord(said)) return
      if ("card" in said) {
        const card = readCard(said.card)
        if (card) other.card = card
      } else if ("shows" in said && isRecord(said.shows) && typeof said.shows.name === "string") {
        if (other.watch.has(said.shows.name)) other.shown.set(said.shows.name, said.shows.all ?? null)
      } else if ("did" in said && isRecord(said.did) && typeof said.did.id === "number") {
        if (waiting.get(said.did.id)?.mac !== from) return
        return settle(said.did.id, said.did.got, said.did.ok === true ? undefined : new Sorry(text(said.did.why, 500) || `${other.name} said no.`))
      }
      stir()
    },
    /** On the main Mac: one Mac of the person asks something of another, or of this one. */
    async onMac(from: string, details: Commands["onMac"][0]): Promise<unknown> {
      const { mac, do: what, with: more } = Object(details) as Partial<Commands["onMac"][0]>
      if (typeof mac !== "string" || !mayPass(what, more) || mac === from) throw new Sorry("Pact didn't understand that.")
      if (!o.main()) throw new Sorry("This isn't your main Mac any more.")
      return pass(mac, what, more)
    },

    /** On another Mac: the main Mac's list of the person's Macs. */
    heardMacs(view: unknown) {
      const macs = isRecord(view) && Array.isArray(view.macs) ? view.macs as MacLine[] : undefined
      if (!macs) return
      fromMain = macs
      me = macs.find(mac => mac.here)?.id
      stir()
    },
    /** On another Mac: what the main Mac wants done here, and which of this Mac's jobs it wants to see. */
    heardForMac(slice: unknown) {
      if (!isRecord(slice) || !Array.isArray(slice.asks) || !Array.isArray(slice.watch)) return
      const asks = slice.asks as ForMac["asks"]
      for (const id of begun) if (!asks.some(ask => ask.id === id)) begun.delete(id)
      for (const ask of asks) {
        if (begun.has(ask.id)) continue
        begun.add(ask.id)
        const did = (ok: boolean, more: object) => void o.toMain.ask("macTells", { did: { id: ask.id, ok, ...more } }).catch(() => {})
        const able = mayPass(ask.do, ask.with)
        void (able ? o.run(ask.do, ask.with as Record<string, unknown>) : Promise.reject(new Sorry("Pact didn't understand that."))).then(got => did(true, { got: got ?? null }), error => did(false, { why: words(error) }))
      }
      pushing = (slice.watch as unknown[]).filter((name): name is string => typeof name === "string" && relayed(name))
      for (const [name, stop] of looking) if (!pushing.includes(name)) { stop(); looking.delete(name) }
      for (const name of pushing) if (!looking.has(name)) looking.set(name, o.live(name, push))
      for (const name of pushed.keys()) if (name && !pushing.includes(name)) pushed.delete(name)
      push()
    },
    /** On another Mac: its line to the main Mac is new, so the main Mac has nothing from it yet. */
    close() {
      for (const stop of looking.values()) stop()
      looking.clear()
    },
    lineBack() {
      pushed.clear()
      begun.clear()
      push()
    },
  }
}
