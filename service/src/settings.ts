import { createHash } from "node:crypto"
import pack from "../../package.json" with { type: "json" }
import { canon } from "../../engine/src/canon.ts"
import type { Limits } from "../../engine/src/types.ts"
import type { Commands, Like, MacStamp, Me, Settings, Stopped, Switches } from "./contract.ts"
import type { Hands } from "./hands.ts"
import { newId, type Keyring } from "./keys.ts"
import { likeShown, likesShown, MOST_TITLE, MOST_WHERE, placeNamed } from "./likes.ts"
import { fits, Sorry, type Handlers } from "./line.ts"
import type { MeKept, Private } from "./private.ts"
import { Refused, type Ledger } from "./record.ts"
import { spokenShape } from "./spoken.ts"
import type { Views } from "./views.ts"

const euro = "AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" ")
const byRegion: Record<string, string> = Object.fromEntries([
  ..."US:USD NZ:NZD AU:AUD GB:GBP SG:SGD JP:JPY CN:CNY HK:HKD TW:TWD KR:KRW IN:INR ID:IDR MY:MYR TH:THB VN:VND PH:PHP CA:CAD CH:CHF SE:SEK NO:NOK DK:DKK PL:PLN CZ:CZK HU:HUF RO:RON TR:TRY BR:BRL MX:MXN AR:ARS CL:CLP CO:COP ZA:ZAR AE:AED SA:SAR IL:ILS RU:RUB UA:UAH NG:NGN KE:KES EG:EGP PK:PKR BD:BDT LK:LKR".split(" ").map(pair => pair.split(":")),
  ...euro.map(region => [region, "EUR"]),
])

const perDollar: Record<string, number> = {
  JPY: 100, KRW: 1000, IDR: 10000, VND: 20000, INR: 50, PHP: 50, THB: 30, TWD: 30, HUF: 300, CLP: 1000, COP: 4000, ISK: 100, ARS: 1000,
  CNY: 5, HKD: 5, MYR: 5, BRL: 5, MXN: 20, ZAR: 20, TRY: 40, RUB: 100, SEK: 10, NOK: 10, DKK: 5, CZK: 20, PLN: 5, ILS: 5, AED: 5, SAR: 5, EGP: 50, NGN: 1000, PKR: 200, BDT: 100, LKR: 300, UAH: 40,
}
export const firstLimit = (currency: string) => 100_00 * (perDollar[currency] ?? 1)

/** From what macOS calls the person's locale, such as "en_NZ" or "en_US@currency=CHF". */
export function currencyOf(locale: string): string {
  const chosen = /currency=([A-Za-z]{3})/.exec(locale)?.[1]
  if (chosen) return chosen.toUpperCase()
  const region = /rg=([a-z]{2})zzzz/.exec(locale)?.[1]?.toUpperCase() ?? /[_-]([A-Z]{2})(?![a-z])/.exec(locale)?.[1]
  return byRegion[region ?? ""] ?? "USD"
}

type Check = (value: unknown) => boolean
const bool: Check = value => typeof value === "boolean"
const whole: Check = value => Number.isSafeInteger(value) && (value as number) >= 0
const text = (most: number): Check => value => typeof value === "string" && value.trim().length > 0 && value.length <= most
const oneOf = (...values: string[]): Check => value => values.includes(value as string)
const list = (item: Check): Check => value => Array.isArray(value) && value.length <= 200 && value.every(item)
const only = (value: unknown, shape: Record<string, Check>): boolean =>
  typeof value === "object" && value !== null && !Array.isArray(value) && Object.entries(value).every(([key, part]) => Object.hasOwn(shape, key) && shape[key]!(part))

