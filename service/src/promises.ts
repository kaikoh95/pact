// Promises: Pact's word on something that can't be finished now. A promise is a job that sleeps and comes back: one
// job and one signed record from the word given to how it ended, with each look written into the same story.
//
// Between looks nothing of it is open or busy. One heartbeat asks, about once a minute and with no AI, whether a
// sleeping promise is due. A due one runs a short ordinary look in its own window, under the usual limits, and Pact
// itself then says when it looks next and why. What decides all of that is in the engine's promise.ts, which reads
// no clock. This file keeps the promises, runs the looks, tells the person only when it matters, and signs it all.
import { written } from "../../engine/src/money.ts"
import { capReached, dated, due, firstLook, GRACE, lowest, missed, nextLook, PER_DAY, rhythm, sentence, settle, summary, summaryDue, TOKENS, wrong, type Held, type Look, type Next, type Parts } from "../../engine/src/promise.ts"
import type { Id, Money } from "../../engine/src/types.ts"
import type { Got } from "./brains/brain.ts"
import type { Commands, PromiseLine, PromiseLook, PromiseWhole } from "./contract.ts"
import type { Going, Jobs, Outcome } from "./jobs.ts"
import { Sorry, type Handlers } from "./line.ts"
import { hideText, visible } from "./private-fields.ts"
import type { Private } from "./private.ts"
import type { Ledger } from "./record.ts"
import { title as shortTitle } from "./title.ts"
import type { Views } from "./views.ts"

/** A promise as it is kept, under its job's id and gone with it. room: the circle it was started in. news: what it
 *  told and nobody has read yet. cap: the question it asked at its cap. */
export type PromiseKept = Held & { id: Id; title: string; sentence: string; room?: Id; news?: { at: number; words: string } }
declare module "./private.ts" {
  interface Kinds { promise: PromiseKept }
}

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE
export const BEAT = MINUTE // the heartbeat
const LOOK_MOST = 20 * MINUTE // of work. A look is short: one that goes on longer is ended, and says so
const ROUTINE_LASTS = 5 * 365 * DAY // how long a routine's record takes entries. It is released long before
const AFTER = 7 * DAY // and one with a date, after it
const RAISE = "Raise the cap", END_HERE = "End here"
const KEPT = "Promise kept", BROKEN = "Promise broken", RELEASED = "You released this promise"

const flat = (words: unknown, most: number) => visible(hideText(String(words ?? ""))).replace(/\s+/g, " ").trim().slice(0, most)

/** When, as a person reads it beside a promise: "today 9:00", "tomorrow 9:00", "Friday 8:00", "15 January 9:00". */
export function when(at: number, now: number): string {
  const day = (time: number) => { const d = new Date(time); d.setHours(0, 0, 0, 0); return d.getTime() }
  const days = Math.round((day(at) - day(now)) / DAY)
  const time = new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit" }).format(at)
  const on = days === 0 ? "today" : days === 1 ? "tomorrow" : days > 1 && days < 7 ? new Intl.DateTimeFormat("en-GB", { weekday: "long" }).format(at) : dated(at, now)
  return `${on} ${time}`
}

/** A promise's line while it sleeps. */
export const waiting = (p: Pick<Held, "next" | "paused" | "asking">, now: number): string =>
  p.paused ? "Paused" : p.asking ? "Waiting for your answer about its cap" : p.next ? `Waiting, next look ${when(p.next.at, now)}` : "Waiting"

const about = (tokens: number) => tokens >= 1_000_000 ? `${(tokens / 1_000_000).toFixed(1)} million` : tokens >= 1000 ? `${Math.round(tokens / 1000)} thousand` : String(tokens)

export type Promises = ReturnType<typeof openPromises>

