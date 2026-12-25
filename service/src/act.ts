// The only way anything touches the screen. An AI's choice goes in; plain code reads the window for itself,
// asks the gate, and only then do the hands do it, once.
import { canon } from "../../engine/src/canon.ts"
import { print } from "../../engine/src/crypto.ts"
import { decide, placeOff } from "../../engine/src/gate.ts"
import { aboutPast, disguised, meaningOf, receiptsOn, type Thing } from "../../engine/src/meaning.ts"
import { kept, LEFT_OUT } from "../../engine/src/recipe.ts"
import { amounts, atLeast, showsTotal, toPay, written } from "../../engine/src/money.ts"
import { counted, notPaid } from "./paid.ts"
import type { Act, Action, Body, Device, Event, Find, Id, Meaning, Money, Outcome, Private as Theirs, Reason, Result, Where } from "../../engine/src/types.ts"
import { answers, refused } from "./brief.ts"
import type { Box, Parts } from "./contract.ts"
import type { Control, Did, Frame, Sight, Window } from "./hand.ts"
import { askTheRoom, OVER, type Asked } from "./group.ts"
import { newId } from "./keys.ts"
import { Sorry } from "./line.ts"
import type { Going, Floor } from "./jobs.ts"
import { clean, hide, hideText, onlyTheirs, privateField, privateNames, visible } from "./private-fields.ts"
import { roomPromisePays, waitsForRoom } from "./promise-room.ts"
import type { Asking } from "./questions.ts"
import { difference, shown } from "./tools.ts"

/** A thing's number, or how a recipe finds it. */
export type On = number | Find
/** say, why and step are what the person reads. knew: how often they had taken over, as far as the AI had heard when it called. */
/** touch: a member of a room does it in this window, which its owner gave them control of. Their Mac signed that touch,
 *  it is in this job's record, and the gate writes the action for it under their own grant (0.3). */
export type Wanted = { say?: string; why?: string; step?: number; knew?: number; touch?: { id: Id; grant: Id } } & (
  | { act: "open"; address?: string; app?: string }
  | { act: "press"; on: On }
  | { act: "choose"; on: On; option: string }
  | { act: "point"; at: [x: number, y: number]; times?: 1 | 2; right?: boolean }
  | { act: "type"; on?: On; words: string; add?: boolean }
  | { act: "keys"; keys: string; on?: On }
  | { act: "scroll"; to: "down" | "up" | "left" | "right"; much?: number; on?: On })

/** listed: the mark of a list whose every option the window that goes back should show. */
export type Acted = { how: "done" | "unknown" | "not done"; words?: string; why?: Why; sight?: Sight; listed?: string }
/** Why it wasn't done: it isn't there, they said no, they took over or paused, they said something, the job ended, or it isn't allowed. */
export type Why = "gone" | "no" | "taken" | "said" | "ended" | "refused"

