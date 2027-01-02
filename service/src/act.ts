import { canon } from "../../engine/src/canon.ts"
import { print } from "../../engine/src/crypto.ts"
import { decide, placeOff } from "../../engine/src/gate.ts"
import { aboutPast, confirms, meaningOf, onlyOpens, opening, ordinary, receiptsOn, type Thing } from "../../engine/src/meaning.ts"
import { kept, LEFT_OUT } from "../../engine/src/recipe.ts"
import { amounts, atLeast, showsTotal, toPay, written } from "../../engine/src/money.ts"
import { slot } from "../../engine/src/promise.ts"
import { counted, notPaid } from "./paid.ts"
import type { Act, Action, Body, Device, Event, Find, Id, Limits, Meaning, Money, Outcome, Print, Private as Theirs, Reason, Result, Where } from "../../engine/src/types.ts"
import { answers, refused } from "./brief.ts"
import type { Box, Parts } from "./contract.ts"
import { box, follow, roam, type Roams } from "./places.ts"
import { SCREEN, type Control, type Did, type Frame, type Sight, type Window } from "./hand.ts"
import { askTheRoom, OVER, type Asked } from "./group.ts"
import { newId } from "./keys.ts"
import { Sorry } from "./line.ts"
import type { Going, Floor } from "./jobs.ts"
import { walk } from "./graph.ts"
import { keepsNotes } from "./likes.ts"
import { keepPress, openerOf, whatItDid, type Opener } from "./presses.ts"
import { learning } from "./suggest.ts"
import { clean, hide, hideText, onlyTheirs, privateField, privateNames } from "./private-fields.ts"
import { roomPromisePays, waitsForRoom } from "./promise-room.ts"
import type { Asking } from "./questions.ts"
import { alsoOn, difference, shown } from "./tools.ts"

export type On = number | Find
export type Wanted = { say?: string; why?: string; ordinary?: boolean; step?: number; knew?: number; touch?: { id: Id; grant: Id } } & (
  | { act: "open"; address?: string; app?: string }
  | { act: "press"; on: On }
  | { act: "choose"; on: On; option: string }
  | { act: "point"; at: [x: number, y: number]; times?: 1 | 2; right?: boolean }
  | { act: "type"; on?: On; words: string; add?: boolean }
  | { act: "keys"; keys: string; on?: On }
  | { act: "scroll"; to: "down" | "up" | "left" | "right"; much?: number; on?: On }
  | { act: "drag"; from: [x: number, y: number]; to: [x: number, y: number]; hold?: number }
  | { act: "hold"; keys: string; ms: number })

export type Acted = { how: "done" | "unknown" | "not done"; words?: string; why?: Why; sight?: Sight; listed?: string }
export type Why = "gone" | "no" | "taken" | "said" | "ended" | "refused"

