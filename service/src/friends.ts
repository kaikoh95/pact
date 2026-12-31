import { limits } from "../../engine/src/limits.ts"
import { canon } from "../../engine/src/canon.ts"
import { decide } from "../../engine/src/gate.ts"
import { meaningOf, type Thing } from "../../engine/src/meaning.ts"
import { showsTotal, toPay, written } from "../../engine/src/money.ts"
import type { Action, Act, Body, Device, Event, Id, Meaning, Money, Outcome, Reason, Result } from "../../engine/src/types.ts"
import type { Browser, Commands, Friend, Visit } from "./contract.ts"
import { openFingers } from "./fingers.ts"
import type { Control, Sight } from "./hand.ts"
import type { Hands } from "./hands.ts"
import type { Floor, Going, Jobs } from "./jobs.ts"
import { newId } from "./keys.ts"
import { Sorry, type Handlers } from "./line.ts"
import { clean, hideText, privateField, privateNames } from "./private-fields.ts"
import type { Private } from "./private.ts"
import { counted, notPaid } from "./paid.ts"
import type { Reach } from "./reach.ts"
import { shown } from "./tools.ts"
import { touchPrint } from "./touched.ts"
import { seenBy, type Seen } from "./viewing.ts"
import type { Ledger } from "./record.ts"
import type { Views } from "./views.ts"

const NOT_UNDERSTOOD = "Pact couldn't use that. Check what you entered and try again."
const LONGEST = limits.job.visitMinutes
const LINE_GONE = 60_000
const CANT_READ = "Pact couldn't read the window just now. Try again."
const SETTLE = 1500

type Why = "time" | "owner" | "left"
// whole: the owner shows them the whole screen. Never kept: it ends with the visit, and with a restart
type Guest = { id: Id; job: Id; name: string; may: "watch" | "control"; until: number; grant: Id; keep: boolean; whole?: boolean; lost?: (() => void) | undefined }
export type Door = { list(): Browser[]; end(id: string): void; onChange(listen: () => void): () => void }
type Invited = { what: "friend"; job: string; may: "watch" | "control"; minutes: number; name?: string; keep?: true }

const hostOf = (url: string | undefined) => (url === undefined || !URL.canParse(url) ? undefined : new URL(url).hostname || undefined)
const contains = ([x, y, w, h]: Control["at"], [px, py]: [number, number]) => px >= x && px <= x + w && py >= y && py <= y + h
export const under = (sight: Sight, [x, y]: [number, number]): Control | undefined => {
  const [, , width, height] = sight.window.frame
  const point: [number, number] = [x * width, y * height]
  return sight.controls.filter(control => contains(control.at, point)).sort((a, b) => a.at[2] * a.at[3] - b.at[2] * b.at[3])[0]
}

export { touchPrint }

export const whatShows = (now: { owner: boolean; keep: boolean }): "owner" | "picture" => (now.owner && !now.keep ? "owner" : "picture")

