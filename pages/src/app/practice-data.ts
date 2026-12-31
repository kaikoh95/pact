import type { Call, Circle, CircleChat, GroupQuestion, JobLine, PlanStep, Room, RoomCall, RoomEyes, Sharing, WorkList } from "../../../service/src/contract.ts"
import { madeUp, PRACTICE } from "../../../service/src/reach.ts"

export { madeUp, PRACTICE }
/** The scenes of the story. Each is a page of its own with content that never changes. */
export const PARTS = "practice-parts", ASKED = "practice-asked", YES = "practice-yes", NO = "practice-no"

const YOU = "practice-you", MO = "practice-mo", KIM = "practice-kim"
const now = Date.now(), ago = (minutes: number) => now - minutes * 60_000, until = now + 110 * 60_000
const title = "Find a lamp for the hall"

const people: Circle["people"] = [
  { id: YOU, name: "You", avatar: "fire", pact: "your Pact", you: true, here: true, macs: 1 },
  { id: MO, name: "Mo", avatar: "water", pact: "Mo’s Pact", here: true, macs: 1 },
  { id: KIM, name: "Kim", avatar: "grass", pact: "Kim’s Pact", here: true, macs: 1 },
]
export const NAMES = people.filter((person) => !person.you).map((person) => person.name)

export const CIRCLE: Circle = { id: PRACTICE, name: "Practice", people, starter: YOU, invites: [], shows: "plain", rooms: [{ id: PARTS, circle: PRACTICE, title, people: 3, state: "in" }] }

const chat: CircleChat = {
  circle: PRACTICE, more: false, unseen: 0, mute: false, pact: false, pactName: "Pact",
  lines: [
    { id: "practice-line-1", at: ago(12), who: MO, words: "The hall is so dark. Shall we get a lamp?" },
    { id: "practice-line-2", at: ago(11), who: YOU, words: "Yes, let’s compare a few." },
    { id: "practice-line-3", at: ago(9), who: YOU, job: { room: PARTS, title, is: "started" } },
  ],
}
const eyes: RoomEyes = { circle: PRACTICE, ask: false, help: false, shares: [], kept: [], helpers: [], asking: [], sent: [], total: 0 }
const sharing: Sharing = {
  room: PRACTICE, recording: [], keeps: false, signs: {},
  gave: Object.fromEntries([MO, KIM].map((id) => [id, { watch: false, control: false, until, says: "" }])),
  got: { [KIM]: { may: "watch", until } },
}
const voices = people.map((person, i) => ({ id: person.id, name: person.name, on: false, voice: 2 * i, pact: 2 * i + 1 }))
const roomCall: RoomCall = { people: voices, recording: false }

const job: JobLine = { id: "practice-job", title: "Comparing three lamps", line: "Reading the price of Lamp C", state: "working", started: ago(8), room: PARTS }
export const PLAN: PlanStep[] = [
  { words: "Open the lamp shop", state: "done", who: "pact" },
  { words: "Read the price of Lamp C", state: "doing", who: "pact" },
  { words: "Put the three prices side by side", state: "next", who: "pact" },
]
export const CALL: NonNullable<Call> = {
  id: "practice-call", since: ago(2), room: PARTS, language: "en", on: "mac", state: "listening", muted: false, hold: false, talking: false, recording: false,
  people: voices.map((person) => ({ ...person, on: true })), captions: [{ id: "practice-said", who: MO, name: "Mo", words: "Lamp B looks right for the hall.", at: ago(1) }],
}

const list = (done: boolean): WorkList => ({
  id: "practice-list", room: PARTS, asker: YOU, title: "The price of three lamps", state: done ? "done" : "going", you: "asker", helpers: [MO, KIM],
  parts: [
    { id: "practice-part-1", n: 1, title: "Lamp A", state: "right", minutes: 5, who: MO, after: [], checks: [{ by: KIM, how: "looked", right: true }], times: {} },
    { id: "practice-part-2", n: 2, title: "Lamp B", state: done ? "right" : "working", minutes: 5, who: KIM, after: [], checks: done ? [{ by: MO, how: "looked", right: true }] : [], times: {} },
    { id: "practice-part-3", n: 3, title: "Lamp C", state: done ? "right" : "working", minutes: 5, who: YOU, after: [], checks: done ? [{ by: KIM, how: "looked", right: true }] : [], times: {} },
  ],
})
const question = (yours?: boolean): GroupQuestion => ({
  step: "practice-step", by: MO, title: "Pay $24.00?", lines: ["Lamp B, from the lamp shop. Everyone in the room is asked first."], without: [], need: 3, of: 3, until, you: true, checked: {},
  answers: { [MO]: true, [KIM]: true, ...(yours !== undefined && { [YOU]: yours }) }, state: yours === undefined ? "waiting" : yours ? "yes" : "no",
  sign: { log: "", asked: "", circle: PRACTICE, seen: { n: 0, head: "" }, me: YOU },
})
const room = (id: string, more: Partial<Room>): Room => ({
  id, circle: PRACTICE, title, state: "in", rule: { by: "all" }, opener: YOU, until, people: people.map((person) => ({ ...person, state: "in" })),
  steps: [], lists: [list(true)], shares: [], usedCents: 0, mine: { jobs: [{ ...job, state: "done", line: "Lamp B is $24.00", ended: ago(2) }], shares: {} },
  chat: [{ id: "practice-line-4", who: MO, words: "I’ll look at Lamp A.", at: ago(8) }, { id: "practice-line-5", who: KIM, words: "And I’ll take Lamp B.", at: ago(7) }], ...more,
})
const ROOMS: Room[] = [
  room(PARTS, { lists: [list(false)], mine: { jobs: [job], shares: {} } }),
  room(ASKED, { steps: [question()] }),
  room(YES, { steps: [question(true)], state: "over" }),
  room(NO, { steps: [question(false)], state: "over" }),
]

