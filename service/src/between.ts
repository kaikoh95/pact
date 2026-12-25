// What two Macs say on a sealed line, and the check of it. A message that isn't exactly one of these ends the line.
// The signed things are checked here only for their shape. Whoever takes one in checks who signed it.
import { limits } from "../../engine/src/limits.ts"
import { bool, each, entryShape, fields, hex, id, maybe, one, people, signer, str, upTo, whole, type Check } from "../../engine/src/shapes.ts"
import type { Entry, Event, Hex, Id, Kind, Limits, Print, Result, RoomBody, Rule, Seen } from "../../engine/src/types.ts"
import type { RoomPromise } from "./contract.ts"
import { plain } from "./portal.ts"

export type Mac = { id: Id; key: Hex; line: string; meet: string } // id and key: the device's. line: the key of its sealed lines. meet: its meeting point
export type Card = { circle: Id; member: Id; v: number; name: string; avatar: Kind; pact: { id: Id; key: Hex; name: string; ai: string }; macs: Mac[]; phones: { id: Id; key: Hex }[]; practice?: true }
export type List = { circle: Id; v: number; name: string; starter: Id; members: { id: Id; root: Hex }[] } // root: the key that signed their first card
export type Signed<T> = { what: T; key: Hex; sig: Hex } // a card by a key of the card before it. A list by a Mac of the starter in the list before it
export type Left = { circle: Id; member: Id }
/** Who has to say yes in a circle before something weighty, for as long as the circle is there. */
export type RoomRule = Exclude<Rule, { by: "own" }>
/** A circle's rule, signed by a Mac of its starter. list, card: the numbers of the list and of the starter's card that
 *  it was signed under, so that one who started it before, or a Mac that was taken off the card, can't sign a later one.
 *  v: counted up with every change. */
export type Ruling = { circle: Id; list: number; card: number; v: number; rule: RoomRule }
/** One line of a circle's chat. pact: their Pact wrote it, not they themselves. */
export type Wrote = { circle: Id; id: Id; member: Id; at: number; words: string; pact?: true }

export type Between =
  | { know: { list: number; cards: Record<Id, number>; rooms: Record<Id, Seen> } }
  | { want: { list?: true; cards?: Id[]; room?: [log: Id, from: number] } }
  | { lists: Signed<List>[] } | { cards: Signed<Card>[] } | { left: Signed<Left> }
  | { ruled: Signed<Ruling> } // the circle's rule. A Mac with an older Pact doesn't know the word, and passes it over
  | { event: Event<RoomBody> } | { entry: Entry<RoomBody> } | { refused: Id; why: string }
  | { contents: { print: Print; salt: string; text: string } }
  | { now: { room: Id; line: string; mood: "working" | "waiting" | "yours" | "resting"; recording: boolean } }
  | { said: { room: Id; id: Id; words: string; at: number } }
  // A circle's own chat. wrote: one line, signed by a Mac of whoever wrote it, so that another member can pass it on.
  // chatAt: what this Mac has of it, as one print. chatHas: the lines themselves by id, to one whose print is another.
  // from: nothing older than this is wanted. back: it answers a chatHas, and wants none in return
  | { wrote: Signed<Wrote> } | { chatAt: { circle: Id; print: Hex } } | { chatHas: { circle: Id; ids: Id[]; from: number; back?: true } }
  | { call: { room: Id; on: boolean; voice: number; pact: number; recording: boolean } } | { callSaid: { room: Id; id: Id; words: string; at: number; pact?: true } } // a room's call: who is on it, and what each Mac's own person or Pact said
  | { wouldBring: Id } // to the starter's Mac: this member would like to bring someone in. The id is the wish's
  | { callAsk: { room: Id } } // from someone who has just come into the room: who is on its call?
  | { recipe: Signed<object> } | { bring: { circle: string; code: string; until?: number } }
  // the last words of a circle, to one who is out or who the sender is leaving. has: it is here, so it isn't said again.
  // all: that was everything a newcomer needs to start
  | { last: { lists: Signed<List>[]; cards: Signed<Card>[]; left?: Signed<Left> } } | { has: string } | { all: true }
  | { shared: { room: Id; may: "watch" | "control" | null; until: number } } | { do: number; with: unknown } | { did: number; got: unknown }
  // only between Macs of one person
  | { hold: { id: Id; at: number; cents: number; currency: string } } | { held: Id; spentCents: number } | { spent: { id: Id; at: number; cents: number; currency: string; result: Result } } | { free: Id } | { limits: Limits; v: number }
  | { pact: { key: Hex; secret: Hex } } // their Pact's new key in this circle, after a lost Mac was taken off the card
  // How this person's promises in a circle stand, to everyone in it: only to read. at: by the sender's clock, so that a
  // later word wins. A Mac with an older Pact doesn't know the word, and passes it over
  | { promises: { circle: Id; at: number; list: RoomPromise[] } }
  // A room keeping an eye out, see the engine's eyes.ts. eyesHelp: this person's Pact may tip this room off, or no
  // longer does, to everyone in it. eyesWatch: what this person asks to be looked out for, only to those who help:
  // a few words and an id for each, and an empty list takes it back. eyesTip: a helper's Pact saw one, only to the
  // member who asked: the site's name, a price read there, and when. A Mac with an older Pact passes all three over
  | { eyesHelp: { circle: Id; at: number; on: boolean } }
  | { eyesWatch: { circle: Id; at: number; list: { id: Id; words: string }[] } }
  | { eyesTip: { circle: Id; watch: Id; where: string; at: number; cents?: number; currency?: string } }
  | BetweenLists