const meShape = { name: text(100), avatar: oneOf("fire", "water", "grass"), pact: text(60), setUp: oneOf("avatar", "ai", "switches", "floating", "done") }
const settingsShape = { theme: oneOf("light", "dark", "system"), stillness: bool, largerText: bool, readAloud: bool, record: bool, offerRecipes: bool, displayOn: bool, floating: bool,
  floatingAt: (value: unknown) => Array.isArray(value) && value.length === 2 && value.every(share => typeof share === "number" && share >= 0 && share <= 1),
  floatingKeys: (value: unknown) => typeof value === "string" && /^(?:(?:ctrl|alt|shift|cmd)\+)*[^\s+]{1,20}$/.test(value),
}
const freeShape = { what: oneOf("book", "send", "delete", "share", "sign_in"), where: text(200), until: whole }
const limitsShape = {
  currency: (value: unknown) => typeof value === "string" && /^[A-Z]{3}$/.test(value),
  freeCents: whole, oneCents: whole, monthCents: whole, messages: oneOf("draft", "ask", "people", "never"),
  people: list(text(200)), off: list(text(200)),
  free: list(value => only(value, freeShape) && "what" in (value as object) && "until" in (value as object)),
}
function checked<T>(value: T, shape: Record<string, Check>): T {
  if (!only(value, shape)) throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
  return value
}

const firstSettings: Settings = { theme: "system", stillness: false, largerText: false, readAloud: false, record: true, offerRecipes: true }

/** Settings stored by an earlier version may hold a key that is gone. The rest is kept. */
export const settingsNow = (stored: Settings): Settings =>
  Object.fromEntries(Object.entries(stored).filter(([key]) => Object.hasOwn(settingsShape, key))) as Settings