const VIEWS = new Map<string, unknown>([
  [`circle/${PRACTICE}`, CIRCLE], [`chat/${PRACTICE}`, chat], [`eyes/${PRACTICE}`, eyes],
  ...ROOMS.flatMap((one): [string, unknown][] => [[`room/${one.id}`, one], [`sharing/${one.id}`, sharing], [`roomCall/${one.id}`, roomCall]]),
])
/** What Practice shows. Nothing of it is asked of the Mac. */
export const practiceView = (name: string | undefined): unknown => (name === undefined ? undefined : VIEWS.get(name))

const LINES: Record<string, string> = {
  "Set a rule": "In a real room, this sets who says yes before anything is paid or sent.",
  "Send": "In a real room, everyone in it reads what you write.",
  "Mute this room": "In a real room, this stops its notices on your devices.",
  "My Pact may answer here": "In a real room, your Pact answers when somebody writes to it in the chat.",
  "Ask this room’s Pacts to keep an eye out for my promises": "In a real room, the others’ Pacts tell yours when they happen to see what you are looking for.",
  "My Pact may tip this room off when it happens to see what they are watching": "In a real room, your Pact tells the others when it happens to see what they are looking for.",
  "Let * look after it": "In a real room, they would then add, rename and remove people, and you no longer could.",
  "Remove": "In a real room, they would be out and could no longer see or send anything in it.",
  "Change": "In a real room, this changes your name there and what the others see of your Pact.",
  "You, with your Pact": "In a real room, this changes your name there and what the others see of your Pact.",
  "Add someone to this room": "In a real room, this makes an invitation you can send to somebody.",
  "Bring someone from another room": "In a real room, somebody you already know from another room can join this one.",
  "Rename": "In a real room, everyone in it sees the new name.",
  "Leave": "In a real room, you would be out now and the others would be told. Practice stays here.",
  "Close the job": "In a real room, the shared job ends for everyone, and all sharing ends with it.",
  "Start a call": "In a real room, you talk to each other and to your own Pact. It looks like this.",
  "Take out *": "In a real room, they would be out of this shared job, and everyone sees it.",
  "It’s right": "In a real room, this writes down that you checked it and found it right.",
  "Something’s wrong": "In a real room, you say what is wrong, and it is written down for everyone.",
  "See the record": "In a real room, this shows who did and checked each part, and you can save a proof of it.",
  "Stop the job": "In a real room, nothing more is done for it. What is already back stays.",
  "Open Comparing three lamps": "In a real room, this opens your Pact’s own job. You can watch it work there, and take over.",
  "Ask it": "In a real room, your Pact starts a job on your Mac for what you asked.",
  "Say it": "In a real room, everyone in the shared job reads what you write.",
  "Your Mac · *": "In a real room, this shows the window your Pact is working in.",
  "*’s Mac · You can watch": "In a real room, this shows the window they share from their own Mac.",
  "* can watch": "In a real room, they could then see the window your job works in. It ends with the shared job.",
  "* and *’s Pact can control": "In a real room, they and their Pact could then use the window your job works in, one hand at a time.",
  "Keep showing my window while I use it myself": "In a real room, the others would go on seeing the window while you use it.",
}
/** What a control does in a real room. */
export function lineFor(control: string): string {
  const plain = control.startsWith("Your Mac · ") ? "Your Mac · *" : NAMES.reduce((words, name) => words.replaceAll(name, "*"), control)
  return Object.hasOwn(LINES, plain) ? LINES[plain]! : "In a real room, this would really happen."
}

const without = new WeakMap<Circle[], Circle[]>()
/** A Mac up to 0.1.34 still sends a Practice of its own, beside the one in these pages. */
export function realOnly(circles: Circle[]): Circle[] {
  if (!circles.some((circle) => madeUp(circle.id))) return circles
  const kept = without.get(circles) ?? circles.filter((circle) => !madeUp(circle.id))
  without.set(circles, kept)
  return kept
}