function webAddress(written: string): string | undefined {
  let url = written.trim()
  if (!/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(url)) {
    const host = url.split(/[/?#]/)[0]!.replace(/:\d+$/, "")
    if (/\s/.test(url) || !(host.includes(".") || host.toLowerCase() === "localhost")) return
    url = `https://${url}`
  }
  if (/^https?:\/\//i.test(url) && URL.canParse(url)) return url
}

type Performed = { result: Result; why?: Extract<Did, { did: false }>["why"]; options?: string[] }
const notDone = (why: Why, words: string, sight?: Sight): Acted => ({ how: "not done", why, words, ...(sight && { sight }) })

const whyNot = (reason: Reason): Why => reason === "declined" ? "no" : reason === "person_in_control" || reason === "paused" ? "taken" : reason === "closed" ? "ended" : "refused"

const PARTS = ["act", "app", "site", "role", "name", "near", "drawn", "option", "words", "key", "cents", "currency", "to", "message", "address", "nth", "page"] as const
export type What = Partial<Record<(typeof PARTS)[number], string | number>>

const identify = (what: What) => JSON.stringify(PARTS.map(part => what[part] ?? ""))

export function readWhat(text: string): What {
  const list = JSON.parse(text) as (string | number)[]
  return Object.fromEntries(PARTS.flatMap((part, i) => list[i] === "" || list[i] === undefined ? [] : [[part, list[i]]]))
}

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

export function fitting(controls: Control[], find: Find): Control[] {
  const parts = [find.name, find.near ?? ""].map(text => kept(text.replaceAll(LEFT_OUT, HIDDEN)))
  if (!parts.join("").includes(HIDDEN)) return matching(controls, find)
  if (find.nth !== undefined || !/[\p{L}\p{N}]/u.test(parts[0]!)) return []
  const [name, near] = parts.map(text => new RegExp(`^${text.split(HIDDEN).map(escape).join("(?<![\\p{L}\\p{N}])\\S(?:.*\\S)?(?![\\p{L}\\p{N}])")}$`, "iu"))
  const found = controls.filter(one => one.role === find.role && name!.test(kept(one.name)) && (find.near === undefined || near!.test(kept(one.near ?? ""))))
  return found.length === 1 ? found : []
}

type Reading = {
  /** A button that books, sends, shares or signs in, and what it did before on this very page. */
  opener?: Opener
  meaning: Meaning
  money?: Money
  keep?: Box[]
  least?: Money
  to?: string
  message?: string
  /** What a prompt of the Mac itself says, where this answers one. */
  prompt?: string
  field?: string
  recipients?: string[]
  chat?: { id: string; name: string }
  more?: number
  filled?: string
  asks?: Money
  priced?: boolean
  plain?: boolean
  /** An unsure press or key: its question always has the tick for the rest of the job. */
  pressing?: boolean
  /** One that tick covers. What isn't easy is asked about all the same, ticked or not. */
  easy?: boolean
  /** The AI that saw the page calls it ordinary, and Pact could look at what is pressed. */
  vouched?: boolean
  returns?: boolean
  where: Where
  place: string
  control?: Control
  at?: Frame
  window?: number
  spot?: [number, number]
  drop?: [number, number]
  hidden?: boolean
  act: Wanted["act"]
  receipted?: boolean
  identity: string
  same: string
  closed?: string
}

function everybody(sight: Sight): string[] {
  return sight.controls.filter(control => control.role === "field" && control.value?.trim()).flatMap(control => {
    const name = label(control)
    const says = TO.has(name) ? "To" : !OTHERS.test(name) ? undefined : /^(bcc|cci|cco|blind|密送|密件副本|숨은)/iu.test(name) ? "Hidden copy to" : "Copy to"
    return says ? [`${says} ${hideText(control.value!.trim()).replace(/\s+/g, " ")}`] : []
  })
}

const state = (sight: Sight) => sight.controls.filter(control => !privateField(control) &&
  (control.role === "box" || control.role === "choice" ? control.on : (control.role === "menu" || control.role === "field" && !control.search) && !!control.value))
  .map(control => [control.role, control.name, control.value ?? "", !!control.on])

const TICKED = new Set<Control["role"]>(["box", "choice", "item"])
const PRESSED = new Set<Control["role"]>(["button", "link", "tab", "menu", "item"])
const setKey = (window: number, mark: string) => `${window}\n${mark}`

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

const PLAIN = "now here this that the a an your my it today confirm please continue"
const SAYS: Partial<Record<Meaning, string>> = {
  pay: "pay paying buy buying place placing order ordering purchase purchasing check checking checkout out complete completing",
  book: "book booking reserve reserving appointment", send: "send sending message reply replying email mail",
  delete: "delete deleting remove removing", share: "share sharing", sign_in: "sign signing log logging in",
}
const spoken = (text: string) => text.normalize("NFKC").toLowerCase().match(/\p{L}+|\p{N}+(?:[.,]\p{N}+)*/gu) ?? []

function nothingNew(words: string, meaning: Meaning, title: string) {
  const known = new Set(spoken(`${title} ${PLAIN} ${SAYS[meaning] ?? ""}`))
  return spoken(words).every(word => known.has(word))
}

function itsWords(meaning: Meaning, title: string, control: Control | undefined): string | undefined {
  if (!weighty.has(meaning) || !control || control.role === "field" || nothingNew(control.name, meaning, title)) return
  return `The ${control.role === "link" ? "link" : "button"} says “${hideText(control.name).replace(/\s+/g, " ").slice(0, 60)}”`
}

const itsOwn = (...said: (string | undefined)[]): string | undefined => {
  const [first, ...others] = said.flatMap(words => words ? [words] : [])
  if (first === undefined) return
  const words = others.reduce((line, next) => `${line}${/[.!?…:。！？]$/.test(line) ? "" : "."} ${next}`, first)
  return `“${words.replace(/[“”„‟«»"]/g, "'")}”`
}

type Card = [line: string | 0 | false | undefined, is?: "own" | "place" | "to" | "found"][]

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

const oneAct = (wanted: Wanted, control: Control | undefined) => {
  if (wanted.act === "point" && control && wanted.times !== 2 && !wanted.right) return "press"
  if (wanted.act === "keys" && control && control.role !== "field" && /^\s*(space|return|enter)\s*$|^ $/i.test(wanted.keys)) return "press"
  return wanted.act
}

function sameThing(what: What, wanted: Wanted, controls: Control[], control: Control | undefined): string {
  const act = oneAct(wanted, control)
  const twins = control ? controls.filter(one => one.role === control.role && bare(one.name) === bare(control.name) && bare(one.near) === bare(control.near)).length : 0
  const read = (text: string | undefined) => twins > 1 ? text : bare(text)
  return identify({
    ...what, act, page: undefined, to: wanted.act === "open" ? undefined : [what.to, ...everybody({ controls } as Sight)].filter(Boolean).join("\n"), name: read(control?.name), near: read(control?.near), drawn: control?.name ? undefined : read(what.drawn as string),
    ...(act === "press" && { key: undefined }),
  })
}

const SETTLE = 1500
const ENOUGH = 2 // yeses to the same press on the same site, after which it isn't asked again
const ANSWER = 30_000 // beside the time the act itself takes
const PICTURE = 1568
const OWN_APP = "io.kaikoh.pact"
const CLEAN_APP = "pact.clean"
const MOST_MESSAGE = 4000
const MOST_FILLED = 120

const weighty = new Set<Meaning>(["pay", "book", "send", "delete", "share", "sign_in"])
/** Whether the page asks for no money, by the engine's own rule: Space with nothing under it is ordinary exactly then. */
const noMoney = (page: string[]) => ordinary({ act: "keys", app: "", page, keys: "space" })
/** Return in a field can press a button nobody named, so a window with one that matters keeps its own yes each time. */
const mayCommit = ({ controls }: Sight, { app, page }: Thing) => controls.some(({ role, name, off }) => role === "button" && !off &&
  (!name.trim() || weighty.has(meaningOf({ act: "press", app, page, control: { role, name } }).meaning) || confirms({ name })))
const TO = new Set(["to", "para", "à", "an", "a", "aan", "kepada", "untuk", "收件人", "收件者", "宛先", "받는 사람", "받는사람"])
const OTHERS = /^(cc|bcc|cco|cci|kopie|blindkopie|copie|copia|cópia|抄送|密送|副本|密件副本|참조|숨은 ?참조)\b|^(抄送|密送|副本|密件副本|참조|숨은 ?참조)/iu

const label = (control: Control) => (control.name || control.near || "").normalize("NFKC").replace(/[:：]\s*$/, "").trim().toLowerCase()

function recipient(sight: Sight): string | undefined {
  if (sight.controls.some(control => control.role === "field" && OTHERS.test(label(control)) && control.value?.trim())) return
  const fields = sight.controls.filter(control => control.role === "field" && TO.has(label(control)))
  const name = fields.length === 1 ? fields[0]!.value?.trim() : undefined
  if (name && !/[,;、，\n]|\s(and|und|et|y|e|en|dan|&)\s|@.*@/iu.test(name)) return name
}

const CHAT = new Set(["t", "message", "messages", "messaging", "direct", "thread", "threads", "chat", "chats", "conversation", "conversations", "channels", "dm"])

/** The one conversation a window shows, where no field says whom the message is to. Told by what the message itself can't
 *  change: the address, where it has the conversation's own number. */
function chatOf(sight: Sight): { id: string; name: string } | undefined {
  if (sight.controls.some(control => control.role === "field" && (TO.has(label(control)) || OTHERS.test(label(control))))) return
  // An empty box counts too: a thread beside its channel shares its address, and either may be the one written in.
  const [box, ...others] = messageFields(sight)
  if (!box || others.length || sight.controls.some(one => one !== box && one.role === "field" && !one.search && !privateField(one) && (one.many || !box.many))) return
  const site = hostOf(sight.window.url)
  if (!site) return
  const { pathname, search, hash } = new URL(sight.window.url!), parts = pathname.split("/").filter(Boolean), from = parts.findIndex(part => CHAT.has(part.toLowerCase()))
  // The whole address: on some sites the first number is a server, and the conversation is told by what follows it.
  return from < 0 || !parts.some((part, i) => i > from && part.length >= 6 && /\d/.test(part)) ? undefined : { id: parts.join("/") + search + hash, name: `this chat on ${site}` }
}

function messageFields(sight: Sight): Control[] {
  const fields = sight.controls.filter(control => control.role === "field" && !control.search && control.value?.trim() && !TO.has(label(control)) && !privateField(control))
  const long = fields.filter(control => control.many)
  return long.length ? long : fields
}

const message = (fields: Control[]) => fields.map(control => control.value!.trim()).join("\n") || undefined

function typedIn(fields: Control[]) {
  const words = fields.length === 1 ? (fields[0]!.name || fields[0]!.near || "").trim().replace(/\s+/g, " ") : ""
  return words.includes(" ") ? hideText(words).slice(0, 60) : undefined
}

const pageOf = (sight: Sight) => [...sight.words, ...sight.controls.filter(one => one.role === "field").map(one => `${one.name} ${one.near ?? ""}`)]

const hostOf = (url: string | undefined) => url === undefined || !URL.canParse(url) ? undefined : new URL(url).hostname || undefined

function whereOf(sight: Sight): { where: Where; place: string } {
  const site = hostOf(sight.window.url)
  return { where: { app: sight.window.bundle, ...(site && { site }) }, place: site ?? sight.window.app }
}

/** The answer to a prompt of the Mac itself. Its words are part of what is agreed to, so another prompt with the same button asks anew.
 *  No role or name is kept: a recipe would look for that button in another window. */
function answering(sight: Sight, control: Control): Reading {
  const { where } = whereOf(sight)
  const prompt = [...hideText(sight.words.join(" ")).replace(/\s+/g, " ").trim()].slice(0, MOST_MESSAGE).join("")
  const identity = identify({ act: "point", app: where.app, drawn: control.name, message: prompt })
  return { act: "point", meaning: "unsure", where, place: "A prompt from your Mac", identity, same: identity, window: sight.window.id, control, at: control.at, prompt }
}

const macSays = (words: string) => `Your Mac says: “${words.replace(/[“”„‟«»"]/g, "'")}”`

/** A place in the picture of the whole screen, as a point of the screen and then of one window on it. */
export const screenPoint = ([x, y]: [number, number], scale: number): [number, number] => [x / scale, y / scale]
export const windowPoint = ([x, y]: [number, number], [left, top]: Frame): [number, number] => [x - left, y - top]

/** A window they keep from Pact: one of a place they switched off, or Pact's own. */
export function keptFrom(window: Pick<Window, "bundle" | "url">, limits: Pick<Limits, "off" | "messages">, own: (address: string) => boolean = () => false): boolean {
  const site = hostOf(window.url)
  return window.bundle === OWN_APP || (window.url !== undefined && own(window.url)) || placeOff({ app: window.bundle, ...(site && { site }) }, limits) !== undefined
}

export const blacked = (windows: Window[], limits: Pick<Limits, "off" | "messages">, own?: (address: string) => boolean): number[] =>
  windows.filter(one => keptFrom(one, limits, own)).map(one => one.id)

const WEIGHT: Meaning[] = ["look", "harmless", "unsure", "sign_in", "share", "send", "book", "delete", "pay"]

/** What a drag means, from what a press at each end would. window: null where an end is in no window that can be read,
 *  such as the Dock or the desktop. It goes without a yes only inside the job's own front window, on a page that asks for no money. */
export function dragged(ends: { meaning: Meaning; window: number | null }[], front: number | undefined, money: boolean): { meaning: Meaning; plain: boolean } {
  const meaning = ends.map(end => end.meaning).reduce<Meaning>((most, one) => WEIGHT.indexOf(one) > WEIGHT.indexOf(most) ? one : most, "unsure")
  return { meaning, plain: meaning === "unsure" && !money && front !== undefined && ends.every(end => end.window === front) }
}

const overlaps = ([x, y, w, h]: Frame, [a, b, c, d]: Frame) => x < a + c && a < x + w && y < b + d && b < y + h
const contains = ([x, y, w, h]: Frame, [px, py]: [number, number]) => px >= x && px <= x + w && py >= y && py <= y + h
const at = (controls: Control[], point: [number, number]) =>
  controls.filter(control => contains(control.at, point)).sort((a, b) => a.at[2] * a.at[3] - b.at[2] * b.at[3])[0]
const pointed = (sight: Sight, point: [number, number]) => sight.over?.some(one => contains(one.at, point)) ? undefined : at(sight.controls, point)


export const handWords: Record<Theirs, string> = {
  password: "Type your password", card: "Enter your card details", code: "Enter the code", check: "Show that you are a person",
}

const apart = ([x, y, w, h]: Frame, [a, b, c, d]: Frame) => Math.hypot(Math.max(0, a - x - w, x - a - c), Math.max(0, b - y - h, y - b - d))

function standsAt(sight: Sight, { cents, currency }: Money, button: Frame, mark: string | undefined, mine: string, wide: boolean): Box[] {
  const says = (words: string) => amounts([words], mine).some(one => one.cents === cents && one.currency === currency)
  const lines = (sight.figures ?? []).filter(({ line }) => {
    const words = sight.words[line]
    if (words === undefined) return false
    return says(words) || !amounts([words], mine).length && says(sight.words.slice(line - 1, line + 1).join("\t"))
  })
  const controls = sight.controls.filter(one => one.mark !== mark && (says(one.name) || says(one.value ?? "")))
  const [, , width, height] = sight.window.frame
  return [...lines, ...controls].map(one => one.at).filter(([x, y, w, h]) => overlaps([x, y, w, h], [0, 0, width, height]))
    .sort((a, b) => apart(a, button) - apart(b, button)).slice(0, 3).map(frame => box(sight, frame, wide)).filter(one => one !== undefined)
}

export function openAct(floor: Floor) {
  const changedAt = new WeakMap<Going, number>()
  const setHere = new WeakMap<Going, Set<string>>()
  const onScreen = new WeakMap<Going, Window[]>()
  const alsoTold = new WeakMap<Going, string>()

  const theirs = (job: Going) => job.you || floor.paused() || floor.theirs()
  const able = (job: Going) => floor.free(job) && floor.holds(job) && !floor.theirs()
  /** Their own job works the whole desktop. A part of somebody else's job and a job in a shared job keep to one window. */
  const wide = (job: Going) => !job.kept.part && job.kept.room === undefined && !members.has(job)
  /** A place in the last picture, as a point of that window. A member's finger already comes in the window's own points. */
  const spotIn = (job: Going, at: [number, number], sight: Sight): [number, number] => {
    if (members.has(job)) return at
    const point = screenPoint(at, job.pictured!.scale)
    return job.pictured!.window === SCREEN ? windowPoint(point, sight.window.frame) : point
  }
  const keeps = (window: Pick<Window, "bundle" | "url">) => keptFrom(window, floor.limits(), floor.own)

  async function ready(job: Going, signal: AbortSignal, knew?: number, lent = false): Promise<Acted | undefined> {
    if (lent) return job.end || signal.aborted ? notDone("ended", answers.ended) : undefined
    const held = () => theirs(job) || job.lent === true
    if (held() && !job.end) await floor.until(job, () => !!job.end || !held(), signal)
    if (job.end || signal.aborted) return notDone("ended", answers.ended)
    if (job.taken.n !== job.seenTaken || (knew !== undefined && knew !== job.seenTaken)) {
      job.seenTaken = job.taken.n
      return job.taken.why === "paused" ? notDone("taken", refused.paused) : notDone("taken", answers.tookOver, await look(job, signal))
    }
    if (job.said.length) return notDone("said", answers.steered(job.said.splice(0).join("\n")))
  }

  function closed(where: Where, address?: string): string | undefined {
    if (where.app === OWN_APP || address !== undefined && floor.own(address)) return answers.ownPages
    const off = placeOff(where, floor.limits())
    return off && refused[off]
  }

  function shut(sight: Sight): Sight {
    const why = closed(whereOf(sight).where, sight.window.url)
    if (!why) return sight
    const { picture: _, ...rest } = sight
    return { ...rest, window: { ...sight.window, title: "" }, controls: [], words: [why], more: { up: false, down: false } }
  }

  /** The windows on the screen, front to back. The one in front becomes the job's, unless they keep it from Pact or it is Pact's own. */
  async function inFront(job: Going, signal: AbortSignal): Promise<Window | undefined> {
    const { windows } = await floor.hands.ask("windows", {}, { signal })
    onScreen.set(job, windows)
    const front = windows.find(one => one.front)
    if (front && front.id !== floor.at(job) && !keeps(front) && !job.end) floor.moveTo(job, front, "front")
    return front
  }

  /** The whole main display. Nothing is given unless every window they keep from Pact was painted over in that very picture. */
  async function wholePicture(job: Going, tags: number, signal: AbortSignal): Promise<{ picture: string; scale: number } | undefined> {
    let black = blacked(onScreen.get(job) ?? [], floor.limits(), floor.own)
    for (let tries = 0; tries < 3; tries++) {
      const seen = await floor.hands.ask("screenLook", { longest: PICTURE, black, blank: privateNames, tags }, { signal })
      onScreen.set(job, seen.windows)
      const needed = blacked(seen.windows, floor.limits(), floor.own)
      if (needed.every(id => black.includes(id))) return { picture: seen.picture, scale: seen.scale }
      black = needed
    }
  }

  /** window: that one and no other, as for a point into a window behind. Otherwise the front window for their own job, and the job's one window for the rest. */
  async function look(job: Going, signal: AbortSignal, o: { all?: boolean; picture?: boolean; window?: number } = {}): Promise<Sight | undefined> {
    for (let failed = 0; ;) {
      if (!await floor.until(job, () => !!job.end || (able(job) && !theirs(job)), signal) || job.end) return
      if (floor.at(job) === undefined) return
      const taken = job.taken.n
      const desktop = o.window === undefined && wide(job)
      try {
        const front = desktop ? await inFront(job, signal) : undefined
        const window = o.window ?? front?.id ?? floor.at(job)
        if (window === undefined) return
        let sight: Sight = front?.bundle === OWN_APP ? { window: front, scale: 1, controls: [], words: [], more: { up: false, down: false } }
          : await floor.hands.ask("see", { window, settle: SETTLE, blank: privateNames,
            ...(o.all && { all: true }), ...(o.picture && !desktop && { picture: { longest: PICTURE, tags: true } }) }, { signal })
        if (o.picture && desktop) {
          const whole = await wholePicture(job, window, signal)
          if (whole) sight = { ...sight, ...whole }
        }
        if (job.taken.n === taken && !theirs(job)) {
          floor.covered(job)
          return shut(clean(sight))
        }
      } catch (error) {
        if (signal.aborted) return
        if (!floor.hands.here || (error as Error).name === "Away") continue
        if (!(error instanceof Sorry) || error.name !== "Sorry") throw error
        if (++failed > 2) return
      }
    }
  }

  async function glimpse(job: Going): Promise<Sight | undefined> {
    if (floor.at(job) === undefined || job.end || !able(job)) return
    const taken = job.taken.n
    try {
      const front = wide(job) ? await inFront(job, job.cut.signal) : undefined
      const window = front?.id ?? floor.at(job)
      if (window === undefined || front?.bundle === OWN_APP) return
      const sight = await floor.hands.ask("see", { window, settle: SETTLE, blank: privateNames }, { signal: job.cut.signal })
      if (job.taken.n === taken && !theirs(job)) return shut(clean(sight))
    } catch { /* the receipt is written without it */ }
  }

  function notice(job: Going, { reading }: Deed, sight: Sight) {
    const { act, meaning, control, receipted, place, where } = reading
    if (receipted || meaning === "pay" || meaning === "book" || control?.role === "link" || !["press", "choose", "point", "keys"].includes(act)) return
    if (aboutPast(control?.name ?? "") || boughtAt(job, where)) return
    const inPage = receiptsOn(sight.words)
    const lines = inPage.length ? inPage : receiptsOn([sight.window.title])
    if (!lines.length || new Set(lines.map(line => line.trim().toLowerCase())).size < lines.length) return
    const what = hideText(control?.name ?? "").replace(/\s+/g, " ").slice(0, 60)
    floor.tell(job, `${what ? `“${what}”` : "What Pact pressed"} led to a page that says “${hideText(lines[0]!.trim()).slice(0, 60)}”. You weren't asked to pay, so check ${place}.`)
  }

  const boughtAt = (job: Going, at: Where) => Object.values(floor.record.state(job.id).deeds).some(({ action, result }) =>
    (action.meaning === "pay" || action.meaning === "book") && (result === "done" || result === "unknown") && (action.where.site ?? action.where.app) === (at.site ?? at.app))

  function stay(job: Going, mark: string | undefined, sight: Sight) {
    if (!job.spot || job.you) return
    const there = mark !== undefined && sight.controls.find(one => one.mark === mark)
    if (there) job.spot = box(sight, there.at, wide(job))
    else Object.assign(job, follow(job, sight, {}, wide(job)))
    floor.save(job)
  }

  function goes(job: Going, sight: Sight, what: Roams) {
    if (job.end || job.you) return
    Object.assign(job, roam(job, sight, what, wide(job)))
    floor.save(job)
  }

  async function after(job: Going, deed: Deed, result: Result, signal: AbortSignal, see: boolean): Promise<Sight | undefined> {
    const first = see ? await glimpse(job) : undefined
    receipt(job, deed, result, first ? shown(first) : "")
    if (result === "done" && first) notice(job, deed, first)
    if (first) stay(job, deed.reading.control?.mark, first)
    const sight = job.end || !see ? undefined
      : first && job.taken.n === job.seenTaken ? first : await look(job, signal).catch(() => undefined)
    still(job) // after the look, so that the look doesn't wait behind it
    return sight
  }

  function give(job: Going, sight: Sight, how: { all?: boolean; changes?: boolean; whole?: string } = {}): string {
    changedAt.set(job, job.changed)
    job.sight = sight
    job.seenTaken = job.taken.n
    if (sight.picture) job.pictured = { window: wide(job) ? SCREEN : sight.window.id, scale: sight.scale }
    job.text = shown(sight)
    const { all = false, changes, whole } = how
    const others = wide(job) ? (onScreen.get(job) ?? []).filter(one => one.id !== sight.window.id) : []
    const also = alsoOn(others.map(one => ({ app: one.app, title: one.title, kept: keeps(one) })))
    const before = job.knows
    const now = job.knows = { window: sight.window.id, page: sight.window.url, text: shown(sight, all, whole), all }
    const same = !changes || !before || before.all || before.window !== now.window || before.page !== now.page ? undefined : difference(before.text, now.text)
    // what else is on the screen is told again only where it changed, and never by itself
    if (same === "" || (same !== undefined && alsoTold.get(job) === also.join("\n"))) return same
    alsoTold.set(job, also.join("\n"))
    return [same ?? now.text, ...also].join("\n")
  }

  async function handOver(job: Going, what: Theirs | "other", said: string, signal: AbortSignal, there?: { sight: Sight; control: Control }): Promise<Acted> {
    const words = what === "other" ? said : handWords[what]
    const known = new Set(words.toLowerCase().match(/[\p{L}\p{N}]+/gu))
    const more = said.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.some(word => !known.has(word))
    const taken = job.taken.n
    const step = newId()
    const record = (state: "doing" | "done") => floor.store.put("step", step, { id: step, words, who: "you", at: floor.now(), state }, job.id)
    const forget = () => floor.store.remove("step", step)
    record("doing")
    const sight = there?.sight ?? job.sight
    const spot = job.spot = there && box(there.sight, there.control.at, wide(job))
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
    const at = job.kept.plan.findIndex(one => one.state === "doing")
    if (what !== "other" && job.taken.n !== taken) (job.kept.privates ??= []).push({ at, what })
    floor.save(job)
    if (job.taken.n === taken) return interrupted(job, taken, signal)
    const after = await look(job, signal)
    return { how: "done", words: answers.handedBack, ...(after && { sight: after }) }
  }

  /** No await: it is asked right before the hands. */
  const blocked = (job: Going, taken: number) => !!job.end || job.taken.n !== taken || job.said.length > 0 || theirs(job) || lentAway(job)
  const members = new WeakSet<Going>()
  const lentAway = (job: Going) => job.lent === true && !members.has(job)
  /** A point or a drag of their own job may reach into a window behind, which the hands bring forward. */
  const moved = (job: Going, reading: Reading) => reading.window !== undefined && floor.at(job) !== reading.window && !(reading.spot && wide(job)) && reading.prompt === undefined

  async function interrupted(job: Going, taken: number, signal: AbortSignal): Promise<Acted> {
    if (members.has(job) && job.said.length && !job.end && !theirs(job)) return notDone("said", "")
    await floor.until(job, () => !!job.end || !(theirs(job) || lentAway(job)), signal)
    if (job.end || signal.aborted) return notDone("ended", answers.ended)
    job.seenTaken = job.taken.n
    if (job.taken.n !== taken && job.taken.why === "paused") return notDone("taken", refused.paused)
    if (job.taken.n !== taken || !job.said.length) return notDone("taken", answers.tookOver, await look(job, signal))
    return notDone("said", answers.steered(job.said.splice(0).join("\n")))
  }

  /** Scrolling a marked thing by nothing brings it into view. */
  async function inView(job: Going, window: number, mark: string, signal: AbortSignal): Promise<Frame | undefined> {
    const taken = job.taken.n
    for (let tries = 0; ; tries++) {
      const now = await look(job, signal, { window })
      if (!now || now.window.id !== window) return
      const found = now.controls.find(one => one.mark === mark)
      const [, , width, height] = now.window.frame
      const [x, y, w, h] = found?.at ?? [0, 0, 0, 0]
      if (found && x >= -1 && y >= -1 && x + w <= width + 1 && y + h <= height + 1) return found.at
      if (tries === 2 || blocked(job, taken) || signal.aborted || job.taken.n !== taken) return
      const by: [number, number] = !found ? [0, 0] : [x < 0 || x + w > width ? (x + w / 2 - width / 2) / height : 0, y < 0 || y + h > height ? (y + h / 2 - height / 2) / height : 0]
      await floor.hands.ask("scroll", { window, mark, by })
    }
  }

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

  async function judge(job: Going, wanted: Wanted, sight: Sight, control: Control | undefined, signal: AbortSignal): Promise<Reading> {
    if (sight.prompt && control) return answering(sight, control)
    const { where, place } = whereOf(sight)
    const key = wanted.act === "keys" || wanted.act === "hold" ? wanted.keys : undefined
    const act = oneAct(wanted, control)
    // Return on a button presses it, so it is looked at as a press is
    const onButton = /^\s*(return|enter)\s*$/i.test(key ?? "") && !!control && PRESSED.has(control.role)
    const enters = wanted.act === "keys" && !onButton && /^\s*(return|enter)\s*$/i.test(key ?? "")
    const escapes = wanted.act === "keys" && /^\s*(esc|escape)\s*$/i.test(key ?? "")
    const presses = act === "press" || wanted.act === "choose" || wanted.act === "point" || /^\s*space\s*$|^ $/i.test(key ?? "") || onButton
    let frame = control?.at
    const spot = wanted.act === "point" ? spotIn(job, wanted.at, sight) : undefined
    if (spot) frame ??= [spot[0] - 60, spot[1] - 20, 120, 40]
    let drawn = "", read = false, unseen = false
    let hidden = presses && !!frame && control?.role !== "field" && sight.controls.some(one => privateField(one) && overlaps(one.at, frame!))
    // only what is on a button and the like: what is typed in a field is not to be read, least of all a private one
    if (presses && frame && control?.role !== "field" && !hidden) {
      const seen = await drawnOn(job, sight, control, frame, signal)
      if (seen) {
        drawn = seen.words
        read = true
        if (seen.at !== frame) job.spot = box(sight, frame = seen.at, wide(job))
      } else hidden = unseen = true
    }
    const words = sight.words
    const same = (a: string, b: string) => a.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase() === b.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase()
    const named: Thing["control"] = control && {
      role: control.role, name: control.name, shows: same(drawn, control.name) ? "" : drawn, search: control.search, many: control.many, opens: control.opens, secret: control.secret || !!privateField(control),
    }
    const thing: Thing = {
      act: act === "press" ? "press" : wanted.act === "hold" ? "keys" : wanted.act as Exclude<Wanted["act"], "drag" | "hold">, app: where.app, page: pageOf(sight), ...(where.site && { site: where.site }), ...(key !== undefined && { keys: key }),
      ...(named && { control: wanted.act === "choose" ? { role: "item", name: wanted.option } : named }),
    }
    let meaning = meaningOf(thing).meaning
    if (wanted.act === "point" && !control && drawn) {
      const seen = meaningOf({ ...thing, control: { role: "other", name: "", shows: drawn } }).meaning
      if (weighty.has(seen)) meaning = seen
    }

    // What only opens the place to do it is an ordinary press: a room, a promise or someone let in is still asked.
    const taken = state(sight).length > 0 || !!sight.over?.length || sight.controls.some(one => !!privateField(one)) || !!message(messageFields(sight))
    const learns = keepsNotes(job.kept) && floor.friend(job.id) === undefined && learning(floor.store).on
    const opener = learns && control && !taken && opening.has(meaning) && (wanted.act === "press" || wanted.act === "point") ? openerOf(floor.store, sight, control, meaning) : undefined
    if (!hidden && wanted.ordinary === true && opener?.before !== "acts" && onlyOpens(thing, meaning, taken, opener?.before === "opens")) meaning = "unsure"

    // what can't be looked at is never taken for harmless on its name alone, which a page chooses
    if (hidden && (meaning === "harmless" || meaning === "look")) meaning = "unsure"
    // a key held down does more than the same key struck once, so it is never harmless by itself
    const calm = wanted.act === "hold" && (meaning === "harmless" || meaning === "look")
    if (calm) meaning = "unsure"

    let money: Money | undefined, least: Money | undefined, to: string | undefined, text: string | undefined, field: string | undefined
    let chat: Reading["chat"], recipients: string[] | undefined, whole: string | undefined, rest: Control[] = [], asks: Money | undefined, priced = false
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
    const sum = money ?? (meaning === "unsure" ? toPay(button, words, currency) : undefined)
    const prices = sum && frame ? standsAt(sight, sum, frame, control?.mark, currency, wide(job)) : undefined
    if (meaning === "send" || meaning === "share") recipients = everybody(sight)
    if (meaning === "send") {
      to = recipient(sight)
      rest = messageFields(sight)
      whole = message(rest)
      text = whole && [...whole].slice(0, MOST_MESSAGE).join("")
      if (!to) {
        field = typedIn(rest)
        chat = chatOf(sight)
      }
    }
    const sure = weighty.has(meaning) || meaning === "unsure"
    const plain = meaning === "unsure" && !asks && !(presses && wanted.ordinary === false) && (wanted.act === "hold" ? wide(job) && (calm ? noMoney(thing.page) : ordinary(thing))
      : (presses && control ? read : wanted.act === "keys") && ordinary(thing))
    const easy = meaning === "unsure" && (presses || escapes || enters && !named?.secret && !mayCommit(sight, thing)) && !plain && !asks && (!hidden || unseen) && noMoney(thing.page) && !confirms({ name: control?.name ?? "", shows: drawn })
    const more = whole ? [...whole].length - [...text!].length : 0
    const filled = sure ? filledIn(sight, setHere.get(job), rest) : undefined
    const alike = control ? matching(sight.controls, { role: control.role, name: control.name, ...(control.near !== undefined && { near: control.near }), nth: 0 }) : []
    const what: What = {
      act: wanted.act, app: where.app, site: where.site, role: control?.role, name: control?.name, near: control?.near, drawn,
      option: "option" in wanted ? wanted.option : undefined, words: "words" in wanted ? wanted.words : undefined, key,
      cents: money?.cents, currency: money?.currency, to, message: text, ...(sure && { page: print(JSON.stringify([everybody(sight), whole ?? "", state(sight), ...(chat ? [chat.id] : [])]), "page") }), nth: alike.length > 1 ? alike.findIndex(one => one.mark === control!.mark) : undefined,
    }
    const shutAs = closed(where, sight.window.url)
    const identity = identify(what), asSame = sameThing(what, wanted, sight.controls, control)
    const returns = meaning === "pay" && /(^|\+)\s*(return|enter)\s*$/i.test(key ?? "")
    return { ...(opener && { opener }), ...(shutAs && { closed: shutAs }), ...(recipients?.length && { recipients }), ...(chat && { chat }), ...(more && { more }), ...(filled && { filled }), ...(asks && { asks }), ...(priced && { priced }), ...(plain && { plain }), ...(meaning === "unsure" && (presses || wanted.act === "keys") && { pressing: true }), ...(easy && { easy }), ...(easy && !unseen && wanted.ordinary && { vouched: true }), ...(returns && { returns }), meaning, where, place, identity, same: asSame, window: sight.window.id, ...(spot && { spot }), ...(hidden && { hidden }), ...(money && { money }), ...(prices?.length && { keep: prices }), ...(least && { least }), ...(to && { to }), ...(text && { message: text }), ...(field && { field }), act: wanted.act, ...(receiptsOn([sight.window.title, ...words]).length && { receipted: true }), ...(control && { control }), ...(frame && { at: frame }) }
  }

  /** window: the one a point reached into, or a member's finger is in. Otherwise the job's own. */
  async function closer(job: Going, wanted: Wanted, mark: string | undefined, signal: AbortSignal, window?: number): Promise<Reading | undefined> {
    if (wanted.act === "drag") return dragRead(job, wanted, signal)
    const whole = await look(job, signal, { all: true, ...(window !== undefined && { window }) })
    if (!whole) return
    let control = mark === undefined ? undefined : whole.controls.find(one => one.mark === mark)
    if (mark !== undefined && !control) return
    if (wanted.act === "point" && mark === undefined) control = pointed(whole, spotIn(job, wanted.at, whole))
    return judge(job, wanted, whole, control, signal)
  }

  type End = { sight: Sight; control: Control | undefined; spot: [number, number] }

  /** What lies under a place in the picture of the whole screen. far: where a drag ends, which may be outside every window. */
  async function under(job: Going, at: [number, number], signal: AbortSignal, o: { far?: boolean; all?: boolean } = {}): Promise<End | "outside" | { stop: Acted } | { hand: End & { what: Theirs } }> {
    const point = screenPoint(at, job.pictured!.scale)
    const found = await floor.hands.ask("under", { at: point }, { signal })
    if (found.own) return { stop: notDone("refused", answers.ownPages) }
    if (found.window === null) return o.far ? "outside" : { stop: notDone("refused", found.system ? answers.macOwn : answers.nothingThere) }
    const known = !o.all && job.sight?.window.id === found.window ? job.sight : undefined
    const sight = known ?? await look(job, signal, { window: found.window, ...(o.all && { all: true }) })
    if (!sight) return { stop: notDone("gone", answers.gone) }
    if (sight.prompt === "shut") return { stop: notDone("refused", answers.private) }
    const why = closed(whereOf(sight).where, sight.window.url)
    if (why) return { stop: notDone("refused", why) }
    const spot = windowPoint(point, sight.window.frame)
    // a prompt for a passkey or a password is never answered by an AI
    if (sight.over?.some(one => contains(one.at, spot) && onlyTheirs(one))) return { stop: notDone("refused", answers.private, sight) }
    const control = pointed(sight, spot)
    const secret = control && privateField(control)
    return secret === "check" ? { hand: { sight, control, spot, what: secret } } : { sight, control, spot }
  }

  async function dragEnds(job: Going, wanted: Extract<Wanted, { act: "drag" }>, signal: AbortSignal, all = false): Promise<{ from: End; to: End | "outside" } | { stop: Acted } | { hand: End & { what: Theirs } }> {
    const from = await under(job, wanted.from, signal, { all })
    if (from === "outside") return { stop: notDone("refused", answers.nothingThere) }
    if ("stop" in from || "hand" in from) return from
    const to = await under(job, wanted.to, signal, { far: true, all })
    if (to !== "outside" && ("stop" in to || "hand" in to)) return to
    if (from.sight.prompt || to !== "outside" && to.sight.prompt) return { stop: notDone("refused", answers.promptPress) }
    return { from, to }
  }

  /** Both ends of a drag, each read as a press there would be. */
  async function dragRead(job: Going, wanted: Extract<Wanted, { act: "drag" }>, signal: AbortSignal): Promise<Reading | undefined> {
    const ends = await dragEnds(job, wanted, signal, true)
    if (!("from" in ends)) return
    const { from, to } = ends
    const press = (at: [number, number]): Wanted => ({ act: "point", at })
    const near = await judge(job, press(wanted.from), from.sight, from.control, signal)
    const far = to === "outside" ? undefined : await judge(job, press(wanted.to), to.sight, to.control, signal)
    const heavy = far && WEIGHT.indexOf(far.meaning) > WEIGHT.indexOf(near.meaning) ? far : near
    const money = !!(near.asks || far?.asks) || [from.sight, ...(to === "outside" ? [] : [to.sight])].some(sight => !noMoney(pageOf(sight)))
    const { meaning, plain } = dragged([{ meaning: near.meaning, window: near.window! }, { meaning: far?.meaning ?? "unsure", window: far?.window ?? null }], floor.at(job), money)
    const shutAs = near.closed ?? far?.closed
    const { plain: _, easy: ____, vouched: _____, closed: __, hidden: ___, keep, ...rest } = heavy
    const hidden = near.hidden || far?.hidden
    // where it starts, in the parts every action is kept by, and where it ends as a print beside them
    const identity = identify({ ...readWhat(near.identity), act: "drag", page: print(JSON.stringify([near.identity, far?.identity ?? ""]), "page") })
    const same = JSON.stringify(["drag", near.same, far?.same ?? ""])
    const reading: Reading = {
      ...rest, act: "drag", meaning, identity, same, window: near.window!, spot: near.spot!, ...(near.at && { at: near.at }), ...(keep && heavy === near && { keep }), drop: windowPoint(screenPoint(wanted.to, job.pictured!.scale), from.sight.window.frame),
      ...(plain && !hidden && { plain }), ...(shutAs && { closed: shutAs }), ...(hidden && { hidden }),
    }
    return reading
  }

  async function readAgain<T>(job: Going, taken: number, signal: AbortSignal, read: () => Promise<T>): Promise<T> {
    for (let lost = false; ;) {
      try {
        return await read()
      } catch (error) {
        if (lost || !(error instanceof Sorry) || error.name !== "Away") throw error
        lost = true
        await floor.until(job, () => blocked(job, taken) || able(job), signal)
        if (blocked(job, taken) || signal.aborted) throw error
      }
    }
  }

  const sentId = (where: Where, to: string) => print(`${where.site ?? where.app}\n${to.normalize("NFKC").trim().toLowerCase()}`, "sent to")

  type Deed = { id: string; reading: Reading; outcome: Outcome; reason: Reason; may?: true | undefined; sent?: true; unpaid?: true }

  function ask(job: Going, wanted: Wanted, reading: Reading): Deed {
    const id = newId(), chat = !reading.to && inPromise(job, reading)?.allowed ? reading.chat!.name : undefined
    const action: Action = {
      id, grant: wanted.touch?.grant ?? job.grant, act: wanted.act as Act, meaning: reading.meaning, where: reading.where, ...(reading.money && { money: reading.money }),
      ...(wanted.touch && { touch: wanted.touch.id }),
      ...((reading.to ?? chat) && { to: reading.to ?? chat }), what: floor.store.keep(reading.identity, job.id),
      ...(waitsForRoom(job.kept, reading.meaning) && { step: newId() }),
    }
    floor.record.write(job.id, wanted.touch ? "gate" : "pact", { kind: "action.asked", action })
    return { id, reading, ...settle(job, id, reading) }
  }

  function settle(job: Going, id: string, reading: Reading): { outcome: Outcome; reason: Reason; may?: true | undefined } {
    if (reading.meaning !== "look" && reading.meaning !== "harmless") floor.record.seal(job.id)
    const said = floor.limits(), known = said.people.filter(person => floor.store.get("known", sentId(reading.where, person)))
    const to = inPromise(job, reading)
    const sends = to?.allowed && said.messages !== "never" && said.messages !== "draft" && floor.now() >= (to.until ?? 0)
    const limits = sends ? { ...said, messages: "people" as const } : said, people = sends ? [...known, to.name] : known
    const told = (plain: boolean | undefined) => decide(floor.record.state(job.id), id, { limits: { ...limits, people }, spentCents: floor.spent(), plain, always: reading.prompt !== undefined }, floor.now())
    const eased = reading.easy && (reading.vouched || job.eased?.has(siteOf(reading)) || (floor.store.get("known", yesId(reading))?.times ?? 0) >= ENOUGH)
    let { outcome, reason, also } = told(reading.plain || eased)
    // asked of the gate itself, so that it is never offered where the gate would ask all the same
    const may = reading.pressing && !job.eased?.has(siteOf(reading)) && outcome === "ask" && !floor.firstRun(job) && told(true).outcome === "allow" ? true as const : undefined
    if (outcome === "allow" && reason === "allowed_ahead" && (reading.priced || reading.meaning !== "unsure" && job.did.get(print(reading.same, ""))?.result === "unknown" || paidBefore(job, reading) !== undefined || floor.firstRun(job))) {
      outcome = "ask"
      reason = reading.meaning === "unsure" ? "unsure" : "needs_yes"
    }
    floor.record.write(job.id, "gate", { kind: "action.decided", action: id, outcome, reason, ...(also && { also }) })
    if (sends && outcome === "allow") sentTo(job, to)
    return { outcome, reason, may }
  }

  /** One message to them without a yes for each time that is set. Kept before it goes, so that a restart, a look taken up again
   *  or an extra one at the date never sends a second. */
  function sentTo(job: Going, { id, name }: { id: Print; name: string }) {
    const every = floor.store.get("promise", job.id)?.every, now = floor.now()
    job.kept.sends = [...(job.kept.sends ?? []).filter(one => one.id !== id), { id, name, until: every ? slot(every, now) : now + 24 * 3600_000 }]
    floor.save(job)
  }

  /** Whom a message of a promise goes to, if Pact can tell, and whether they allowed that for this promise. */
  function inPromise(job: Going, { meaning, to, chat, where, hidden, money, priced }: Reading): { id: Print; name: string; allowed: boolean; until?: number | undefined; chat?: true } | undefined {
    if (!job.kept.promise || job.kept.circle !== undefined || job.kept.room !== undefined || meaning !== "send" || hidden || money || priced) return
    const name = to ?? chat?.name
    if (name === undefined) return
    const id = to !== undefined ? sentId(where, to) : print(`${where.site ?? where.app}\n${chat!.id}`, "sent in chat")
    const allowed = job.kept.sends?.find(one => one.id === id)
    return { id, name, allowed: !!allowed, until: allowed?.until, ...(to === undefined && { chat: true as const }) }
  }
  const yesId = ({ same }: Reading) => print(same, "said yes to")
  const siteOf = ({ where }: Reading) => (where.site ?? where.app).toLowerCase()

  function paidBefore(job: Going, { money, where }: Reading): number | undefined {
    if (!money) return
    const paid = Object.values(floor.record.state(job.id).deeds).findLast(({ action, result }) => (result === "done" || result === "unknown") &&
      action.money?.cents === money.cents && action.money.currency === money.currency && (action.where.site ?? action.where.app) === (where.site ?? where.app))
    return paid && floor.store.get("step", paid.action.id)?.at
  }

  function drop(job: Going, deed: Pick<Deed, "id">, reason: Reason) {
    if (job.end) return
    try {
      const now = floor.record.state(job.id).deeds[deed.id]
      if (now?.outcome !== "allow" && now?.outcome !== "refuse") floor.record.write(job.id, "gate", { kind: "action.decided", action: deed.id, outcome: "refuse", reason })
      step(job, deed.id, { state: "refused", reason: plainly[reason] })
    } catch (error) {
      console.error(`Pact couldn't write down a refusal: ${error instanceof Error ? error.name : "unknown"}`)
    }
  }

  function step(job: Going, id: string, change: Partial<import("./private.ts").StepKept>) {
    const old = floor.store.get("step", id)
    if (old) floor.store.put("step", id, { ...old, ...change }, job.id)
  }

  function question(job: Going, wanted: Wanted, deed: Deed): Asking {
    const { reading } = deed
    const { meaning, control, money, least, place } = reading
    const limits = floor.limits()
    const name = hideText(("option" in wanted ? wanted.option : control?.name || control?.near) ?? "").replace(/\s+/g, " ").slice(0, 60)
    if (reading.prompt !== undefined) return {
      kind: "yes", title: `Should I press “${name}”?`, yes: `Press “${name}”`, no: "Not now",
      ...laidOut([[itsOwn(wanted.say, wanted.why), "own"], [macSays(reading.prompt)], [reading.place, "place"]]), ...(job.spot && !job.used && wide(job) && { spot: job.spot }),
    }
    const titles: Partial<Record<Meaning, [title: string, yes: string]>> = {
      pay: [money ? `Pay ${written(money, limits.currency)}?` : least ? `Pay ${written(least, limits.currency)} or more?` : "Pay?", "Pay"],
      book: [money ? `Book for ${written(money, limits.currency)}?` : "Book this?", "Book"],
      send: ["Send this?", "Send"], delete: ["Delete this?", "Delete"], share: ["Share this?", "Share"], sign_in: ["Sign in?", "Sign in"],
    }
    const does = wanted.act === "keys" ? `Press ${wanted.keys}?` : wanted.act === "hold" ? `Hold ${wanted.keys} down?` : wanted.act === "open" ? `Open ${wanted.address ?? wanted.app}?`
      : wanted.act === "drag" ? (name ? `Drag “${name}”?` : "Drag this?") : name ? `${wanted.act === "choose" ? "Choose" : "Press"} “${name}”?` : "Press this?"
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
    const whom = inPromise(job, reading)
    const ahead = whom ? `Always allow messages ${whom.chat ? "in this chat" : `to ${whom.name}`} for this promise`
      : meaning === "unsure" && deed.may ? `Allow ordinary presses ${reading.where.site ? "on this site" : "in this app"} for this job. Pact still asks before anything sensitive, like paying, sending, deleting or signing in.` : undefined
    return { kind: "yes", title, lines, parts, yes, no: "Not now", ...(ahead && { ahead }), ...(job.spot && !job.used && { spot: job.spot, ...(reading.keep && { keep: reading.keep }) }) }
  }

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
        if (aloud && decide(floor.record.state(job.id), deed.id, { limits: floor.limits(), spentCents: floor.spent() }, floor.now()).reason === "needs_press") {
          floor.record.write(job.id, "gate", { kind: "action.decided", action: deed.id, outcome: "ask", reason: "needs_press" })
          throw new Sorry("Please press it instead.")
        }
        if (deed.may && deed.reading.easy) floor.store.put("known", yesId(deed.reading), { name: "", times: yes ? (floor.store.get("known", yesId(deed.reading))?.times ?? 0) + 1 : 0 })
        const whom = inPromise(job, deed.reading)
        if (yes && ahead && deed.may) (job.eased ??= new Set()).add(siteOf(deed.reading))
        if (yes && whom && (ahead || whom.allowed)) sentTo(job, whom)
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

  function theirOwn(log: string, from: Device, signed: Event | undefined, body: Body) {
    if (!signed || canon(signed.body) !== canon(body) || signed.by.as !== "person" || signed.by.device !== from.id) throw new Sorry("That answer wasn't signed by this browser.")
    if (!floor.record.state(log).devices.some(device => device.id === from.id)) floor.record.write(log, "person", { kind: "device.added", device: from })
    floor.record.add(log, signed)
  }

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
    if (job.say === waiting) job.say = said
    floor.save(job)
    if ("gone" in reply) {
      if (signal.aborted) drop(job, deed, "needs_yes")
      return (!signal.aborted && other) || "gone"
    }
    if (reply.guest === undefined) return "back"
    return reply.yes ? "yes" : "no"
  }

  function wouldAllow(job: Going, id: string) {
    floor.record.seal(job.id)
    return decide(floor.record.state(job.id), id, { limits: floor.limits(), spentCents: floor.spent() }, floor.now()).outcome === "allow"
  }

  function secondPending(job: Going, id: string) {
    floor.record.seal(job.id)
    const said = decide(floor.record.state(job.id), id, { limits: floor.limits(), spentCents: floor.spent() }, floor.now())
    return said.outcome === "ask" && said.reason === "needs_second"
  }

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
        title: card.title, yes: `Ask the group, then ${verbs[reading.meaning] ?? "go ahead"}`, place: reading.prompt !== undefined ? reading.place : reading.where.site ?? reading.where.app,
        lines: [...(reading.prompt !== undefined ? [macSays(reading.prompt)] : button ? [button] : []), itsOwn(wanted.say, wanted.why) ?? "Nothing more was said."],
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

  /** The request is sent before this function first waits, so nothing can come between the last check and the hands. */
  async function perform(job: Going, wanted: Wanted, deed: Deed): Promise<Performed> {
    const window = deed.reading.window!
    const mark = wanted.act === "drag" ? undefined : deed.reading.control?.mark
    const hands = floor.hands
    const press = wanted.act === "press" || (wanted.act === "point" && mark !== undefined && wanted.times !== 2 && !wanted.right)
    const sent: Promise<Did> =
      press ? hands.ask("press", { window, mark: mark! })
        : wanted.act === "choose" ? hands.ask("choose", { window, mark: mark!, option: wanted.option })
          : wanted.act === "point" ? hands.ask("point", {
            window, ...(mark !== undefined && { mark }), at: place(job, deed.reading),
            ...(wanted.times && { times: wanted.times }), ...(wanted.right && { right: true }),
          })
            : wanted.act === "type" ? hands.ask("type", { window, ...(mark !== undefined && { mark }), words: wanted.words, clear: !wanted.add })
              : wanted.act === "keys" ? hands.ask("keys", { window, keys: wanted.keys })
                : wanted.act === "hold" ? hands.ask("hold", { window, keys: wanted.keys, ms: wanted.ms }, { ms: ANSWER + wanted.ms })
                  : wanted.act === "drag" ? hands.ask("drag", { window, from: deed.reading.spot!, to: deed.reading.drop!, ...(wanted.hold && { hold: wanted.hold }) }, { ms: ANSWER + (wanted.hold ?? 0) })
                    : hands.ask("scroll", { window, ...(mark !== undefined && { mark }), by: by(wanted as Extract<Wanted, { act: "scroll" }>) })
    deed.sent = true
    if (deed.reading.prompt === undefined) floor.worked(job, window)
    if (wanted.act === "type") job.typed = mark
    const chose = wanted.act === "type" || wanted.act === "choose" || TICKED.has(deed.reading.control?.role!)
    step(job, deed.id, { state: "doing" })
    floor.save(job)
    let did: Did
    try { did = await sent } catch { did = { did: false, why: "unsure" } }
    // what a drag had already picked up is let go wherever it was
    const result: Result = did.did ? "done" : did.why === "unsure" || did.why === "theirs" && wanted.act === "drag" ? "unknown" : "failed"
    if (did.did && chose && mark !== undefined) setHere.set(job, (setHere.get(job) ?? new Set()).add(setKey(window, mark)))
    return { result, ...(!did.did && { why: did.why, ...(did.options && { options: did.options }) }) }
  }

  function place(job: Going, reading: Reading): [number, number] {
    const { control } = reading
    const [x, y] = reading.spot!
    const then = control && job.sight && job.sight.window.id === reading.window ? job.sight.controls.find(one => one.mark === control.mark)?.at : undefined
    if (!control || !then) return [x, y]
    const [left, top, width, height] = reading.at ?? control.at
    const within = (from: number, size: number, value: number) => Math.min(Math.max(value, from), from + size - 1)
    return [within(left, width, left + x - then[0]), within(top, height, top + y - then[1])]
  }

  const by = ({ to, much = 0.8 }: Extract<Wanted, { act: "scroll" }>): [number, number] =>
    to === "down" ? [0, much] : to === "up" ? [0, -much] : to === "left" ? [-much, 0] : [much, 0]

  function receipt(job: Going, deed: Deed, result: Result, evidence: string) {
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

  async function picture(job: Going) {
    const window = floor.at(job)
    if (window === undefined || !able(job) || job.end || floor.closing()) return
    const taken = job.taken.n
    try {
      const { picture } = await floor.hands.ask("still", { window, longest: 1280, blank: privateNames })
      if (!job.you && (job.endedAt ?? job.taken.n) === taken && !floor.closing()) floor.picture(job, picture)
    } catch { /* a list does without it */ }
  }

  function newStep(job: Going, wanted: Wanted, deed: Deed, words: string) {
    const frame = deed.reading.at
    const spot = frame && job.sight?.window.id === deed.reading.window ? box(job.sight!, frame, wide(job)) : undefined
    floor.store.put("step", deed.id, {
      id: deed.id, words, who: "pact", at: floor.now(), state: deed.outcome === "ask" ? "asked" : "doing", app: deed.reading.where.app,
      ...(wanted.why && { why: wanted.why }), ...(deed.reading.where.site && { site: deed.reading.where.site }),
      ...(spot && { spot }), what: print(deed.reading.same, ""),
    }, job.id)
  }

  async function go(job: Going, wanted: Wanted, first: Reading, taken: number, signal: AbortSignal,
    then: (deed: Deed) => Promise<Acted>): Promise<Acted> {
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

  async function decided(job: Going, wanted: Wanted, first: Reading, taken: number, signal: AbortSignal,
    then: (deed: Deed) => Promise<Acted>): Promise<Acted> {
    let reading = first
    const anew = async (): Promise<Reading | "unread" | undefined> => {
      try {
        return await readAgain(job, taken, signal, () => closer(job, wanted, reading.control?.mark, signal, (reading.spot && wide(job)) || wanted.touch || reading.prompt !== undefined ? reading.window : undefined))
      } catch (error) {
        if (!(error instanceof Sorry) && !signal.aborted) throw error
        return "unread"
      }
    }
    const reread = async (): Promise<Reading | "unread" | undefined> => {
      for (;;) {
        await floor.until(job, () => blocked(job, taken) || able(job), signal)
        if (blocked(job, taken) || signal.aborted || reading.meaning === "harmless" || reading.meaning === "look") return reading
        const fresh = await anew()
        if (!fresh || fresh === "unread" || able(job) || blocked(job, taken)) return fresh
      }
    }
    for (let round = 0; ; round++) {
      if (roomPromisePays(job.kept, reading.meaning)) {
        try {
          if (!floor.promise?.room) throw new Sorry("This room can't be asked just now.")
          await floor.promise.room(job)
        } catch (error) {
          return notDone("refused", `${error instanceof Sorry ? error.message : "The room couldn't be asked."} Nothing was done.`, await look(job, signal))
        }
      }
      while (!able(job) && !blocked(job, taken) && !signal.aborted) {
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
      newStep(job, wanted, deed, reading.prompt === undefined ? wanted.say ?? "Working on it" : `Pressing “${hideText(reading.control!.name)}” in a prompt from your Mac`)
      if (deed.outcome === "allow") return then(deed)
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
          const fresh = await anew()
          if (!fresh || fresh === "unread") return notDone("gone", answers.changed, await look(job, signal))
          reading = fresh
          round = -1
          continue
        }
        if (stop === "interrupted") return interrupted(job, taken, signal)
        if (stop) return notDone(stop.why, stop.words, await look(job, signal))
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
      const confirm = async (): Promise<Acted | "again" | undefined> => {
        // another job may have the desktop: the window is read again once this one has it back
        if (job.kept.promise) await floor.until(job, () => !!job.end || job.you || floor.paused() || job.taken.n !== taken || job.said.length > 0 || able(job), signal)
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
        reading = fresh
        while (!able(job) && !blocked(job, taken) && !signal.aborted) {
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
          const step = deed
          begun = () => { group.done(waits, step.sent ? "unknown" : "failed", print("", newId())).catch(() => {}) }
          if (back()) return takenBack(job, deed, waits, true)
          room?.close?.()
          if (blocked(job, taken) || signal.aborted || moved(job, reading)) {
            begun()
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
            if (said === "no") settle(job, deed.id, reading)
            else drop(job, deed, "declined")
            step(job, deed.id, { state: "refused", reason: why })
            return notDone("no", refused.declined)
          }
          const after = await confirm()
          if (after === "again") continue
          if (after) return after
          Object.assign(deed, { reading, ...settle(job, deed.id, reading) })
        }
        if (deed.outcome === "allow") return await then(deed)
        begun?.()
        step(job, deed.id, { state: "refused", reason: plainly[deed.reason] })
        return notDone(whyNot(deed.reason), refused[deed.reason])
      } finally {
        begun?.()
      }
    }
  }

  function fromRoom(job: Going, wanted: Wanted, deed: Deed, reading: Reading, got: Asked): undefined | "again" | "interrupted" | { why: Why; words: string } {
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
      step(job, deed.id, { reason: "The shared job is over" })
      floor.end(job, "stopped", "gate", OVER, { again: "Start this again outside the shared job" })
      return "interrupted"
    }
    const why = got.is === "late" ? "The group didn't answer in time" : got.why!
    step(job, deed.id, { reason: why })
    return { why: "refused", words: `${why.replace(/\.$/, "")}, so nothing was done.` }
  }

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
    const on = "on" in wanted ? wanted.on : undefined
    if (floor.at(job) === undefined) return notDone("gone", answers.nothingOpen)
    if ((wanted.act === "drag" || wanted.act === "hold") && !wide(job)) return notDone("refused", answers.ownOnly)
    // a member's finger stays in the window they were given, whatever is in front
    const only = wanted.touch ? { window: floor.at(job)! } : {}
    let from: Sight | undefined = typeof on === "object" || (wanted.touch && job.sight?.window.id !== only.window) ? await look(job, signal, only) : job.sight ?? await look(job, signal, only)
    if (!from) return blocked(job, taken) ? interrupted(job, taken, signal) : notDone("gone", answers.nothingOpen)
    if (typeof on !== "object" && job.changed !== changedAt.get(job)) {
      const now = await look(job, signal, only)
      if (now && closed(whereOf(now).where, now.window.url)) from = now
    }
    const pointing = (wanted.act === "point" || wanted.act === "drag") && wide(job)
    if (pointing && job.pictured?.window !== SCREEN) return notDone("gone", answers.noPicture)
    const why = pointing ? undefined : closed(whereOf(from).where, from.window.url)
    if (why) return notDone("refused", why, from)
    const window = from.window.id

    let control: Control | undefined, place: [number, number] | undefined
    if (on !== undefined) {
      if (typeof on === "number") {
        const numbered = (sight?: Sight) => sight?.window.id === window ? sight.controls.find(one => one.mark === String(on)) : undefined
        control = numbered(from)
        if (!control && from.window.id === window) {
          const whole = await look(job, signal, { all: true, ...only })
          if ((control = numbered(whole))) from = whole!
        }
        if (!control) return notDone("gone", answers.oldNumber(on), await look(job, signal))
      } else {
        const among = (sight?: Sight) => sight ? fitting(sight.controls, on) : []
        let sight: Sight | undefined = from, found = on.nth === undefined ? among(sight) : []
        if (!found.length) found = among(sight = await look(job, signal, { all: true, ...only }))
        control = on.nth === undefined ? (found.length === 1 ? found[0] : undefined) : found[on.nth]
        if (!control) return notDone("gone", answers.gone, sight)
        from = sight!
      }
    }
    if (wanted.act === "point" || wanted.act === "drag") {
      const read = wanted.act === "drag" ? await dragEnds(job, wanted, signal) : pointing ? await under(job, wanted.at, signal) : undefined
      if (read === "outside") return notDone("refused", answers.nothingThere)
      if (read && "stop" in read) return read.stop
      if (read && "hand" in read) {
        floor.reached(job, wanted.step)
        return handOver(job, read.hand.what, handWords[read.hand.what], signal, read.hand as { sight: Sight; control: Control })
      }
      if (read && "from" in read) {
        from = read.from.sight
        control = read.from.control
        place = read.from.spot
      } else if (read) {
        from = read.sight
        control = read.control
        place = read.spot
      } else if (wanted.act === "point") {
        if (!wanted.touch && job.pictured?.window !== window) return notDone("gone", answers.noPicture)
        const spot = spotIn(job, wanted.at, from)
        // a prompt for a passkey or a password is never answered by an AI
        const over = from.over?.find(one => contains(one.at, spot))
        if (over && (onlyTheirs(over) || over.system && wanted.touch)) return notDone("refused", answers.private, from)
        if (over?.window !== undefined) {
          const prompt = await look(job, signal, { window: over.window })
          if (!prompt) return notDone("gone", answers.gone)
          if (prompt.prompt !== "open") return notDone("refused", answers.private)
          place = windowPoint([spot[0] + from.window.frame[0], spot[1] + from.window.frame[1]], prompt.window.frame)
          control = at(prompt.controls, place)
          from = prompt
        } else {
          control = pointed(from, spot)
          place = spot
        }
      }
    }
    // no sight comes with it: that would make the prompt the job's own window
    if (from.prompt && (wanted.act !== "point" || !control || control.role === "field" || wanted.times === 2 || wanted.right)) return notDone("refused", answers.promptPress)
    if (wanted.act === "keys" || wanted.act === "type" || wanted.act === "hold") control ??= from.controls.find(one => one.focused)
    const reach = pointing || wanted.touch || from.prompt ? from.window.id : undefined

    const secret = control && privateField(control)
    if (wanted.act === "type" && hide([wanted.words])[0] !== wanted.words) return notDone("refused", answers.private)
    const fills = wanted.act === "type" || wanted.act === "choose" || ((wanted.act === "keys" || wanted.act === "hold") && !/^\s*(tab|escape|esc|shift\+tab)\s*$/i.test(wanted.keys))
    if (secret && (fills || secret === "check")) {
      floor.reached(job, wanted.step)
      return handOver(job, secret, handWords[secret], signal, { sight: from, control: control! })
    }
    if (wanted.act === "choose") {
      if (control!.options && !control!.options.includes(wanted.option)) return notDone("gone", answers.noOption, await look(job, signal))
    }

    if (wanted.act === "scroll" && !control) Object.assign(job, roam(job, from, wanted.to, wide(job)))
    else if (wide(job) || !from.prompt) Object.assign(job, follow(job, from, { control: control?.at, place }, wide(job)))
    floor.moved(job, wanted)
    const scrolls = (from.more.up || from.more.down) && (wanted.act === "press" || wanted.act === "choose" || wanted.act === "type")
    const mark = control?.mark
    const reads = scrolls && mark !== undefined ? look(job, signal, { all: true, ...only }).catch(() => undefined) : undefined
    await floor.stage.go(signal)
    const whole = await reads

    if (blocked(job, taken)) return interrupted(job, taken, signal)
    if (!able(job)) await floor.until(job, () => blocked(job, taken) || able(job), signal)
    if (blocked(job, taken)) return interrupted(job, taken, signal)
    let reading: Reading | undefined
    try {
      reading = await readAgain(job, taken, signal, async () => {
        if (wanted.act === "drag") return dragRead(job, wanted, signal)
        const there = whole?.controls.find(one => one.mark === mark)
        if (there) return judge(job, wanted, whole!, there, signal)
        const near = await judge(job, wanted, from, control, signal)
        return near.meaning === "harmless" || near.meaning === "look" || blocked(job, taken) ? near : closer(job, wanted, mark, signal, reach)
      })
    } catch (error) {
      if (!(error instanceof Sorry) && !signal.aborted) throw error
      if (blocked(job, taken) || signal.aborted) return interrupted(job, taken, signal)
      return notDone("refused", answers.notAllowed, await look(job, signal))
    }
    if (blocked(job, taken)) return interrupted(job, taken, signal)
    if (!reading) return notDone("gone", answers.gone, await look(job, signal))

    const before = job.text
    return go(job, wanted, reading, taken, signal, async deed => {
      const { result, why, options } = await perform(job, wanted, deed)
      if (why === "locked") floor.locked()
      if (result !== "failed" && (wanted.act === "press" || wanted.act === "point" || wanted.act === "keys" || wanted.act === "drag" || wanted.act === "hold")) {
        job.used = true
        floor.save(job)
      }
      const sight = await after(job, deed, result, signal, true)
      const came = deed.unpaid ? "failed" : result
      const did = deed.reading.opener && result === "done" && sight && whatItDid(deed.reading.opener, from, sight)
      if (did) {
        const opener = deed.reading.opener!
        keepPress(floor.store, opener, did, floor.now())
        if (walk(job.kept, { id: opener.id, kind: "button", how: opener.before ? "given" : "new" }, floor.now())) floor.save(job)
      }
      if (job.end) return { how: came === "failed" ? "not done" : came, words: answers.ended }
      const how = came === "failed" ? "not done" : came
      const mark = deed.reading.control?.mark
      const listed = options && sight?.controls.some(one => one.mark === mark) ? mark : undefined
      const words = deed.unpaid ? answers.notPaid : listed ? answers.noOption : result === "unknown" ? answers.unknown
        : why ? { gone: answers.gone, theirs: answers.tookOver, off: answers.off, secret: answers.private, "not allowed": answers.notAllowed, locked: answers.gone, unsure: answers.unknown }[why]
          : job.taken.n !== taken ? answers.handedBack : sight && shown(sight) === before ? answers.same : undefined
      const told = listed ? clean({ ...sight!, controls: sight!.controls.map(one => one.mark === listed ? { ...one, options } : one) }) : sight
      const because: Why | undefined = how !== "not done" ? undefined : why === "theirs" ? "taken" : why === "secret" || why === "not allowed" ? "refused" : "gone"
      return { how, ...(because && { why: because }), ...(words && { words }), ...(told && { sight: told }), ...(listed && { listed }) }
    })
  }

  async function open(job: Going, wanted: Extract<Wanted, { act: "open" }>, signal: AbortSignal): Promise<Acted> {
    const address = wanted.address === undefined ? undefined : webAddress(wanted.address)
    if (wanted.address !== undefined && address === undefined) return notDone("refused", answers.webOnly)
    if (address !== undefined) wanted = { ...wanted, address }
    const taken = job.taken.n
    if (!able(job)) await floor.until(job, () => blocked(job, taken) || able(job), signal)
    if (blocked(job, taken)) return interrupted(job, taken, signal)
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
    if (address !== undefined) window = job.browser
    else {
      const { windows } = await floor.hands.ask("windows", { bundle: app.bundle }, { signal })
      window = (windows.find(one => one.id === floor.at(job)) ?? windows[0])?.id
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
        deed.sent = true
        const got = await floor.hands.ask("open", details)
        if (got.made) floor.opened(job.id, got.made)
        floor.moveTo(job, got.window)
        if (address !== undefined) job.browser = got.window.id
      } catch (error) {
        result = error instanceof Sorry && error.name === "Sorry" ? "failed" : "unknown"
      }
      const sight = await after(job, deed, result, signal, result === "done")
      if (sight) goes(job, sight, "open")
      if (job.end) return { how: "done", words: answers.ended }
      if (result === "failed") return job.taken.n !== taken ? interrupted(job, taken, signal) : notDone("refused", answers.notAllowed)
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
      return notDone("refused", error instanceof Sorry ? answers.notAllowed : refused.unproven)
    } finally {
      if (wanted.touch) members.delete(job)
    }
  }

  return { act, ready, look, reads: (job: Going, sight: Sight) => goes(job, sight, "read"), give, handOver, interrupted, blocked, secondYes }
}
export type Actor = ReturnType<typeof openAct>

const plainly: Record<Reason, string> = {
  ok: "It wasn't allowed", allowed_ahead: "It wasn't allowed", needs_yes: "It needed your yes", unsure: "It needed your yes", over_limit: "It is over your limit",
  over_month: "It would go over your limit for the month", amount_unclear: "The amount wasn't clear", declined: "You said no", drafts_only: "You send your messages yourself",
  messages_off: "You don't let Pact send messages", switched_off: "You have switched it off there", person_in_control: "You took over", paused: "You paused Pact",
  no_grant: "It had no permission for this", expired: "The job had run out of time", closed: "The job had ended", already_decided: "It was already decided",
  unproven: "Pact couldn't write it down", needs_second: "It needed a second yes", needs_group: "The group hasn't said yes", needs_press: "It needed a press",
  month_unknown: "Pact couldn't reach your main Mac", for_asker: "That stays with the person who asked", outside: "It is outside what this part may use",
}

const clock = (at: number) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(at)