/** The web address that was meant, with https where no scheme was written. Nothing for any other kind, or for words. */
function webAddress(written: string): string | undefined {
  let url = written.trim()
  if (!/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(url)) {
    const host = url.split(/[/?#]/)[0]!.replace(/:\d+$/, "")
    if (/\s/.test(url) || !(host.includes(".") || host.toLowerCase() === "localhost")) return
    url = `https://${url}`
  }
  if (/^https?:\/\//i.test(url) && URL.canParse(url)) return url
}

const AWAY = "Waiting for its window, which is minimised or on another Space"
const isAway = (error: unknown) => error instanceof Sorry && error.message === "away"
const PATIENCE = 20_000 // how long it waits for their keyboard before it asks
type Waits = "busy" | "away" // nothing was done, and it can be once the window is usable
type Performed = { did: false; why: Waits } | { result: Result; why?: Exclude<Extract<Did, { did: false }>["why"], Waits>; options?: string[] }
const notDone = (why: Why, words: string, sight?: Sight): Acted => ({ how: "not done", why, words, ...(sight && { sight }) })

/** What the gate refuses because of the person's own hands, not because of a rule. */
const whyNot = (reason: Reason): Why => reason === "declined" ? "no" : reason === "person_in_control" || reason === "paused" ? "taken" : reason === "closed" ? "ended" : "refused"

// ---------- What is kept about a thing ----------

/** Where each part stands in the kept text of an action's `what`. nth: which one, only where several read the same. */
const PARTS = ["act", "app", "site", "role", "name", "near", "drawn", "option", "words", "key", "cents", "currency", "to", "message", "address", "nth", "page"] as const
export type What = Partial<Record<(typeof PARTS)[number], string | number>>

const identify = (what: What) => JSON.stringify(PARTS.map(part => what[part] ?? ""))

export function readWhat(text: string): What {
  const list = JSON.parse(text) as (string | number)[]
  return Object.fromEntries(PARTS.flatMap((part, i) => list[i] === "" || list[i] === undefined ? [] : [[part, list[i]]]))
}

/** The controls a recipe means by this, in reading order: nth counts among those that read the same, near and all.
 *  If none does, capital letters may differ, as long as that leaves only one. */
export function matching(controls: Control[], find: Find): Control[] {
  const among = (read: (text: string) => string) => {
    const same = (a = "", b = "") => read(kept(a)) === read(kept(b))
    return controls.filter(one => one.role === find.role && same(one.name, find.name) && (find.near === undefined && find.nth === undefined || same(one.near, find.near)))
  }
  const exactly = among(text => text)
  if (exactly.length) return exactly
  const nearly = among(text => text.toLowerCase())
  return nearly.length === 1 ? nearly : []
}

const HIDDEN = "\ue000"
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** The controls a recipe's step means. Where the recipe left something out of a name, anything may stand there,
 *  as long as the rest says something and only one control fits. */
export function fitting(controls: Control[], find: Find): Control[] {
  const parts = [find.name, find.near ?? ""].map(text => kept(text.replaceAll(LEFT_OUT, HIDDEN)))
  if (!parts.join("").includes(HIDDEN)) return matching(controls, find)
  if (find.nth !== undefined || !/[\p{L}\p{N}]/u.test(parts[0]!)) return []
  const [name, near] = parts.map(text => new RegExp(`^${text.split(HIDDEN).map(escape).join("(?<![\\p{L}\\p{N}])\\S(?:.*\\S)?(?![\\p{L}\\p{N}])")}$`, "iu"))
  const found = controls.filter(one => one.role === find.role && name!.test(kept(one.name)) && (find.near === undefined || near!.test(kept(one.near ?? ""))))
  return found.length === 1 ? found : []
}

/**
 * What Pact read about the thing for itself, right now. identity: all that a yes covers, to the letter. same: what makes
 * it the same thing, however it is reached, for a no and for what was done before.
 */
type Reading = {
  meaning: Meaning
  money?: Money
  keep?: Box[] // where the amount stands besides the button
  least?: Money // the page shows this price and no total
  to?: string
  message?: string
  field?: string // what the page calls where the message was typed, when nothing else says who it goes to
  recipients?: string[] // all of them as written, one line each
  more?: number // how many letters of the message are beyond what is shown
  filled?: string // what this job typed and chose on the page
  asks?: Money // what the page asks for, where the action itself has no price
  priced?: boolean // a booking on a page that shows a price, which nothing allowed ahead covers
  returns?: boolean // it is Return that pays
  where: Where
  place: string // the site or app, as a person reads it
  control?: Control
  at?: Frame
  window?: number // the one it was read in, and the only one it may be done in
  hidden?: boolean // a private field lies over it, so what is drawn there couldn't be read
  act: Wanted["act"]
  receipted?: boolean // the window already said something had been bought or booked
  identity: string
  same: string
  closed?: string // why nothing is done there, as the AI is told
}

/** Every field that says who a message goes to, as the question shows it. */
function everybody(sight: Sight): string[] {
  return sight.controls.filter(control => control.role === "field" && control.value?.trim()).flatMap(control => {
    const name = label(control)
    const says = TO.has(name) ? "To" : !OTHERS.test(name) ? undefined : /^(bcc|cci|cco|blind|密送|密件副本|숨은)/iu.test(name) ? "Hidden copy to" : "Copy to"
    return says ? [`${says} ${hideText(control.value!.trim()).replace(/\s+/g, " ")}`] : []
  })
}

/**
 * What a person or this job fills in or chooses, on the whole page. A yes is to all of it. Sliders, tabs and a browser's
 * own bar move by themselves, so they don't count.
 */
const state = (sight: Sight) => sight.controls.filter(control => !privateField(control) &&
  (control.role === "box" || control.role === "choice" ? control.on : (control.role === "menu" || control.role === "field" && !control.search) && !!control.value))
  .map(control => [control.role, control.name, control.value ?? "", !!control.on])

const TICKED = new Set<Control["role"]>(["box", "choice", "item"])
/** A control this job typed into or chose. A mark is never given twice in a window, whatever its address becomes. */
const setKey = (window: number, mark: string) => `${window}\n${mark}`

/** What this job typed and chose on the page, in reading order, in one line. A bare number is said with its name. */
function filledIn(sight: Sight, set: Set<string> | undefined, not: Control[]): string | undefined {
  const values = sight.controls.flatMap(control => {
    if (!set?.has(setKey(sight.window.id, control.mark)) || privateField(control) || not.includes(control) || TO.has(label(control)) || OTHERS.test(label(control))) return []
    const value = (TICKED.has(control.role) ? (control.on ? control.name : "") : control.value ?? "").replace(/\s+/g, " ").trim()
    if (!value) return []
    return [/^[\p{N}\p{P}\p{S} ]+$/u.test(value) && control.name ? `${control.name} ${value}` : value]
  })
  const line = [...hideText(values.join(", "))]
  return line.length > MOST_FILLED ? `${line.slice(0, MOST_FILLED - 1).join("")}…` : line.join("") || undefined
}

// Words that go without saying beside a title.
const PLAIN = "now here this that the a an your my it today confirm please continue"
const SAYS: Partial<Record<Meaning, string>> = {
  pay: "pay paying buy buying place placing order ordering purchase purchasing check checking checkout out complete completing",
  book: "book booking reserve reserving appointment", send: "send sending message reply replying email mail",
  delete: "delete deleting remove removing", share: "share sharing", sign_in: "sign signing log logging in",
}
const spoken = (text: string) => text.normalize("NFKC").toLowerCase().match(/\p{L}+|\p{N}+(?:[.,]\p{N}+)*/gu) ?? []

/** Whether the title already says all of it. A number it doesn't have is always worth knowing. */
function nothingNew(words: string, meaning: Meaning, title: string) {
  const known = new Set(spoken(`${title} ${PLAIN} ${SAYS[meaning] ?? ""}`))
  return spoken(words).every(word => known.has(word))
}

/** The button's own words, where they say more than the title does. */
function itsWords(meaning: Meaning, title: string, control: Control | undefined): string | undefined {
  if (!weighty.has(meaning) || !control || control.role === "field" || nothingNew(control.name, meaning, title)) return
  return `The ${control.role === "link" ? "link" : "button"} says “${hideText(control.name).replace(/\s+/g, " ").slice(0, 60)}”`
}

/** An AI's words, marked as its own. */
const itsOwn = (...said: (string | undefined)[]): string | undefined => {
  const [first, ...others] = said.flatMap(words => words ? [words] : [])
  if (first === undefined) return
  const words = others.reduce((line, next) => `${line}${/[.!?…:。！？]$/.test(line) ? "" : "."} ${next}`, first)
  return `“${words.replace(/[“”„‟«»"]/g, "'")}”`
}

type Card = [line: string | 0 | false | undefined, is?: "own" | "place" | "to" | "found"][]

/** The lines of a question, and which of them is what. */
function laidOut(card: Card, sum?: { sum: string; orMore?: boolean }): { lines: string[]; parts: Parts } {
  const there = card.filter((one): one is [string, Card[number][1]] => !!one[0])
  const where = (is: Card[number][1]) => there.flatMap((one, i) => one[1] === is ? [i] : [])
  const [own] = where("own"), [place] = where("place"), to = where("to"), found = where("found")
  return {
    lines: there.map(one => one[0]),
    parts: { ...sum, ...(own !== undefined && { own }), ...(place !== undefined && { place }), ...(to.length && { to }), ...(found.length && { found }) },
  }
}

const bare = (text: string | undefined) => text?.normalize("NFKC").replace(/\p{N}+/gu, "#")

/** Pressing, one left click, Space and Return on one control are one act. In a field, keys type. */
const oneAct = (wanted: Wanted, control: Control | undefined) => {
  if (wanted.act === "point" && control && wanted.times !== 2 && !wanted.right) return "press"
  if (wanted.act === "keys" && control && control.role !== "field" && /^\s*(space|return|enter)\s*$|^ $/i.test(wanted.keys)) return "press"
  return wanted.act
}

/**
 * The key for "the same thing". A number that counts down doesn't make it another one. Numbers count only where they are
 * all that tells two controls apart that stand side by side.
 */
function sameThing(what: What, wanted: Wanted, controls: Control[], control: Control | undefined): string {
  const act = oneAct(wanted, control)
  const twins = control ? controls.filter(one => one.role === control.role && bare(one.name) === bare(control.name) && bare(one.near) === bare(control.near)).length : 0
  const read = (text: string | undefined) => twins > 1 ? text : bare(text)
  return identify({
    ...what, act, page: undefined, to: wanted.act === "open" ? undefined : [what.to, ...everybody({ controls } as Sight)].filter(Boolean).join("\n"), name: read(control?.name), near: read(control?.near), drawn: control?.name ? undefined : read(what.drawn as string),
    ...(act === "press" && { key: undefined }),
  })
}

// ---------- Reading a window ----------

const SETTLE = 1500
const PICTURE = 1568
const OWN_APP = "io.kaikoh.pact"
const CLEAN_APP = "pact.clean" // 0.4: the clean window of a part, as the hands name it
const MOST_MESSAGE = 4000
const MOST_FILLED = 120

const weighty = new Set<Meaning>(["pay", "book", "send", "delete", "share", "sign_in"])
/** Names of the field that says who a message goes to, and of those that add others. */
const TO = new Set(["to", "para", "à", "an", "a", "aan", "kepada", "untuk", "收件人", "收件者", "宛先", "받는 사람", "받는사람"])
const OTHERS = /^(cc|bcc|cco|cci|kopie|blindkopie|copie|copia|cópia|抄送|密送|副本|密件副本|참조|숨은 ?참조)\b|^(抄送|密送|副本|密件副本|참조|숨은 ?참조)/iu

const label = (control: Control) => (control.name || control.near || "").normalize("NFKC").replace(/[:：]\s*$/, "").trim().toLowerCase()

/** Known only from a field named To that holds exactly one name. */
function recipient(sight: Sight): string | undefined {
  if (sight.controls.some(control => control.role === "field" && OTHERS.test(label(control)) && control.value?.trim())) return
  const fields = sight.controls.filter(control => control.role === "field" && TO.has(label(control)))
  const name = fields.length === 1 ? fields[0]!.value?.trim() : undefined
  if (name && !/[,;、，\n]|\s(and|und|et|y|e|en|dan|&)\s|@.*@/iu.test(name)) return name
}

/** The fields whose words are the message: the long ones, where there are any. */
function messageFields(sight: Sight): Control[] {
  const fields = sight.controls.filter(control => control.role === "field" && !control.search && control.value?.trim() && !TO.has(label(control)) && !privateField(control))
  const long = fields.filter(control => control.many)
  return long.length ? long : fields
}

const message = (fields: Control[]) => fields.map(control => control.value!.trim()).join("\n") || undefined

/** The page's own name for the one field a message was typed in, such as "Reply to Mo". A single word says nothing. */
function typedIn(fields: Control[]) {
  const words = fields.length === 1 ? (fields[0]!.name || fields[0]!.near || "").trim().replace(/\s+/g, " ") : ""
  return words.includes(" ") ? hideText(words).slice(0, 60) : undefined
}

const hostOf = (url: string | undefined) => url === undefined || !URL.canParse(url) ? undefined : new URL(url).hostname || undefined

function whereOf(sight: Sight): { where: Where; place: string } {
  const site = hostOf(sight.window.url)
  return { where: { app: sight.window.bundle, ...(site && { site }) }, place: site ?? sight.window.app }
}

const overlaps = ([x, y, w, h]: Frame, [a, b, c, d]: Frame) => x < a + c && a < x + w && y < b + d && b < y + h
const contains = ([x, y, w, h]: Frame, [px, py]: [number, number]) => px >= x && px <= x + w && py >= y && py <= y + h
const at = (controls: Control[], point: [number, number]) =>
  controls.filter(control => contains(control.at, point)).sort((a, b) => a.at[2] * a.at[3] - b.at[2] * b.at[3])[0]
/** What a place in the picture means. Where another window lies over this one, that is in the picture there, and no
 *  control of the window under it is meant. */
const pointed = (sight: Sight, point: [number, number]) => sight.over?.some(one => contains(one.at, point)) ? undefined : at(sight.controls, point)

export function box(sight: Sight, frame: Frame): Box {
  const [, , width, height] = sight.window.frame
  return [frame[0] / width, frame[1] / height, frame[2] / width, frame[3] / height]
}

/** What the person is asked to do when a step is only theirs. */
export const handWords: Record<Theirs, string> = {
  password: "Type your password", card: "Enter your card details", code: "Enter the code", check: "Show that you are a person",
}

/** How far apart two places are, edge to edge. */
const apart = ([x, y, w, h]: Frame, [a, b, c, d]: Frame) => Math.hypot(Math.max(0, a - x - w, x - a - c), Math.max(0, b - y - h, y - b - d))

/** Where that very amount shows besides the button itself, in a line or on another control: the three nearest to it. */
function standsAt(sight: Sight, { cents, currency }: Money, button: Frame, mark: string | undefined, mine: string): Box[] {
  const says = (words: string) => amounts([words], mine).some(one => one.cents === cents && one.currency === currency)
  const lines = (sight.figures ?? []).filter(({ line }) => {
    const words = sight.words[line]
    if (words === undefined) return false
    // the sign may be a line of its own, before the figure
    return says(words) || !amounts([words], mine).length && says(sight.words.slice(line - 1, line + 1).join("\t"))
  })
  const controls = sight.controls.filter(one => one.mark !== mark && (says(one.name) || says(one.value ?? "")))
  const [, , width, height] = sight.window.frame
  return [...lines, ...controls].map(one => one.at).filter(([x, y, w, h]) => overlaps([x, y, w, h], [0, 0, width, height]))
    .sort((a, b) => apart(a, button) - apart(b, button)).slice(0, 3).map(frame => box(sight, frame))
}

export function openAct(floor: Floor) {
  const changedAt = new WeakMap<Going, number>() // the changes a job's window had told of when its AI last got it
  const setHere = new WeakMap<Going, Set<string>>()

  /** Whether it has ended, is theirs or is paused: what a call waits out before it does anything. */
  const theirs = (job: Going) => job.you || floor.paused()

  /** Steps 1 and 2: what ends a call before it starts, if anything does. */
  async function ready(job: Going, signal: AbortSignal, knew?: number, lent = false): Promise<Acted | undefined> {
    // whoever was lent the window isn't held up by what its owner's own AI has or hasn't heard of
    if (lent) return job.end || signal.aborted ? notDone("ended", answers.ended) : undefined
    // while a member of a room has the hand in it, its own AI waits
    const held = () => theirs(job) || job.lent === true
    if (held() && !job.end) await floor.until(job, () => !!job.end || !held(), signal)
    if (job.end || signal.aborted) return notDone("ended", answers.ended)
    // they took over or paused since it last saw the window, or it asked for this before it had heard: it starts from a fresh look
    if (job.taken.n !== job.seenTaken || (knew !== undefined && knew !== job.seenTaken)) {
      job.seenTaken = job.taken.n
      return job.taken.why === "paused" ? notDone("taken", refused.paused) : notDone("taken", answers.tookOver, await look(job, signal))
    }
    if (job.said.length) return notDone("said", answers.steered(job.said.splice(0).join("\n")))
  }

  // ---------- Waiting for a window ----------

  /**
   * Made before something is asked of a window, for the case that it has to be waited for. True once usable has been
   * told since, the window has gone or another came in front, they took over, something was said, or the hands left.
   */
  function ends(job: Going): () => boolean {
    const seen = job.usable, taken = job.taken.n, said = job.said.length, window = job.windows.at(-1)
    return () => job.usable !== seen || !!job.end || job.taken.n !== taken || job.said.length > said || job.windows.at(-1) !== window || !floor.hands.here
  }

  /** The job waits with this line until `over`. */
  async function holding(job: Going, line: string, signal: AbortSignal, over: () => boolean) {
    job.held = line
    floor.save(job)
    await floor.until(job, over, signal)
    job.held = undefined
    if (!job.end) floor.save(job)
  }

  // ---------- Where no AI goes ----------

  /** Why nothing of a place goes to an AI and nothing is done there: it is Pact's own, or they have it switched off. */
  function closed(where: Where, address?: string): string | undefined {
    if (where.app === OWN_APP || address !== undefined && floor.own(address)) return answers.ownPages
    const off = placeOff(where, floor.limits())
    return off && refused[off]
  }

  /** The sight as an AI may have it: of a closed place, only why it gets nothing. */
  function shut(sight: Sight): Sight {
    const why = closed(whereOf(sight).where, sight.window.url)
    if (!why) return sight
    const { picture: _, ...rest } = sight
    return { ...rest, window: { ...sight.window, title: "" }, controls: [], words: [why], more: { up: false, down: false } }
  }

  // ---------- Looking ----------

  /** The window now, never read while it is the person's, and thrown away if they took it while it was being read. */
  async function look(job: Going, signal: AbortSignal, o: { all?: boolean; picture?: boolean } = {}): Promise<Sight | undefined> {
    for (;;) {
      if (!await floor.until(job, () => !!job.end || floor.free(job), signal) || job.end) return
      const window = job.windows.at(-1)
      if (window === undefined) return
      const taken = job.taken.n, said = job.said.length, back = ends(job)
      try {
        const sight = await floor.hands.ask("see", { window, settle: SETTLE, blank: privateNames,
          ...(o.all && { all: true }), ...(o.picture && { picture: { longest: PICTURE, tags: true } }) }, { signal })
        if (job.taken.n === taken && !theirs(job)) return shut(clean(sight))
      } catch (error) {
        if (signal.aborted) return
        if (isAway(error)) {
          await holding(job, AWAY, signal, back)
          if (job.said.length > said) return // what they said goes first
          continue
        }
        // lost hands are waited for, and a window that closed is left behind. A slow one is still there
        if (!floor.hands.here || job.windows.at(-1) !== window || (error as Error).name === "Away") continue
        if (!(error instanceof Sorry) || error.name !== "Sorry") throw error
        floor.gone(window)
      }
    }
  }

  /** One look for a receipt, which never waits: nothing if it can't be read right now, such as when it is theirs. */
  async function glimpse(job: Going): Promise<Sight | undefined> {
    const window = job.windows.at(-1)
    if (window === undefined || job.end || !floor.free(job)) return
    const taken = job.taken.n
    try {
      const sight = await floor.hands.ask("see", { window, settle: SETTLE, blank: privateNames }, { signal: job.cut.signal })
      if (job.taken.n === taken && !theirs(job)) return shut(clean(sight))
    } catch { /* the receipt is written without it */ }
  }

  /**
   * A page can do something other than its button says, which nobody can tell beforehand. Afterwards it shows. Said only
   * when it is nearly sure: no such line twice, after a button that isn't about what was bought before, at a place where
   * they haven't said yes to buying anything.
   */
  function notice(job: Going, { reading }: Deed, sight: Sight) {
    const { act, meaning, control, receipted, place, where } = reading
    if (receipted || meaning === "pay" || meaning === "book" || control?.role === "link" || !["press", "choose", "point", "keys"].includes(act)) return
    if (aboutPast(control?.name ?? "") || boughtAt(job, where)) return
    const inPage = receiptsOn(sight.words)
    const lines = inPage.length ? inPage : receiptsOn([sight.window.title])
    // the same line again and again is a list of orders
    if (!lines.length || new Set(lines.map(line => line.trim().toLowerCase())).size < lines.length) return
    const what = hideText(control?.name ?? "").replace(/\s+/g, " ").slice(0, 60)
    floor.tell(job, `${what ? `“${what}”` : "What Pact pressed"} led to a page that says “${hideText(lines[0]!.trim()).slice(0, 60)}”. You weren't asked to pay, so check ${place}.`)
  }

  const boughtAt = (job: Going, at: Where) => Object.values(floor.record.state(job.id).deeds).some(({ action, result }) =>
    (action.meaning === "pay" || action.meaning === "book") && (result === "done" || result === "unknown") && (action.where.site ?? action.where.app) === (at.site ?? at.app))

  /** The avatar stays beside what it used while that is there, wherever it is by now, and goes home when it isn't. */
  function stay(job: Going, mark: string | undefined, sight: Sight) {
    if (!job.spot || job.you) return
    const there = mark !== undefined && sight.controls.find(one => one.mark === mark)
    job.spot = there ? box(sight, there.at) : undefined
    floor.save(job)
  }

  /** What shows afterwards, with the receipt written first, whatever happens to the look that goes back. */
  async function after(job: Going, deed: Deed, result: Result, signal: AbortSignal, see: boolean): Promise<Sight | undefined> {
    const first = see ? await glimpse(job) : undefined
    receipt(job, deed, result, first ? shown(first) : "")
    if (result === "done" && first) notice(job, deed, first)
    if (first) stay(job, deed.reading.control?.mark, first)
    const sight = job.end || !see ? undefined
      : first && job.taken.n === job.seenTaken ? first : await look(job, signal).catch(() => undefined) // what was done stays done
    still(job) // after the look, so that the look doesn't wait behind it
    return sight
  }

  /**
   * The window as the AI gets it. changes: after an action, only what is new since it was last given, where that is the
   * same window on the same page and most of it is as it was. Empty: nothing is.
   */
  function give(job: Going, sight: Sight, how: { all?: boolean; changes?: boolean; whole?: string } = {}): string {
    changedAt.set(job, job.changed)
    job.sight = sight
    job.seenTaken = job.taken.n
    if (sight.picture) job.pictured = { window: sight.window.id, scale: sight.scale }
    job.text = shown(sight)
    const { all = false, changes, whole } = how
    const before = job.knows
    // the address comes without what follows ? or #, so it says which page
    const now = job.knows = { window: sight.window.id, page: sight.window.url, text: shown(sight, all, whole), all }
    // what it got of a whole page holds more than what shows, which is not to be told as gone
    if (!changes || !before || before.all || before.window !== now.window || before.page !== now.page) return now.text
    return difference(before.text, now.text) ?? now.text
  }

  // ---------- Handing over ----------

  /**
   * Asks them to take the window, and waits until they have handed it back. said: what the AI calls the step.
   * there: what was looked at, and the field that is theirs, so that the card names the place and stands beside it.
   */
  async function handOver(job: Going, what: Theirs | "other", said: string, signal: AbortSignal, there?: { sight: Sight; control: Control }): Promise<Acted> {
    // what is theirs alone is named in Pact's own words, whatever an AI calls it. Its words go under, if they say more
    const words = what === "other" ? said : handWords[what]
    const known = new Set(words.toLowerCase().match(/[\p{L}\p{N}]+/gu))
    const more = said.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.some(word => !known.has(word))
    const taken = job.taken.n
    const step = newId()
    // their own step: shown while it is asked and once done, and gone if they didn't do it, since no limit stopped anything
    const record = (state: "doing" | "done") => floor.store.put("step", step, { id: step, words, who: "you", at: floor.now(), state }, job.id)
    const forget = () => floor.store.remove("step", step)
    record("doing")
    const sight = there?.sight ?? job.sight
    const spot = job.spot = there && box(there.sight, there.control.at)
    job.used = false
    job.handing = what
    const url = sight?.window.url
    const place = what === "other" || !sight ? undefined : whereOf(sight).place
    const asking: Asking = { kind: "yours", title: words, ...laidOut([[url ? place : undefined, "place"], [more ? itsOwn(said) : undefined, "own"]]), yes: "Take over", no: "Not now", ...(what !== "other" && { private: what }), ...(spot && { spot }) }
    const question = floor.questions.ask(job.id, asking, { heard: answer => { if (answer.yes) floor.take(job, what === "other" ? "chose" : "private") } })
    floor.save(job)
    const cut = () => floor.questions.withdraw(job.id, "moot", one => one.id === question.id)
    signal.addEventListener("abort", cut)
    const reply = await question.reply
    signal.removeEventListener("abort", cut)
    if ("gone" in reply && reply.gone !== "taken") {
      job.handing = undefined
      forget()
      return interrupted(job, taken, signal)
    }
    if ("yes" in reply && !reply.yes) {
      job.handing = undefined
      forget()
      floor.save(job)
      return notDone("no", answers.notNow)
    }
    await floor.until(job, () => !!job.end || !theirs(job), signal)
    job.handing = undefined
    if (job.end || signal.aborted) return notDone("ended", answers.ended)
    if (job.taken.n !== taken) record("done")
    else forget()
    // for a recipe of steps, which is made of the plan
    const at = job.kept.plan.findIndex(one => one.state === "doing")
    if (what !== "other" && job.taken.n !== taken) (job.kept.privates ??= []).push({ at, what })
    floor.save(job)
    if (job.taken.n === taken) return interrupted(job, taken, signal)
    const after = await look(job, signal)
    return { how: "done", words: answers.handedBack, ...(after && { sight: after }) }
  }

  // ---------- What may stop it ----------

  /** A reason not to go on with what was begun when `taken` take-overs had happened. No await: it is asked right before the hands. */
  const blocked = (job: Going, taken: number) => !!job.end || job.taken.n !== taken || job.said.length > 0 || theirs(job) || lentAway(job)
  /** Jobs in whose window a member of a room is acting right now. */
  const members = new WeakSet<Going>()
  /** A member took the hand while the job's own Pact was in the middle of something: it waits until the hand is back,
   *  and never asks the gate meanwhile, which would refuse it. */
  const lentAway = (job: Going) => job.lent === true && !members.has(job)
  /** Another window is the current one now than the one it was read in. */
  const moved = (job: Going, reading: Reading) => reading.window !== undefined && job.windows.at(-1) !== reading.window

  /** What to answer when it is blocked, once whatever blocks it is over. */
  async function interrupted(job: Going, taken: number, signal: AbortSignal): Promise<Acted> {
    // what the owner says while a member acts is for the owner's own Pact: it stays until that Pact takes it
    if (members.has(job) && job.said.length && !job.end && !theirs(job)) return notDone("said", "")
    await floor.until(job, () => !!job.end || !(theirs(job) || lentAway(job)), signal)
    if (job.end || signal.aborted) return notDone("ended", answers.ended)
    job.seenTaken = job.taken.n
    if (job.taken.n !== taken && job.taken.why === "paused") return notDone("taken", refused.paused)
    if (job.taken.n !== taken) return notDone("taken", answers.tookOver, await look(job, signal))
    return notDone("said", answers.steered(job.said.splice(0).join("\n")))
  }

  // ---------- Reading what is drawn ----------

  /**
   * Where a control is once all of it shows in the window, scrolling to it if need be. Nothing if it can't be brought there.
   * Scrolling a marked thing by nothing brings it into view, as every act on it does.
   */
  async function inView(job: Going, window: number, mark: string, signal: AbortSignal): Promise<Frame | undefined> {
    const taken = job.taken.n
    for (let tries = 0; ; tries++) {
      const now = await look(job, signal)
      if (!now || now.window.id !== window) return
      const found = now.controls.find(one => one.mark === mark)
      const [, , width, height] = now.window.frame
      const [x, y, w, h] = found?.at ?? [0, 0, 0, 0]
      if (found && x >= -1 && y >= -1 && x + w <= width + 1 && y + h <= height + 1) return found.at
      if (tries === 2 || blocked(job, taken) || signal.aborted || job.taken.n !== taken) return
      // one that shows in part is moved to the middle
      const by: [number, number] = !found ? [0, 0] : [x < 0 || x + w > width ? (x + w / 2 - width / 2) / height : 0, y < 0 || y + h > height ? (y + h / 2 - height / 2) / height : 0]
      await floor.hands.ask("scroll", { window, mark, by })
    }
  }

  /** The words really drawn on a control, read where all of it shows. Nothing if it can't be shown, so they can't be read. */
  async function drawnOn(job: Going, sight: Sight, control: Control | undefined, frame: Frame, signal: AbortSignal): Promise<{ words: string; at: Frame } | undefined> {
    const window = sight.window.id
    // only what shows can be read: an empty answer for what is off the screen says nothing about it
    const read = async (at: Frame) => ({ words: hideText((await floor.hands.ask("glance", { window, at }, { signal })).words), at })
    if (!control) return read(frame)
    const [, , width, height] = sight.window.frame
    const [x, y, w, h] = frame
    if (x >= 0 && y >= 0 && x + w <= width && y + h <= height) {
      const first = await read(frame)
      if (first.words) return first
    }
    const there = await inView(job, window, control.mark, signal)
    return there && read(there)
  }

  // ---------- Judging ----------

  /** What it is, from what is there. control, page and frame come from the given sight. */
  async function judge(job: Going, wanted: Wanted, sight: Sight, control: Control | undefined, signal: AbortSignal): Promise<Reading> {
    const { where, place } = whereOf(sight)
    const key = wanted.act === "keys" ? wanted.keys : undefined
    const act = oneAct(wanted, control)
    const presses = act === "press" || wanted.act === "choose" || wanted.act === "point" || /^\s*space\s*$|^ $/i.test(key ?? "")
    let frame = control?.at
    if (wanted.act === "point") {
      const scale = job.pictured!.scale
      frame ??= [wanted.at[0] / scale - 60, wanted.at[1] / scale - 20, 120, 40]
    }
    let drawn = ""
    let hidden = presses && !!frame && control?.role !== "field" && sight.controls.some(one => privateField(one) && overlaps(one.at, frame!))
    // only what is on a button and the like: what is typed in a field is not to be read, least of all a private one
    if (presses && frame && control?.role !== "field" && !hidden) {
      // if what is really shown can't be read, nothing is done
      const seen = await drawnOn(job, sight, control, frame, signal)
      if (seen) {
        drawn = seen.words
        // the avatar, the question and the step are beside it where it is now
        if (seen.at !== frame) job.spot = box(sight, frame = seen.at)
      } else hidden = true
    }
    const words = sight.words
    const fields = sight.controls.filter(one => one.role === "field").map(one => `${one.name} ${one.near ?? ""}`)
    const same = (a: string, b: string) => a.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase() === b.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase()
    const named: Thing["control"] = control && {
      // drawn words that only repeat the name say nothing more, so that "don't ask again about this button" holds
      role: control.role, name: control.name, shows: same(drawn, control.name) ? "" : drawn, search: control.search, many: control.many, opens: control.opens, secret: control.secret || !!privateField(control),
    }
    const known = (name: string) => !!floor.store.get("known", knownId(place, name))
    const thing: Thing = {
      // Space or Return on a button is judged as pressing it
      act: act === "press" ? "press" : wanted.act, app: where.app, page: [...words, ...fields], ...(where.site && { site: where.site }), ...(key !== undefined && { keys: key }),
      // choosing is pressing the option itself
      ...(named && { control: wanted.act === "choose" ? { role: "item", name: wanted.option } : named }),
    }
    let meaning = meaningOf(thing, known).meaning
    if (wanted.act === "point" && !control && drawn) {
      const seen = meaningOf({ ...thing, control: { role: "other", name: "", shows: drawn } }).meaning
      if (weighty.has(seen)) meaning = seen
    }

    // what can't be looked at is never taken for harmless on its name alone, which a page chooses
    if (hidden && (meaning === "harmless" || meaning === "look")) meaning = "unsure"

    let money: Money | undefined, least: Money | undefined, to: string | undefined, text: string | undefined, field: string | undefined
    let recipients: string[] | undefined, whole: string | undefined, rest: Control[] = [], asks: Money | undefined, priced = false
    const button = [control?.name, drawn].filter(Boolean).join(" ")
    const currency = floor.limits().currency
    if (meaning === "pay" || meaning === "book" && (showsTotal(words) || amounts([button], currency).length > 0)) {
      money = toPay(button, words, currency)
      if (!money) {
        meaning = "pay" // a price that can't be read is never allowed ahead
        least = atLeast(words, currency)
      }
    }
    if (meaning === "unsure" && showsTotal(words)) asks = toPay(button, words, currency) ?? atLeast(words, currency)
    if (meaning === "book" && !money && !least && amounts(words, currency).length) {
      priced = true
      asks = atLeast(words, currency)
    }
    // only an amount that is certain
    const sum = money ?? (meaning === "unsure" ? toPay(button, words, currency) : undefined)
    const prices = sum && frame ? standsAt(sight, sum, frame, control?.mark, currency) : undefined
    if (meaning === "send" || meaning === "share") recipients = everybody(sight)
    if (meaning === "send") {
      to = recipient(sight)
      rest = messageFields(sight)
      whole = message(rest)
      text = whole && [...whole].slice(0, MOST_MESSAGE).join("")
      if (!to) field = typedIn(rest)
    }
    const sure = weighty.has(meaning) || meaning === "unsure"
    const more = whole ? [...whole].length - [...text!].length : 0
    const filled = sure ? filledIn(sight, setHere.get(job), rest) : undefined
    // which one it is, where several read the same: a recipe's nth
    const alike = control ? matching(sight.controls, { role: control.role, name: control.name, ...(control.near !== undefined && { near: control.near }), nth: 0 }) : []
    const what: What = {
      act: wanted.act, app: where.app, site: where.site, role: control?.role, name: control?.name, near: control?.near, drawn,
      option: "option" in wanted ? wanted.option : undefined, words: "words" in wanted ? wanted.words : undefined, key,
      cents: money?.cents, currency: money?.currency, to, message: text, ...(sure && { page: print(JSON.stringify([everybody(sight), whole ?? "", state(sight)]), "page") }), nth: alike.length > 1 ? alike.findIndex(one => one.mark === control!.mark) : undefined,
    }
    const shutAs = closed(where, sight.window.url)
    const identity = identify(what), asSame = sameThing(what, wanted, sight.controls, control)
    const returns = meaning === "pay" && /(^|\+)\s*(return|enter)\s*$/i.test(key ?? "")
    return { ...(shutAs && { closed: shutAs }), ...(recipients?.length && { recipients }), ...(more && { more }), ...(filled && { filled }), ...(asks && { asks }), ...(priced && { priced }), ...(returns && { returns }), meaning, where, place, identity, same: asSame, window: sight.window.id, ...(hidden && { hidden }), ...(money && { money }), ...(prices?.length && { keep: prices }), ...(least && { least }), ...(to && { to }), ...(text && { message: text }), ...(field && { field }), act: wanted.act, ...(receiptsOn([sight.window.title, ...words]).length && { receipted: true }), ...(control && { control }), ...(frame && { at: frame }) }
  }

  /** The thing as it is on the whole page, so that a total further up counts too. Nothing if it is no longer there. */
  async function closer(job: Going, wanted: Wanted, mark: string | undefined, signal: AbortSignal): Promise<Reading | undefined> {
    const whole = await look(job, signal, { all: true })
    if (!whole) return
    let control = mark === undefined ? undefined : whole.controls.find(one => one.mark === mark)
    if (mark !== undefined && !control) return
    // a place in the picture means the thing that was there, wherever it is now
    if (wanted.act === "point" && mark === undefined) {
      const scale = job.pictured!.scale
      control = pointed(whole, [wanted.at[0] / scale, wanted.at[1] / scale])
    }
    return judge(job, wanted, whole, control, signal)
  }

  /** Reads it, once more if the hands were lost meanwhile and are back, and again after its window was out of sight. */
  async function readAgain<T>(job: Going, taken: number, signal: AbortSignal, read: () => Promise<T>): Promise<T> {
    for (let lost = false; ;) {
      const back = ends(job)
      try {
        return await read()
      } catch (error) {
        if (isAway(error)) {
          await holding(job, AWAY, signal, () => back() || blocked(job, taken))
        } else {
          if (lost || !(error instanceof Sorry) || error.name !== "Away") throw error
          lost = true
          await floor.until(job, () => blocked(job, taken) || floor.free(job), signal)
        }
        if (blocked(job, taken) || signal.aborted) throw error
      }
    }
  }

  // ---------- The record ----------

  const knownId = (place: string, name: string) => print(`${place}\n${name}`, "known")

  /** Somebody, as they are known in one app or on one site. */
  const sentId = (where: Where, to: string) => print(`${where.site ?? where.app}\n${to.normalize("NFKC").trim().toLowerCase()}`, "sent to")

  type Deed = { id: string; reading: Reading; outcome: Outcome; reason: Reason; sent?: true; unpaid?: true } // sent: the hands may have done it. unpaid: the window refused the payment

  /** Writes what is asked and what the gate says to it, all at once. */
  function ask(job: Going, wanted: Wanted, reading: Reading): Deed {
    const id = newId()
    const action: Action = {
      id, grant: wanted.touch?.grant ?? job.grant, act: wanted.act as Act, meaning: reading.meaning, where: reading.where, ...(reading.money && { money: reading.money }),
      ...(wanted.touch && { touch: wanted.touch.id }),
      ...(reading.to && { to: reading.to }), what: floor.store.keep(reading.identity, job.id),
      // in a room, what is weighty or unsure waits for the group, except signing in
      // a promise that was started in a room never pays without it, see promise-room.ts
      ...(waitsForRoom(job.kept, reading.meaning) && { step: newId() }),
    }
    floor.record.write(job.id, wanted.touch ? "gate" : "pact", { kind: "action.asked", action }) // a touch's action is the gate's to write
    return { id, reading, ...settle(job, id, reading) }
  }

  function settle(job: Going, id: string, reading: Reading): { outcome: Outcome; reason: Reason } {
    if (reading.meaning !== "look" && reading.meaning !== "harmless") floor.record.seal(job.id)
    // People they picked are known by name only: it takes a yes in each place before one is sent to without asking there.
    const limits = floor.limits()
    const people = limits.people.filter(person => floor.store.get("known", sentId(reading.where, person)))
    let { outcome, reason, also } = decide(floor.record.state(job.id), id, { limits: { ...limits, people }, spentCents: floor.spent() }, floor.now())
    // What may already have happened is never done again by itself, whatever was allowed ahead.
    // Nor is an amount paid a second time.
    // Nor does anything allowed ahead hold for someone else's recipe before it has worked here once.
    if (outcome === "allow" && reason === "allowed_ahead" && (reading.priced || job.did.get(print(reading.same, ""))?.result === "unknown" || paidBefore(job, reading) !== undefined || floor.firstRun(job))) {
      outcome = "ask"
      reason = "needs_yes"
    }
    floor.record.write(job.id, "gate", { kind: "action.decided", action: id, outcome, reason, ...(also && { also }) })
    return { outcome, reason }
  }

  /** When this job paid, or may have paid, the same amount at the same place. */
  function paidBefore(job: Going, { money, where }: Reading): number | undefined {
    if (!money) return
    const paid = Object.values(floor.record.state(job.id).deeds).findLast(({ action, result }) => (result === "done" || result === "unknown") &&
      action.money?.cents === money.cents && action.money.currency === money.currency && (action.where.site ?? action.where.app) === (where.site ?? where.app))
    return paid && floor.store.get("step", paid.action.id)?.at
  }

  /** It won't happen. Written so, unless the job's record takes nothing more. */
  function drop(job: Going, deed: Pick<Deed, "id">, reason: Reason) {
    if (job.end) return // ending refused it already
    try {
      const now = floor.record.state(job.id).deeds[deed.id]
      if (now?.outcome !== "allow" && now?.outcome !== "refuse") floor.record.write(job.id, "gate", { kind: "action.decided", action: deed.id, outcome: "refuse", reason })
      step(job, deed.id, { state: "refused", reason: plainly[reason] })
    } catch (error) {
      console.error(`Pact couldn't write down a refusal: ${error instanceof Error ? error.name : "unknown"}`)
    }
  }

  /** It was allowed and then not sent at all: written as not done, once. */
  function abandoned(job: Going, deed: Deed, answer: Acted): Acted {
    const key = print(deed.reading.same, ""), earlier = job.did.get(key)
    receipt(job, deed, "failed", "")
    // nothing was tried, so it is not something Pact did before
    if (earlier) job.did.set(key, earlier)
    else job.did.delete(key)
    step(job, deed.id, { state: "refused", ...(answer.why === "no" && { reason: plainly.declined }) })
    return answer
  }

  function step(job: Going, id: string, change: Partial<import("./private.ts").StepKept>) {
    const old = floor.store.get("step", id)
    if (old) floor.store.put("step", id, { ...old, ...change }, job.id)
  }

  // ---------- Asking them ----------

  function question(job: Going, wanted: Wanted, deed: Deed): Asking {
    const { reading } = deed
    const { meaning, control, money, least, place } = reading
    const limits = floor.limits()
    const name = hideText(("option" in wanted ? wanted.option : control?.name || control?.near) ?? "").replace(/\s+/g, " ").slice(0, 60)
    const titles: Partial<Record<Meaning, [title: string, yes: string]>> = {
      pay: [money ? `Pay ${written(money, limits.currency)}?` : least ? `Pay ${written(least, limits.currency)} or more?` : "Pay?", "Pay"],
      book: [money ? `Book for ${written(money, limits.currency)}?` : "Book this?", "Book"],
      send: ["Send this?", "Send"], delete: ["Delete this?", "Delete"], share: ["Share this?", "Share"], sign_in: ["Sign in?", "Sign in"],
    }
    const does = wanted.act === "keys" ? `Press ${wanted.keys}?` : wanted.act === "open" ? `Open ${wanted.address ?? wanted.app}?` :
      name ? `${wanted.act === "choose" ? "Choose" : "Press"} “${name}”?` : "Press this?"
    const [title, yes] = titles[meaning] ?? [does, "Go ahead"]
    const before = job.did.get(print(reading.same, ""))?.at ?? paidBefore(job, reading)
    const finding = deed.reason === "over_month" ? "Over your limit for this month"
      : deed.reason === "over_limit" ? (money && money.cents <= limits.oneCents && job.most ? `Over this job's ${written(job.most, limits.currency)}` : "Over your limit for one thing")
        : deed.reason === "amount_unclear" ? (least ? "The page shows no total" : "Pact can't tell the amount")
          : money && job.most ? `Within this job's ${written(job.most, limits.currency)}`
            : money ? `Within your ${written({ cents: limits.oneCents, currency: limits.currency }, limits.currency)} limit` : undefined
    const sum = (meaning === "pay" ? money ?? least : meaning === "book" ? money : undefined)
    const { lines, parts } = laidOut([
      [itsOwn(nothingNew(wanted.say ?? "", meaning, title) ? undefined : wanted.say, wanted.why), "own"], [wanted.act !== "choose" && itsWords(meaning, title, control)], [place, "place"],
      ...(reading.recipients ?? []).map((one): Card[number] => [one, "to"]), [reading.field && `Typed in “${reading.field}”`],
      [reading.message], [reading.more && `It goes on for ${reading.more} more letters. The rest is on the page.`], [reading.filled && `Filled in: ${reading.filled}`],
      [reading.asks && `This page asks for ${written(reading.asks, limits.currency)}`, "found"], [reading.returns && "Pressing Return can pay here.", "found"],
      [finding, "found"], [before !== undefined && `Pact already did this once, at ${clock(before)}`, "found"],
    ], sum && { sum: written(sum, limits.currency), ...(!money && { orMore: true }) })
    const ahead = money || meaning === "pay" || reading.hidden || reading.priced ? undefined
      : meaning === "unsure" ? (control?.name && wanted.act === "press" && !disguised(control.name) ? "Don't ask again about this button here" : undefined)
        : weighty.has(meaning) ? `Don't ask again ${reading.where.site ? "on this site" : "in this app"} today` : undefined
    return { kind: "yes", title, lines, parts, yes, no: "Not now", ...(ahead && { ahead }), ...(job.spot && { spot: job.spot, ...(reading.keep && { keep: reading.keep }) }) }
  }

  /** What they ticked: not to be asked about this again. */
  function allowAhead(reading: Reading) {
    const { meaning, control, place, where } = reading
    if (meaning === "unsure" && control?.name && !disguised(control.name)) return floor.store.put("known", knownId(place, control.name), { name: control.name })
    if (!weighty.has(meaning) || meaning === "pay" || reading.money) return
    const tonight = new Date(floor.now())
    tonight.setHours(23, 59, 59, 999)
    floor.allow({ what: meaning as "book" | "send" | "delete" | "share" | "sign_in", where: where.site ?? where.app, until: tonight.getTime() })
  }

  /** Waits for their answer. Their yes is signed the moment they give it. */
  async function answered(job: Going, wanted: Wanted, deed: Deed, signal: AbortSignal): Promise<"yes" | "no" | "gone"> {
    const over = deed.reason === "over_limit" || deed.reason === "over_month"
    const sign = { log: job.id, action: deed.id, asked: floor.record.state(job.id).deeds[deed.id]!.hash, ...(over && { over: true as const }) }
    const asked = floor.questions.ask(job.id, { ...question(job, wanted, deed), sign }, {
      heard: ({ yes, ahead, signed, from, spoken }) => {
        const aloud = yes && spoken === true
        const body = { kind: "action.answered" as const, action: deed.id, yes, ...(yes && over && !aloud && { over: true }), ...(aloud && { spoken: true as const }) }
        if (from) theirOwn(job.id, from, signed, body)
        else floor.record.write(job.id, "person", body)
        floor.record.seal(job.id)
        // The gate says what a yes out loud may cover. Where it isn't enough, that is written and the question stays, for a press.
        if (aloud && decide(floor.record.state(job.id), deed.id, { limits: floor.limits(), spentCents: floor.spent() }, floor.now()).reason === "needs_press") {
          floor.record.write(job.id, "gate", { kind: "action.decided", action: deed.id, outcome: "ask", reason: "needs_press" })
          throw new Sorry("Please press it instead.")
        }
        if (yes && ahead) allowAhead(deed.reading)
        const { meaning, to, where } = deed.reading
        if (yes && meaning === "send" && to) floor.store.put("known", sentId(where, to), { name: to })
      },
      gone: why => drop(job, deed, why === "taken" ? "person_in_control" : why === "paused" ? "paused" : why === "ended" ? "closed" : "needs_yes"),
    })
    floor.save(job)
    const cut = () => floor.questions.withdraw(job.id, "moot", one => one.id === asked.id)
    signal.addEventListener("abort", cut)
    const reply = await asked.reply
    signal.removeEventListener("abort", cut)
    floor.save(job)
    return "gone" in reply ? "gone" : reply.yes ? "yes" : "no"
  }

  /** The yes of a paired browser, signed there with its own key. The job learns that it is one of theirs. */
  function theirOwn(log: string, from: Device, signed: Event | undefined, body: Body) {
    if (!signed || canon(signed.body) !== canon(body) || signed.by.as !== "person" || signed.by.device !== from.id) throw new Sorry("That answer wasn't signed by this browser.")
    if (!floor.record.state(log).devices.some(device => device.id === from.id)) floor.record.write(log, "person", { kind: "device.added", device: from })
    floor.record.add(log, signed)
  }

  /**
   * Over the amount they chose, someone they trust says yes as well. Until then the action is held. "left": their browser
   * is gone, and it goes on waiting. "changed": who is asked is no longer the same, so it is all asked again.
   */
  async function secondYes(job: Going, deed: Pick<Deed, "id"> & { reading: Pick<Reading, "money" | "place"> }, signal: AbortSignal): Promise<"yes" | "no" | "back" | "gone" | "left" | "changed"> {
    const second = floor.second()
    if (!second) return "changed"
    const { name } = second
    if (second.here && !floor.record.state(job.id).guests[second.id]) {
      const { until } = floor.record.state(job.id).terms!
      floor.record.write(job.id, "person", { kind: "guest.added", guest: { id: second.id, key: second.key, may: "watch", until } })
      floor.record.seal(job.id)
    }
    const hash = floor.record.state(job.id).deeds[deed.id]!.hash
    const { money, place } = deed.reading
    let other: "left" | "changed" | undefined
    const said = job.say
    const waiting = second.here ? `Waiting for ${name}` : `${name} no longer answers for you`
    job.say = waiting
    const asked = floor.questions.ask(job.id, {
      kind: "second", title: second.here ? `Waiting for ${name}` : `${name} no longer answers for you. Change it in Limits.`,
      lines: [[money && written(money, floor.limits().currency), place].filter(Boolean).join(", ")].filter(Boolean), yes: "", no: "Take it back",
      ...(second.here && { sign: { log: job.id, action: deed.id, asked: hash }, entry: floor.record.entries(job.id).find(entry => entry.hash === hash)! }),
    }, {
      heard: ({ yes, signed, guest }) => {
        if (guest === undefined) {
          if (yes) throw new Sorry(`Only ${name} can say yes to this.`)
          return
        }
        const body = { kind: "action.seconded" as const, action: deed.id, asked: hash, yes }
        if (guest !== second.id || !signed || canon(signed.body) !== canon(body) || signed.by.as !== "guest" || signed.by.id !== guest) throw new Sorry("That isn't a yes to this.")
        floor.record.add(job.id, signed)
        floor.record.seal(job.id)
      },
      // "moot" is this code's own doing: the action is still held, and what becomes of it is said below
      gone: why => { if (why !== "moot") drop(job, deed, why === "taken" ? "person_in_control" : why === "paused" ? "paused" : why === "ended" ? "closed" : "needs_yes") },
    })
    floor.save(job)
    const cut = () => floor.questions.withdraw(job.id, "moot", one => one.id === asked.id)
    const look = () => {
      const now = floor.second()
      if (now && now.id === second.id && now.here === second.here) return
      other = now && now.id === second.id && !now.here ? "left" : "changed"
      cut()
    }
    const off = floor.onSecond(look)
    signal.addEventListener("abort", cut)
    look()
    const reply = await asked.reply
    off()
    signal.removeEventListener("abort", cut)
    // What it was saying before it waited, unless whatever ended the wait has said something since.
    if (job.say === waiting) job.say = said
    floor.save(job)
    if ("gone" in reply) {
      if (signal.aborted) drop(job, deed, "needs_yes")
      return (!signal.aborted && other) || "gone"
    }
    if (reply.guest === undefined) return "back"
    return reply.yes ? "yes" : "no"
  }

  // ---------- Asking the room ----------

  /** What the gate would say now, without writing its answer. It only says yes on a record that is sealed. */
  function wouldAllow(job: Going, id: string) {
    floor.record.seal(job.id)
    return decide(floor.record.state(job.id), id, { limits: floor.limits(), spentCents: floor.spent() }, floor.now()).outcome === "allow"
  }

  /** The room and the owner have said yes, and all that the gate still waits for is the second yes. */
  function secondPending(job: Going, id: string) {
    floor.record.seal(job.id)
    const said = decide(floor.record.state(job.id), id, { limits: floor.limits(), spentCents: floor.spent() }, floor.now())
    return said.outcome === "ask" && said.reason === "needs_second"
  }

  /** Their press, then the room's answer. Their yes is in their own record, the room's is written by their gate. */
  async function theRoom(job: Going, wanted: Wanted, deed: Deed, signal: AbortSignal, same: () => Promise<boolean>) {
    const { reading } = deed
    const action = floor.record.state(job.id).deeds[deed.id]!
    const card = question(job, wanted, deed)
    const button = reading.control && reading.control.role !== "field" && reading.control.name
      ? `The ${reading.control.role === "link" ? "link" : "button"} says “${hideText(reading.control.name).replace(/\s+/g, " ").slice(0, 60)}”` : undefined
    const verbs: Partial<Record<Meaning, string>> = { pay: "pay", book: "book", send: "send", delete: "delete", share: "share" }
    const got = await askTheRoom({
      job: job.id, group: floor.group(job.kept.room!), questions: floor.questions, signal,
      wish: {
        id: action.action.step!, meaning: reading.meaning as "pay", where: reading.where, ...(reading.money && { money: reading.money }), own: action.hash,
        title: card.title, yes: `Ask the group, then ${verbs[reading.meaning] ?? "go ahead"}`, place: reading.where.site ?? reading.where.app,
        lines: [...(button ? [button] : []), itsOwn(wanted.say, wanted.why) ?? "Nothing more was said."],
      },
      answered: yes => {
        floor.record.write(job.id, "person", { kind: "action.answered", action: deed.id, yes })
        floor.record.seal(job.id)
      },
      gone: why => drop(job, deed, why === "taken" ? "person_in_control" : why === "paused" ? "paused" : why === "ended" ? "closed" : "needs_yes"),
      until: ready => floor.until(job, ready, signal),
      later: floor.later, wake: () => floor.wake(job), save: () => floor.save(job),
      changed: () => job.changed, same,
    })
    if (got.is === "yes" || got.is === "no" && floor.record.state(job.id).deeds[deed.id]?.answer !== "no") {
      const group = floor.group(job.kept.room!)
      if (!job.end) floor.record.write(job.id, "gate", { kind: "step.heard", action: deed.id, step: action.action.step!, yes: got.is === "yes", seen: group.seen() })
    }
    return got
  }

  // ---------- Their keyboard ----------

  /**
   * Sends it, and while its window can't take it, waits and sends it again: it is out of sight, or they are typing in
   * another window of the app, when after a while they are asked for the keyboard. `still` looks again after each
   * wait, and says what to answer if it can't go on.
   */
  async function borrowing<T extends object>(job: Going, taken: number, signal: AbortSignal, app: string,
    send: (borrow: boolean) => Promise<T>, still: () => Promise<Acted | undefined>): Promise<{ got: T } | { stop: Acted }> {
    let borrow = !!job.borrow, due = false, asked = false
    let cancel: (() => void) | undefined
    try {
      for (;;) {
        const back = ends(job)
        const got = await send(borrow)
        const why = "why" in got ? got.why : undefined
        if (why !== "busy" && why !== "away") return { got }
        const over = () => back() || blocked(job, taken)
        if (why === "away") await holding(job, AWAY, signal, over)
        else {
          cancel ??= floor.later(PATIENCE, () => { due = true; floor.wake(job) })
          const line = `Waiting until you're done typing in ${app}`
          await holding(job, line, signal, () => over() || (due && !borrow && !asked))
          if (!over() && !signal.aborted) {
            asked = true
            const yes = await mayBorrow(job, app, over, signal)
            if (yes === false) return { stop: notDone("no", answers.notNow) }
            if (yes) borrow = true
            // nothing they said, and nothing changed: the question was taken away, so it is only waited
            else await holding(job, line, signal, over)
          }
        }
        const stop = await still()
        if (stop) return { stop }
      }
    } finally {
      cancel?.()
    }
  }

  /** Their answer, or nothing if the question stopped mattering first. */
  async function mayBorrow(job: Going, app: string, over: () => boolean, signal: AbortSignal): Promise<boolean | undefined> {
    const question = floor.questions.ask(job.id, {
      kind: "yes", title: "Can Pact type for a moment?", lines: [`It needs ${app}'s keyboard for a second`], yes: "Go ahead", no: "Not now", ahead: "Also later in this job",
    }, { heard: ({ yes, ahead }) => { if (yes && ahead) job.borrow = true } })
    floor.save(job)
    let reply: Awaited<typeof question.reply> | undefined
    void question.reply.then(one => { reply = one; floor.wake(job) })
    await floor.until(job, () => reply !== undefined || over(), signal)
    if (reply === undefined) floor.questions.withdraw(job.id, "moot", one => one.id === question.id)
    floor.save(job)
    return reply && "yes" in reply ? !!reply.yes : undefined
  }

  // ---------- Doing it ----------

  /** The request is sent before this function first waits, so nothing can come between the last check and the hands. */
  async function perform(job: Going, wanted: Wanted, deed: Deed, borrow: boolean): Promise<Performed> {
    const window = deed.reading.window!
    const mark = deed.reading.control?.mark
    const hands = floor.hands
    // what was judged is what is pressed, also where only its place was named
    const press = wanted.act === "press" || (wanted.act === "point" && mark !== undefined && wanted.times !== 2 && !wanted.right)
    const lent = borrow ? { borrow } : {}
    const sent: Promise<Did> =
      press ? hands.ask("press", { window, mark: mark! })
        : wanted.act === "choose" ? hands.ask("choose", { window, mark: mark!, option: wanted.option, ...lent })
          : wanted.act === "point" ? hands.ask("point", {
            window, ...(mark !== undefined && { mark }), at: place(job, wanted.at, deed.reading),
            ...(wanted.times && { times: wanted.times }), ...(wanted.right && { right: true }),
          })
            : wanted.act === "type" ? hands.ask("type", { window, ...(mark !== undefined && { mark }), words: wanted.words, clear: !wanted.add, ...lent })
              : wanted.act === "keys" ? hands.ask("keys", { window, keys: wanted.keys, ...lent })
                : hands.ask("scroll", { window, ...(mark !== undefined && { mark }), by: by(wanted as Extract<Wanted, { act: "scroll" }>) })
    deed.sent = true
    if (wanted.act === "type") job.typed = mark
    const chose = wanted.act === "type" || wanted.act === "choose" || TICKED.has(deed.reading.control?.role!)
    step(job, deed.id, { state: "doing" })
    floor.save(job)
    let did: Did
    // A lost line or no answer in time: it may have happened.
    try { did = await sent } catch { did = { did: false, why: "unsure" } }
    if (!did.did && (did.why === "busy" || did.why === "away")) {
      delete deed.sent // nothing was done
      return { did: false, why: did.why }
    }
    const result: Result = did.did ? "done" : did.why === "unsure" ? "unknown" : "failed"
    if (did.did && chose && mark !== undefined) setHere.set(job, (setHere.get(job) ?? new Set()).add(setKey(window, mark)))
    return { result, ...(!did.did && { why: did.why as Exclude<typeof did.why, Waits>, ...(did.options && { options: did.options }) }) }
  }

  /** Where to point: the same spot of the thing as in the picture, wherever the thing is by now. */
  function place(job: Going, at: [number, number], reading: Reading): [number, number] {
    const { control } = reading
    const [x, y] = [at[0] / job.pictured!.scale, at[1] / job.pictured!.scale]
    const then = control && job.sight?.controls.find(one => one.mark === control.mark)?.at
    if (!control || !then) return [x, y]
    const [left, top, width, height] = reading.at ?? control.at
    const within = (from: number, size: number, value: number) => Math.min(Math.max(value, from), from + size - 1)
    return [within(left, width, left + x - then[0]), within(top, height, top + y - then[1])]
  }

  const by = ({ to, much = 0.8 }: Extract<Wanted, { act: "scroll" }>): [number, number] =>
    to === "down" ? [0, much] : to === "up" ? [0, -much] : to === "left" ? [-much, 0] : [much, 0]

  /** The receipt, with the fingerprint of what showed afterwards. */
  function receipt(job: Going, deed: Deed, result: Result, evidence: string) {
    // a pay press counts as paid unless the window afterwards shows a refusal or an error
    const unpaid = counted(result, deed.reading.meaning, evidence) !== result
    if (unpaid) {
      result = "failed"
      deed.unpaid = true
      floor.tell(job, notPaid(deed.reading.money && written(deed.reading.money, floor.limits().currency), deed.reading.place))
    }
    const waited = floor.record.state(job.id).deeds[deed.id]?.action.step
    if (waited !== undefined) floor.group(job.kept.room!).done(waited, result, print(evidence, newId())).catch(() => {})
    if (waited !== undefined && job.kept.promise) {
      const money = deed.reading.money && written(deed.reading.money, floor.limits().currency)
      try { floor.promise?.heard?.(job.id, { is: result, title: `${money ?? "It"} at ${deed.reading.where.site ?? deed.reading.place}` }) } catch { /* it is in the record */ }
    }
    try {
      floor.record.write(job.id, "gate", { kind: "action.done", action: deed.id, result, evidence: floor.store.keep(evidence, job.id) })
    } catch (error) {
      console.error(`Pact couldn't write down what happened: ${error instanceof Error ? error.name : "unknown"}`)
    }
    step(job, deed.id, { state: result })
    job.did.set(print(deed.reading.same, ""), { at: floor.now(), result })
    const { meaning, money, place } = deed.reading
    if (result === "done" && money) floor.spentOn(job, money)
    if (result !== "failed" && (money || weighty.has(meaning))) floor.went(job, { meaning, ...(money && { money }), place, result })
    if (result === "unknown" && weighty.has(deed.reading.meaning)) {
      const does = floor.store.get("step", deed.id)?.words
      floor.tell(job, `It may or may not have happened: ${does}. Check ${deed.reading.place} before it is done again.`)
    }
  }

  /**
   * A picture for the lists, taken beside whatever else is going on: one at a time for a job, so that they stay in
   * their order, and one more if the window was used meanwhile.
   */
  function still(job: Going) {
    job.stale = true
    job.picturing ??= (async () => {
      while (job.stale) {
        job.stale = false
        await picture(job)
      }
      job.picturing = undefined
    })()
  }

  /** None while the window is theirs. One on its way when the job ends is still its last, unless they took it first. */
  async function picture(job: Going) {
    const window = job.windows.at(-1)
    if (window === undefined || !floor.free(job) || job.end || floor.closing()) return
    const taken = job.taken.n
    try {
      const { picture } = await floor.hands.ask("still", { window, longest: 1280, blank: privateNames })
      if (!job.you && (job.endedAt ?? job.taken.n) === taken && !floor.closing()) floor.picture(job, picture)
    } catch { /* a list does without it */ }
  }

  // ---------- One action ----------

  function newStep(job: Going, wanted: Wanted, deed: Deed, words: string) {
    const frame = deed.reading.at
    floor.store.put("step", deed.id, {
      id: deed.id, words, who: "pact", at: floor.now(), state: deed.outcome === "ask" ? "asked" : "doing", app: deed.reading.where.app,
      ...(wanted.why && { why: wanted.why }), ...(deed.reading.where.site && { site: deed.reading.where.site }),
      ...(frame && job.sight && { spot: box(job.sight, frame) }), what: print(deed.reading.same, ""),
    }, job.id)
  }

  /** One limit over the person's own Macs: where there is more than this one, the amount is held on the main Mac before
   *  the gate decides, and afterwards it is told as paid or let go. With this Mac alone nothing is waited for here. */
  async function go(job: Going, wanted: Wanted, first: Reading, taken: number, signal: AbortSignal,
    then: (deed: Deed, still: () => Promise<Acted | undefined>) => Promise<Acted>): Promise<Acted> {
    const till = first.money ? floor.till() : undefined
    if (!till) return decided(job, wanted, first, taken, signal, then)
    const held = { id: newId(), cents: first.money!.cents, currency: first.money!.currency }
    await till.hold(held)
    let acted: Acted | undefined
    try {
      return acted = await decided(job, wanted, first, taken, signal, then)
    } finally {
      till.end(held, acted?.how === "done" ? "done" : acted?.how === "unknown" ? "unknown" : "not done")
    }
  }

  /** From the gate to the receipt. */
  async function decided(job: Going, wanted: Wanted, first: Reading, taken: number, signal: AbortSignal,
    then: (deed: Deed, still: () => Promise<Acted | undefined>) => Promise<Acted>): Promise<Acted> {
    let reading = first
    /** Nothing: it is gone. "unread": Pact couldn't look, which is not the same, and nothing is done either way. */
    const anew = async (): Promise<Reading | "unread" | undefined> => {
      try {
        return await readAgain(job, taken, signal, () => closer(job, wanted, reading.control?.mark, signal))
      } catch (error) {
        if (!(error instanceof Sorry) && !signal.aborted) throw error
        return "unread"
      }
    }
    /** Waits while it sleeps, is locked or has lost a switch, and then reads it again. */
    const reread = async (): Promise<Reading | "unread" | undefined> => {
      for (;;) {
        await floor.until(job, () => blocked(job, taken) || floor.free(job), signal)
        if (blocked(job, taken) || signal.aborted || reading.meaning === "harmless" || reading.meaning === "look") return reading
        const fresh = await anew()
        if (!fresh || fresh === "unread" || floor.free(job) || blocked(job, taken)) return fresh
      }
    }
    /** After a wait for their keyboard: it is read once more, and has to be the very same. */
    const still = async (): Promise<Acted | undefined> => {
      if (!floor.free(job)) await floor.until(job, () => blocked(job, taken) || floor.free(job), signal)
      const fresh = blocked(job, taken) || signal.aborted ? reading : await anew()
      if (blocked(job, taken) || signal.aborted) return interrupted(job, taken, signal)
      if (fresh === "unread") return notDone("refused", answers.notAllowed, await look(job, signal))
      if (!fresh || fresh.identity !== reading.identity || fresh.window !== reading.window || moved(job, reading)) return notDone("gone", answers.changed, await look(job, signal))
    }
    for (let round = 0; ; round++) {
      // a room's promise that has come to something that pays: the shared job that is asked is there first
      if (roomPromisePays(job.kept, reading.meaning)) {
        try {
          if (!floor.promise?.room) throw new Sorry("This room can't be asked just now.")
          await floor.promise.room(job)
        } catch (error) {
          return notDone("refused", `${error instanceof Sorry ? error.message : "The room couldn't be asked."} Nothing was done.`, await look(job, signal))
        }
      }
      while (!floor.free(job) && !blocked(job, taken) && !signal.aborted) {
        const fresh = await reread()
        if (fresh === "unread" && (blocked(job, taken) || signal.aborted)) break
        if (!fresh || fresh === "unread") return notDone(fresh ? "refused" : "gone", fresh ? answers.notAllowed : answers.gone, await look(job, signal))
        reading = fresh
      }
      // ---- nothing is waited for from here until the hands have it ----
      if (blocked(job, taken) || signal.aborted) return interrupted(job, taken, signal)
      if (moved(job, reading)) return notDone("gone", answers.changed, await look(job, signal))
      if (reading.closed) return notDone("refused", reading.closed, await look(job, signal))
      if (job.declined.has(reading.same)) return notDone("no", refused.declined)
      let deed = ask(job, wanted, reading)
      newStep(job, wanted, deed, wanted.say ?? "Working on it")
      if (deed.outcome === "allow") return then(deed, still)
      if (deed.outcome === "refuse") {
        step(job, deed.id, { state: "refused", reason: plainly[deed.reason] })
        return notDone(whyNot(deed.reason), refused[deed.reason])
      }

      let room: Awaited<ReturnType<typeof theRoom>> | undefined
      let answer: "yes" | "no" | "gone"
      if (deed.reason === "needs_group") {
        const identity = reading.identity, at = reading.window
        room = await theRoom(job, wanted, deed, signal, async () => {
          const fresh = await anew()
          return !!fresh && fresh !== "unread" && fresh.identity === identity && fresh.window === at
        })
        const stop = fromRoom(job, wanted, deed, reading, room)
        if (stop === "again") {
          // the room is asked again, and their own press comes first
          const fresh = await anew()
          if (!fresh || fresh === "unread") return notDone("gone", answers.changed, await look(job, signal))
          reading = fresh
          round = -1
          continue
        }
        if (stop === "interrupted") return interrupted(job, taken, signal)
        if (stop) return notDone(stop.why, stop.words, await look(job, signal))
        // the room said yes, and the gate has their own limits to look at yet
        answer = "yes"
        if (!wouldAllow(job, deed.id) && !secondPending(job, deed.id)) {
          room!.close?.()
          deed = { ...deed, reading, ...settle(job, deed.id, reading) }
          answer = deed.outcome === "ask" ? await answered(job, wanted, deed, signal) : "no"
        }
      } else answer = await answered(job, wanted, deed, signal)
      if (answer === "gone") return interrupted(job, taken, signal)
      if (answer === "no") {
        job.declined.add(reading.same)
        floor.record.write(job.id, "gate", { kind: "action.decided", action: deed.id, outcome: "refuse", reason: "declined" })
        step(job, deed.id, { state: "refused", reason: plainly.declined })
        return notDone("no", refused.declined)
      }
      /** A yes is to what they saw. It is read once more, and has to be the very same. "again": it is asked anew. */
      const confirm = async (): Promise<Acted | "again" | undefined> => {
        const fresh = blocked(job, taken) ? reading : await anew()
        if (blocked(job, taken) || signal.aborted) {
          drop(job, deed, job.taken.n !== taken ? (job.taken.why === "paused" ? "paused" : "person_in_control") : job.end ? "closed" : "needs_yes")
          return interrupted(job, taken, signal)
        }
        if (fresh === "unread") {
          drop(job, deed, "needs_yes")
          return notDone("refused", answers.notAllowed, await look(job, signal))
        }
        if (!fresh || fresh.identity !== reading.identity || fresh.window !== reading.window) {
          drop(job, deed, "needs_yes")
          if (!fresh || fresh.window !== reading.window || round >= 2) return notDone("gone", answers.changed, await look(job, signal))
          reading = fresh
          return "again"
        }
        reading = fresh // the very same, and wherever it is now
        while (!floor.free(job) && !blocked(job, taken) && !signal.aborted) {
          const again = await reread()
          if (!again || again === "unread" || again.identity !== reading.identity) {
            drop(job, deed, "needs_yes")
            return notDone(again === "unread" ? "refused" : "gone", again === "unread" ? answers.notAllowed : answers.changed, await look(job, signal))
          }
          reading = again
        }
        if (blocked(job, taken) || signal.aborted || moved(job, reading)) {
          drop(job, deed, "needs_yes")
          return blocked(job, taken) || signal.aborted ? interrupted(job, taken, signal) : notDone("gone", answers.changed, await look(job, signal))
        }
      }
      const changed = await confirm()
      if (changed === "again") continue
      if (changed) return changed
      const waits = floor.record.state(job.id).deeds[deed.id]!.action.step
      const back = () => room?.taken?.() === true
      if (waits !== undefined && back()) return takenBack(job, deed, waits, false)
      let begun: (() => void) | undefined
      try {
        // with a second yes still to come, "begun" is written first and the second yes is waited for after it
        if (waits !== undefined && (wouldAllow(job, deed.id) || secondPending(job, deed.id))) {
          // "begun" is in the room's record before anything is pressed, and the gate allows only after that
          const group = floor.group(job.kept.room!)
          try {
            await group.begin(waits)
          } catch (error) {
            room?.close?.()
            drop(job, deed, "needs_yes")
            return notDone("refused", `${error instanceof Sorry ? error.message : answers.notAllowed} Nothing was done.`, await look(job, signal))
          }
          // Whatever happens from here, the room is told how it came out. The first word counts: the receipt's, if
          // it gets that far. If not, it wasn't done, unless the hands had it, and then nobody knows.
          const step = deed
          begun = () => { group.done(waits, step.sent ? "unknown" : "failed", print("", newId())).catch(() => {}) }
          if (back()) return takenBack(job, deed, waits, true)
          room?.close?.()
          if (blocked(job, taken) || signal.aborted || moved(job, reading)) {
            begun() // at once: what follows may wait a long time
            drop(job, deed, "needs_yes")
            return blocked(job, taken) || signal.aborted ? interrupted(job, taken, signal) : notDone("gone", answers.changed, await look(job, signal))
          }
        }
        // ---- nothing is waited for from here until the hands have it ----
        // the very same object, so that what perform() marks on it is seen above
        Object.assign(deed, { reading, ...settle(job, deed.id, reading) })
        if (deed.outcome === "ask" && deed.reason === "needs_second") {
          let said = await secondYes(job, deed, signal)
          while (said === "left") said = await secondYes(job, deed, signal)
          if (said === "gone") return interrupted(job, taken, signal)
          if (said === "changed") {
            drop(job, deed, "needs_yes")
            round--
            continue
          }
          if (said === "no" || said === "back") {
            job.declined.add(reading.same)
            const why = said === "no" ? `${floor.second()?.name ?? "The other person"} said no` : "You took it back"
            if (said === "no") settle(job, deed.id, reading) // the gate writes their no
            else drop(job, deed, "declined")
            step(job, deed.id, { state: "refused", reason: why })
            return notDone("no", refused.declined)
          }
          const after = await confirm()
          if (after === "again") continue
          if (after) return after
          Object.assign(deed, { reading, ...settle(job, deed.id, reading) })
        }
        if (deed.outcome === "allow") return await then(deed, still)
        begun?.()
        step(job, deed.id, { state: "refused", reason: plainly[deed.reason] })
        return notDone(whyNot(deed.reason), refused[deed.reason])
      } finally {
        begun?.()
      }
    }
  }

  /** What the room's answer means for this action: go on (nothing), ask it anew, or stop and say why. */
  function fromRoom(job: Going, wanted: Wanted, deed: Deed, reading: Reading, got: Asked): undefined | "again" | "interrupted" | { why: Why; words: string } {
    // a promise writes down what its room said: it goes on looking whatever the answer
    if (job.kept.promise && (got.is === "yes" || got.is === "no" || got.is === "late" || got.is === "back" || got.is === "cannot")) {
      const mine = got.is === "no" && floor.record.state(job.id).deeds[deed.id]?.answer === "no"
      try { floor.promise?.heard?.(job.id, { is: mine ? "back" : got.is, title: question(job, wanted, deed).title, ...(got.why !== undefined && { why: got.why }) }) } catch { /* the look goes on */ }
    }
    if (got.is === "yes") return
    if (got.is === "gone") return "interrupted"
    if (got.is === "changed" || got.is === "left") {
      drop(job, deed, "needs_yes")
      return "again"
    }
    if (got.is === "no" && floor.record.state(job.id).deeds[deed.id]?.answer !== "no") {
      // the room's no
      job.declined.add(reading.same)
      settle(job, deed.id, reading)
      step(job, deed.id, { state: "refused", reason: "The group said no" })
      return { why: "no", words: answers.roomNo }
    }
    if (got.is === "no" || got.is === "back") {
      job.declined.add(reading.same)
      drop(job, deed, "declined")
      if (got.is === "back") step(job, deed.id, { reason: "You took it back" })
      return { why: "no", words: refused.declined }
    }
    drop(job, deed, "needs_yes")
    if (got.why === OVER && !job.kept.promise) {
      // nothing in this room can say yes any more, so the job says so and offers to go on outside it
      step(job, deed.id, { reason: "The shared job is over" })
      floor.end(job, "stopped", "gate", OVER, { again: "Start this again outside the shared job" })
      return "interrupted"
    }
    const why = got.is === "late" ? "The group didn't answer in time" : got.why!
    step(job, deed.id, { reason: why })
    return { why: "refused", words: `${why.replace(/\.$/, "")}, so nothing was done.` }
  }

  /** Taken back after the last yes: before "begun" the question ends, after it the step is written as not done. */
  function takenBack(job: Going, deed: Deed, id: string, begun: boolean): Acted {
    const group = floor.group(job.kept.room!)
    if (begun) group.done(id, "failed", print("", newId())).catch(() => {})
    else group.end(id, "withdrawn").catch(() => {})
    job.declined.add(deed.reading.same)
    drop(job, deed, "declined")
    step(job, deed.id, { reason: "You took it back" })
    return notDone("no", refused.declined)
  }

  async function press(job: Going, wanted: Wanted, signal: AbortSignal): Promise<Acted> {
    const taken = job.taken.n
    const window = job.windows.at(-1)
    const on = "on" in wanted ? wanted.on : undefined
    if (window === undefined) return notDone("gone", answers.nothingOpen)
    // a number is a thing's own for as long as it is there. A recipe says what to find instead, and Pact looks for itself
    let from: Sight | undefined = typeof on === "object" ? await look(job, signal) : job.sight ?? await look(job, signal)
    if (!from) return blocked(job, taken) ? interrupted(job, taken, signal) : notDone("gone", answers.nothingOpen)
    // it may be another page by now, and what has no number goes to whatever is there
    if (typeof on !== "object" && job.changed !== changedAt.get(job)) {
      const now = await look(job, signal)
      if (now && closed(whereOf(now).where, now.window.url)) from = now
    }
    const why = closed(whereOf(from).where, from.window.url)
    if (why) return notDone("refused", why, from)

    // 3: the number, in the window it last got
    let control: Control | undefined
    if (on !== undefined) {
      if (typeof on === "number") {
        const numbered = (sight?: Sight) => sight?.window.id === window ? sight.controls.find(one => one.mark === String(on)) : undefined
        control = numbered(from)
        // it may only be out of view by now, such as further down a form
        if (!control && from.window.id === window) {
          const whole = await look(job, signal, { all: true })
          if ((control = numbered(whole))) from = whole!
        }
        if (!control) return notDone("gone", answers.oldNumber(on), await look(job, signal))
      } else {
        // nth counts on the whole page. Otherwise in what shows first: the whole page only if it isn't there
        const among = (sight?: Sight) => sight ? fitting(sight.controls, on) : []
        let sight: Sight | undefined = from, found = on.nth === undefined ? among(sight) : []
        if (!found.length) found = among(sight = await look(job, signal, { all: true }))
        control = on.nth === undefined ? (found.length === 1 ? found[0] : undefined) : found[on.nth]
        if (!control) return notDone("gone", answers.gone, sight)
        from = sight!
      }
    }
    if (wanted.act === "point") {
      if (job.pictured?.window !== window) return notDone("gone", answers.noPicture)
      const spot: [number, number] = [wanted.at[0] / job.pictured.scale, wanted.at[1] / job.pictured.scale]
      // a prompt for a passkey, a password or the Mac's own is never answered by an AI
      if (from.over?.some(one => contains(one.at, spot) && onlyTheirs(one))) return notDone("refused", answers.private, from)
      control = pointed(from, spot)
    }
    if (wanted.act === "keys" || wanted.act === "type") control ??= from.controls.find(one => one.focused)

    // 4: what is only theirs is never typed into
    const secret = control && privateField(control)
    if (wanted.act === "type" && hide([wanted.words])[0] !== wanted.words) return notDone("refused", answers.private)
    const fills = wanted.act === "type" || wanted.act === "choose" || (wanted.act === "keys" && !/^\s*(tab|escape|esc|shift\+tab)\s*$/i.test(wanted.keys))
    if (secret && (fills || secret === "check")) {
      floor.reached(job, wanted.step)
      return handOver(job, secret, handWords[secret], signal, { sight: from, control: control! })
    }
    if (wanted.act === "choose") {
      if (control!.options && !control!.options.includes(wanted.option)) return notDone("gone", answers.noOption, await look(job, signal))
    }

    // 5: the avatar goes there. Which one of several it is counts on the whole page, so what scrolls is read meanwhile
    job.spot = control && box(from, control.at)
    job.used = false
    floor.moved(job, wanted)
    const scrolls = (from.more.up || from.more.down) && (wanted.act === "press" || wanted.act === "choose" || wanted.act === "type")
    const mark = control?.mark
    const reads = scrolls && mark !== undefined ? look(job, signal, { all: true }).catch(() => undefined) : undefined
    await floor.stage.go(signal)
    const whole = await reads

    // 6: what it really is
    if (blocked(job, taken)) return interrupted(job, taken, signal)
    if (!floor.free(job)) await floor.until(job, () => blocked(job, taken) || floor.free(job), signal)
    if (blocked(job, taken)) return interrupted(job, taken, signal)
    let reading: Reading | undefined
    try {
      reading = await readAgain(job, taken, signal, async () => {
        const there = whole?.controls.find(one => one.mark === mark)
        if (there) return judge(job, wanted, whole!, there, signal) // the whole page has been read already
        const near = await judge(job, wanted, from, control, signal)
        return near.meaning === "harmless" || near.meaning === "look" || blocked(job, taken) ? near : closer(job, wanted, mark, signal)
      })
    } catch (error) {
      if (!(error instanceof Sorry) && !signal.aborted) throw error
      // the check couldn't run, so it doesn't happen
      if (blocked(job, taken) || signal.aborted) return interrupted(job, taken, signal)
      return notDone("refused", answers.notAllowed, await look(job, signal))
    }
    if (blocked(job, taken)) return interrupted(job, taken, signal)
    if (!reading) return notDone("gone", answers.gone, await look(job, signal))

    // 7 to 10
    const before = job.text
    return go(job, wanted, reading, taken, signal, async (deed, still) => {
      const sent = await borrowing(job, taken, signal, from.window.app, borrow => perform(job, wanted, deed, borrow), still)
      if ("stop" in sent) return abandoned(job, deed, sent.stop)
      const { result, why, options } = sent.got as Exclude<Performed, { did: false }>
      if (why === "locked") floor.locked()
      // the outline is for before a press. By now the page may be another one
      if (result !== "failed" && (wanted.act === "press" || wanted.act === "point" || wanted.act === "keys")) {
        job.used = true
        floor.save(job)
      }
      const sight = await after(job, deed, result, signal, true)
      // 11. A pay press that the window refused is told as it was written: not done
      const came = deed.unpaid ? "failed" : result
      if (job.end) return { how: came === "failed" ? "not done" : came, words: answers.ended }
      const how = came === "failed" ? "not done" : came
      const mark = deed.reading.control?.mark
      const listed = options && sight?.controls.some(one => one.mark === mark) ? mark : undefined
      const words = deed.unpaid ? answers.notPaid : listed ? answers.noOption : result === "unknown" ? answers.unknown
        : why ? { gone: answers.gone, covered: answers.covered, off: answers.off, secret: answers.private, "not allowed": answers.notAllowed, locked: answers.gone, unsure: answers.unknown }[why]
          : job.taken.n !== taken ? answers.handedBack : sight && shown(sight) === before ? answers.same : undefined
      // what the hands went by is shown as if the list had said it itself
      const told = listed ? clean({ ...sight!, controls: sight!.controls.map(one => one.mark === listed ? { ...one, options } : one) }) : sight
      const because: Why | undefined = how !== "not done" ? undefined : why === "secret" || why === "not allowed" ? "refused" : "gone" // covered, off or locked may pass
      return { how, ...(because && { why: because }), ...(words && { words }), ...(told && { sight: told }), ...(listed && { listed }) }
    })
  }

  // ---------- Opening ----------

  async function open(job: Going, wanted: Extract<Wanted, { act: "open" }>, signal: AbortSignal): Promise<Acted> {
    // nothing else is ever opened, so there is nothing to ask them
    const address = wanted.address === undefined ? undefined : webAddress(wanted.address)
    if (wanted.address !== undefined && address === undefined) return notDone("refused", answers.webOnly)
    if (address !== undefined) wanted = { ...wanted, address }
    const taken = job.taken.n
    if (!floor.free(job)) await floor.until(job, () => blocked(job, taken) || floor.free(job), signal)
    if (blocked(job, taken)) return interrupted(job, taken, signal)
    // 0.4: a part of somebody else's job opens addresses only, and only in its own clean window
    const clean = job.kept.part && !job.kept.part.only ? floor.part?.clean(job) : undefined
    if (job.kept.part && !job.kept.part.only && (address === undefined || !clean)) return notDone("refused", answers.webOnly)
    const { apps, browser } = clean ? { apps: [], browser: "" } : await floor.hands.ask("apps", {}, { signal })
    const browsing = clean ? { bundle: CLEAN_APP, name: "Clean window", running: true } : apps.find(app => app.bundle === browser || app.name === browser)
    const wish = wanted.app?.trim().toLowerCase()
    if (address !== undefined && floor.own(address)) return notDone("refused", answers.ownPages)
    const app = address !== undefined ? browsing ?? { bundle: browser, name: browser }
      : apps.find(one => one.name.toLowerCase() === wish || one.bundle.toLowerCase() === wish) ?? apps.find(one => wish && one.name.toLowerCase().includes(wish))
    if (app?.bundle === OWN_APP || wish === "pact" || wish === OWN_APP) return notDone("refused", answers.ownPages)
    if (!app) return notDone("gone", answers.noApp)

    let window: number | undefined
    if (address !== undefined) window = job.browser !== undefined && floor.owner(job.browser) === job.id ? job.browser : undefined
    else {
      // a window belongs to one job at a time
      for (;;) {
        if (blocked(job, taken) || signal.aborted) return interrupted(job, taken, signal)
        const changed = floor.changes()
        const { windows } = await floor.hands.ask("windows", { bundle: app.bundle }, { signal })
        const free = windows.find(one => floor.owner(one.id) === job.id) ?? windows.find(one => floor.owner(one.id) === undefined)
        if (!windows.length || free) { window = free?.id; break }
        job.held = `Waiting for ${app.name}, which another job is using`
        floor.save(job)
        await floor.until(job, () => blocked(job, taken) || floor.changes() !== changed, signal)
        job.held = undefined
        floor.save(job)
      }
    }
    if (blocked(job, taken)) return interrupted(job, taken, signal)

    const site = hostOf(address)
    const where: Where = { app: app.bundle, ...(site && { site }) }
    const meaning = meaningOf({ act: "open", app: app.bundle, page: [], ...(address !== undefined && { url: address }) }).meaning
    const identity = identify({ act: "open", app: app.bundle, site, address })
    const reading: Reading = { act: "open", meaning, where, place: site ?? app.name, identity, same: identity }
    job.spot = undefined
    floor.moved(job, wanted)
    return go(job, wanted, reading, taken, signal, async deed => {
      const details = address !== undefined ? { url: address, ...(window !== undefined && { window }), ...(clean && { clean: await clean }) } : window !== undefined ? { window } : { bundle: app.bundle }
      let result: Result = "done"
      try {
        // an address holds no page to read again: only whether it may still be done at all
        // the hands say busy or away by failing, since there is no window to answer with
        const open = (borrow: boolean) => {
          deed.sent = true
          return floor.hands.ask("open", { ...details, ...(borrow && { borrow }) })
            .catch((error: unknown) => {
              if (error instanceof Sorry && (error.message === "busy" || error.message === "away")) {
                delete deed.sent // nothing was done
                return { why: error.message }
              }
              throw error
            })
        }
        const mine = window !== undefined && floor.owner(window) === job.id
        const sent = await borrowing(job, taken, signal, app.name, open, async () => {
          if (mine && floor.owner(window!) !== job.id) return notDone("gone", answers.changed) // it closed meanwhile
          if (!floor.free(job)) await floor.until(job, () => blocked(job, taken) || floor.free(job), signal)
          return blocked(job, taken) || signal.aborted ? interrupted(job, taken, signal) : undefined
        })
        if ("stop" in sent) return abandoned(job, deed, sent.stop)
        const got = sent.got as { window: Window }
        if (!floor.claim(job, got.window)) result = "failed" // another job got there first
        else if (address !== undefined) job.browser = got.window.id
      } catch (error) {
        result = error instanceof Sorry && error.name === "Sorry" ? "failed" : "unknown"
      }
      const sight = await after(job, deed, result, signal, result === "done")
      if (job.end) return { how: "done", words: answers.ended }
      if (result === "failed") return notDone("refused", answers.notAllowed)
      if (result === "unknown") return { how: "unknown", words: answers.unknown }
      return { how: "done", ...(job.taken.n !== taken && { words: answers.handedBack }), ...(sight && { sight }) }
    })
  }

  async function act(id: string, wanted: Wanted, signal: AbortSignal): Promise<Acted> {
    const job = floor.job(id)
    if (!job) return notDone("ended", answers.ended)
    const either = AbortSignal.any([signal, job.cut.signal])
    const held = await ready(job, either, wanted.knew, wanted.touch !== undefined)
    if (held) return held
    if (wanted.touch) members.add(job)
    try {
      return await (wanted.act === "open" ? open(job, wanted, either) : press(job, wanted, either))
    } catch (error) {
      if (job.end || either.aborted) return notDone("ended", answers.ended)
      console.error(`Pact: an action failed: ${error instanceof Error ? error.name : "unknown"}`)
      // nothing was sent to the hands: what is sent is always answered above
      return notDone("refused", error instanceof Sorry ? answers.notAllowed : refused.unproven)
    } finally {
      if (wanted.touch) members.delete(job)
    }
  }

  /**
   * The whole screen, once, to see what is in the way outside the job's window. Never while it is the person's.
   * Windows of a place that is closed to an AI are black in it, as are Pact's own and the private fields of the job's
   * own window. It is looked at, never used: nothing here presses anything outside the window.
   */
  async function screen(job: Going, signal: AbortSignal): Promise<{ picture: string; front: { app: string; title: string }[] } | "taken" | "failed"> {
    if (!await floor.until(job, () => !!job.end || floor.free(job), signal) || job.end) return "taken"
    const taken = job.taken.n
    try {
      const { windows } = await floor.hands.ask("windows", {}, { signal })
      const shut = windows.filter(one => closed({ app: one.bundle, ...(hostOf(one.url) && { site: hostOf(one.url)! }) }, one.url))
      const window = job.windows.at(-1)
      const seen = await floor.hands.ask("screenLook", { longest: PICTURE, black: shut.map(one => one.id), ...(window !== undefined && { window }), blank: privateNames }, { signal })
      if (job.taken.n !== taken || theirs(job)) return "taken"
      const id = newId()
      floor.store.anyway("step", id, { id, words: "Looked at the whole screen", who: "pact", at: floor.now(), state: "done" }, job.id)
      return seen
    } catch {
      return signal.aborted || job.taken.n !== taken ? "taken" : "failed"
    }
  }

  return { act, ready, look, give, handOver, interrupted, blocked, secondYes, screen }
}
export type Actor = ReturnType<typeof openAct>

/** Why something wasn't done, for the person. */
const plainly: Record<Reason, string> = {
  ok: "It wasn't allowed", allowed_ahead: "It wasn't allowed", needs_yes: "It needed your yes", unsure: "It needed your yes", over_limit: "It is over your limit",
  over_month: "It would go over your limit for the month", amount_unclear: "The amount wasn't clear", declined: "You said no", drafts_only: "You send your messages yourself",
  messages_off: "You don't let Pact send messages", switched_off: "You have switched it off there", person_in_control: "You took over", paused: "You paused Pact",
  no_grant: "It had no permission for this", expired: "The job had run out of time", closed: "The job had ended", already_decided: "It was already decided",
  unproven: "Pact couldn't write it down", needs_second: "It needed a second yes", needs_group: "The group hasn't said yes", needs_press: "It needed a press",
  month_unknown: "Pact couldn't reach your main Mac", for_asker: "That stays with the person who asked", outside: "It is outside what this part may use",
}

const clock = (at: number) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(at)