export function openPromises(o: {
  jobs: Pick<Jobs, "promises" | "startPromise" | "sleep" | "look" | "resting" | "sleepLine" | "endPromise" | "onEnded" | "desk" | "tell" | "keep">
  record: Ledger; private: Private; views: Views
  now(): number
  later(ms: number, done: () => void): () => void
  /** Tells the person's own browsers that a promise has news: its title and nothing of what was found. */
  notify?(notice: { title: string }): void
  /** A line in the room it was started in, written as the starter's own Pact. False: the room isn't here. */
  room?: { says(circle: Id, words: string): boolean; here(circle: Id): boolean }
  /** Whether the Mac is awake: the heartbeat catches up when it wakes. */
  onAwake?(listen: () => void): () => void
}) {
  const { jobs, record, private: store, views, now } = o
  let looking: { id: Id; due: number; missed: number; worked: number } | undefined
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
  }
  /** What its AI has counted over all its looks. It is kept with the job, and is no part of what is signed. */
  const usedBy = (id: Id) => { const used = store.get("job", id)?.used; return used ? used.in + used.out : 0 }

  // ---------- Telling ----------

  /** Only when it matters: what they asked to be told at once, the end, and a weekly line. */
  function tell(p: PromiseKept, words: string) {
    p.news = { at: now(), words }
    try { o.notify?.({ title: p.title }) } catch { /* the page still shows it */ }
  }
  /** In the room it was started in, every look leaves a line, and so does how it ended. */
  function inRoom(p: PromiseKept, words: string) {
    if (p.room === undefined) return
    try { o.room?.says(p.room, `${p.title}: ${words}`.slice(0, 1000)) } catch { /* the room is away, and the promise goes on */ }
  }

  // ---------- Signing ----------

  /** What was promised, in words that stay here. The record has their print. */
  const terms = (p: Held & { sentence: string }) => store.keep(JSON.stringify({
    sentence: p.sentence, what: p.what, ...(p.by !== undefined && { by: p.by }), ...(p.every && { every: p.every }), ...(p.tell && { tell: p.tell }),
    ...(p.budget && { budget: p.budget }), tokens: p.tokens, perDay: p.perDay,
  }), (p as PromiseKept).id)

  // ---------- Making ----------

  function parts(details: Commands["promise"][0]): Parts {
    const given = Object(details) as Commands["promise"][0]
    const made: Parts = {
      what: flat(given.what, 500), ...(given.by !== undefined && { by: given.by }), ...(given.every !== undefined && { every: given.every }),
      ...(given.tell !== undefined && flat(given.tell, 300) && { tell: flat(given.tell, 300) }),
      ...(given.budgetCents !== undefined && { budget: { cents: given.budgetCents, currency: currency() } }),
      ...(given.first !== undefined && { first: given.first }),
    }
    const why = wrong(made, now())
    if (why) throw new Sorry(why)
    return made
  }

  /** The job that carries it, its first entries, and its word in the record. It sleeps until its first look. */
  function make(made: Parts, more: { recipe?: string; blanks?: Record<string, string>; room?: Id; after?: Id } = {}): PromiseKept {
    const at = now(), first = Math.max(at, firstLook(made, at))
    const said = sentence(made, at), title = shortTitle(made.what, 40)
    const held: Held & { sentence: string } = { ...made, made: at, tokens: TOKENS, perDay: PER_DAY, used: 0, looks: [], next: { at: first, why: first <= at ? "The first look" : "When you said to look first" }, sentence: said }
    const wish = `${made.what}${made.tell ? `\nTell me at once when: ${made.tell}` : ""}`
    const id = jobs.startPromise({
      words: wish, ...(made.budget && { mostCents: made.budget.cents }), ...(more.recipe !== undefined && { recipe: more.recipe, ...(more.blanks && { blanks: more.blanks }) }),
      ...(more.after !== undefined && { after: more.after }),
    }, { what: made.what, until: made.by !== undefined ? made.by + AFTER : at + ROUTINE_LASTS, asleep: waiting(held, at), ...(more.room !== undefined && { circle: more.room }) })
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

  // ---------- Ending ----------

  const CLOSES: Record<"kept" | "broken" | "released", Outcome> = { kept: "done", broken: "failed", released: "stopped" }

  /** Its ending goes into the record first, then the job that carried it closes. told: the job has ended already. */
  function finish(p: PromiseKept, outcome: "kept" | "broken" | "released", why: string, how: { closed?: true } = {}) {
    if (p.ended) return
    const at = now()
    try {
      record.write(p.id, outcome === "released" ? "person" : "gate", { kind: "promise.ended", outcome, why: store.keep(why, p.id) })
    } catch (error) {
      // one that can't be written is tried again at the next beat: nothing is called kept or broken that isn't signed
      console.error(`Pact couldn't write down how a promise ended: ${error instanceof Error ? error.name : "unknown"}`)
      return
    }
    p.ended = { outcome, why, at }
    delete p.next
    delete p.asking
    if (looking?.id === p.id) looking = undefined
    const best = lowest(p.looks), last = p.looks.findLast(look => look.trouble === undefined)
    const found = best ? `The lowest I saw was ${money(best.price!)}${best.where ? ` at ${best.where}` : ""}, on ${dated(best.at, at)}.` : last ? `The last thing I found: ${last.found}` : ""
    const head = outcome === "kept" ? KEPT : outcome === "broken" ? BROKEN : RELEASED
    const words = [`${head}. ${why}`, outcome !== "released" || p.looks.length ? found : ""].filter(Boolean).join("\n\n")
    if (outcome !== "released") tell(p, `${head}. ${why}`)
    save(p)
    inRoom(p, `${head}. ${why}`)
    if (!how.closed) jobs.endPromise(p.id, CLOSES[outcome], outcome === "released" ? "person" : "gate", words)
  }

  // ---------- The cap ----------

  /** Its AI has used what it may before the date. It stops and asks, and goes on only with their yes. */
  function ask(p: PromiseKept) {
    if (p.asking || p.ended) return
    p.asking = true
    save(p)
    jobs.sleepLine(p.id, waiting(p, now()))
    const best = lowest(p.looks)
    jobs.desk.questions.ask(p.id, {
      kind: "yes", title: "Raise the cap, or end here with what I found?",
      lines: [
        `This promise has used about ${about(p.used)} tokens of its AI, and its cap is ${about(p.tokens)}.`,
        best ? `So far the lowest I saw was ${money(best.price!)}${best.where ? ` at ${best.where}` : ""}.` : p.looks.at(-1) ? `So far: ${p.looks.at(-1)!.found}` : "I have not looked yet.",
        "Raising it lets me use as much again.",
      ],
      yes: RAISE, no: END_HERE,
    }, {
      heard: ({ yes }) => {
        const mine = get(p.id)
        if (mine.ended) return
        delete mine.asking
        if (yes) {
          mine.tokens += Math.max(p.tokens, TOKENS)
          record.write(mine.id, "person", { kind: "promise.changed", terms: terms(mine), ...(mine.by !== undefined && { by: mine.by }) })
          if (!mine.next) mine.next = nextLook(mine, now())
          save(mine)
          jobs.sleepLine(mine.id, waiting(mine, now()), mine.next?.at)
        } else finish(mine, "released", "You ended it at its cap, with what I had found.")
      },
      gone: () => {
        const mine = store.get("promise", p.id)
        if (!mine || mine.ended || !mine.asking) return
        delete mine.asking // asked again at the next beat, if it is still at its cap
        save(mine)
      },
    })
    tell(p, "It has reached its cap and asks whether to go on.")
    save(p)
    jobs.keep(p.id, () => {}) // its job shows the question
  }

  // ---------- A look ----------

  /** A due promise starts its look, if no other is at one. What fell away while the Mac was off is counted first. */
  function start(p: PromiseKept) {
    const at = now()
    if (!jobs.look(p.id)) return
    looking = { id: p.id, due: p.next!.at, missed: missed(p, at), worked: 0 }
    views.changed("promises")
    views.changed(`promise/${p.id}`)
  }

  type Done = { found: string; where?: string; cents?: number; trouble?: string; tell?: boolean; next_minutes?: number; why?: string; done?: boolean }

  /** The look is over: what it found is signed and added to the trail, Pact's own choice of the next look is held to
   *  the promise's caps, and the promise sleeps again or ends. */
  function looked(id: Id, d: Done): string {
    const p = get(id), at = now()
    const mine = looking?.id === id ? looking : { id, due: p.next?.at ?? at, missed: 0, worked: 0 }
    looking = undefined
    const trouble = d.trouble !== undefined && flat(d.trouble, 300) ? flat(d.trouble, 300) : undefined
    const where = d.where !== undefined && flat(d.where, 100) ? flat(d.where, 100) : undefined
    const used = usedBy(id)
    const look: Look = {
      n: p.looks.length + 1, at, due: mine.due, found: flat(d.found, 400) || (trouble ?? "Nothing to say"), ...(where && { where }),
      // a price only where the look could read: one it couldn't is never guessed
      ...(d.cents !== undefined && trouble === undefined && { price: { cents: d.cents, currency: currency() } }),
      ...(trouble !== undefined && { trouble }), ...(mine.missed > 0 && { missed: mine.missed }),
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
    const fell = look.missed ? `Missed ${look.missed} ${look.missed === 1 ? "look" : "looks"} while this Mac was asleep or off. ` : ""
    const said = look.trouble !== undefined ? `I couldn’t read it this time: ${look.trouble}. I’ll try another way next time.` : look.found
    const then = next ? ` Next look ${when(next.at, at)}: ${next.why}.` : ""
    jobs.tell(id, `${fell}Look ${look.n}: ${said}${then}`)
    inRoom(p, `${fell}Look ${look.n}: ${said}${then}`)
    const ending = d.done ? { outcome: "kept" as const, why: `I finished what I promised after ${p.looks.length} ${p.looks.length === 1 ? "look" : "looks"}.` } : settle(p, at)
    if (look.told) tell(p, look.found)
    else if (look.missed && p.every) tell(p, fell.trim()) // a missed Monday is said, not silent
    else if (!ending && summaryDue(p, at)) { // the end says it all itself
      tell(p, summary(p, at, money))
      p.summed = at
    }
    save(p)
    if (ending) finish(p, ending.outcome, ending.why)
    else if (capReached(p)) {
      jobs.sleep(id, waiting(p, at), p.next?.at)
      ask(p)
    } else jobs.sleep(id, waiting(p, at), p.next?.at)
    return ending ? "The promise has ended." : `Written down. This look is over, and the promise sleeps until its next look${next ? ` ${when(next.at, at)}` : ""}.`
  }

  /** What one look's AI is told: the promise, what it found so far, and how a look ends. */
  function brief(id: Id): string | undefined {
    const p = store.get("promise", id)
    if (!p || p.ended) return
    const trail = p.looks.slice(-8).map(look => `- ${dated(look.at, now())}: ${look.trouble !== undefined ? `couldn't read (${look.trouble})` : look.found}${look.where ? `, at ${look.where}` : ""}`)
    return [
      `This job is a promise, and this run is one short look of it. You gave your word: “${p.sentence}”`,
      p.by !== undefined ? `It is for ${dated(p.by, now())}.` : `It repeats ${rhythm(p.every!)}, with no end.`,
      p.tell && `Tell them at once when: ${p.tell}. Say so with tell in look_done, and only by what you saw.`,
      trail.length ? `Your earlier looks:\n${trail.join("\n")}` : "This is the first look.",
      "Do one look now: open what you need, read it, and end with `look_done`, never with `finish`. Give the price as you read it, where it was, and when to look next with one short reason. If a page can't be read, say so in trouble, give no price, and try another way next time. Never guess.",
      "A promise never buys by itself. If the look comes to something that pays, books or sends, press it as always: they are asked, every time.",
    ].filter(Boolean).join("\n")
  }

  /** In any job: its AI offers a promise, the person sees its parts and says yes or no. */
  async function offer(job: Going, d: { what: string; days?: number; every?: "day" | "week" | "month"; tell?: string }): Promise<Got> {
    if (job.kept.promise) return { words: "This job is a promise already. End this look with look_done." }
    if (job.kept.part || job.kept.room !== undefined) return { words: "A promise can only be offered in their own job. Finish, and say what could be watched." }
    const at = now()
    let made: Parts
    try {
      made = parts({ what: d.what, ...(d.every ? { every: { each: d.every } } : { by: at + (d.days ?? 7) * DAY }), ...(d.tell !== undefined && { tell: d.tell }) })
    } catch (error) {
      return { words: error instanceof Sorry ? `${error.message} Nothing was offered.` : "That couldn't be offered." }
    }
    const said = sentence(made, at)
    const asked = jobs.desk.questions.ask(job.id, {
      kind: "yes", title: made.every ? `Shall I do this ${rhythm(made.every)}?` : `Shall I keep looking until ${dated(made.by!, at)}?`,
      lines: [said, `At most ${PER_DAY} looks a day, and about ${about(TOKENS)} tokens of your AI in all.`, "You can change, pause or release it under Promises."],
      yes: "Yes, promise", no: "Not now",
    })
    jobs.keep(job.id, () => {}) // the job shows that it asks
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

  jobs.promises({
    brief,
    async tool(job, tool, d) {
      if (tool === "promise") return offer(job, d as Parameters<typeof offer>[1])
      if (!job.kept.promise) return { words: "That is only for a look of a promise. End this job with finish." }
      // an AI that ends a look with finish has still ended the look, and the promise goes on
      const done: Done = tool === "finish" ? { found: String(d.result ?? ""), ...(d.done === false && { trouble: "The look didn't get through" }) } : d as Done
      return { words: looked(job.id, done), ended: true }
    },
  })

  // ---------- The heartbeat ----------

  /** Is any sleeping promise due? Nothing here uses an AI. After sleep or a restart it is the same question, and what
   *  fell away meanwhile is counted when the look starts. */
  function beat() {
    if (closed) return
    const at = now()
    if (looking) {
      const resting = jobs.resting(looking.id)
      if (resting !== false) looking = undefined // it ended, or was put to sleep by something else
      else if (store.get("job", looking.id)?.state === "working" && (looking.worked += BEAT) >= LOOK_MOST) {
        try { looked(looking.id, { found: "", trouble: "The look took too long, so I stopped it" }) } catch { looking = undefined }
      }
    }
    for (const p of all().filter(one => !one.ended).sort((a, b) => (a.next?.at ?? Infinity) - (b.next?.at ?? Infinity))) {
      try {
        if (jobs.resting(p.id) === undefined) { released(p, "The job that carried it had ended."); continue }
        const ending = looking?.id === p.id ? undefined : settle(p, at)
        if (ending) { finish(p, ending.outcome, ending.why); continue }
        if (looking?.id !== p.id && !p.paused && !p.asking && capReached({ ...p, used: usedBy(p.id) })) { p.used = usedBy(p.id); ask(p); continue }
        if (!looking && due(p, at)) start(p)
        else if (jobs.resting(p.id)) jobs.sleepLine(p.id, waiting(p, at), p.next?.at) // "tomorrow" becomes "today"
      } catch (error) {
        console.error(`Pact couldn't look after a promise: ${error instanceof Error ? error.name : "unknown"}`)
      }
    }
  }
  /** Its job ended without the promise's own ending: the person stopped it, which lets Pact off its word. */
  function released(p: PromiseKept, why: string) {
    finish(p, "released", why, { closed: true })
  }
  const arm = () => { off = o.later(BEAT, () => { beat(); if (!closed) arm() }) }
  arm()
  stops.push(jobs.onEnded(id => {
    const p = store.get("promise", id)
    if (p && !p.ended) released(p, "You stopped it.")
  }))
  if (o.onAwake) stops.push(o.onAwake(beat))

  // ---------- What windows see and ask ----------

  const shown = (look: Look): PromiseLook => ({
    n: look.n, at: look.at, found: look.found, ...(look.where && { where: look.where }), ...(look.price && { price: look.price }),
    ...(look.trouble !== undefined && { trouble: look.trouble }), ...(look.told && { told: true as const }), ...(look.missed && { missed: look.missed }),
  })
  function line(p: PromiseKept): PromiseLine {
    const last = p.looks.at(-1)
    return {
      id: p.id, title: p.title, what: p.what, sentence: p.sentence, made: p.made,
      ...(p.by !== undefined && { by: p.by }), ...(p.every && { every: p.every, rhythm: rhythm(p.every) }), ...(p.tell && { tell: p.tell }), ...(p.budget && { budget: p.budget }),
      state: p.ended ? p.ended.outcome : looking?.id === p.id ? "looking" : p.asking ? "asking" : p.paused ? "paused" : "open",
      ...(last && { last: shown(last) }), ...(p.next && !p.ended && { next: p.next }),
      used: Math.max(p.used, usedBy(p.id)), tokens: p.tokens, perDay: p.perDay, looks: p.looks.length, missed: p.looks.reduce((sum, look) => sum + (look.missed ?? 0), 0),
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
    if (!Number.isSafeInteger(many) || many < 1 || many > 100_000) return null
    const done = all().filter(p => p.ended).sort((a, b) => b.ended!.at - a.ended!.at)
    return { list: done.slice(0, many).map(line), total: done.length }
  })
  views.provide("promise/", (name): PromiseWhole | null => {
    const p = store.get("promise", name.slice("promise/".length))
    if (!p) return null
    const best = lowest(p.looks)
    return { ...line(p), trail: p.looks.map(shown).reverse(), ...(best && { lowest: shown(best) }) }
  })
  stops.push(store.onChange((kind, id) => { if (kind === "job" && store.get("promise", id)) { views.changed("promises"); views.changed(`promise/${id}`) } }))

  const handlers: Pick<Handlers, "promise" | "changePromise"> = {
    async promise(details) {
      const made = parts(details), at = now()
      const first = Math.max(at, firstLook(made, at))
      if (details?.see) return { sentence: sentence(made, at), first, tokens: TOKENS, perDay: PER_DAY }
      if (details.room !== undefined && !o.room?.here(String(details.room))) throw new Sorry("That room isn’t here any more.")
      const p = make(made, {
        ...(details.recipe !== undefined && { recipe: String(details.recipe), ...(details.blanks && { blanks: details.blanks }) }),
        ...(details.room !== undefined && { room: String(details.room) }), ...(details.after !== undefined && { after: String(details.after) }),
      })
      beat() // one that looks at once doesn't wait a minute for it
      return { promise: p.id, sentence: p.sentence, first, tokens: p.tokens, perDay: p.perDay }
    },
    async changePromise(details) {
      const p = get(details?.id), at = now()
      if (details.seen) {
        if (p.news) { delete p.news; save(p) }
        return
      }
      if (p.ended) throw new Sorry("That promise has ended.")
      if (details.release) return finish(p, "released", "You released it.")
      const whole = (n: unknown, least: number, most: number) => typeof n === "number" && Number.isSafeInteger(n) && n >= least && n <= most
      if (details.tokens !== undefined && !whole(details.tokens, 1000, 100_000_000)) throw new Sorry("That isn't a cap Pact can use.")
      if (details.perDay !== undefined && !whole(details.perDay, 1, 24)) throw new Sorry("Between 1 and 24 looks a day.")
      if (details.next !== undefined && (!whole(details.next, at, Number.MAX_SAFE_INTEGER) || (p.by !== undefined && details.next > p.by))) throw new Sorry("The next look has to be still to come, and before the date.")
      const changed: Parts = {
        what: details.what !== undefined ? flat(details.what, 500) : p.what,
        ...(details.every !== undefined ? { every: details.every } : details.by !== undefined ? { by: details.by } : p.every ? { every: p.every } : { by: p.by! }),
        ...(details.tell === null ? {} : details.tell !== undefined ? flat(details.tell, 300) ? { tell: flat(details.tell, 300) } : {} : p.tell ? { tell: p.tell } : {}),
        ...(p.budget && { budget: p.budget }),
      }
      const why = wrong(changed, at)
      if (why) throw new Sorry(why)
      const terms_ = details.what !== undefined || details.by !== undefined || details.every !== undefined || details.tell !== undefined || details.tokens !== undefined || details.perDay !== undefined
      const { by: _by, every: _every, tell: _tell, ...rest } = p
      const next: PromiseKept = { ...rest, ...changed, ...(details.tokens !== undefined && { tokens: details.tokens }), ...(details.perDay !== undefined && { perDay: details.perDay }) }
      if (terms_) next.sentence = sentence(changed, at)
      if (details.pause === true) next.paused = true
      else if (details.pause === false) delete next.paused
      if (details.next !== undefined) next.next = { at: details.next, why: "You chose this time" }
      // a date or a rhythm that changed, or a pause that ended past its look: the next look is worked out again
      else if (details.by !== undefined || details.every !== undefined || !next.next || (next.by !== undefined && next.next.at > next.by)) {
        const again = nextLook(next, at, next.next && next.next.at > at && (next.by === undefined || next.next.at <= next.by) ? next.next : undefined)
        if (again) next.next = again
      }
      if (terms_ || details.pause !== undefined) {
        record.write(p.id, "person", { kind: "promise.changed", terms: terms(next), ...(next.by !== undefined && { by: next.by }), ...(details.pause !== undefined && { paused: details.pause }) })
      }
      if (next.asking && !capReached(next)) {
        delete next.asking
        jobs.desk.questions.withdraw(p.id, "moot")
      }
      save(next)
      // a look that is under way is let finish. Paused, it sleeps from then on
      if (jobs.resting(p.id)) jobs.sleepLine(p.id, waiting(next, at), next.next?.at)
      if (terms_) jobs.tell(p.id, `You changed this promise. ${next.sentence}`)
      beat()
    },
  }

  return {
    handlers,
    /** Whether that job is a promise that hasn't ended. */
    is: (job: Id) => { const p = store.get("promise", job); return !!p && !p.ended },
    /** Pact is closing under a look: the look is put down, not the promise. It is due still, and is done after the start. */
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

export { GRACE }
