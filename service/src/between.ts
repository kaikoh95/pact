import { limits } from "../../engine/src/limits.ts"
import { bool, each, entryShape, fields, hex, id, maybe, one, people, signer, str, upTo, whole, type Check } from "../../engine/src/shapes.ts"
import type { Entry, Event, Hex, Id, Kind, Limits, Print, Result, RoomBody, Rule, Seen } from "../../engine/src/types.ts"
import type { RoomPromise } from "./contract.ts"
import { plain } from "./portal.ts"

export type Mac = { id: Id; key: Hex; line: string; meet: string }
export type Card = { circle: Id; member: Id; v: number; name: string; avatar: Kind; pact: { id: Id; key: Hex; name: string; ai: string }; macs: Mac[]; phones: { id: Id; key: Hex }[]; practice?: true }
export type List = { circle: Id; v: number; name: string; starter: Id; members: { id: Id; root: Hex }[] }
export type Signed<T> = { what: T; key: Hex; sig: Hex }
export type Left = { circle: Id; member: Id }
export type RoomRule = Exclude<Rule, { by: "own" }>
export type Ruling = { circle: Id; list: number; card: number; v: number; rule: RoomRule }
export type Wrote = { circle: Id; id: Id; member: Id; at: number; words: string; pact?: true }

export type Between =
  | { know: { list: number; cards: Record<Id, number>; rooms: Record<Id, Seen> } }
  | { want: { list?: true; cards?: Id[]; room?: [log: Id, from: number] } }
  | { lists: Signed<List>[] } | { cards: Signed<Card>[] } | { left: Signed<Left> }
  | { ruled: Signed<Ruling> }
  | { event: Event<RoomBody> } | { entry: Entry<RoomBody> } | { refused: Id; why: string }
  | { contents: { print: Print; salt: string; text: string } }
  | { now: { room: Id; line: string; mood: "working" | "waiting" | "yours" | "resting"; recording: boolean } }
  | { said: { room: Id; id: Id; words: string; at: number } }
  | { wrote: Signed<Wrote> } | { chatAt: { circle: Id; print: Hex } } | { chatHas: { circle: Id; ids: Id[]; from: number; back?: true } }
  | { call: { room: Id; on: boolean; voice: number; pact: number; recording: boolean } } | { callSaid: { room: Id; id: Id; words: string; at: number; pact?: true } }
  | { wouldBring: Id }
  | { callAsk: { room: Id } }
  | { recipe: Signed<object> } | { bring: { circle: string; code: string; until?: number } }
  | { last: { lists: Signed<List>[]; cards: Signed<Card>[]; left?: Signed<Left> } } | { has: string } | { all: true }
  | { shared: { room: Id; may: "watch" | "control" | null; until: number } } | { do: number; with: unknown } | { did: number; got: unknown }
  // only between Macs of one person
  | { hold: { id: Id; at: number; cents: number; currency: string } } | { held: Id; spentCents: number } | { spent: { id: Id; at: number; cents: number; currency: string; result: Result } } | { free: Id } | { limits: Limits; v: number }
  | { pact: { key: Hex; secret: Hex } }
  | { promises: { circle: Id; at: number; list: RoomPromise[] } }
  | { eyesHelp: { circle: Id; at: number; on: boolean } }
  | { eyesWatch: { circle: Id; at: number; list: { id: Id; words: string }[] } }
  | { eyesTip: { circle: Id; watch: Id; where: string; at: number; cents?: number; currency?: string } }
  | BetweenLists

export const PEOPLE = people
export const NAME = limits.room.nameLetters
const MACS = limits.room.macs
const WORDS = limits.chat.letters
export const CHAT = limits.chat.lines

const short: Check = v => id(v) && /^[\w-]{1,64}$/.test(v)
const named: Check = v => typeof v === "string" && v !== "" && plain(v) === v
const pactName: Check = v => typeof v === "string" && [...v].length <= 2 * NAME && v.isWellFormed()
const few = (max: number, item: Check): Check => v => each(item)(v) && v.length <= max
const b64 = (length: number): Check => v => typeof v === "string" && v.length === length && /^[\w-]+$/.test(v)
const map = (item: Check): Check => v => typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length <= 100 && Object.entries(v).every(([key, value]) => short(key) && item(value))
const object: Check = v => typeof v === "object" && v !== null && !Array.isArray(v)
const signed = (what: Check): Check => fields({ what, key: hex(64), sig: hex(128) })
const money = { id: short, at: whole, cents: whole, currency: upTo(3) }