export function openSettings(o: {
  record: Ledger; private: Private; hands: Hands; views: Views; keys: Keyring; now: () => number
  firstName: () => string; macName: () => string; currency: () => string
  later?: (ms: number, done: () => void) => () => void
  second?: () => { name: string; here: boolean } | undefined
  resetKey?: () => void
  newer?: () => string | undefined
  updates?: () => boolean
}): {
  handlers: Partial<Handlers>; onPause(listen: (on: boolean) => void): () => void; stamp(): MacStamp; limitsPutBack(): boolean
  /** Whether Pact opens at login. undefined: not known here. */
  login(): boolean | undefined
  limits(details: Commands["limits"][0], from?: string): Promise<void>
  second(): Limits["second"]
  setSecond(second: Limits["second"]): void
  onSecond(listen: () => void): () => void
} {
  const { record, private: store, hands, views, keys } = o
  const paused = new Set<(on: boolean) => void>()
  let switches: Switches = { see: false, click: false, mic: false }
  let login: boolean | undefined
  let awake = true

  if (!store.get("me", "me")) store.put("me", "me", { name: o.firstName().slice(0, 100), avatar: "fire", pact: "Pact", setUp: "avatar", paused: false })
  const stored = store.get("settings", "settings")
  if (!stored) store.put("settings", "settings", firstSettings)
  else if (Object.keys(stored).some(key => !Object.hasOwn(settingsShape, key))) store.put("settings", "settings", settingsNow(stored))
  if (!store.get("limits", "limits")) {
    const currency = o.currency(), one = firstLimit(currency)
    setLimits({ currency, freeCents: 0, oneCents: one, monthCents: one * 5, messages: "ask", people: [], off: [], free: [] })
  }

  // 0.1 kept the name of the job, which outlived the job
  for (const { from, ...like } of store.list("like")) {
    if (from === undefined) continue
    const job = store.list("job").find(one => one.title === from)?.id
    store.put("like", like.id, { ...like, ...(job && { job }) })
  }

  // What is used is what they last signed. Anything else was changed from outside Pact.
  let putBack = false
  function prove() {
    const signed = record.entries(record.own).map(entry => entry.event.body).findLast(body => body.kind === "limits.set")
    if (signed?.kind !== "limits.set" || canon(store.get("limits", "limits")) === canon(signed.limits)) return
    store.put("limits", "limits", structuredClone(signed.limits))
    putBack = true
  }
  prove()

  const me = () => store.get("me", "me")!
  const printed = () => createHash("sha256").update(keys.pact.key).digest("hex").slice(0, 12).toUpperCase().replace(/(.{4})(?=.)/g, "$1 ")

  const changedSecond = new Set<() => void>()
  function setLimits(limits: Limits) {
    record.write(record.own, "person", { kind: "limits.set", limits })
    store.put("limits", "limits", limits)
  }

  function setSecond(second: Limits["second"]) {
    const { second: _, ...rest } = store.get("limits", "limits")!
    setLimits({ ...rest, ...(second && { second }) })
    views.changed("limits")
    views.changed("me")
    for (const listen of changedSecond) listen()
  }

  function stricter(details: Record<string, unknown>) {
    const now = store.get("limits", "limits")!.second
    if (!now) return !Object.hasOwn(details, "second")
    if (Object.hasOwn(details, "currency") && details.currency !== store.get("limits", "limits")!.currency) return false
    if (!Object.hasOwn(details, "second")) return true
    const next = Object(details.second) as Record<string, unknown>
    return Object.keys(next).length === 3 && next.from === now.from && next.key === now.key && whole(next.cents) && (next.cents as number) <= now.cents
  }

  let apps: { name: string; bundle: string }[] = []
  const sameApp = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
  async function lookForApps() {
    try { apps = (await hands.ask("apps", {}, { ms: 5000 })).apps.map(({ name, bundle }) => ({ name, bundle })) } catch { return false }
    views.changed("limits")
    return true
  }
  async function offAs(off: string[], before: string[]): Promise<string[]> {
    const added = off.filter(one => !before.includes(one))
    if (!added.length || !await lookForApps()) return off
    return [...new Set(off.map(one => {
      if (!added.includes(one)) return one
      const app = apps.find(app => sameApp(app.bundle, one) || sameApp(app.name, one) || sameApp(`${app.name}.app`, one))
      if (!app && !one.includes(".")) throw new Sorry("Pact found no app with that name on this Mac. For a website, enter its address.")
      return app?.bundle ?? one
    }))]
  }

  async function changeLimits(details: Commands["limits"][0], from?: string) {
    for (const [list, what] of [[details?.people, "That name"], [details?.off, "That address"]] as const) {
      if (Array.isArray(list)) for (const one of list) fits(one, 200, what)
    }
    const before = store.get("limits", "limits")!
    if (Array.isArray(details?.off) && details.off.every(one => typeof one === "string")) details = { ...details, off: await offAs(details.off, before.off) }
    const raised = (["freeCents", "oneCents", "monthCents"] as const).some(which => typeof details?.[which] === "number" && details[which] > before[which])
    const wider = from !== undefined && (raised || !stricter(Object(details)))
    const { second, spoken, ...rest } = Object(details) as Record<string, unknown>
    if (spoken !== undefined && spoken !== null && !spokenShape(spoken)) throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
    const { spoken: said, ...kept } = store.get("limits", "limits")!
    const aloud = spoken === undefined ? said : spoken === null ? undefined : { cents: spoken.cents, also: [...spoken.also] }
    const limits = { ...kept, ...checked(rest, limitsShape), ...(aloud && { spoken: aloud }) } as Limits
    if (second === undefined) setLimits(limits)
    else {
      const now = limits.second, next = Object(second) as Record<string, unknown>
      if (second !== null && !(now && next.from === now.from && next.key === now.key && whole(next.cents))) throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
      const { second: _, ...without } = limits
      setLimits({ ...without, ...(second !== null && { second: { ...now!, cents: next.cents as number } }) })
      views.changed("me")
      for (const listen of changedSecond) listen()
    }
    if ((details as { currency?: unknown }).currency !== undefined) views.changed("me")
    if (wider) record.write(record.own, "person", { kind: "wider.asked", what: "limits", from })
  }

  function passport() {
    if (record.state(record.own).passports[keys.pact.id]?.avatar === me().avatar) return
    const ai = store.list("ai").find(one => one.state === "in use")?.name ?? ""
    record.write(record.own, "person", { kind: "passport.added", passport: { pact: keys.pact.id, person: keys.person.id, key: keys.pact.key, avatar: me().avatar, ai } })
  }

  views.provide("me", (): Me => {
    const { paused: stopped, pausedAt: _, ...rest } = me()
    const second = o.second?.(), newer = o.newer?.()
    return { ...rest, ...(second && !second.here && { lost: second.name }), you: "mine", paused: stopped, switches, ...(login !== undefined && { login }), print: printed(), currency: store.get("limits", "limits")!.currency, mac: { id: keys.person.device, name: hands.mac?.name || o.macName(), awake, hands: hands.here, mouse: true as const, version: pack.version, ...(newer && { newer }), ...(o.updates?.() && { updates: true as const }) } }
  })
  views.provide("settings", () => store.get("settings", "settings"))
  views.provide("likes", (): Like[] => likesShown(store))
  views.provide("like/", name => likeShown(store, name.slice("like/".length)))
  const month = (next = 0) => {
    const at = new Date(o.now())
    return new Date(at.getFullYear(), at.getMonth() + next, 1).getTime()
  }
  let turned: (() => void) | undefined
  views.provide("limits", () => {
    const limits = store.get("limits", "limits")!
    const stopped: Stopped[] = store.list("job").flatMap(job => store.list("step", job.id).flatMap(step =>
      step.state === "refused" ? [{ at: step.at, job: job.id, jobTitle: job.title, words: step.reason ?? step.words }] : []))
    const second = o.second?.()
    const offNames = Object.fromEntries(limits.off.flatMap(one => { const app = apps.find(app => sameApp(app.bundle, one)); return app ? [[one, app.name]] : [] }))
    return { ...limits, ...(second && { secondName: second.name, ...(!second.here && { secondLeft: true as const }) }), ...(limits.off.length && { offNames }), usedCents: record.spent(limits.currency, month()), stopped: stopped.sort((a, b) => b.at - a.at).slice(0, 20) }
  }, changed => {
    // no timer waits longer than 24 days
    let cancel = () => {}
    const wait = () => {
      cancel()
      cancel = o.later?.(Math.min(month(1) - o.now(), 2 ** 31 - 1), () => { changed(); wait() }) ?? cancel
    }
    wait()
    turned = () => { changed(); wait() }
    return () => { cancel(); turned = undefined }
  })

  const show = () => views.changed("me")
  hands.onHere(here => {
    awake = true
    show()
    if (here && store.get("limits", "limits")!.off.length) void lookForApps()
    if (here) hands.ask("switches", {}).then(now => { switches = { see: now.see, click: now.click, mic: now.mic }; show() }, () => {})
    const keys = store.get("settings", "settings")!.floatingKeys
    if (here && keys) hands.ask("shortcut", { keys }).catch(error => console.error(`Pact didn't get its shortcut: ${error instanceof Error ? error.message : "unknown"}`))
    if (here) hands.ask("login", {}).then(now => { login = now.on; show() }, () => {})
  })
  hands.onTold(told => {
    if (told.told === "switches") switches = { see: told.see, click: told.click, mic: told.mic }
    else if (told.told === "awake") {
      awake = told.awake && !told.locked
      turned?.() // a timer stands still while the Mac sleeps
    }
    else return
    show()
  })

  const handlers: Partial<Handlers> = {
    async me(details) {
      fits(details?.name, 100, "That name")
      fits(details?.pact, 60, "That name")
      const change = checked(details, meShape) as Partial<MeKept>
      const next = { ...me(), ...change }
      next.name = next.name.trim()
      next.pact = next.pact.trim()
      store.put("me", "me", next)
      if (next.setUp === "done") passport()
    },
    async settings(details) {
      const orNone = (check: Check): Check => value => value === null || check(value)
      const change = checked(details, { ...settingsShape, floatingAt: orNone(settingsShape.floatingAt), floatingKeys: orNone(settingsShape.floatingKeys) })
      const keys = change.floatingKeys
      // The Mac says first whether it lets Pact have them.
      if (keys !== undefined) await hands.ask("shortcut", { keys })
      const next = { ...store.get("settings", "settings")!, ...change }
      store.put("settings", "settings", Object.fromEntries(Object.entries(next).filter(([, value]) => value !== null)) as Settings)
    },
    limits: details => changeLimits(details),
    async like(details) {
      fits(details?.where, MOST_WHERE, "That name")
      fits(details?.title, MOST_TITLE, "That name")
      const orNone = (check: Check): Check => value => value === null || check(value)
      const { id, words, where, title, keep } = checked(details, { keep: value => value === true, id: text(100), words: orNone(text(Infinity)), where: orNone(text(MOST_WHERE)), title: orNone(text(MOST_TITLE)) })
      const old = id === undefined ? undefined : store.get("like", id)
      if ((id === undefined ? typeof words !== "string" : !old)) throw new Sorry("Pact no longer remembers that.")
      if (words === null) {
        store.remove("noteUse", old!.id)
        return store.remove("like", old!.id)
      }
      const { where: _, title: __, ...rest } = old ?? { id: newId(), words: "", at: o.now() }
      const place = where === undefined ? old?.where : where === null ? undefined : placeNamed(where)
      const named = title === undefined ? old?.title : title === null ? undefined : title.trim()
      const like = { ...rest, ...(words !== undefined && { words: words.replace(/\r\n?/g, "\n").trim() }), ...(place && { where: place }), ...(named && { title: named }), ...(keep && { keep }) }
      store.put("like", like.id, like)
    },
    async switch(details) {
      const { which } = checked(details, { which: oneOf("see", "click", "mic") })
      await hands.ask("openSwitch", { which })
    },
    async login(details) {
      const { on } = checked(details, { on: bool })
      login = (await hands.ask("login", { on: on === true })).on
      show()
    },
    async pause(details) {
      const { on, at: said } = checked(details, { on: bool, at: whole })
      const before = me().pausedAt ?? 0, at = said ?? Math.max(o.now(), before + 1)
      if (typeof on !== "boolean") throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
      // What was said elsewhere can come late. What was said after it stays.
      if (at <= before) return
      // Stopping reaches whoever runs the jobs first, even if nothing can be written. Going on again is written first.
      const news = me().paused !== on
      const tell = () => { for (const listen of paused) listen(on) }
      if (news && on) tell()
      passport()
      const body = { kind: on ? "passport.paused" : "passport.resumed" } as const
      const differs = (log: string) => {
        const passport = record.state(log).passports[keys.pact.id]
        return !!passport && passport.paused !== on
      }
      // Only what doesn't say it yet, so asking again finishes what a failure left.
      if (differs(record.own)) record.write(record.own, "person", body)
      for (const job of store.list("job")) {
        if (job.state === "done" || job.state === "stopped" || job.state === "failed" || !differs(job.id)) continue
        try { record.write(job.id, "person", body) } catch (error) { if (!(error instanceof Refused)) throw error }
      }
      store.put("me", "me", { ...me(), paused: on, pausedAt: at })
      if (news && !on) tell()
    },
    async resetPassport(details) {
      checked(details, {})
      if (!o.resetKey) throw new Sorry("Pact can’t reset the passport here.")
      if (store.list("job").some(job => job.state !== "done" && job.state !== "stopped" && job.state !== "failed")) throw new Sorry("Something is still going. Stop it or let it finish, then reset the passport.")
      const had = Object.hasOwn(record.state(record.own).passports, keys.pact.id)
      o.resetKey()
      if (had) passport()
      if (had && me().paused) record.write(record.own, "person", { kind: "passport.paused" })
      views.changed("me")
    },
  }

  return {
    limits: changeLimits,
    second: () => store.get("limits", "limits")!.second,
    setSecond,
    onSecond(listen: () => void) {
      changedSecond.add(listen)
      return () => void changedSecond.delete(listen)
    },
    handlers,
    stamp: () => ({ print: printed(), on: me().paused, at: me().pausedAt ?? 0 }),
    login: () => login,
    limitsPutBack() {
      prove()
      const was = putBack
      putBack = false
      return was
    },
    onPause(listen) {
      paused.add(listen)
      return () => { paused.delete(listen) }
    },
  }
}