export const PEOPLE = people // in one circle, from limits.json: a meeting point has the lines for them, and the passes
// each of these from limits.json
export const NAME = limits.room.nameLetters
const MACS = limits.room.macs
const WORDS = limits.chat.letters
export const CHAT = limits.chat.lines // the lines of a circle's chat that a Mac keeps

const short: Check = v => id(v) && /^[\w-]{1,64}$/.test(v)
/** One rule for a name, one's own and everybody else's: what can be shown whole, and nothing more. */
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
const NOW = { room: short, line: upTo(200), mood: one("working", "waiting", "yours", "resting"), recording: bool } // more will come

/** The fields of each, by the word it is called by. The first one is that word. */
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

/** The message, "unknown" for one from a later version, or null. own: the other Mac is one of the same person's. */
export function readBetween(text: string, own: boolean): Between | "unknown" | null {
  let message: unknown
  try { message = JSON.parse(text) } catch { return null }
  if (!object(message)) return null
  const all = own ? { ...said, ...ownOnly } : said
  const words = Object.keys(message as object)
  // a later version says more than this one knows: that is passed over, and the line stays
  if (words.length === 1 && !Object.hasOwn(said, words[0]!) && !Object.hasOwn(ownOnly, words[0]!)) return "unknown"
  const word = words.find(key => Object.hasOwn(all, key))
  return word !== undefined && fields(all[word]!)(message) ? message as Between : null
}

// ---------- A list of parts (0.4) ----------
import type { PartAsk, PartResult } from "./parts.ts"

/** What is behind a list's fingerprints, each sent only to those it is for. */
export type BetweenLists =
  | { titles: { list: Id; title: string; all: { part: Id; title: string; salt: string }[] } } // to everyone in the room. title: the list's own
  | { ask: { list: Id; part: Id; ask: PartAsk; salt: string; before: { title: string; result: PartResult }[]; wrong?: string } } // asker to whoever has it
  | { result: { list: Id; part: Id; done: Hex; result: PartResult; salt: string; ask?: PartAsk; askSalt?: string } } // helper to asker, and asker to who checks, with ask
  | { reason: { list: Id; part: Id; done: Hex; words: string; salt: string } } // of a check, to the asker and the doer
  | { get: { id: number; print: Print; at: number } } // asks for one piece of something large. Answered only for what was meant for that member
  | { piece: { id: number; at: number; b64: string } } // at most 24,000 bytes, which are 32,000 signs
  | { large: { print: Print; salt: string; bytes: number } } // a message over 32 KB goes as a file of its own, named by its print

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