const card = fields({
  circle: short, member: short, v: whole, name: named, avatar: one("fire", "water", "grass"),
  pact: fields({ id: short, key: hex(64), name: pactName, ai: v => v === "" || named(v) }),
  macs: few(MACS, fields({ id: short, key: hex(64), line: b64(43), meet: b64(22) })),
  phones: few(MACS, fields({ id: short, key: hex(64) })),
  practice: maybe(v => v === true),
})
const list = fields({ circle: short, v: whole, name: named, starter: short, members: few(PEOPLE, fields({ id: short, root: hex(64) })) })
const left = fields({ circle: short, member: short })
// nothing but these, so that two leaders can't be written
export const roomRule: Check = v => (v?.by === "leader" ? fields({ by: str, leader: short })(v) : fields({ by: one("all", "most") })(v))
const ruling = fields({ circle: short, list: whole, card: whole, v: whole, rule: roomRule })
const event: Check = fields({ log: short, nonce: short, by: signer(short), seen: maybe(fields({ n: whole, head: hex(64) })), body: object, sig: hex(128) })

/** Only what this version knows of each is looked at, so that a later one can say more. */
const known = (shape: Record<string, Check>): Check => v => object(v) && fields(shape)(Object.fromEntries(Object.entries(v as object).filter(([key]) => Object.hasOwn(shape, key))))
const ROOM_PROMISE = {
  id: short, what: upTo(limits.promise.whatLetters), by: maybe(whole), rhythm: maybe(upTo(60)), state: one("open", "looking", "paused", "kept", "broken", "released"),
  last: maybe(known({ at: whole, found: upTo(500) })), next: maybe(whole), ended: maybe(whole),
}
const NOW = { room: short, line: upTo(200), mood: one("working", "waiting", "yours", "resting"), recording: bool }

const said: Record<string, Record<string, Check>> = {
  know: { know: fields({ list: whole, cards: map(whole), rooms: map(fields({ n: whole, head: hex(64) })) }) },
  want: { want: v => fields({ list: maybe(x => x === true), cards: maybe(few(PEOPLE, short)), room: maybe(r => Array.isArray(r) && r.length === 2 && short(r[0]) && whole(r[1])) })(v) && Object.keys(v).length === 1 },
  lists: { lists: few(100, signed(list)) },
  cards: { cards: few(200, signed(card)) },
  left: { left: signed(left) },
  ruled: { ruled: signed(ruling) },
  last: { last: fields({ lists: few(100, signed(list)), cards: few(200, signed(card)), left: maybe(signed(left)) }) },
  has: { has: upTo(200) },
  all: { all: v => v === true },
  event: { event },
  entry: { entry: v => entryShape(v) && event(v.event) },
  refused: { refused: short, why: upTo(200) },
  contents: { contents: fields({ print: hex(64), salt: upTo(64), text: str }) },
  now: { now: v => object(v) && fields(NOW)(Object.fromEntries(Object.entries(v).filter(([key]) => Object.hasOwn(NOW, key)))) },
  said: { said: fields({ room: short, id: short, words: upTo(WORDS), at: whole }) },
  wrote: { wrote: signed(fields({ circle: short, id: short, member: short, at: whole, words: upTo(WORDS), pact: maybe(v => v === true) })) },
  chatAt: { chatAt: fields({ circle: short, print: hex(64) }) },
  chatHas: { chatHas: fields({ circle: short, ids: few(CHAT, short), from: whole, back: maybe(v => v === true) }) },
  call: { call: fields({ room: short, on: bool, voice: whole, pact: whole, recording: bool }) },
  callAsk: { callAsk: fields({ room: short }) },
  callSaid: { callSaid: fields({ room: short, id: short, words: upTo(WORDS), at: whole, pact: maybe(v => v === true) }) },
  wouldBring: { wouldBring: short },
  promises: { promises: known({ circle: short, at: whole, list: v => Array.isArray(v) && v.every(known(ROOM_PROMISE)) }) },
  eyesHelp: { eyesHelp: known({ circle: short, at: whole, on: bool }) },
  eyesWatch: { eyesWatch: known({ circle: short, at: whole, list: few(limits.watch.perPerson, known({ id: short, words: upTo(200) })) }) },
  eyesTip: { eyesTip: known({ circle: short, watch: short, where: upTo(100), at: whole, cents: maybe(whole), currency: maybe(upTo(3)) }) },
  recipe: { recipe: signed(object) },
  bring: { bring: fields({ circle: named, code: b64(86), until: maybe(whole) }) },
  shared: { shared: fields({ room: short, may: v => v === null || v === "watch" || v === "control", until: whole }) },
  do: { do: whole, with: () => true },
  did: { did: whole, got: () => true },
}
const ownOnly: Record<string, Record<string, Check>> = {
  hold: { hold: fields(money) },
  held: { held: short, spentCents: whole },
  spent: { spent: fields({ ...money, result: one("done", "failed", "unknown") }) },
  free: { free: short },
  limits: { limits: object, v: whole },
  pact: { pact: fields({ key: hex(64), secret: hex(64) }) },
}

