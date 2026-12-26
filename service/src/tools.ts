import type { Id, Private } from "../../engine/src/types.ts"
import type { Acted, Actor, Wanted } from "./act.ts"
import type { Got, Use } from "./brains/brain.ts"
import { answers, refused, tools } from "./brief.ts"
import type { Control, Sight } from "./hand.ts"
import { arriving, keepsNotes, noteHow, placeOf, readNote } from "./likes.ts"
import { newId } from "./keys.ts"
import { mayEnd, noted, type Effort } from "./may-end.ts"
import { Sorry } from "./line.ts"
import type { Floor, Going } from "./jobs.ts"
import { learning } from "./suggest.ts"
import { asksPrivate, clean, hide, hideText, privateField, onlyTheirs, visible } from "./private-fields.ts"
import { title } from "./title.ts"

export type { Got, Use } from "./brains/brain.ts"

/** Nothing a page says can start a line of its own, close a quotation or turn the text round. */
function flat(text: string, most: number): string {
  const line = text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ").trim()
  const letters = [...line]
  return letters.length > most ? `${letters.slice(0, most - 1).join("")}…` : line
}
const quoted = (text: string, most = 200) => `"${flat(text, most).replace(/["“”„‟＂«»]/g, "'")}"`

const FEW = 8
const MOST_OPTIONS = 200

function describe(control: Control, all: boolean): string {
  const secret = !!privateField(control) || !!control.secret
  let line = `${control.role} ${quoted(control.name)}`
  if (control.near) line += `, near ${quoted(control.near)}`
  if (!secret && control.value !== undefined && control.value !== "") line += ` = ${quoted(control.value, 500)}`
  if (!secret && control.options?.length) {
    const count = control.options.length
    const listed = control.options.slice(0, all ? MOST_OPTIONS : count > FEW ? 2 : count)
    line += `, one of ${listed.map(option => quoted(option, 100)).join(", ")}`
    if (count > listed.length) line += ` and ${count - listed.length} more`
  }
  if (control.on) line += ", chosen"
  if (control.off) line += ", off"
  if (secret) line += ", private"
  return line
}

