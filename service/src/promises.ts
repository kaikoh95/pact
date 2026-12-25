import { days, limits, seconds } from "../../engine/src/limits.ts"
import { NO_END } from "../../engine/src/state.ts"
import { written } from "../../engine/src/money.ts"
import { dated, due, firstLook, GRACE, lowest, meets, missed, nextLook, rhythm, sentence, settle, summary, summaryDue, when, wrong, type Every, type Held, type Look, type Next, type Parts } from "../../engine/src/promise.ts"
import type { Id, Money } from "../../engine/src/types.ts"
import type { Got } from "./brains/brain.ts"
import type { Commands, PromiseLine, PromiseLook, PromiseNote, PromiseSighting, PromiseWhole, RoomPromise } from "./contract.ts"
import type { Going, Jobs, Outcome, RoomSaid } from "./jobs.ts"
import { question as steerQuestion, read as readSteer, under, type Reading } from "./promise-steer.ts"
import { Sorry, type Handlers } from "./line.ts"
import { hideText, visible } from "./private-fields.ts"
import type { Private } from "./private.ts"
import type { Ledger } from "./record.ts"
import { title as shortTitle } from "./title.ts"
import type { Views } from "./views.ts"

export type PromiseKept = Held & { id: Id; title: string; sentence: string; room?: Id; news?: { at: number; words: string }; notes?: PromiseNote[]; asked?: { at: number; words: string }; seen?: PromiseSighting[] }
declare module "./private.ts" {
  interface Kinds { promise: PromiseKept }
}

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE
export const BEAT = seconds(limits.promise.beatSeconds)
const AFTER = days(limits.promise.daysAfter)
const KEPT = "Promise kept", BROKEN = "Promise broken", RELEASED = "You released this promise"

const flat = (words: unknown, most = Infinity) => visible(hideText(String(words ?? ""))).replace(/\s+/g, " ").trim().slice(0, most)

export const waiting = (p: Pick<Held, "next" | "paused">, now: number): string =>
  p.paused ? "Paused" : p.next ? `Waiting, next look ${when(p.next.at, now)}` : "Waiting"


export type Promises = ReturnType<typeof openPromises>