export function openFriends(o: {
  record: Ledger; jobs: Jobs; hands: Hands; views: Views; private: Private
  now(): number; later(ms: number, done: () => void): () => void
}) {
  const { record, jobs, hands, views } = o
  const floor = (jobs as unknown as { floor: Floor }).floor
  const guests = new Map<Id, Guest>()
  const held = new Map<Id, Id>()
  const whys = new Map<Id, Why>()
  let door: Door | undefined
  let n = 0

  const owner = () => o.private.get("me", "me")!
  const only = () => `Only ${owner().name} can do that.`
  const tick = () => {
    n++
    views.changed("visit")
    views.changed("friends")
  }
  const logged = (what: string, error: unknown) => console.error(`Pact couldn't ${what}: ${error instanceof Error ? error.name : "unknown"}`)

  function shows(guest: Guest): Visit["shows"] {
    const going = floor.job(guest.job)
    if (!going || seen(guest).picture === "nothing") return "nothing"
    if (jobs.typing(guest.job)) return "private"
    return whatShows({ owner: going.you && !held.has(guest.job), keep: guest.keep })
  }

  const seen = (guest: Guest): Seen => seenBy(jobs, guest.whole ? "shown" : "guest", guest.job)

  function visit(id: Id): Visit | null {
    const guest = guests.get(id)
    if (!guest) return null
    const { name, avatar } = owner()
    const holder = held.get(guest.job), going = floor.job(guest.job)
    let wait = false
    try { wait = record.state(guest.job).guests[id]?.wait === true } catch { /* the record is gone: so is the visit, soon */ }
    return {
      id, owner: { name, avatar }, job: guest.job, may: guest.may, until: guest.until,
      control: holder === id ? "you" : holder !== undefined ? "other" : going?.you ? "owner" : "pact", wait,
      ...(holder !== undefined && holder !== id && guests.has(holder) && { who: guests.get(holder)!.name }),
      shows: shows(guest), ...(seen(guest).picture === "screen" && { whole: true as const }), asks: floor.questions.of(guest.job) !== undefined,
    }
  }

  function friends(): { list: Friend[] } {
    const listed = door?.list() ?? []
    return {
      list: [...guests.values()].flatMap(guest => {
        const browser = listed.find(one => one.id === guest.id)
        if (!browser) return []
        let wait = false
        try { wait = record.state(guest.job).guests[guest.id]?.wait === true } catch { /* as above */ }
        return [{ ...browser, name: guest.name, job: guest.job, may: guest.may, until: guest.until, control: held.get(guest.job) === guest.id, wait, keep: guest.keep, whole: guest.whole === true }]
      }),
    }
  }

  views.provide("visit", () => ({ n }))
  views.provide("friends", friends)
  const offWrite = record.onWrite(log => { for (const guest of guests.values()) if (guest.job === log) return tick() })

  const live = (job: Id): Going => {
    const going = floor.job(job)
    if (!going || going.end) throw new Sorry("That job has ended.")
    return going
  }

  function grab(going: Going, id: Id) {
    held.set(going.id, id)
    going.you = true
    going.taken = { n: going.taken.n + 1, why: "taken" }
    delete going.spot
    floor.questions.withdraw(going.id, "taken", question => question.id !== going.offer && question.id !== going.closing)
    floor.save(going)
    tick()
  }

  function release(job: Id): boolean {
    return held.delete(job)
  }

  function over(guest: Guest, why: Why) {
    guests.delete(guest.id)
    guest.lost?.()
    if (held.get(guest.job) === guest.id) release(guest.job)
    try {
      record.write(guest.job, why === "owner" ? "person" : "gate", { kind: "guest.ended", guest: guest.id, why })
    } catch (error) { logged("write down that a visit ended", error) }
    const going = floor.job(guest.job)
    if (going) floor.save(going)
  }

  function sweep() {
    if (!door) return
    const listed = door.list()
    for (const guest of [...guests.values()]) {
      const browser = listed.find(one => one.id === guest.id)
      if (!browser) {
        const why = whys.get(guest.id) ?? (o.now() >= guest.until ? "time" : "owner")
        whys.delete(guest.id)
        over(guest, why)
      } else if (held.get(guest.job) === guest.id && !browser.here) {
        guest.lost ??= o.later(LINE_GONE, () => {
          guest.lost = undefined
          if (guests.has(guest.id) && !door!.list().find(one => one.id === guest.id)?.here) leave(guest, "left")
        })
      } else if (guest.lost) {
        guest.lost()
        guest.lost = undefined
      }
    }
    tick()
  }

  function leave(guest: Guest, why: Why) {
    whys.set(guest.id, why)
    door?.end(guest.id)
    if (guests.has(guest.id)) sweep()
  }

  const offEnded = jobs.onEnded(job => { for (const guest of [...guests.values()]) if (guest.job === job) leave(guest, "time") })

  function ownerUsed() {
    for (const job of held.keys()) {
      const going = floor.job(job)
      if (!going || !release(job)) continue
      going.you = false
      try { floor.take(going, "touched") } catch (error) {
        going.you = true
        logged("write down that they took over", error)
      }
    }
    tick()
  }
  const offTold = hands.onTold(told => { if (told.told === "theirs" && told.how === "use") ownerUsed() })
  const offLocked = jobs.onLocked(tick), offDesktop = jobs.onDesktop(tick)

  function their<K extends Body["kind"]>(signed: unknown, guest: Guest, kind: K): Event<Extract<Body, { kind: K }>> {
    const event = Object(signed) as Partial<Event>
    const by = Object(event.by) as { as?: unknown; id?: unknown; pact?: unknown }
    if (event.log !== guest.job || by.as !== "guest" || by.id !== guest.id || by.pact !== undefined || Object(event.body).kind !== kind) throw new Sorry("That wasn't signed by this browser.")
    return event as Event<Extract<Body, { kind: K }>>
  }

  function settle(job: Id, id: Id, meaning: Meaning): { outcome: Outcome; reason: Reason } {
    if (meaning !== "look" && meaning !== "harmless") record.seal(job)
    // nobody the owner picked is sent to by a friend without asking
    const { outcome, reason, also } = decide(record.state(job), id, { limits: { ...floor.limits(), people: [] }, spentCents: floor.spent() }, o.now())
    record.write(job, "gate", { kind: "action.decided", action: id, outcome, reason, ...(also && { also }) })
    return { outcome, reason }
  }

  async function ownersYes(guest: Guest, id: Id, reason: Reason, title: string, lines: string[]): Promise<"yes" | "no" | "gone"> {
    const over = reason === "over_limit" || reason === "over_month"
    const body = (yes: boolean) => ({ kind: "action.answered" as const, action: id, yes, ...(yes && over && { over: true }) })
    const sign = { log: guest.job, action: id, asked: record.state(guest.job).deeds[id]!.hash, ...(over && { over: true as const }) }
    const asked = floor.questions.ask(guest.job, { kind: "yes", title, lines, yes: "Go ahead", no: "Not now", sign }, {
      heard: ({ yes, signed, from }: { yes: boolean; signed?: Event; from?: Device }) => {
        if (from) {
          if (!signed || canon(signed.body) !== canon(body(yes)) || signed.by.as !== "person" || signed.by.device !== from.id) throw new Sorry("That answer wasn't signed by this browser.")
          if (!record.state(guest.job).devices.some(device => device.id === from.id)) record.write(guest.job, "person", { kind: "device.added", device: from })
          record.add(guest.job, signed)
        } else record.write(guest.job, "person", body(yes))
        record.seal(guest.job)
      },
    })
    tick()
    const reply = await asked.reply
    tick()
    return "gone" in reply ? "gone" : reply.yes ? "yes" : "no"
  }

  async function gated(guest: Guest, event: Event<Extract<Body, { kind: "touch.made" }>>, act: Act, pick: (sight: Sight) => Control | undefined, perform: () => Promise<void>) {
    const going = live(guest.job), job = guest.job
    const { window } = seenBy(jobs, "guest", job)
    if (window === undefined) throw new Sorry("This job has no window open.")
    record.add(job, event)
    let sight: Sight
    try { sight = clean(await hands.ask("see", { window, settle: 0, blank: privateNames })) } catch { throw new Sorry(CANT_READ) }
    const control = pick(sight)
    // what is private is the owner's alone to type
    if (act === "type" && control && (control.secret || privateField(control))) throw new Sorry(only())
    const site = hostOf(sight.window.url), where = { app: sight.window.bundle, ...(site && { site }) }, place = site ?? sight.window.app
    const fields = sight.controls.filter(one => one.role === "field").map(one => `${one.name} ${one.near ?? ""}`)
    const thing: Thing = {
      act, app: where.app, ...(site && { site }), page: [...sight.words, ...fields],
      ...(control && { control: { role: control.role, name: control.name, search: control.search, many: control.many, opens: control.opens, secret: control.secret || !!privateField(control) } }),
    }
    let meaning = meaningOf(thing).meaning
    const currency = floor.limits().currency
    let money: Money | undefined
    if (meaning === "pay" || (meaning === "book" && showsTotal(sight.words))) {
      money = toPay(control?.name ?? "", sight.words, currency)
      if (!money) meaning = "pay" // a price that can't be read is asked about
    }
    const name = hideText(control?.name || control?.near || "").replace(/\s+/g, " ").slice(0, 60)
    const id = newId()
    const action: Action = {
      id, grant: guest.grant, act, meaning, where, ...(money && { money }),
      what: floor.store.keep(JSON.stringify([act, where.app, site ?? "", control?.role ?? "", control?.name ?? ""]), job), touch: event.body.touch,
    }
    record.write(job, "gate", { kind: "action.asked", action })
    const words = act === "type" ? "Typing" : name || "Something on the page"
    floor.store.put("step", id, { id, words, who: "friend", at: o.now(), state: "asked", app: sight.window.app, ...(site && { site }) }, job)
    const step = (state: "refused" | Result, reason?: string) => floor.store.put("step", id, { ...floor.store.get("step", id)!, state, ...(reason && { reason }) }, job)

    let verdict = settle(job, id, meaning)
    if (verdict.outcome === "ask") {
      const title = money ? `Let ${guest.name} pay ${written(money, currency)}?` : act === "type" ? `Let ${guest.name} type here?` : name ? `Let ${guest.name} press “${name}”?` : `Let ${guest.name} press this?`
      const said = await ownersYes(guest, id, verdict.reason, title, [`${guest.name} is in control`, place]), yes = said === "yes"
      // their no is theirs. A yes is weighed once more: the limits, the second yes and who has the window all still count
      verdict = yes ? settle(job, id, meaning) : { outcome: "refuse", reason: said === "no" ? "declined" : "person_in_control" }
      if (yes && verdict.outcome === "ask" && verdict.reason === "needs_second") {
        const deed = { id, reading: { ...(money && { money }), place } }
        let second = await jobs.secondYes(going, deed, going.cut.signal)
        while (second === "left") second = await jobs.secondYes(going, deed, going.cut.signal)
        verdict = second === "yes" || second === "no" ? settle(job, id, meaning) : { outcome: "refuse", reason: "needs_second" }
      }
      if (verdict.outcome === "ask" || !yes) {
        try {
          const now = record.state(job).deeds[id]
          if (now?.outcome !== "allow" && now?.outcome !== "refuse") record.write(job, "gate", { kind: "action.decided", action: id, outcome: "refuse", reason: verdict.reason })
        } catch (error) { logged("write down a refusal", error) }
        verdict = { outcome: "refuse", reason: verdict.reason }
      }
    }
    if (verdict.outcome !== "allow") {
      step("refused")
      throw new Sorry(verdict.reason === "declined" ? `${owner().name} said no.` : only())
    }

    let result: Result = "failed", evidence = ""
    try {
      await perform()
      try { evidence = shown(clean(await hands.ask("see", { window, settle: SETTLE, blank: privateNames }))) } catch { /* written without it */ }
      result = counted("done", meaning, evidence)
      if (result === "failed") floor.tell(going, notPaid(money && written(money, currency), place))
    } finally {
      try {
        record.write(job, "gate", { kind: "action.done", action: id, result, evidence: floor.store.keep(evidence, job) })
      } catch (error) { logged("write down what happened", error) }
      step(result)
      if (result === "done" && money) {
        floor.spentOn(going, money)
        floor.went(going, { meaning, money, place, result })
      }
    }
  }

  const fingers = openFingers({ hands, jobs: { seen: job => seenBy(jobs, "guest", job), holds: job => held.has(job) } })

  function window(who: Browser): [Reach, Partial<Handlers>] {
    const id = who.id
    const here = (job: unknown): Guest => {
      const guest = guests.get(id)
      if (!guest || guest.job !== job || o.now() >= guest.until) throw new Sorry("Your visit is over.")
      return guest
    }
    const holding = (job: unknown): Guest => {
      const guest = here(job)
      if (held.get(guest.job) !== id) throw new Sorry("Take control first.")
      // the whole screen is for looking: where a finger would land there, nothing could say what it means
      if (guest.whole) throw new Sorry(`You are seeing ${owner().name}'s whole screen. ${only()}`)
      return guest
    }
    const reach: Reach = {
      // `me` is only the owner's name and avatar, and that this window is a friend's
      view: name => name === "visit" || name === "me",
      show: <T>(name: string, _: T): T => (name === "visit" ? visit(id) : name === "me" && guests.has(id) ? { name: owner().name, avatar: owner().avatar, you: "friend" } : null) as T,
      no: only,
      whole: job => { const guest = guests.get(id); return !!guest && guest.job === job && guest.whole === true },
      may(command, details) {
        const guest = guests.get(id), said = Object(details) as Record<string, unknown>
        if (!guest || o.now() >= guest.until) return false
        if (command === "browser") return said.id === id
        if (said.job !== guest.job) return false
        // asked again before every picture: none is sent that they may not see
        if (command === "live") return said.on === false || shows(guest) === "picture"
        return guest.may === "control" && (command === "take" || command === "back" || command === "touch" || command === "keys")
      },
    }
    const own: Partial<Handlers> = {
      async take({ job, signed }) {
        const guest = here(job), going = live(guest.job)
        if (held.get(guest.job) === id) return
        if (floor.busy(going) !== undefined) throw new Sorry("Pact is busy with another job on that Mac. Try again in a while.")
        if (going.you || held.has(guest.job)) throw new Sorry(`${guests.get(held.get(guest.job) ?? "")?.name ?? (held.has(guest.job) ? "Someone else" : owner().name)} is in control.`)
        record.add(guest.job, their(signed, guest, "control.taken"))
        grab(going, id)
      },
      async back({ job, signed }) {
        const guest = here(job)
        if (held.get(guest.job) !== id) return
        record.add(guest.job, their(signed, guest, "control.returned"))
        release(guest.job)
        const going = floor.job(guest.job)
        if (going) {
          going.you = false
          going.say = "Having a look"
          delete going.because
          floor.save(going)
        }
        tick()
      },
      touch: (async (details: Commands["touch"][0], seen?: number) => {
        const guest = holding(details?.job), finger = Object(details.finger) as Record<string, unknown>
        if ("scroll" in finger) return void (await fingers.touch(details, seen))
        const event = their(details.signed, guest, "touch.made")
        if (event.body.what !== touchPrint({ picture: details.picture, finger: details.finger })) throw new Sorry("That wasn't signed by this browser.")
        const spot = (finger.tap ?? finger.hold ?? finger.drag) as [number, number] | undefined
        if (!Array.isArray(spot) || spot.length !== 2 || !spot.every(share => typeof share === "number" && share >= 0 && share <= 1)) throw new Sorry(NOT_UNDERSTOOD)
        await gated(guest, event, "press", sight => {
          // what lies over the window isn't in their picture, so a press there isn't theirs
          const [, , width, height] = sight.window.frame
          if (sight.over?.some(one => contains(one.at, [spot[0] * width, spot[1] * height]))) throw new Sorry(only())
          return under(sight, spot)
        }, async () => void (await fingers.touch(details, seen)))
      }) as Handlers["touch"],
      async keys({ job, back = 0, words = "", key, signed }) {
        const guest = holding(job)
        // Return can pay or send by itself, with no button to weigh
        if (key !== undefined) throw new Sorry(only())
        if (!Number.isSafeInteger(back) || back < 0 || typeof words !== "string") throw new Sorry(NOT_UNDERSTOOD)
        const event = their(signed, guest, "touch.made")
        if (event.body.what !== touchPrint({ keys: { back, words } })) throw new Sorry("That wasn't signed by this browser.")
        await gated(guest, event, "type", sight => sight.controls.find(one => one.focused), () => fingers.keys({ job: guest.job, back, words }))
      },
      async browser(details) {
        if (details?.id !== id || details.end !== true) throw new Sorry(NOT_UNDERSTOOD)
        const guest = guests.get(id)
        if (guest) leave(guest, "left")
        else door?.end(id)
      },
    }
    return [reach, own]
  }

  return {
    window,
    invite(details: unknown): Invited {
      const { job, may, minutes, name, keep } = Object(details) as Record<string, unknown>
      const called = typeof name === "string" ? name.trim() : undefined
      if (typeof job !== "string" || job.length > 100 || (may !== "watch" && may !== "control") || !Number.isSafeInteger(minutes) || (minutes as number) < 1 || (minutes as number) > LONGEST
        || (called !== undefined && called.length > 40)) throw new Sorry(NOT_UNDERSTOOD)
      live(job)
      return { what: "friend", job, may, minutes: minutes as number, ...(called && { name: called }), ...(keep === true && { keep: true as const }) }
    },
    came(browser: { id: string; key: string; name: string }, invited: Invited): void {
      const { id, key } = browser, { job, may } = invited
      try {
        const going = live(job)
        const until = Math.min(door?.list().find(one => one.id === id)?.until ?? o.now() + invited.minutes * 60_000, going.until)
        const mine = record.state(job).grants[going.grant]!
        record.write(job, "person", { kind: "guest.added", guest: { id, key, may, until } })
        const grant = newId()
        record.write(job, "person", { kind: "grant.given", grant: { id: grant, from: mine.from, to: id, limits: mine.limits, until } })
        const name = invited.name ?? browser.name
        const keep = invited.keep === true
        o.private.put("known", `second ${id}`, { name, ...(keep && { keep }) })
        guests.set(id, { id, job, name, may, until, grant, keep })
        tick()
      } catch (error) {
        logged("let someone in", error)
        whys.set(id, "left")
        o.later(0, () => { whys.delete(id); door?.end(id) }) // once the pairing that called this is through
      }
    },
    bind(to: Door): () => void {
      door = to
      for (const browser of to.list()) {
        if (browser.what !== "friend" || guests.has(browser.id)) continue
        try {
          const state = record.state(browser.job!), guest = state.guests[browser.id], going = floor.job(browser.job!)
          const grant = Object.values(state.grants).find(one => one.to === browser.id)
          if (!guest || guest.ended || !grant || !going || going.end) throw new Error("over")
          const known = o.private.get("known", `second ${browser.id}`)
          guests.set(browser.id, { id: browser.id, job: browser.job!, name: known?.name ?? browser.name, may: guest.may, until: guest.until, grant: grant.id, keep: known?.keep === true })
          if (state.control === browser.id) held.set(browser.job!, browser.id)
        } catch {
          to.end(browser.id)
        }
      }
      return to.onChange(sweep)
    },
    handlers: {
      async take({ job }) {
        const known = floor.job(job)
        if (!known || known.end) return jobs.handlers.take!({ job })
        const going = live(job)
        if (release(going.id)) going.you = false
        try { await jobs.handlers.take!({ job }) } finally { tick() }
      },
      async back({ job }) {
        const holder = guests.get(held.get(job) ?? "")
        if (holder) throw new Sorry(`${holder.name} is in control. Take over first.`)
        return jobs.handlers.back!({ job })
      },
      async give({ job, to }) {
        const guest = guests.get(typeof to === "string" ? to : "")
        if (!guest || guest.job !== job) throw new Sorry(NOT_UNDERSTOOD)
        if (guest.may !== "control") throw new Sorry(`${guest.name} may only watch.`)
        const going = live(guest.job)
        if (held.get(guest.job) === guest.id) return
        if (going.kept.theirs) throw new Sorry("Finish the private step first.")
        const busy = floor.busy(going)
        if (busy !== undefined) throw new Sorry(busy)
        record.write(guest.job, "person", { kind: "control.returned", to: guest.id })
        if (going.you) {
          held.set(guest.job, guest.id)
          floor.save(going)
          tick()
        } else grab(going, guest.id)
      },
      async keepShowing({ job, to, on }) {
        const guest = guests.get(typeof to === "string" ? to : "")
        if (!guest || guest.job !== job || typeof on !== "boolean") throw new Sorry(NOT_UNDERSTOOD)
        guest.keep = on
        o.private.put("known", `second ${guest.id}`, { name: guest.name, ...(on && { keep: true }) })
        tick()
      },
      async showScreen({ job, to, on }) {
        const guest = guests.get(typeof to === "string" ? to : "")
        if (!guest || guest.job !== job || typeof on !== "boolean") throw new Sorry(NOT_UNDERSTOOD)
        const going = live(guest.job)
        if ((guest.whole === true) === on) return
        if (on) {
          const step = newId()
          floor.store.anyway("step", step, { id: step, words: `You showed ${guest.name} your whole screen`, who: "you", at: o.now(), state: "done" }, guest.job)
        }
        guest.whole = on
        floor.save(going)
        jobs.showsAnew(guest.job)
        tick()
      },
    } satisfies Partial<Handlers>,
    ownerUsed,
    holder: (job: Id): string | undefined => guests.get(held.get(job) ?? "")?.name ?? (held.has(job) ? "Someone" : undefined),
    ending(id: string): (() => void) | undefined {
      const guest = guests.get(id)
      if (!guest) return
      const why = whys.get(id) ?? (o.now() >= guest.until ? "time" : "owner")
      whys.delete(id)
      guests.delete(id)
      return () => {
        over(guest, why)
        tick()
      }
    },
    close() {
      offWrite()
      offEnded()
      offTold()
      offLocked()
      offDesktop()
      for (const guest of guests.values()) guest.lost?.()
    },
  }
}
export type Friends = ReturnType<typeof openFriends>