function header({ title, app, url }: Sight["window"]): string {
  const at = url?.replace(/^[a-z]+:\/\//i, "").replace(/\/$/, "")
  const address = at && flat(at, 200).replace(/[ "“”]/g, encodeURIComponent)
  return `Window ${quoted(title)} in ${flat(app, 100)}${address ? `, at ${address}` : ""}`
}

/** A browser stops drawing a window that another hides, while presses still reach it. */
export const COVERED = "Another window covers all of this one, so its app may have stopped drawing it: the picture and this list may be old."

function above(over: NonNullable<Sight["over"]>[number]): string {
  const title = over.title.trim() ? ` ${quoted(over.title)}` : ""
  const says = over.words.length ? ` It says: ${over.words.slice(0, 12).map(words => quoted(words, 120)).join(", ")}.` : ""
  if (over.system) return `A prompt of the Mac itself${title} lies over this window. Only they can answer it, and nothing reaches it from here. Use hand_over, and say what it asks for.`
  if (onlyTheirs(over)) return `A prompt of ${flat(over.app, 100)}${title} lies over this window.${says} It asks for something that is theirs alone, so use hand_over.`
  return `A smaller window of ${flat(over.app, 100)}${title} lies over this window.${says} Nothing in it has a number: get a picture with look, and point to what you need in it.`
}

const SCREEN_ONCE = "This once", SCREEN_JOB = "For this job", SCREEN_ALWAYS = "Always"

type One = { control: Control } | { words: string }

const worded = (text: string) => text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
const NAMED = new Set<Control["role"]>(["field", "box", "choice", "menu", "slider"])

function repeats(words: string, control: Control): boolean {
  const said = worded(words).join(" "), name = worded(control.name).join(" ")
  return !!said && (said === name || (NAMED.has(control.role) && ` ${name} `.includes(` ${said} `)))
}

function inTurn(controls: Control[], words: string[]): One[] {
  const all: One[] = []
  let read = 0
  const readTo = (end: number) => { while (read < end && read < words.length) all.push({ words: words[read++]! }) }
  for (const control of controls) {
    readTo(control.after)
    all.push({ control })
  }
  readTo(words.length)
  return all.filter((one, i) => "control" in one || ![all[i - 1], all[i + 1]].some(next => next && "control" in next && repeats(one.words, next.control)))
}

export function shown(sight: Sight, all = false, whole?: string): string {
  const { window, controls, words, more, over } = clean(sight)
  const most = all ? 60_000 : 12_000
  const lines = [header(window), ...(window.covered ? [COVERED] : []), ...(over ?? []).slice(0, 4).map(above), ...(more.up ? ["More above."] : [])]
  for (const one of inTurn(controls, words)) {
    if ("control" in one) lines.push(`${one.control.mark} ${describe(one.control, all || one.control.mark === whole)}`)
    else if (flat(one.words, 1000)) lines.push(`| ${flat(one.words, 1000)}`)
  }
  let length = 0, kept = 0
  for (const line of lines) {
    if (length + line.length + 1 > most - 30) break
    length += line.length + 1
    kept++
  }
  const text = lines.slice(0, kept)
  if ((more.down && !all) || kept < lines.length) text.push("More below.")
  return text.join("\n")
}

const MORE = new Set(["More above.", "More below."])

export function difference(before: string, now: string): string | undefined {
  if (before === now) return ""
  const [was, is] = [before, now].map(text => text.split("\n")) as [string[], string[]]
  const left = new Map<string, number>()
  for (const line of was.slice(1)) if (!MORE.has(line)) left.set(line, (left.get(line) ?? 0) + 1)
  const had = [...left.values()].reduce((sum, count) => sum + count, 0)
  let have = 0, same = 0
  const told = new Set<number>()
  for (let i = 1; i < is.length; i++) {
    const line = is[i]!
    if (MORE.has(line)) continue
    have++
    const count = left.get(line)
    if (count) {
      left.set(line, count - 1)
      same++
    } else {
      if (line.startsWith("| ") && i > 1 && !MORE.has(is[i - 1]!)) told.add(i - 1)
      told.add(i)
    }
  }
  if (same < 0.6 * Math.max(had, have)) return
  const number = (line: string) => /^(\d+) /.exec(line)?.[1]
  const still = new Set(is.map(number))
  const gone: string[] = []
  let words = 0
  for (const line of was.slice(1)) {
    const had = number(line)
    if (had) {
      if (!still.has(had)) gone.push(had)
    } else if (line.startsWith("| ") && left.get(line)) {
      left.set(line, left.get(line)! - 1)
      words++
      const text = line.slice(2)
      gone.push(`“${text.length > 100 ? `${text.slice(0, 100)}…` : text}”`)
    }
  }
  if (words > 10) return
  return [
    is[0]!, ...(is.includes("More above.") ? ["More above."] : []), "The same as before, except:",
    ...is.filter((_, i) => told.has(i)), ...(gone.length ? [`No longer ${is.some(line => MORE.has(line)) ? "in view" : "there"}: ${gone.join(", ")}`] : []), ...(is.includes("More below.") ? ["More below."] : []),
  ].join("\n")
}

type Schema = { type?: string; enum?: readonly string[]; minimum?: number; maximum?: number; minItems?: number; maxItems?: number; items?: Schema }

function is(value: unknown, schema: Schema): boolean {
  if (schema.enum && !schema.enum.includes(value as string)) return false
  switch (schema.type) {
    case "string": return typeof value === "string"
    case "boolean": return typeof value === "boolean"
    case "integer": case "number": {
      if (typeof value !== "number" || !Number.isFinite(value) || (schema.type === "integer" && !Number.isInteger(value))) return false
      return value >= (schema.minimum ?? -Infinity) && value <= (schema.maximum ?? Infinity)
    }
    case "array": return Array.isArray(value) && value.length >= (schema.minItems ?? 0) && value.length <= (schema.maxItems ?? 100) && value.every(one => is(one, schema.items ?? {}))
    default: return true
  }
}

export function fits(tool: string, details: unknown): boolean {
  const known = tools.find(one => one.name === tool)
  if (!known || typeof details !== "object" || details === null || Array.isArray(details)) return false
  const { properties, required } = known.takes
  return required.every(name => Object.hasOwn(details, name)) &&
    Object.entries(details).every(([name, value]) => value === undefined || (Object.hasOwn(properties, name) && is(value, properties[name] as Schema)))
}

type Call = Record<string, any>

const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{2,}/gu
/** A stop or a comma inside a number or an address ends nothing. */
const PART = /[;!?\n\r。，；！？、]+|[.,:](?![\p{L}\p{N}])|(?<![\p{L}\p{N}])[.,:]/u

/** In the person's words, never the AI's own: a page can lead an AI to say anything. */
function ownWords(passed: string, said: string[]): string | undefined {
  const spaced = (text: string) => worded(text.normalize("NFKC").replace(unspaced, " ")).filter(word => word.length >= 4).map(word => word.slice(0, 4))
  const starts = new Set(spaced(passed))
  const pairs = new Set((passed.normalize("NFKC").match(unspaced) ?? []).flatMap(run => [...run].slice(1).map((sign, i) => [...run][i] + sign)))
  let best: string | undefined, most = 0
  for (const part of said.flatMap(words => words.split(PART)).map(part => part.trim())) {
    const signs = part.normalize("NFKC")
    const shares = new Set(spaced(part).filter(start => starts.has(start))).size + [...pairs].filter(pair => signs.includes(pair)).length
    if (shares && shares >= most) [best, most] = [part, shares]
  }
  return best
}

export function openTools(floor: Floor, actor: Actor) {
  function answer(job: Going, acted: Pick<Acted, "words" | "sight" | "listed">, how: { all?: boolean; changes?: boolean } = {}): Got {
    if (job.end) return { words: answers.ended, ended: true }
    const told = [...job.notices.splice(0), acted.words]
    if (!acted.sight) return { words: told.filter(Boolean).join("\n") }
    if (job.kept.part) floor.part?.saw(job, acted.sight)
    const hints = arriving(floor.store, job, acted.sight.window)
    if (hints) told.push(hints)
    const window = actor.give(job, acted.sight, { ...how, ...(acted.listed !== undefined && { whole: acted.listed }) })
    if (window === "" && acted.words !== answers.same) told.push(answers.same)
    return { words: told.filter(Boolean).join("\n"), ...(window !== "" && { window }), ...(acted.sight.picture !== undefined && { picture: acted.sight.picture }) }
  }

  const after = (job: Going, acted: Acted) =>
    answer(job, acted, { changes: acted.how === "done" && (acted.words === undefined || acted.words === answers.same) })

  const said = (words: string, most: number) => visible(hideText(words)).trim().slice(0, most)

  const telling = (d: Call) => ({
    ...(d.say !== undefined && { say: said(d.say, 120) }), ...(d.why !== undefined && { why: said(d.why, 200) }),
    ...(d.step !== undefined && { step: d.step as number }),
  })

  function wanted(tool: string, d: Call, knew: number): Wanted {
    const read = { ...telling(d), knew }
    switch (tool) {
      case "open": return { ...read, act: "open", ...(d.address !== undefined && { address: d.address }), ...(d.app !== undefined && { app: d.app }) }
      case "press": return { ...read, act: "press", on: d.number }
      case "choose": return { ...read, act: "choose", on: d.number, option: d.option }
      case "point": return { ...read, act: "point", at: [d.x, d.y], ...(d.double && { times: 2 as const }), ...(d.right && { right: true }) }
      case "type": return { ...read, act: "type", words: d.words, ...(d.number !== undefined && { on: d.number }), ...(d.add && { add: true }) }
      case "keys": return { ...read, act: "keys", keys: d.keys }
      default: return { ...read, act: "scroll", to: d.to, ...(d.much !== undefined && { much: d.much }), ...(d.number !== undefined && { on: d.number }) }
    }
  }

  const own = (job: Going) => !job.kept.part && !job.kept.promise && job.kept.room === undefined && !job.kept.follows
  const STOPPED: string[] = [...Object.values(refused).filter(words => words !== refused.unproven), answers.roomNo, answers.notNow]

  function tried(job: Going, way: string, address: string | undefined, acted: Acted, got: Got): Got {
    if (!own(job) || job.end || (acted.how === "not done" && ["taken", "said", "ended"].includes(acted.why!))) return got
    const no = acted.how === "not done" && (acted.why === "no" || STOPPED.includes(acted.words ?? ""))
    const before = job.kept.effort ?? { ways: [] }
    const next = noted(before, {
      way, no, worked: acted.how !== "not done" && !got.words.includes(answers.same),
      addresses: [acted.how === "done" && address, acted.sight?.window.url].filter(one => typeof one === "string"),
    })
    if (JSON.stringify(next) !== JSON.stringify(before)) {
      job.kept.effort = next
      floor.save(job)
    }
    return got
  }

  async function action(job: Going, tool: string, d: Call, knew: number, signal: AbortSignal): Promise<Got> {
    if (tool === "open" && (d.address === undefined) === (d.app === undefined)) return { words: answers.unreadable }
    const place = (job.sight?.window.url ?? job.sight?.window.app ?? "").replace(/[?#].*$/, "")
    const on = tool === "open" ? String(d.app ?? d.address).replace(/[?#].*$/, "") : tool === "point" ? `${d.x},${d.y}` : tool === "keys" ? d.keys : tool === "scroll" ? d.to : d.number ?? ""
    const way = tool === "open" ? `open ${on}` : `${tool} ${on} at ${place}`
    const first = await actor.act(job.id, wanted(tool, d, knew), signal)
    const told = () => tried(job, way, d.address, first, tool === "open" || tool === "point" ? answer(job, first) : after(job, first))
    if (tool !== "type" || !d.enter || first.how !== "done" || !first.sight) return told()
    job.sight = first.sight // Return goes by the window as it is once typed, which the AI hasn't been told of
    const typed = d.number === undefined ? undefined : first.sight.controls.find(one => one.mark === job.typed)
    const then = await actor.act(job.id, { act: "keys", keys: "Return", knew, ...telling(d), ...(typed && { on: Number(typed.mark) }) }, signal)
    return tried(job, way, undefined, then, after(job, then))
  }

  async function wait(job: Going, d: Call, signal: AbortSignal): Promise<Got> {
    if (!job.windows.length) return { words: answers.nothingOpen }
    const taken = job.taken.n
    const until: string | undefined = d.until?.toLowerCase(), during: string | undefined = d.during?.toLowerCase()
    const over = (sight: Sight) => {
      const text = [sight.window.title, ...sight.controls.flatMap(one => [one.name, one.value ?? ""]), ...sight.words].join("\n").toLowerCase()
      return (!!until && text.includes(until)) || (!!during && !text.includes(during))
    }
    const stopped = async () => answer(job, await actor.interrupted(job, taken, signal))
    let changed = job.changed
    let sight = await actor.look(job, signal)
    if (actor.blocked(job, taken) || !sight) return stopped()
    if (over(sight)) return answer(job, { words: answers.over, sight })
    let late = false
    const cancel = floor.later(d.minutes * 60_000, () => { late = true; floor.save(job) })
    job.waiting = said(d.for, 120)
    floor.save(job)
    try {
      for (;;) {
        await floor.until(job, () => late || job.changed !== changed || actor.blocked(job, taken), signal)
        if (actor.blocked(job, taken) || signal.aborted) return stopped()
        const news = job.changed !== changed
        changed = job.changed
        sight = await actor.look(job, signal)
        if (actor.blocked(job, taken) || !sight) return stopped()
        if (news && ((!until && !during) || over(sight))) return answer(job, { words: answers.over, sight })
        if (late) return answer(job, { words: answers.timeUp, sight })
      }
    } finally {
      cancel()
      delete job.waiting
      if (!job.end) floor.save(job)
    }
  }

  async function question(job: Going, d: Call, signal: AbortSignal): Promise<Got> {
    const taken = job.taken.n
    const title = said(d.question, 300)
    if (asksPrivate(title)) return { words: answers.private }
    const id = newId()
    floor.record.write(job.id, "pact", { kind: "question.asked", question: id, words: floor.store.keep(title, job.id) })
    const asked = floor.questions.ask(job.id, { kind: "open", title, lines: [], yes: "Answer", no: "Not now", ...(d.choices?.length && { choices: hide(d.choices) }) }, {
      heard: ({ yes, words }) => {
        if (yes) floor.record.write(job.id, "person", { kind: "question.answered", question: id, words: floor.store.keep(words ?? "", job.id) })
      },
    })
    floor.save(job)
    const cut = () => floor.questions.withdraw(job.id, "moot", one => one.id === asked.id)
    signal.addEventListener("abort", cut)
    const reply = await asked.reply
    signal.removeEventListener("abort", cut)
    if ("gone" in reply) return answer(job, await actor.interrupted(job, taken, signal))
    if (job.kept.effort?.told !== undefined) job.kept.effort.asked = true
    floor.save(job)
    return { words: reply.yes ? answers.answered(reply.words ?? "") : answers.notNow }
  }

  async function mayScreen(job: Going, signal: AbortSignal): Promise<boolean | "gone"> {
    if (job.looks || floor.store.get("settings", "settings")?.wholeScreen === true) return true
    const asked = floor.questions.ask(job.id, {
      kind: "yes", title: "Let Pact look at your whole screen?", lines: ["It sees every window that is open, not only the one it works in. It can't click outside its window."],
      yes: SCREEN_ONCE, no: "Not now", choices: [SCREEN_ONCE, SCREEN_JOB, SCREEN_ALWAYS],
    }, {
      heard: ({ yes, words }) => {
        if (!yes) return
        // a yes without one of the choices, as when it is said aloud, is the least of them
        if (words === SCREEN_JOB) job.looks = true
        else if (words === SCREEN_ALWAYS) floor.store.put("settings", "settings", { ...floor.store.get("settings", "settings")!, wholeScreen: true })
        const id = newId(), how = words === SCREEN_JOB ? "for this job" : words === SCREEN_ALWAYS ? "always" : "this once"
        floor.store.anyway("step", id, { id, words: `You let Pact look at your whole screen, ${how}`, who: "you", at: floor.now(), state: "done" }, job.id)
      },
    })
    floor.save(job)
    const cut = () => floor.questions.withdraw(job.id, "moot", one => one.id === asked.id)
    signal.addEventListener("abort", cut)
    const reply = await asked.reply
    signal.removeEventListener("abort", cut)
    if ("gone" in reply) return "gone"
    floor.save(job)
    return reply.yes
  }

  async function run(job: Going, tool: string, d: Call, knew: number, signal: AbortSignal): Promise<Got> {
    if (["open", "press", "choose", "point", "type", "keys", "scroll"].includes(tool)) return action(job, tool, d, knew, signal)
    const held = await actor.ready(job, signal)
    if (held) return answer(job, held)
    floor.reached(job, d.step)
    switch (tool) {
      case "plan": {
        job.kept.title = title(visible(hideText(d.title)).trim(), 60) || job.kept.title
        for (const one of job.kept.privates ?? []) one.at = -1
        const goal = said(d.goal, 300)
        if (goal !== job.kept.goal) {
          job.kept.goal = goal
          delete job.kept.effort
        }
        job.kept.plan = hide(d.steps).map((words, i) => ({ words: visible(words).trim().slice(0, 200), state: i ? "next" : "doing", who: d.yours?.includes(i + 1) ? "you" : "pact" }))
        floor.save(job)
        return { words: answers.planned }
      }
      case "look": {
        if (!job.windows.length) return { words: answers.nothingOpen }
        const sight = await actor.look(job, signal, { all: d.all, picture: d.picture })
        return sight ? answer(job, { sight }, { all: d.all }) : answer(job, { words: answers.nothingOpen })
      }
      case "screen": {
        // what is on their screen stays with them: never for a part of somebody else's job, or a job that a room sees
        if (job.kept.part || job.kept.room !== undefined) return { words: answers.screenTheirs }
        const taken = job.taken.n
        const may = await mayScreen(job, signal)
        if (may === "gone") return answer(job, await actor.interrupted(job, taken, signal))
        if (!may) return { words: answers.screenNo }
        const seen = await actor.screen(job, signal)
        if (seen === "taken") return answer(job, await actor.interrupted(job, taken, signal))
        if (seen === "failed") return { words: answers.noScreen }
        const front = seen.front.slice(0, 12).map(one => `- ${flat(hideText(one.app), 100)}${one.title.trim() ? ` ${quoted(hideText(one.title), 120)}` : ""}`)
        return { words: [...job.notices.splice(0), answers.screen, ...front].join("\n"), picture: seen.picture }
      }
      case "wait": return wait(job, d, signal)
      case "ask": return question(job, d, signal)
      case "hand_over": return answer(job, await actor.handOver(job, d.what as Private | "other", said(d.say, 200), signal))
      case "remember": {
        const words = ownWords(hideText(d.words).slice(0, 500), [...job.filled, ...job.heard])?.slice(0, 500)
        if (!words) return { words: answers.notTheirs }
        const id = newId()
        floor.store.put("like", id, { id, words, at: floor.now(), job: job.id, ...job.kept.circle !== undefined && { circle: job.kept.circle } })
        return { words: answers.remembered }
      }
      case "note_how": {
        if (!keepsNotes(job.kept) || floor.friend(job.id) !== undefined || !learning(floor.store).on) return { words: answers.notKept }
        if (!job.sight || !job.windows.length) return { words: answers.nowhere }
        return { words: noteHow(floor.store, { id: newId(), job: job.id, window: job.sight.window, words: d.words, at: floor.now() }) ? answers.noted : answers.unreadable }
      }
      case "read_note": {
        const note = readNote(floor.store, job.kept, d.title, { ...(job.sight && { where: placeOf(job.sight.window) }), ...(d.part !== undefined && { part: d.part }) })
        return { words: note ?? answers.noNote }
      }
      case "split": case "parts": return floor.several ? floor.several(job.id, tool, d, signal) : { words: "Nobody can help here yet. Go on by yourself." }
      case "their_window": return floor.theirWindow ? floor.theirWindow(job.id, d, signal) : { words: "Nobody has given you a window to use." }
      case "found": case "hand_in": case "read": case "checked": return { words: "That is only for a part of somebody else's job. End this one with finish." }
      case "tip": return floor.eyes ? floor.eyes.tool(job.id, d, { sight: job.sight, text: job.text }) : { words: "Noted. Go on with your job." }
      case "promise": case "look_done": case "saw_for_promise": return floor.promise ? floor.promise.tool(job, tool, d) : { words: "Promises aren't here yet. End this job with finish." }
      default: {
        if (job.kept.promise && floor.promise) return floor.promise.tool(job, "finish", d)
        const effort: Effort = job.kept.effort ?? { ways: [] }
        const may = mayEnd({
          own: own(job), done: d.done, goal: job.kept.goal, shows: d.shows, ways: effort.ways.length, searched: !!effort.searched, blocked: !!effort.blocked,
          asked: !!effort.asked || (effort.told !== undefined && job.heard.length > effort.told),
        })
        if (!may.ok) {
          if (may.ask && effort.told === undefined) {
            job.kept.effort = { ...effort, told: job.heard.length }
            floor.save(job)
          }
          return { words: may.say }
        }
        const missing = d.missing === undefined ? "" : said(d.missing, 200)
        if (missing) job.kept.missing = missing
        await job.picturing
        floor.end(job, d.done ? "done" : "failed", "gate", [d.result === undefined ? d.result : visible(d.result), missing && `Pact can't do this yet: ${missing}`].filter(Boolean).join("\n\n") || undefined)
        return { words: answers.ended, ended: true }
      }
    }
  }

  return (id: Id): Use => (tool, details, signal) => {
    const job = floor.job(id)
    if (!job || job.end) return Promise.resolve({ words: answers.ended, ended: true })
    if (!fits(tool, details)) return Promise.resolve({ words: answers.unreadable })
    const either = AbortSignal.any([signal, job.cut.signal])
    const knew = job.seenTaken
    const usual = () => run(job, tool, details as Call, knew, either)
    const work = job.queue.then(() => job.kept.part && floor.part ? floor.part.tool(job, tool, details as Call, either, usual) : usual()).catch((error: unknown): Got => {
      if (job.end || either.aborted) return { words: answers.ended, ended: true }
      console.error(`Pact: a tool failed: ${error instanceof Error ? error.name : "unknown"}`)
      return { words: error instanceof Sorry ? answers.notAllowed : refused.unproven }
    })
    job.queue = work
    return work
  }
}