export function openPromises(o: {
  jobs: Pick<Jobs, "promises" | "startPromise" | "sleep" | "look" | "resting" | "sleepLine" | "endPromise" | "onEnded" | "desk" | "tell" | "keep" | "regrant" | "ends" | "promiseSaid" | "inRoom">
  record: Ledger; private: Private; views: Views
  now(): number
  later(ms: number, done: () => void): () => void
  notify?(notice: { title: string }): void
  room?: { says(circle: Id, words: string): boolean; here(circle: Id): boolean }
  onAwake?(listen: () => void): () => void
  read?(question: string): Promise<string | undefined>
  shared?: { on(room: Id): boolean; open(circle: Id, words: string): Promise<Id> }
  roomChanged?(circle: Id): void
  sightings?: { brief(id: Id): string | undefined; looked(id: Id, n: number): void; notes(id: Id, lookAt: (n: number) => number | undefined): PromiseNote[] }
}) {
  const { jobs, record, private: store, views, now } = o
  let looking: { id: Id; due: number; missed: number } | undefined
  let closed = false, off: (() => void) | undefined
  const stops: (() => void)[] = []
  const currency = () => store.get("limits", "limits")!.currency
  const money = (amount: Money) => written(amount, currency())

  const all = () => store.list("promise")
  const get = (id: unknown): PromiseKept => {
    const found = typeof id === "string" ? store.get("promise", id) : undefined
    if (!found) throw new Sorry("Pact doesn't know that promise.")
    return found
  }
  function save(p: PromiseKept) {
    store.put("promise", p.id, p, p.id)
    views.changed("promises")
    views.changed("promises/")
    views.changed(`promise/${p.id}`)
    if (p.room !== undefined) try { o.roomChanged?.(p.room) } catch {}
  }
  function best(p: PromiseKept): { at: number; price: Money; where?: string } | undefined {
    const looked = lowest(p.looks)
    let found = looked && { at: looked.at, price: looked.price!, ...(looked.where && { where: looked.where }) }
    for (const seen of p.seen ?? []) {
      if (seen.price && (!found || (seen.price.currency === found.price.currency && seen.price.cents < found.price.cents))) found = { at: seen.at, price: seen.price, ...(seen.where && { where: seen.where }) }
    }
    return found
  }
  const note = (p: PromiseKept, words: string, by: PromiseNote["by"]) => { p.notes = [...p.notes ?? [], { at: now(), words, by }] }
  const usedBy = (id: Id) => { const used = store.get("job", id)?.used; return used ? used.in + used.out : 0 }

  function tell(p: PromiseKept, words: string) {
    p.news = { at: now(), words }
    try { o.notify?.({ title: p.title }) } catch {}
  }
  function inRoom(p: PromiseKept, words: string) {
    if (p.room === undefined) return
    try { o.room?.says(p.room, `${p.title}: ${words}`.slice(0, 1000)) } catch {}
  }

  const terms = (p: Held & { sentence: string }) => store.keep(JSON.stringify({
    sentence: p.sentence, what: p.what, ...(p.by !== undefined && { by: p.by }), ...(p.every && { every: p.every }), ...(p.tell && { tell: p.tell }),
    ...(p.budget && { budget: p.budget }),
  }), (p as PromiseKept).id)

  function parts(details: Commands["promise"][0]): Parts {
    const given = Object(details) as Commands["promise"][0]
    const made: Parts = {
      what: flat(given.what), ...(given.by !== undefined && { by: given.by }), ...(given.every !== undefined && { every: given.every }),
      ...(given.tell !== undefined && flat(given.tell) && { tell: flat(given.tell) }),
      ...(given.budgetCents !== undefined && { budget: { cents: given.budgetCents, currency: currency() } }),
      ...(given.first !== undefined && { first: given.first }),
    }
    const why = wrong(made, now())
    if (why) throw new Sorry(why)
    return made
  }

  function make(made: Parts, more: { recipe?: string; blanks?: Record<string, string>; room?: Id; after?: Id } = {}): PromiseKept {
    const at = now(), first = Math.max(at, firstLook(made, at))
    const said = sentence(made, at), title = shortTitle(made.what.charAt(0).toUpperCase() + made.what.slice(1), 40)
    const held: Held & { sentence: string } = { ...made, made: at, used: 0, looks: [], next: { at: first, why: first <= at ? "The first look" : "When you said to look first" }, sentence: said }
    const wish = `${made.what}${made.tell ? `\nTell me at once when: ${made.tell}` : ""}`
    const id = jobs.startPromise({
      words: wish, ...(made.budget && { mostCents: made.budget.cents }), ...(more.recipe !== undefined && { recipe: more.recipe, ...(more.blanks && { blanks: more.blanks }) }),
      ...(more.after !== undefined && { after: more.after }),
    }, { what: made.what, until: made.by !== undefined ? made.by + AFTER : NO_END, asleep: waiting(held, at), ...(more.room !== undefined && { circle: more.room }) })
    const p: PromiseKept = { ...held, id, title, ...(more.room !== undefined && { room: more.room }) }
    try {
      record.write(id, "person", { kind: "promise.made", terms: terms(p), ...(made.by !== undefined && { by: made.by }) })
    } catch (error) {
      jobs.endPromise(id, "failed", "gate", "Pact couldn't write this promise down, so it gave none.")
      throw error
    }
    save(p)
    jobs.sleepLine(id, waiting(p, at), p.next?.at)
    jobs.tell(id, said)
    inRoom(p, `${said} My looks are done on this Mac, so they pause while it is off.`)
    return p
  }

  const CLOSES: Record<"kept" | "broken" | "released", Outcome> = { kept: "done", broken: "failed", released: "stopped" }

  function finish(p: PromiseKept, outcome: "kept" | "broken" | "released", why: string, how: { closed?: true } = {}) {
    if (p.ended) return
    const at = now()
    try {
      record.write(p.id, outcome === "released" ? "person" : "gate", { kind: "promise.ended", outcome, why: store.keep(why, p.id) })
    } catch (error) {
      // nothing is called kept or broken that isn't signed: it is tried again at the next beat
      console.error(`Pact couldn't write down how a promise ended: ${error instanceof Error ? error.name : "unknown"}`)
      return
    }
    if (how.closed) try { record.seal(p.id) } catch {}
    p.ended = { outcome, why, at }
    delete p.next
    if (looking?.id === p.id) looking = undefined
    const low = best(p), last = p.looks.findLast(look => look.trouble === undefined)
    const found = low ? `The lowest I saw was ${money(low.price)}${low.where ? ` at ${low.where}` : ""}, on ${dated(low.at, at)}.` : last ? `The last thing I found: ${last.found}` : ""
    const head = outcome === "kept" ? KEPT : outcome === "broken" ? BROKEN : RELEASED
    const words = [`${head}. ${why}`, outcome !== "released" || p.looks.length ? found : ""].filter(Boolean).join("\n\n")
    if (outcome !== "released") tell(p, `${head}. ${why}`)
    save(p)
    inRoom(p, `${head}. ${why}`)
    if (!how.closed) jobs.endPromise(p.id, CLOSES[outcome], outcome === "released" ? "person" : "gate", words)
  }

  function start(p: PromiseKept) {
    const at = now()
    if (!jobs.look(p.id)) return
    looking = { id: p.id, due: p.next!.at, missed: missed(p, at) }
    views.changed("promises")
    views.changed(`promise/${p.id}`)
    if (p.room !== undefined) try { o.roomChanged?.(p.room) } catch {}
  }

  type Done = { found: string; where?: string; cents?: number; trouble?: string; tell?: boolean; next_minutes?: number; why?: string; done?: boolean }
  let limited = false // set only by Pact itself, never by what an AI sends
  let hung = false

  function looked(id: Id, d: Done): string {
    const p = get(id), at = now()
    const mine = looking?.id === id ? looking : { id, due: p.next?.at ?? at, missed: 0 }
    looking = undefined
    const trouble = d.trouble !== undefined && flat(d.trouble, 300) ? flat(d.trouble, 300) : undefined
    const where = d.where !== undefined && flat(d.where, 100) ? flat(d.where, 100) : undefined
    const used = usedBy(id)
    const look: Look = {
      n: p.looks.length + 1, at, due: mine.due, found: flat(d.found, 400) || (trouble ?? "Nothing to say"), ...(where && { where }),
      ...(d.cents !== undefined && trouble === undefined && { price: { cents: d.cents, currency: currency() } }),
      ...(trouble !== undefined && { trouble, ...((limited || hung) && { limit: true as const }) }), ...(mine.missed > 0 && { missed: mine.missed }),
      ...(p.by !== undefined && (mine.due >= p.by || at >= p.by) && { last: true as const }),
      ...(d.tell === true && trouble === undefined && { told: true as const }), used: Math.max(0, used - p.used),
    }
    const after: Held = { ...p, looks: [...p.looks, look], used }
    const wanted: Next | undefined = d.next_minutes !== undefined ? { at: at + d.next_minutes * MINUTE, why: flat(d.why, 200) || "Pact chose this time" } : undefined
    const next = d.done ? undefined : nextLook(after, at, wanted)
    record.write(id, "pact", {
      kind: "promise.looked", n: look.n, due: look.due, ...(next && { next: next.at }), ...(look.missed !== undefined && { missed: look.missed }),
      found: store.keep(JSON.stringify({ found: look.found, ...(look.where && { where: look.where }), ...(look.price && { price: look.price }), ...(look.trouble && { trouble: look.trouble }), ...(next && { why: next.why }) }), id),
    })
    p.looks = after.looks
    p.used = used
    if (next) p.next = next
    else delete p.next
    if (trouble === undefined) try { o.sightings?.looked(id, look.n) } catch {}
    const fell = look.missed ? `Missed ${look.missed} ${look.missed === 1 ? "look" : "looks"} while this Mac was asleep or off. ` : ""
    const said = hung ? `I couldn’t finish this look: the AI stopped answering.${next ? ` I’ll look again ${when(next.at, at)}.` : ""}`
      : look.limit ? `I couldn’t look this time: ${look.trouble}. I’ll try again.` : look.trouble !== undefined ? `I couldn’t read it this time: ${look.trouble}. I’ll try another way next time.` : look.found
    const then = next && !hung ? ` Next look ${when(next.at, at)}: ${next.why}.` : ""
    jobs.tell(id, `${fell}Look ${look.n}: ${said}${then}`)
    inRoom(p, `${fell}Look ${look.n}: ${said}${then}`)
    const ending = d.done ? { outcome: "kept" as const, why: `I finished what I promised after ${p.looks.length} ${p.looks.length === 1 ? "look" : "looks"}.` } : settle(p, at)
    if (look.told) tell(p, look.found)
    else if (look.missed && p.every) tell(p, fell.trim())
    else if (!ending && summaryDue(p, at)) {
      tell(p, summary(p, at, money))
      p.summed = at
    }
    save(p)
    if (ending) finish(p, ending.outcome, ending.why)
    else jobs.sleep(id, waiting(p, at), p.next?.at)
    return ending ? "The promise has ended." : `Written down. This look is over, and the promise sleeps until its next look${next ? ` ${when(next.at, at)}` : ""}.`
  }

  function brief(id: Id): string | undefined {
    const p = store.get("promise", id)
    if (!p || p.ended) return
    const since = p.looks.at(-1)?.at ?? p.made
    const along = (p.seen ?? []).filter(one => one.at > since).slice(-8).map(one => `- ${dated(one.at, now())}: ${one.found}${one.where ? `, at ${one.where}` : ""}`)
    const trail = p.looks.slice(-8).map(look => `- ${dated(look.at, now())}: ${look.limit ? `couldn't look (${look.trouble})` : look.trouble !== undefined ? `couldn't read (${look.trouble})` : look.found}${look.where ? `, at ${look.where}` : ""}`)
    return [
      `This job is a promise, and this run is one look of it. You gave your word: “${p.sentence}”`,
      p.by !== undefined ? `It is for ${dated(p.by, now())}${p.every ? `, and you look ${rhythm(p.every)} until then` : ""}.` : `It repeats ${rhythm(p.every!)}, with no end.`,
      p.tell && `Tell them at once when: ${p.tell}. Say so with tell in look_done, and only by what you saw.`,
      trail.length ? `Your earlier looks:\n${trail.join("\n")}` : "This is the first look.",
      along.length && `Seen along the way since then, while you did other jobs for them. Take it into account, and look for yourself all the same:\n${along.join("\n")}`,
      "Do one look now: open what you need, read it, and end with `look_done`, never with `finish`. Give the price as you read it, where it was, and when to look next with one short reason. If a page can't be read, say so in trouble, give no price, and try another way next time. Never guess.",
      "A promise never buys by itself. If the look comes to something that pays, books or sends, press it as always: they are asked, every time.",
      o.sightings?.brief(id),
      p.room !== undefined && "This promise was started in a room, and what it buys is the room’s to decide: when you press something that pays, they are asked first and then the room, under its rule. If the room says no or doesn’t answer in time, nothing is bought. Don’t look for another way to buy it: end the look with look_done, say what you found and that the room didn’t say yes, and the promise goes on looking.",
    ].filter(Boolean).join("\n")
  }

  async function offer(job: Going, d: { what: string; days?: number; every?: Every["each"]; n?: number; tell?: string }): Promise<Got> {
    if (job.kept.promise) return { words: "This job is a promise already. End this look with look_done." }
    if (job.kept.part || job.kept.room !== undefined) return { words: "A promise can only be offered in their own job. Finish, and say what could be watched." }
    const at = now()
    let made: Parts
    try {
      made = parts({ what: d.what, ...(d.every ? { every: { each: d.every, ...((d.every === "minute" || d.every === "hour") && d.n !== undefined && d.n > 1 && { n: d.n }) }, ...(d.days !== undefined && { by: at + d.days * DAY }) } : { by: at + (d.days ?? 7) * DAY }), ...(d.tell !== undefined && { tell: d.tell }) })
    } catch (error) {
      return { words: error instanceof Sorry ? `${error.message} Nothing was offered.` : "That couldn't be offered." }
    }
    const said = sentence(made, at)
    const asked = jobs.desk.questions.ask(job.id, {
      kind: "yes", title: made.every ? `Shall I do this ${rhythm(made.every)}?` : `Shall I keep looking until ${dated(made.by!, at)}?`,
      lines: [said, "What it uses of your AI shows on its page.", "You can change, pause or release it under Promises."],
      yes: "Yes, promise", no: "Not now",
    })
    jobs.keep(job.id, () => {})
    const reply = await asked.reply
    jobs.keep(job.id, () => {})
    if ("gone" in reply) return { words: "They didn't answer that. Go on, or finish." }
    if (!reply.yes) return { words: "They don't want that now. Finish, and say where things stand." }
    try {
      make(made, { after: job.id })
    } catch {
      return { words: "The promise couldn't be written down, so none was given. Finish, and say so." }
    }
    beat()
    return { words: "They said yes. The promise is given and its looks go on by themselves. End this job with finish, and say what you found so far." }
  }

  function watched(job: Going): PromiseKept[] {
    if (job.kept.part || job.kept.apart) return []
    const room = job.kept.room !== undefined ? job.kept.circle ?? "" : undefined
    return all().filter(p => !p.ended && !p.paused && p.id !== job.id && (room === undefined || p.room === room))
  }

  function watching(job: Going): string | undefined {
    const list = watched(job)
    if (!list.length) return
    return [
      "Along the way: in other jobs you are watching the things below for them. This job is not about them, so never go looking for one here. Only if a page you are on anyway shows one of them, the same thing with a price you can read, note it once with `saw_for_promise` and go on with this job. Say only what you saw, and never guess a price.",
      ...list.map(p => `- ${p.id}: ${p.what}${p.tell ? ` (to be told at once when: ${p.tell})` : ""}`),
    ].join("\n")
  }

  function saw(job: Going, d: { promise?: unknown; found?: unknown; where?: unknown; cents?: unknown; tell?: unknown }): Got {
    const p = watched(job).find(one => one.id === d.promise)
    if (!p) return { words: "That is not something they have you watching, so nothing was noted. Go on with this job." }
    const at = now(), found = flat(d.found, 400), where = flat(d.where, 100) || undefined
    if (!found) return { words: "Say in one line what you saw. Nothing was noted." }
    const price: Money | undefined = typeof d.cents === "number" && Number.isSafeInteger(d.cents) && d.cents >= 0 ? { cents: d.cents, currency: currency() } : undefined
    if (p.seen?.some(one => one.job === job.id && one.where === where && (price ? one.price?.cents === price.cents : one.found === found))) return { words: "That is noted already. Go on with this job." }
    const told = p.tell !== undefined && (meets(p.tell, price) ?? d.tell === true)
    const title = flat(job.kept.title, 80) || "a job"
    const seen: PromiseSighting = { at, found, ...(where && { where }), ...(price && { price }), job: job.id, title, ...(told && { told: true as const }) }
    try {
      record.write(p.id, "pact", { kind: "promise.seen", job: job.id, found: store.keep(JSON.stringify({ found, ...(where && { where }), ...(price && { price }), title }), p.id) })
    } catch {
      return { words: "That couldn't be written down, so nothing was noted. Go on with this job." }
    }
    p.seen = [...p.seen ?? [], seen]
    const words = `Seen while doing “${title}”: ${found}${where ? `, at ${where}` : ""}`
    if (told) tell(p, words)
    save(p)
    jobs.tell(p.id, words)
    return { words: "Noted for that promise. Go on with this job." }
  }

  jobs.promises({
    brief,
    watching,
    limit(id, words, until) {
      if (looking?.id !== id && jobs.resting(id) !== false) return
      const wait = until !== undefined && until > now() ? Math.ceil((until - now()) / MINUTE) + 1 : undefined
      limited = true
      try { looked(id, { found: "", trouble: words, ...(wait !== undefined && { next_minutes: wait, why: "When my AI can be used again" }) }) } catch { looking = undefined } finally { limited = false }
    },
    hung: stalled,
    steer: (id, words) => steer(id, words),
    room: askRoom,
    heard: roomSaid,
    async tool(job, tool, d) {
      if (tool === "promise") return offer(job, d as Parameters<typeof offer>[1])
      if (tool === "saw_for_promise") return saw(job, d)
      if (!job.kept.promise) return { words: "That is only for a look of a promise. End this job with finish." }
      const done: Done = tool === "finish" ? { found: String(d.result ?? ""), ...(d.done === false && { trouble: "The look didn't get through" }) } : d as Done
      return { words: looked(job.id, done), ended: true }
    },
  })

  function stalled(id: Id) {
    if (looking?.id !== id && jobs.resting(id) !== false) return
    hung = true
    try {
      looked(id, { found: "", trouble: "The AI stopped answering" })
    } catch {
      looking = undefined
      const p = store.get("promise", id)
      if (p && !p.ended) jobs.sleep(id, waiting(p, now()), p.next?.at)
    } finally { hung = false }
  }

  function beat() {
    if (closed) return
    const at = now()
    if (looking && jobs.resting(looking.id) !== false) looking = undefined
    for (const p of all().filter(one => !one.ended).sort((a, b) => (a.next?.at ?? Infinity) - (b.next?.at ?? Infinity))) {
      try {
        if (jobs.resting(p.id) === undefined) { gone(p, "The job that carried it had ended."); continue }
        const ending = settle(p, at)
        if (ending) { finish(p, ending.outcome, ending.why); continue }
        if (!looking && due(p, at)) start(p)
        else if (jobs.resting(p.id)) jobs.sleepLine(p.id, waiting(p, at), p.next?.at)
      } catch (error) {
        console.error(`Pact couldn't look after a promise: ${error instanceof Error ? error.name : "unknown"}`)
      }
    }
  }
  function gone(p: PromiseKept, why: string) {
    const ending = settle(p, now())
    if (ending) finish(p, ending.outcome, ending.why, { closed: true })
    else finish(p, "released", why, { closed: true })
  }
  const arm = () => { off = o.later(BEAT, () => { beat(); if (!closed) arm() }) }
  arm()
  stops.push(jobs.onEnded(id => {
    const p = store.get("promise", id)
    if (p && !p.ended) gone(p, "You stopped it.")
  }))
  if (o.onAwake) stops.push(o.onAwake(beat))

  const shown = (look: Look): PromiseLook => ({
    n: look.n, at: look.at, found: look.found, ...(look.where && { where: look.where }), ...(look.price && { price: look.price }),
    ...(look.trouble !== undefined && { trouble: look.trouble }), ...(look.limit && { limit: true as const }), ...(look.told && { told: true as const }), ...(look.missed && { missed: look.missed }),
  })
  function line(p: PromiseKept): PromiseLine {
    const last = p.looks.at(-1)
    return {
      id: p.id, title: p.title, what: p.what, sentence: p.sentence, made: p.made,
      ...(p.by !== undefined && { by: p.by }), ...(p.every && { every: p.every, rhythm: rhythm(p.every) }), ...(p.tell && { tell: p.tell }), ...(p.budget && { budget: p.budget }),
      state: p.ended ? p.ended.outcome : looking?.id === p.id ? "looking" : p.paused ? "paused" : "open",
      ...(last && { last: shown(last) }), ...(p.next && !p.ended && { next: p.next }),
      used: Math.max(p.used, usedBy(p.id)), looks: p.looks.length, missed: p.looks.reduce((sum, look) => sum + (look.missed ?? 0), 0),
      ...(p.news && { news: p.news }), ...(p.ended && { ended: { at: p.ended.at, why: p.ended.why } }), ...(p.room !== undefined && { room: p.room }),
    }
  }
  views.provide("promises", () => {
    const mine = all()
    const open = mine.filter(p => !p.ended).sort((a, b) => (a.next?.at ?? Infinity) - (b.next?.at ?? Infinity)).map(line)
    return { open, done: mine.length - open.length, news: mine.filter(p => p.news).length }
  })
  views.provide("promises/", name => {
    const many = Number(name.slice("promises/".length))
    if (!Number.isSafeInteger(many) || many < 1) return null
    const done = all().filter(p => p.ended).sort((a, b) => b.ended!.at - a.ended!.at)
    return { list: done.slice(0, many).map(line), total: done.length }
  })
  views.provide("promise/", (name): PromiseWhole | null => {
    const p = store.get("promise", name.slice("promise/".length))
    if (!p) return null
    const low = best(p)
    const room = store.get("job", p.id)?.room
    const notes = [...p.notes ?? [], ...o.sightings?.notes(p.id, n => p.looks.find(look => look.n === n)?.at) ?? []].sort((a, b) => b.at - a.at)
    return {
      ...line(p), trail: p.looks.map(shown).reverse(), ...(low && { lowest: low }), ...(notes.length && { notes }), ...(p.asked && { asked: p.asked }),
      ...(p.seen?.length && { seen: [...p.seen].reverse() }),
      ...(room !== undefined && o.shared?.on(room) && { asking: room }),
    }
  })
  stops.push(store.onChange((kind, id) => { if (kind === "job" && store.get("promise", id)) { views.changed("promises"); views.changed(`promise/${id}`) } }))

  const sameMoney = (a: Money | undefined, b: Money | undefined) => a?.cents === b?.cents && a?.currency === b?.currency

  function change(p: PromiseKept, details: Omit<Commands["changePromise"][0], "id" | "release" | "seen">): string[] {
    const at = now()
    const whole = (n: unknown, least: number, most: number) => typeof n === "number" && Number.isSafeInteger(n) && n >= least && n <= most
    if (details.next !== undefined && (!whole(details.next, at, Number.MAX_SAFE_INTEGER) || (p.by !== undefined && details.next > p.by))) throw new Sorry("The next look has to be still to come, and before the date.")
    const budget: Money | undefined = details.budgetCents === undefined ? p.budget : details.budgetCents === null ? undefined : { cents: details.budgetCents, currency: currency() }
    const changed: Parts = {
      what: details.what !== undefined ? flat(details.what) : p.what,
      ...(details.by !== null && (details.by ?? p.by) !== undefined && { by: details.by ?? p.by! }), ...((details.every ?? p.every) && { every: details.every ?? p.every! }),
      ...(details.tell === null ? {} : details.tell !== undefined ? flat(details.tell) ? { tell: flat(details.tell) } : {} : p.tell ? { tell: p.tell } : {}),
      ...(budget && { budget }),
    }
    const why = wrong(changed, at)
    if (why) throw new Sorry(why)
    const lines = [
      !sameMoney(budget, p.budget) && (budget ? `You changed the budget to ${under(money(budget))}` : "You took the budget away"),
      changed.by !== p.by && (changed.by !== undefined ? `You changed the date to ${dated(changed.by, at)}` : "You took the date away"),
      changed.every && JSON.stringify(changed.every) !== JSON.stringify(p.every) && `You changed how often it looks to ${rhythm(changed.every)}`,
      changed.tell !== p.tell && (changed.tell ? `You changed when to tell you at once to: ${changed.tell}` : "You no longer want to be told at once"),
      changed.what !== p.what && `You changed what it is about to: ${changed.what}`,
    ].filter((line): line is string => !!line)
    const terms_ = lines.length > 0
    const ends = jobs.ends(p.id), until = changed.by !== undefined ? changed.by + AFTER : NO_END
    const moved = changed.by !== p.by && ends !== undefined && until !== ends
    if ((moved || !sameMoney(budget, p.budget)) && jobs.desk.questions.of(p.id)) throw new Sorry(`It is asking you something. Answer that first, then change the ${sameMoney(budget, p.budget) ? "date" : "budget"}.`)
    const { by: _by, every: _every, tell: _tell, budget: _budget, ...rest } = p
    const next: PromiseKept = { ...rest, ...changed }
    if (terms_) next.sentence = sentence(changed, at)
    if (details.pause === true) next.paused = true
    else if (details.pause === false) delete next.paused
    if (details.next !== undefined) next.next = { at: details.next, why: "You chose this time" }
    else if (details.by !== undefined || details.every !== undefined || !next.next || (next.by !== undefined && next.next.at > next.by)) {
      const again = nextLook(next, at, next.next && next.next.at > at && (next.by === undefined || next.next.at <= next.by) ? next.next : undefined)
      if (again) next.next = again
    }
    if (terms_ || details.pause !== undefined) {
      // a later end is signed into the record first, because no grant outlasts its record
      if (moved && until > ends) record.write(p.id, "person", { kind: "promise.changed", terms: terms(p), ...(p.by !== undefined && { by: p.by }), until })
      const grant = moved || !sameMoney(budget, p.budget) ? jobs.regrant(p.id, budget, moved ? until : undefined) : undefined
      record.write(p.id, "person", {
        kind: "promise.changed", terms: terms(next), ...(next.by !== undefined && { by: next.by }), ...(details.pause !== undefined && { paused: details.pause }),
        ...(grant !== undefined && { grant, ...(budget && { budget }) }), ...(moved && { until }),
      })
    }
    for (const line of lines) note(next, line, "you")
    delete next.asked
    save(next)
    if (jobs.resting(p.id)) jobs.sleepLine(p.id, waiting(next, at), next.next?.at)
    if (terms_) jobs.tell(p.id, `${lines.join(". ")}. ${next.sentence}`)
    beat()
    return lines
  }

  async function steer(id: unknown, given: unknown): Promise<Commands["steerPromise"][1]> {
    const before = get(id), said = visible(hideText(String(given ?? ""))).trim()
    if (before.ended) throw new Sorry("That promise has ended.")
    if (!said) throw new Sorry("Write what should change.")
    let reading: Reading | undefined
    try {
      const answer = await o.read?.(steerQuestion(before, said, now()))
      if (answer !== undefined) reading = readSteer(answer, said, before, { now: now(), currency: currency() })
    } catch {}
    const p = get(id)
    if (p.ended) throw new Sorry("That promise has ended.")
    if (reading && "ask" in reading) {
      jobs.promiseSaid(p.id, said, false)
      p.asked = { at: now(), words: reading.ask }
      save(p)
      jobs.tell(p.id, reading.ask)
      return { changed: [], ask: reading.ask }
    }
    const { rest, ...parts } = reading?.parts ?? { rest: said }
    jobs.promiseSaid(p.id, said, rest !== undefined)
    const lines = Object.keys(parts).length ? change(p, {
      ...(parts.what !== undefined && { what: parts.what }), ...(parts.by !== undefined && { by: parts.by }), ...(parts.every && { every: parts.every }),
      ...(parts.tell !== undefined && { tell: parts.tell }), ...(parts.budget !== undefined && { budgetCents: parts.budget === null ? null : parts.budget.cents }),
    }) : []
    if (rest === undefined) return { changed: lines }
    const now_ = get(id)
    const passed = `You said for the next look: “${rest}”`
    note(now_, passed, "you")
    delete now_.asked
    save(now_)
    if (!reading) jobs.tell(p.id, "I couldn’t ask my AI which part that changes, so it goes to the next look as you wrote it. The budget, the date and how often are under Change.")
    return { changed: [...lines, passed], ...(!reading && { unread: true as const }) }
  }

  async function askRoom(job: Going) {
    const p = get(job.id)
    if (p.room === undefined || !o.shared || !o.room?.here(p.room)) throw new Sorry("Its room isn’t here any more, so nobody there can be asked.")
    if (job.kept.room !== undefined && o.shared.on(job.kept.room)) return
    const room = await o.shared.open(p.room, `For the promise “${p.title}”: ${p.what}`.slice(0, 2000))
    jobs.inRoom(p.id, room)
    const words = "This look came to something that pays. I opened a shared job in the room to ask it: nothing is bought unless the room says yes by its rule."
    note(p, words, "pact")
    save(p)
    jobs.tell(p.id, words)
    inRoom(p, words)
  }

  function roomSaid(id: Id, how: RoomSaid) {
    const p = store.get("promise", id)
    if (!p || p.ended) return
    const about = how.title.replace(/\?$/, "")
    const words: Record<RoomSaid["is"], string | undefined> = {
      yes: undefined,
      no: `The room said no to “${about}”, so nothing was bought. I go on looking.`,
      late: `The room didn’t answer “${about}” in time, so nothing was bought. I go on looking.`,
      back: `“${about}” was taken back before the room had said yes, so nothing was bought. I go on looking.`,
      cannot: `The room couldn’t be asked about “${about}”${how.why ? `: ${how.why.replace(/\.$/, "")}` : ""}. Nothing was bought, and I go on looking.`,
      done: `Bought with the room’s yes: ${about}.`,
      failed: `The room said yes, but it wasn’t bought: ${about}. I go on looking.`,
      unknown: `The room said yes, and I can’t tell whether it was bought: ${about}. Check before anything is tried again.`,
    }
    const said = words[how.is]
    if (!said) return
    note(p, said, "room")
    if (how.is === "done" || how.is === "unknown") tell(p, said)
    save(p)
    jobs.tell(id, said)
    inRoom(p, said)
  }

  const handlers: Pick<Handlers, "promise" | "changePromise" | "steerPromise"> = {
    async promise(details) {
      const made = parts(details), at = now()
      const first = Math.max(at, firstLook(made, at))
      if (details?.see) return { sentence: sentence(made, at), first }
      if (details.room !== undefined && !o.room?.here(String(details.room))) throw new Sorry("That room isn’t here any more.")
      const p = make(made, {
        ...(details.recipe !== undefined && { recipe: String(details.recipe), ...(details.blanks && { blanks: details.blanks }) }),
        ...(details.room !== undefined && { room: String(details.room) }), ...(details.after !== undefined && { after: String(details.after) }),
      })
      beat()
      return { promise: p.id, sentence: p.sentence, first }
    },
    async changePromise(details) {
      const p = get(details?.id)
      if (details.seen) {
        if (p.news) { delete p.news; save(p) }
        return
      }
      if (p.ended) throw new Sorry("That promise has ended.")
      if (details.release) return finish(p, "released", "You released it.")
      change(p, details)
    },
    async steerPromise(details) { return steer(details?.id, details?.words) },
  }

  return {
    handlers,
    ofRoom(circle: Id): RoomPromise[] {
      const at = now()
      return all().filter(p => p.room === circle && (!p.ended || at - p.ended.at < 7 * DAY)).sort((a, b) => b.made - a.made).map(p => {
        const last = p.looks.at(-1)
        return {
          id: p.id, what: p.what.slice(0, limits.promise.whatLetters), ...(p.by !== undefined && { by: p.by }), ...(p.every && { rhythm: rhythm(p.every) }),
          state: p.ended ? p.ended.outcome : looking?.id === p.id ? "looking" as const : p.paused ? "paused" as const : "open" as const,
          ...(last && { last: { at: last.at, found: (last.trouble !== undefined ? `Couldn’t ${last.limit ? "look" : "read it"}: ${last.trouble}` : last.found).slice(0, 400) } }),
          ...(p.next && !p.ended && !p.paused && { next: p.next.at }), ...(p.ended && { ended: p.ended.at }),
        }
      })
    },
    watching: () => all().filter(p => !p.ended && !p.paused).map(p => ({ id: p.id, title: p.title, what: p.what })),
    sooner(id: Id, why: string) {
      const p = store.get("promise", id), at = now()
      if (!p || p.ended || p.paused || looking?.id === id) return
      const next = nextLook(p, at, { at, why })
      if (!next || (p.next && p.next.at <= next.at)) return
      p.next = next
      save(p)
      if (jobs.resting(id)) jobs.sleepLine(id, waiting(p, at), next.at)
    },
    is: (job: Id) => { const p = store.get("promise", job); return !!p && !p.ended },
    rest(job: Id) {
      const p = store.get("promise", job)
      if (!p || p.ended) return
      if (looking?.id === job) looking = undefined
      jobs.sleep(job, waiting(p, now()), p.next?.at)
    },
    beat,
    close() {
      closed = true
      off?.()
      for (const stop of stops) stop()
    },
  }
}

export { GRACE, when }