export function readBetween(text: string, own: boolean): Between | "unknown" | null {
  let message: unknown
  try { message = JSON.parse(text) } catch { return null }
  if (!object(message)) return null
  const all = own ? { ...said, ...ownOnly } : said
  const words = Object.keys(message as object)
  if (words.length === 1 && !Object.hasOwn(said, words[0]!) && !Object.hasOwn(ownOnly, words[0]!)) return "unknown"
  const word = words.find(key => Object.hasOwn(all, key))
  return word !== undefined && fields(all[word]!)(message) ? message as Between : null
}

import type { PartAsk, PartResult } from "./parts.ts"

export type BetweenLists =
  | { titles: { list: Id; title: string; all: { part: Id; title: string; salt: string }[] } }
  | { ask: { list: Id; part: Id; ask: PartAsk; salt: string; before: { title: string; result: PartResult }[]; wrong?: string } }
  | { result: { list: Id; part: Id; done: Hex; result: PartResult; salt: string; ask?: PartAsk; askSalt?: string } }
  | { reason: { list: Id; part: Id; done: Hex; words: string; salt: string } }
  | { get: { id: number; print: Print; at: number } }
  | { piece: { id: number; at: number; b64: string } } // at most 24,000 bytes, which are 32,000 signs
  | { large: { print: Print; salt: string; bytes: number } }

const strings = (most: number, length: number): Check => few(most, upTo(length))
const fileLine: Check = fields({ name: upTo(120), type: upTo(100), bytes: whole, print: hex(64), salt: upTo(64) })
const askShape: Check = fields({ title: upTo(200), words: upTo(4 * limits.list.partLetters), columns: maybe(strings(20, 500)), rows: maybe(strings(2000, 500)), files: maybe(few(limits.list.files, fileLine)) })
const resultShape: Check = fields({
  rows: maybe(few(2000, fields({ cells: strings(20, 500), from: upTo(2000), seen: strings(40, 2000) }))), text: maybe(upTo(1_000_000)),
  pages: strings(2000, 2000), files: maybe(few(limits.list.files, fileLine)), note: maybe(upTo(4000)), whole: bool,
})
Object.assign(said, {
  titles: { titles: fields({ list: short, title: upTo(200), all: few(limits.list.parts, fields({ part: short, title: upTo(200), salt: upTo(64) })) }) },
  ask: { ask: fields({ list: short, part: short, ask: askShape, salt: upTo(64), before: few(limits.list.parts, fields({ title: upTo(200), result: resultShape })), wrong: maybe(upTo(WORDS)) }) },
  result: { result: fields({ list: short, part: short, done: hex(64), result: resultShape, salt: upTo(64), ask: maybe(askShape), askSalt: maybe(upTo(64)) }) },
  reason: { reason: fields({ list: short, part: short, done: hex(64), words: upTo(WORDS), salt: upTo(64) }) },
  get: { get: fields({ id: whole, print: hex(64), at: whole }) },
  piece: { piece: fields({ id: whole, at: whole, b64: v => typeof v === "string" && v.length <= 32_000 && /^[A-Za-z0-9+/]*={0,2}$/.test(v) }) },
  large: { large: fields({ print: hex(64), salt: upTo(64), bytes: whole }) },
})
