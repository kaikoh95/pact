// A small, real service for the pages: it serves the built pages with the landing site's security
// headers, speaks the line as service/src/contract.ts says, and remembers each command.
// By hand:  npx vite build pages && node pages/test/stand-in.ts [full|empty|setup|many|long]
import type { Hands } from "../../service/src/hands.ts"
import type { Wire } from "../../service/src/line.ts"
import { everything } from "../../service/src/reach.ts"
import { openViewing } from "../../service/src/viewing.ts"
import { randomBytes } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { extname, join, normalize } from "node:path"
import { WebSocketServer } from "ws"
import { FILE_PIECE, filePiece, readFileAsk } from "../../sealed/src/files.ts"
import { say, type Sealed } from "../../sealed/src/seal.ts"
import { openFiles } from "../../service/src/files.ts"
import { openPortal } from "../../service/src/portal.ts"
import { FILM, remake } from "../../service/test/films.ts"
import { circleViews, circleEffects } from "./stand-in-circles.ts"
import { splitEffects } from "./stand-in-split.ts"
import type { Draft, Ai, Ask, Box, Hello, Job, JobLine, Like, Machine, Me, Patch, Question, RecipeLine, Settings, Step, Tell, Views, Why } from "../../service/src/contract.ts"
import type { Recipe } from "../../engine/src/types.ts"

const root = new URL("../..", import.meta.url).pathname
const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon" }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const plain = (a: unknown): a is Record<string, unknown> => a !== null && typeof a === "object" && !Array.isArray(a)

// ---------- Made-up views, pictures and what each command does to them ----------

export type Scene = "full" | "empty" | "setup" | "many" | "long"

type Store = {
  get<T = any>(name: string): T
  set(name: string, value: unknown): void
  change<T = any>(name: string, edit: (value: T) => void): void
  names(): string[]
}

const HOUR = 3_600_000
const DAY = 24 * HOUR

const lamps = [
  { name: "Lamp A", price: "$24.00", x: 0 },
  { name: "Lamp B", price: "$18.00", x: 427 },
  { name: "Lamp C", price: "$31.00", x: 854 },
]
/** Where "Add to cart" is under each lamp, from 0 to 1 of the pretend shop's window. */
export const spots: Box[] = lamps.map((lamp) => [(lamp.x + 24) / 1280, 690 / 800, 190 / 1280, 58 / 800])

const svg = (w: number, h: number, inside: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="system-ui, sans-serif">${inside}</svg>`
const shop = svg(
  1280,
  800,
  `<rect width="1280" height="800" fill="#fff"/>` +
    lamps
      .map(
        (lamp) =>
          `<g transform="translate(${lamp.x} 0)"><rect width="425" height="540" fill="#ead6cc"/><ellipse cx="212" cy="440" rx="100" ry="22" fill="#c9ab94"/><rect x="204" y="200" width="16" height="240" fill="#d9bfa8"/><path d="M82 210a130 120 0 0 1 260 0z" fill="#e8d4bd"/><ellipse cx="212" cy="212" rx="128" ry="12" fill="#fff0c4"/>` +
          `<text x="26" y="596" font-size="30" font-weight="700" fill="#2b2524">${lamp.name}</text><text x="26" y="640" font-size="28" fill="#675b5a">${lamp.price}</text><rect x="24" y="690" width="190" height="58" rx="29" fill="#e6dfdd"/><text x="119" y="727" font-size="24" text-anchor="middle" fill="#2b2524">Add to cart</text></g>`,
      )
      .join(""),
)
const sky = svg(360, 200, `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#8fb4e8"/><stop offset=".65" stop-color="#f7c3a0"/><stop offset="1" stop-color="#e59a7a"/></linearGradient></defs><rect width="360" height="200" fill="url(#g)"/><path d="M360 120 190 160l170 6z" fill="#f4ece9"/>`)
const wheel = svg(360, 200, `<rect width="360" height="200" fill="#f1e6d6"/>${["#e53b3b", "#f28c28", "#f6d32d", "#57a63a", "#2f6fd6", "#7a46b5"].map((colour, i) => `<circle cx="180" cy="100" r="52" fill="none" stroke="${colour}" stroke-width="34" stroke-dasharray="54.45 326.7" stroke-dashoffset="${-54.45 * i}"/>`).join("")}`)
const icon = svg(64, 64, `<rect width="64" height="64" rx="16" fill="#2f8bff"/><circle cx="32" cy="32" r="18" fill="none" stroke="#fff" stroke-width="4"/>`)

/** A silent recording: it plays, seeks and has a length. The picture shown is the job's still. */
function silence(seconds: number) {
  const rate = 4000
  const wav = Buffer.alloc(44 + seconds * rate, 128)
  wav.write("RIFF", 0)
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write("WAVEfmt ", 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate, 28)
  wav.writeUInt16LE(1, 32)
  wav.writeUInt16LE(8, 34)
  wav.write("data", 36)
  wav.writeUInt32LE(seconds * rate, 40)
  return wav
}

function file(name: string): { body: Buffer; type: string } {
  if (name === "recording") return { body: silence(40), type: "audio/wav" }
  if (name.startsWith("film-")) return { body: silence(Number(name.slice(5))), type: "audio/wav" }
  const picture = { shop, sky, wheel, icon }[name] ?? shop
  return { body: Buffer.from(picture), type: "image/svg+xml" }
}

const LONG = "Vergleiche und buche für die ganze Familie eine sehr lange Reise nach 東京と京都 — مع إقامة هادئة وقريبة من المحطة ".repeat(3).trim()

export function scene(which: Scene, now = Date.now()): Record<string, unknown> {
  const me: Me = {
    name: "Ana",
    avatar: "fire",
    pact: "Ember",
    setUp: which === "setup" ? "avatar" : "done",
    switches: { see: which !== "setup", click: which !== "setup" },
    paused: false,
    print: "7F3A 91C2 04BE",
    currency: "USD",
    mac: { id: "mac", name: "Ana’s Mac", awake: true, hands: true },
    you: "mine",
  }
  const app = { name: "Browser", icon: "/file/icon" }
  const pay: Question = { id: "q-pay", job: "lamp", jobTitle: "Desk lamp", kind: "yes", title: "Pay $24.00?", lines: ["Lamp A, arrives Friday", "Within your $30.00 limit"], yes: "Pay", no: "Not now", at: now - 60_000 }
  const send: Question = { id: "q-send", job: "replies", jobTitle: "Messages", kind: "yes", title: "Send 3 replies?", lines: ["Mia, Leo and Smile Dental"], yes: "Send", no: "Not now", ahead: "Don’t ask again on this site today", at: now - 30_000 }

  const jobs: JobLine[] = [
    { id: "lamp", title: "Desk lamp", line: "Waiting for your yes", state: "asking", app, picture: "/file/shop", cents: 2400, currency: "USD", started: now - 8 * 60_000 },
    { id: "replies", title: "Messages", line: "Three replies are ready", state: "asking", started: now - HOUR },
    { id: "flights", title: "Flights to Tokyo", line: "Comparing 14 fares", state: "working", app, picture: "/file/sky", started: now - 20 * 60_000 },
    { id: "support", title: "Northline support", line: "Waiting, 6 ahead of you", state: "waiting", started: now - 40 * 60_000 },
    { id: "lesson", title: "Colour theory, lesson 3", line: "Watching at 2x, half way", state: "working", picture: "/file/wheel", started: now - 15 * 60_000 },
  ]
  const finished: JobLine[] = [
    { id: "bought", title: "Desk lamp for the study", line: "Done", state: "done", app, picture: "/file/shop", cents: 2400, currency: "USD", started: now - 3 * HOUR, ended: now - 3 * HOUR + 8 * 60_000 },
    { id: "dentist", title: "Dentist, Tuesday 3:30 pm", line: "Done", state: "done", started: now - 5 * HOUR, ended: now - 5 * HOUR + 60_000 },
    { id: "notes", title: "Colour theory, lesson 2", line: "Done", state: "done", started: now - DAY - HOUR, ended: now - DAY },
    { id: "tokyo", title: "Flights to Tokyo", line: "Done", state: "done", cents: 61200, currency: "USD", started: now - 3 * DAY, ended: now - 3 * DAY },
    { id: "news", title: "Cancel the newsletter", line: "Stopped", state: "stopped", started: now - 3 * DAY - HOUR, ended: now - 3 * DAY },
    { id: "refund", title: "Northline refund", line: "It didn't work", state: "failed", started: now - 8 * DAY, ended: now - 8 * DAY },
  ]

  const steps: Step[] = [
    { id: "s1", words: "Found 12 lamps", who: "pact", at: now - 3 * HOUR, state: "done", app: "Browser", site: "lamps.example", second: 3 },
    { id: "s2", words: "Compared prices", why: "You asked for under $30", who: "pact", at: now - 3 * HOUR + 60_000, state: "done", site: "lamps.example", spot: spots[1]!, second: 9 },
    { id: "s3", words: "Nudged to Lamp A", who: "you", at: now - 3 * HOUR + 90_000, state: "done", second: 14 },
    { id: "s4", words: "Added Lamp A", why: "It matches your desk", who: "pact", at: now - 3 * HOUR + 120_000, state: "done", site: "lamps.example", spot: spots[0]!, second: 21 },
    { id: "s5", words: "Paid by card", who: "you", at: now - 3 * HOUR + 300_000, state: "done", reason: "Card details are only for you", second: 28 },
    { id: "s6", words: "Checked the order", who: "pact", at: now - 3 * HOUR + 420_000, state: "done", spot: spots[2]!, second: 34 },
  ]
  const why: Why[] = [
    { who: "you", words: "You asked for a desk lamp under $30", at: now - 3 * HOUR },
    { who: "ai", words: "Claude Code picked Lamp A", note: "After your nudge", at: now - 3 * HOUR + 90_000 },
    { who: "gate", words: "Paying $24.00 needed your yes", note: "Within your $30.00 limit", at: now - 3 * HOUR + 240_000 },
    { who: "you", words: "You said yes and typed your card", at: now - 3 * HOUR + 300_000 },
    { who: "pact", words: "Pact placed one order", note: "$24.00, once", at: now - 3 * HOUR + 420_000 },
  ]
  const job = (line: JobLine, more: Partial<Job> = {}): Job => ({
    ...line,
    wish: line.title,
    ai: "Claude Code",
    control: "pact",
    plan: [],
    steps: [],
    chat: [],
    questions: [],
    why: [],
    recordings: [],
    labels: { allowed: "enforced", happened: "claimed" },
    proof: { entries: 12, ok: true },
    ...more,
  })
  const details: Record<string, Job> = {
    lamp: job(jobs[0]!, {
      wish: "Find me a desk lamp under $30",
      plan: [
        { words: "Look for lamps", state: "done", who: "pact" },
        { words: "Add the best one to the basket", state: "done", who: "pact" },
        { words: "Say yes to paying", state: "doing", who: "you" },
        { words: "Check the order", state: "next", who: "pact" },
      ],
      steps: steps.slice(0, 4),
      chat: [
        { id: "m2", from: "pact", words: "Lamp B is the cheapest at $18.00.", at: now - 6 * 60_000 },
        { id: "m3", from: "you", words: "The one that matches my desk", at: now - 5 * 60_000, about: "steer" },
        { id: "m4", from: "pact", words: "That’s Lamp A. It’s in the basket.", at: now - 3 * 60_000 },
      ],
      questions: [pay],
      why: why.slice(0, 3),
    }),
    replies: job(jobs[1]!, { wish: "Answer my messages", questions: [send] }),
    flights: job(jobs[2]!, { wish: "Compare flights to Tokyo in April", plan: [{ words: "Search both sites", state: "done", who: "pact" }, { words: "Compare the fares", state: "doing", who: "pact" }, { words: "Show you the best three", state: "next", who: "pact" }] }),
    support: job(jobs[3]!, { wish: "Ask Northline about my bill" }),
    lesson: job(jobs[4]!, { wish: "Watch lesson 3 and take notes", plan: [{ words: "Play the lesson", state: "doing", who: "pact" }, { words: "Write a summary", state: "next", who: "pact" }] }),
    bought: job(finished[0]!, {
      wish: "Find me a desk lamp under $30",
      plan: [
        { words: "Look for lamps", state: "done", who: "pact" },
        { words: "Pay", state: "done", who: "you" },
        { words: "Check the order", state: "done", who: "pact" },
      ],
      steps,
      why,
      result: "## Ordered\n\nI bought **Lamp A** for $24.00. It arrives on Friday.\n\n| Lamp | Price |\n|---|---:|\n| Lamp A | $24.00 |\n| Lamp B | $18.00 |\n| Lamp C | $31.00 |\n\n- Matches your desk\n- [Your order](https://lamps.example/orders/1)\n\n> Returns are free for 30 days.",
      recordings: [{ url: "/file/recording", from: 0, seconds: 40, bytes: 23_000_000, file: "Desk lamp.mp4" }],
      offer: true,
    }),
  }
  for (const line of finished.slice(1)) details[line.id] = job(line, { why: why.slice(0, 1), result: line.state === "done" ? "All done." : undefined, labels: { allowed: "enforced", happened: line.state === "done" ? "witnessed" : "claimed" } })

  // One job filmed in three parts: Pact had no window for a while, and was closed at the end.
  details.tokyo = job(finished[3]!, {
    wish: "Book the flights to Tokyo",
    why: why.slice(0, 1),
    steps: ([["Searched both sites", 2], ["Compared the fares", 7], ["Picked the morning flight", 14], ["Filled in the form", 24], ["Saved the booking", 33]] as const).map(([words, second], i): Step => ({ id: `t${i}`, words, who: "pact", at: now - 3 * DAY + second * 1000, state: "done", second, spot: spots[i % spots.length]! })),
    recordings: [
      { url: "/file/film-10", from: 0, seconds: 10, bytes: 6_000_000, file: "Flights 1.mp4", ended: "sleep" },
      { url: "/file/film-20", from: 10, seconds: 20, bytes: 11_000_000, file: "Flights 2.mp4" },
      { url: "/file/film-6", from: 30, seconds: 6, bytes: 3_000_000, file: "Flights 3.mp4", ended: "cut" },
    ],
  })

  const recipes: RecipeLine[] = [
    { id: "dentist", name: "Book the dentist", about: "A check-up at Smile Dental", kind: "exact", worked: 6, failed: 0, needs: { macs: 1, apps: ["Browser"], signedIn: [] }, avatar: "water" },
    { id: "notes", name: "Lesson to notes", about: "Watch a lesson and write it up", kind: "steps", worked: 3, failed: 1, needs: { macs: 1, apps: ["Browser"], signedIn: ["learn.example"] }, avatar: "grass" },
    { id: "lamp", name: "Buy a lamp", about: "The one that matches the desk", kind: "exact", worked: 2, failed: 0, needs: { macs: 1, apps: ["Browser"], signedIn: [] }, avatar: "fire" },
  ]
  const made = { by: "me", at: now - 8 * DAY, from: "dentist" }
  const full: Record<string, Recipe["steps"]> = {
    dentist: [{ words: "Open smile.example" }, { words: "Click Check-up" }, { words: "Pick the first free time after {when}" }, { words: "You type your password", yours: "password" }, { words: "Click Book" }],
    notes: [{ words: "Play the lesson" }, { words: "Write down what was said" }, { words: "Make a short summary" }],
    lamp: [{ words: "Open lamps.example" }, { words: "Add {which} to the basket" }, { words: "Pay" }],
  }
  const blanks: Record<string, Recipe["blanks"]> = { dentist: [{ id: "when", ask: "After what day?", like: "Tuesday" }, { id: "pin", ask: "Your password", private: "password" }], lamp: [{ id: "which", ask: "Which lamp?", like: "Lamp A" }], notes: [] }

  const views: Record<string, unknown> = {
    me,
    now: { jobs, asks: [pay, send] },
    history: finished,
    recipes,
    limits: {
      currency: "USD",
      freeCents: 0,
      oneCents: 3000,
      monthCents: 20000,
      messages: "ask",
      people: [],
      off: ["bank.example"],
      free: [{ what: "send", where: "mail.example", until: now + 5 * DAY }],
      usedCents: 2400,
      stopped: [{ at: now - 2 * HOUR, job: "refund", jobTitle: "Northline refund", words: "Sharing your address needed your yes" }],
    } satisfies Views["limits"],
    machine: {
      name: "Ana’s Mac",
      cpu: { all: 0.34, pact: 0.12 },
      gpu: { all: 0.21, pact: 0.08 },
      memory: { all: 12e9, pact: 2.1e9, total: 16 * 1024 ** 3 }, // bytes, as the service sends them
      storage: { all: 312e9, pact: 10.2e9, total: 512e9, free: 200e9 },
      kept: [
        { what: "recordings", bytes: 4.2e9, items: [{ id: "bought", name: "Desk lamp", at: now - 3 * HOUR, bytes: 23e6 }, { id: "lesson-2", name: "Colour theory, lesson 2", at: now - DAY, bytes: 4.177e9 }] },
        { what: "history", bytes: 180e6, items: [{ id: "h1", name: "Northline refund", at: now - 8 * DAY, bytes: 180e6 }] },
        { what: "files", bytes: 640e6, items: [{ id: "f1", name: "Lesson notes.md", at: now - DAY, bytes: 640e6 }] },
        { what: "recipes", bytes: 2e6, items: [{ id: "dentist", name: "Book the dentist", at: now - 8 * DAY, bytes: 2e6 }] },
        { what: "ai", bytes: 4.7e9, items: [{ id: "a1", name: "Local model", at: now - 30 * DAY, bytes: 4.7e9 }] },
      ],
    } satisfies Machine,
    ais: [
      { id: "claude", name: "Claude Code", about: "Found on this Mac", state: which === "setup" ? "not asked" : "in use", local: false, models: ["Opus", "Sonnet"] },
      { id: "codex", name: "Codex", about: "Found on this Mac", state: "ready", local: false },
      { id: "local", name: "Local model", about: "Private, a little slower", state: "off", local: true },
    ] satisfies Ai[],
    likes: [
      { id: "l1", words: "Aisle seats", at: now - 3 * DAY, from: "Flights to Tokyo" },
      { id: "l2", words: "Afternoon appointments", at: now - 5 * DAY },
    ] satisfies Like[],
    settings: { theme: "system", stillness: false, largerText: false, readAloud: false, record: true, offerRecipes: true } satisfies Settings,
    browsers: {
      list: [
        { id: "phone", name: which === "long" ? LONG : "Safari on iPhone", what: "mine", here: true, seen: now },
        { id: "work", name: "Chrome on Windows", what: "mine", here: false, seen: now - 3 * DAY },
      ],
      asks: [],
    } satisfies Views["browsers"],
    stage: null,
  }
  // What a recipe would hold. Clicks can't be done again for a job where the person typed their card.
  const draft = (id: "bought" | "dentist"): Draft => ({
    about: id === "bought" ? "Find a desk lamp under {price}" : "A check-up at {place}",
    needs: { macs: 1, apps: ["Browser"], signedIn: id === "bought" ? ["lamps.example"] : [] },
    blanks: id === "bought" ? [{ id: "price", ask: "The most to pay", like: "$30" }, { id: "card", ask: "Your card", private: "card" }] : [{ id: "place", ask: "Which dentist?" }],
    steps: id === "bought" ? [{ words: "Look for lamps under {price}" }, { words: "You type your card details", yours: "card" }, { words: "Check the order" }] : [{ words: "Open {place}" }, { words: "Click Check-up" }],
  })
  for (const id of ["bought", "dentist"] as const) for (const kind of ["steps", "exact"]) views[`draft/${id}/${kind}`] = draft(id)
  Object.assign(views["draft/bought/exact"] as Draft, { steps: [], cannot: "This one can’t be done click by click, because you typed your card part way." })
  ;(views["draft/bought/steps"] as Draft).note = "The AI works out the clicks each time."

  for (const line of recipes) views[`recipe/${line.id}`] = { ...line, version: 1, blanks: blanks[line.id]!, steps: full[line.id]!, made }
  for (const [id, detail] of Object.entries(details)) views[`job/${id}`] = detail

  Object.assign(views, circleViews(which, now))

  if (which === "empty" || which === "setup") {
    Object.assign(views, { now: { jobs: [], asks: [] }, history: [], recipes: [], likes: [], browsers: { list: [], asks: [] } })
    for (const name of Object.keys(views)) if (name.includes("/")) delete views[name]
    const limits = views.limits as Views["limits"]
    Object.assign(limits, { off: [], free: [], stopped: [], usedCents: 0 })
  }
  if (which === "many") {
    const lots = Array.from({ length: 500 }, (_, i): JobLine => ({ id: `n${i}`, title: `Order number ${i + 1}`, line: "Done", state: "done", started: now - i * HOUR, ended: now - i * HOUR }))
    views.history = lots
    views.now = { jobs: lots.map((line) => ({ ...line, state: "working" as const, line: "Working on it" })), asks: [] }
    for (const line of lots.slice(0, 3)) views[`job/${line.id}`] = job(line)
    const each = <T>(of: (n: number, i: number) => T) => Array.from({ length: 500 }, (_, i) => of(i + 1, i))
    views.recipes = each((n): RecipeLine => ({ ...recipes[0]!, id: `r${n}`, name: `Recipe number ${n}` }))
    views["job/bought"] = job(finished[0]!, {
      plan: each((n) => ({ words: `Part number ${n}`, state: "done" as const, who: "pact" as const })),
      steps: each((n, i): Step => ({ id: `m${n}`, words: `Step number ${n}`, who: "pact", at: now - HOUR + i, state: "done", second: i / 20, spot: spots[i % spots.length]! })),
      chat: each((n) => ({ id: `c${n}`, from: "pact" as const, words: `Message number ${n}`, at: now })),
      why: each((n) => ({ who: "pact" as const, words: `Reason number ${n}`, at: now })),
      recordings: (details.bought as Job).recordings,
    })
    ;(views.machine as Machine).kept[0]!.items = each((n) => ({ id: `f${n}`, name: `Film number ${n}`, at: now - n * HOUR, bytes: 1e6 }))
  }
  if (which === "long") {
    const word = "Donaudampfschifffahrtsgesellschaftskapitänsmützenhalterung".repeat(2)
    Object.assign(me, { name: LONG, pact: word, print: me.print })
    me.mac.name = word
    const long = { ...jobs[0]!, title: LONG, line: word }
    views.now = { jobs: [long, { ...long, id: "blank", title: "", line: "", state: "working" }], asks: [{ ...pay, jobTitle: LONG, title: word, lines: [LONG, word], yes: "Pay the whole amount for everyone", ahead: LONG }] }
    views.history = [{ ...finished[0]!, title: LONG }, { ...finished[1]!, title: word }]
    views.recipes = [{ ...recipes[0]!, name: word, about: LONG }]
    views["recipe/dentist"] = { ...(views["recipe/dentist"] as object), name: word, about: LONG, steps: [{ words: word }, { words: LONG }] }
    views["job/lamp"] = job(long, { wish: LONG, plan: [{ words: word, state: "doing", who: "pact" }], chat: [{ id: "m", from: "you", words: word, at: now }], questions: [(views.now as Views["now"]).asks[0]!], why: [{ who: "pact", words: word, note: LONG, at: now }], result: `# ${word}\n\n\`${word}\`\n\n| ${word} | ${word} |\n|---|---|\n| ${LONG} | 1 |\n\n\`\`\`\n${word}${word}\n\`\`\`` })
    views["job/bought"] = job({ ...finished[0]!, title: LONG }, { steps: steps.map((step) => ({ ...step, words: word })), why: [{ who: "you", words: LONG, note: word, at: now }], recordings: (details.bought as Job).recordings, result: LONG })
    ;(views.ais as Ai[])[0]!.name = word
    views["draft/bought/steps"] = { ...(views["draft/bought/steps"] as Draft), about: LONG, blanks: [{ id: "a", ask: LONG }], steps: [{ words: word }, { words: LONG, yours: "card" }], note: word }
    ;(views.likes as Like[])[0]!.words = word
    ;(views.limits as Views["limits"]).off = [word + ".example"]
    ;(views.machine as Machine).name = word
    ;(views.machine as Machine).kept[0]!.items[0]!.name = LONG
  }
  return views
}

function effects(store: Store, command: string, details: any): unknown {
  type Now = Views["now"]
  const line = (id: string, edit: (line: JobLine) => void) => {
    store.change<Now>("now", (now) => now.jobs.filter((job) => job.id === id).forEach(edit))
    if (store.get(`job/${id}`)) store.change<Job>(`job/${id}`, edit)
  }
  const finish = (id: string, state: "stopped" | "done", words: string) => {
    const found = store.get<Now>("now").jobs.find((job) => job.id === id)
    if (!found) return
    line(id, (job) => Object.assign(job, { state, line: words, ended: Date.now() }))
    store.change<Now>("now", (now) => {
      now.jobs = now.jobs.filter((job) => job.id !== id)
      now.asks = now.asks.filter((ask) => ask.job !== id)
    })
    if (store.get(`job/${id}`)) store.change<Job>(`job/${id}`, (job) => void (job.questions = []))
    store.change<JobLine[]>("history", (history) => void history.unshift({ ...found, state, line: words, ended: Date.now() }))
  }
  const list = splitEffects(store, command, details)
  if (list !== undefined) return list.got
  const circle = circleEffects(store, command, details)
  if (circle !== undefined) return circle.got
  switch (command) {
    case "ask": {
      const id = `new${randomBytes(4).toString("hex")}`
      const job: JobLine = { id, title: details.words, line: "Getting started", state: "working", started: Date.now() }
      store.set(`job/${id}`, { ...job, wish: details.words, ai: "Claude Code", control: "pact", plan: [], steps: [], chat: [], questions: [], why: [], recordings: [], labels: { allowed: "enforced", happened: "claimed" }, proof: { entries: 1, ok: true } } satisfies Job)
      store.change<Now>("now", (now) => void now.jobs.unshift(job))
      return { job: id }
    }
    case "say":
      if (["done", "stopped", "failed"].includes(store.get<Job>(`job/${details.job}`).state)) return effects(store, "ask", { words: details.words, after: details.job })
      store.change<Job>(`job/${details.job}`, (job) => void job.chat.push({ id: `m${job.chat.length + 1}`, from: "you", words: details.words, at: Date.now(), about: "steer" }))
      return
    case "answer": {
      const asked = store.get<Now>("now").asks.find((ask) => ask.id === details.question)
      store.change<Now>("now", (now) => void (now.asks = now.asks.filter((ask) => ask.id !== details.question)))
      if (asked && store.get(`job/${asked.job}`)) store.change<Job>(`job/${asked.job}`, (job) => void (job.questions = job.questions.filter((ask) => ask.id !== details.question)))
      if (asked) line(asked.job, (job) => Object.assign(job, { state: "working", line: details.yes === false ? "Left that out" : "Carrying on" }))
      return
    }
    case "take":
    case "back": {
      const you = command === "take"
      // The service says both at once. Here who has it comes first, so that nothing says so before it is.
      store.change<Job>(`job/${details.job}`, (job) => void (job.control = you ? "you" : "pact"))
      line(details.job, (job) => Object.assign(job, { state: you ? "yours" : "working", line: you ? "You’re in control" : "Carrying on" }))
      return
    }
    case "stop":
      return finish(details.job, "stopped", "Stopped")
    case "look":
      return
    case "carryOn":
      return line(details.job, (job) => Object.assign(job, { state: "working", line: "Carrying on", carry: false }))
    case "pause":
      return store.change<Me>("me", (me) => void (me.paused = details.on))
    case "me":
      return store.change<Me>("me", (me) => void Object.assign(me, details))
    case "switch":
      return store.change<Me>("me", (me) => void (me.switches[details.which as "see"] = true))
    case "ai":
      return store.change<Ai[]>("ais", (ais) => {
        for (const ai of ais) {
          if (ai.id === details.id) Object.assign(ai, { state: details.use ? "in use" : "off" }, details.model === undefined ? {} : { model: details.model ?? undefined })
          else if (details.use && ai.state === "in use") ai.state = "ready"
        }
      })
    case "notices":
      return
    case "limits":
      return store.change("limits", (limits) => void Object.assign(limits as object, details))
    case "settings":
      return store.change("settings", (settings) => void Object.assign(settings as object, details))
    case "like":
      return store.change<Like[]>("likes", (likes) => {
        const at = likes.findIndex((like) => like.id === details.id)
        if (at < 0) likes.push({ id: `l${Date.now()}`, words: details.words, at: Date.now() })
        else if (details.words === null) likes.splice(at, 1)
        else likes[at]!.words = details.words
      })
    case "saveRecipe": {
      const id = `saved${Date.now()}`
      const job = store.get<Job>(`job/${details.job}`)
      const saved: RecipeLine = { id, name: details.name, about: job.wish, kind: details.kind, worked: 0, failed: 0, needs: { macs: 1, apps: ["Browser"], signedIn: [] }, avatar: store.get<Me>("me").avatar }
      store.set(`recipe/${id}`, { ...saved, version: 1, blanks: [], steps: job.plan.map((step) => ({ words: step.words })), made: { by: "me", at: Date.now(), from: details.job } })
      store.change<RecipeLine[]>("recipes", (recipes) => void recipes.push(saved))
      return { recipe: id }
    }
    case "changeRecipe": {
      const { id, remove, ...change } = details
      store.change<RecipeLine[]>("recipes", (recipes) => {
        const at = recipes.findIndex((recipe) => recipe.id === id)
        if (remove) recipes.splice(at, 1)
        else Object.assign(recipes[at]!, change)
      })
      if (!remove) store.change(`recipe/${id}`, (recipe) => void Object.assign(recipe as object, change))
      return
    }
    case "tidy": {
      let bytes = 0
      store.change<Machine>("machine", (machine) => {
        const kept = machine.kept.find((kept) => kept.what === details.what)!
        for (const item of kept.items) if (details.ids.includes(item.id)) bytes += item.bytes
        kept.items = kept.items.filter((item) => !details.ids.includes(item.id))
        kept.bytes = Math.max(0, kept.bytes - bytes)
      })
      // A recording goes by its job's id, and the job stays without it.
      if (details.what === "recordings") for (const id of details.ids) if (store.get(`job/${id}`)) store.change<Job>(`job/${id}`, (job) => void (job.recordings = []))
      return { bytes }
    }
    case "forget":
      store.change<JobLine[]>("history", (history) => void history.splice(history.findIndex((job) => job.id === details.job), 1))
      return void store.set(`job/${details.job}`, null)
    case "saveProof":
      return { file: "Downloads/Pact proof.json" }
    case "saveCopy":
      return { file: "Downloads/Pact copy" }
    case "door":
      return { address: "http://127.0.0.1:4180/#code=once" }
    case "code":
      return { code: `https://pact.example/#pair=${"A".repeat(86)}`, until: Date.now() + 120_000 }
    case "pair":
    case "browser":
      return void store.change<NonNullable<Views["browsers"]>>("browsers", (browsers) => {
        const ask = browsers.asks?.find((ask) => ask.id === details.id)
        browsers.asks = (browsers.asks ?? []).filter((ask) => ask.id !== details.id)
        if (command === "browser") browsers.list = browsers.list.filter((browser) => browser.id !== details.id)
        else if (ask && details.yes) browsers.list.push({ id: ask.id, name: ask.name, what: "mine", here: true, seen: Date.now() })
      })
  }
}

// ---------- The service ----------

const idOf = (item: unknown) => (plain(item) && typeof item.id === "string" ? item.id : JSON.stringify(item))

/** The changes from one view to the next, as the contract applies them: in order, in a list only adding at the end. */
export function diff(from: unknown, to: unknown, path: (string | number)[] = []): Patch {
  if (same(from, to)) return []
  if (Array.isArray(from) && Array.isArray(to)) {
    const staying = new Set(to.map(idOf))
    const kept = from.filter((item) => staying.has(idOf(item)))
    if (kept.length > to.length || kept.some((item, i) => idOf(item) !== idOf(to[i]))) return [[path, to]]
    const gone: Patch = from.flatMap((item, i) => (staying.has(idOf(item)) ? [] : [[[...path, i]] as Patch[number]])).reverse()
    return [...gone, ...kept.flatMap((item, i) => diff(item, to[i], [...path, i])), ...to.slice(kept.length).map((item, i): Patch[number] => [[...path, kept.length + i], item])]
  }
  if (plain(from) && plain(to)) {
    const gone: Patch = Object.keys(from).filter((key) => to[key] === undefined).map((key) => [[...path, key]])
    return [...gone, ...Object.keys(to).filter((key) => to[key] !== undefined).flatMap((key) => diff(from[key], to[key], [...path, key]))]
  }
  return [[path, to]]
}

/** One window's line, however it arrives: a WebSocket from a window on the Mac, a sealed line from a paired browser. */
type Peer = {
  send(text: string): void; close(code: number): void; terminate(): void
  picture(piece: Uint8Array): void
  signal?(text: string): void // about a direct line: a paired browser only
  on(event: "message" | "close" | "picture" | "signal", listen: (data?: any, binary?: boolean) => void): unknown
}

/** portal: where paired browsers come from instead, through this meeting point. home: where its keys and theirs are kept. */
export async function standIn(options: { scene?: Scene; port?: number; dist?: string; portal?: { at: string; home: string }; camera?: Hands } = {}) {
  // The live picture is the service's own, fed by whatever hands it is given. Without any, the pages show their still.
  const viewing = options.camera && openViewing({ hands: options.camera, jobs: { window: () => 7, onWindow: () => () => {}, onEnded: () => () => {} }, direct: { stun: [], bind: "127.0.0.1" } })
  const dist = options.dist ?? process.env.PACT_DIST ?? join(root, "pages/dist")
  const headers: Record<string, string> = {}
  for (const line of (await readFile(join(root, "site/public/_headers"), "utf8")).split("\n")) {
    const found = /^\s+(Content-Security-Policy|X-Content-Type-Options|Referrer-Policy|X-Frame-Options):\s*(.+)$/.exec(line)
    if (found) headers[found[1]!] ??= found[2]!
  }

  const views = new Map<string, { value: unknown; v: number; log: { v: number; set: Patch }[] }>()
  const codes = new Set<string>()
  const keys = new Set<string>()
  const watching = new Map<Peer, Set<string>>()
  const peers = new Set<Peer>()
  let portal: ReturnType<typeof openPortal> | undefined
  let withheld = (_name: string) => false
  const failing = new Map<string, string>()
  const held = new Map<string, (() => void)[]>()
  let silent = false

  const tell = (socket: Peer, message: Tell) => socket.send(JSON.stringify(message))
  const store: Store = {
    get: <T>(name: string) => views.get(name)?.value as T,
    set(name: string, value: unknown) {
      const view = views.get(name) ?? { value: undefined, v: 0, log: [] }
      const set = view.v ? diff(view.value, value) : []
      if (view.v && !set.length) return
      view.value = structuredClone(value)
      view.v += 1 + Math.floor(Math.random() * 3) // versions can jump
      view.log.push({ v: view.v, set }) // the first one too, so that a window with only that can catch up
      views.set(name, view)
      const all = !set.length || value === null // new, or gone
      for (const [socket, names] of watching) if (names.has(name)) tell(socket, all ? { view: name, v: view.v, all: view.value } : { view: name, v: view.v, set })
    },
    change<T>(name: string, edit: (value: T) => void) {
      const next = structuredClone(store.get<T>(name))
      edit(next)
      store.set(name, next)
    },
    names: () => [...views.keys()],
  }
  for (const [name, value] of Object.entries(scene(options.scene ?? "full"))) store.set(name, value)

  async function answer(request: IncomingMessage, response: ServerResponse) {
    const path = new URL(request.url ?? "/", "http://pact").pathname
    let body: Buffer
    let type: string
    if (path.startsWith("/file/")) ({ body, type } = file(path.slice(6)))
    else {
      const wanted = normalize(path)
      const asset = extname(wanted) ? wanted : wanted === "/stage" ? "/stage.html" : "/index.html"
      try {
        body = await readFile(join(dist, asset))
      } catch {
        response.writeHead(404, headers).end("Not here")
        return
      }
      type = types[extname(asset)] ?? "application/octet-stream"
    }
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "")
    if (range) {
      const from = Number(range[1])
      const to = range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1
      response.writeHead(206, { ...headers, "Content-Type": type, "Accept-Ranges": "bytes", "Content-Range": `bytes ${from}-${to}/${body.length}`, "Content-Length": to - from + 1 }).end(body.subarray(from, to + 1))
      return
    }
    response.writeHead(200, { ...headers, "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": body.length }).end(body)
  }

  let server = createServer()
  let port = options.port ?? 0
  const sockets = new WebSocketServer({ noServer: true })

  function meet(socket: Peer) {
    let welcome = false
    const viewer = viewing?.({ behind: false, picture: (piece: Uint8Array) => socket.picture(piece), ...(socket.signal && { signal: (text: string) => socket.signal!(text) }) } as Wire, everything)
    socket.on("picture", (data) => welcome && viewer?.heard(Buffer.from(data as Uint8Array)))
    socket.on("signal", (text) => welcome && viewer?.signal(String(text)))
    socket.on("close", () => viewer?.close())
    peers.add(socket)
    socket.on("close", () => (watching.delete(socket), peers.delete(socket)))
    socket.on("message", (data, binary) => {
      if (binary) return void (welcome && viewer?.heard(data as Buffer))
      const message = JSON.parse(String(data)) as Ask | Hello
      if (!welcome) {
        if (silent) return
        const hello = "hello" in message ? message.hello : undefined
        let key: string | undefined
        if (hello && "code" in hello && codes.delete(hello.code)) keys.add((key = randomBytes(16).toString("base64url")))
        else if (hello && "key" in hello && keys.has(hello.key)) key = hello.key
        else if (hello && "paired" in hello && options.portal) key = "" // the seal has said who it is
        stand.hellos.push(hello!)
        if (key === undefined) return socket.close(4401)
        welcome = true
        watching.set(socket, new Set())
        socket.send(JSON.stringify({ welcome: { key } }))
        return
      }
      if ("watch" in message) {
        stand.watches.push(message.watch)
        stand.hidden = "hidden" in message && message.hidden === true
        watching.set(socket, new Set(Object.keys(message.watch)))
        for (const [name, had] of Object.entries(message.watch)) {
          if (withheld(name)) continue
          const view = views.get(name)
          if (!view) {
            if (/^(job|recipe|draft|circle|room)\//.test(name)) tell(socket, { view: name, v: 1, all: null })
            continue
          }
          if (had === view.v) continue
          const from = view.log.findIndex((entry) => entry.v === had)
          const missed = view.log.slice(from + 1)
          if (from >= 0 && view.value !== null) tell(socket, { view: name, v: view.v, set: missed.flatMap((entry) => entry.set) })
          else tell(socket, { view: name, v: view.v, all: view.value })
        }
        return
      }
      if (!("do" in message)) return
      const command = { do: message.do, with: message.with as Record<string, unknown> }
      // Watching a window live does nothing to anything, and comes and goes with the page: it is kept apart.
      ;(command.do === "live" ? stand.lives : stand.commands).push(command)
      const reply = () => {
        if (command.do === "live" && viewer)
          return void viewer.live(command.with as { job: string; on: boolean }).then(() => tell(socket, { id: message.id, ok: true, got: null }), (error: Error) => tell(socket, { id: message.id, ok: false, why: error.message }))
        const why = failing.get(command.do)
        if (why) return tell(socket, { id: message.id, ok: false, why })
        const got = effects(store, command.do, command.with)
        tell(socket, { id: message.id, ok: true, got })
      }
      const waiting = held.get(command.do)
      if (waiting) waiting.push(reply)
      else reply()
    })
  }

  // The jobs' recordings as real films, which a paired browser takes by their pieces, as the service cuts them.
  const cutter = openFiles()
  const made = options.portal ? mkdtempSync(join(tmpdir(), "pact-stand-in-")) : undefined
  const films = new Map<string, string>()
  if (made) {
    films.set("recording", FILM)
    for (const seconds of [10, 20, 6]) films.set(`film-${seconds}`, await remake(join(made, `${seconds}.mp4`), { seconds }))
  }

  /** A paired browser's sealed line as a window's, with files in the pieces it asks for. */
  function sealedPeer(sealed: Sealed): Peer {
    const heard = new Map<string, ((data?: Uint8Array | string) => void)[]>()
    const emit = (event: string, data?: string | Uint8Array) => heard.get(event)?.forEach((listen) => listen(data))
    sealed.onmessage = (kind, data) => {
      if (kind === 0) return emit("message", say(data))
      if (kind === 2) return emit("picture", data)
      if (kind === 3) return emit("signal", say(data))
      const wanted = kind === 1 ? readFileAsk(data) : null
      if (!wanted) return
      const name = wanted.get.slice("/file/".length)
      const { id, piece, size, part, stamp } = wanted
      if (size) {
        stand.taken.push(`${name} ${size} ${piece} ${part}`)
        return void (async () => {
          await stand.gate?.(size, piece)
          const path = films.get(name)
          const found = path && !stand.lost.has(name) ? await cutter.film(cutter.address(path), piece, { size, part, stamp }) : undefined
          sealed.send(1, filePiece(id, found))
        })()
      }
      stand.fetched.push(name)
      if (stand.lost.has(name)) return sealed.send(1, filePiece(wanted.id, undefined))
      const found = file(name)
      const from = wanted.piece * FILE_PIECE
      sealed.send(1, filePiece(wanted.id, { total: found.body.length, type: found.type, bytes: found.body.subarray(from, from + FILE_PIECE) }))
    }
    sealed.onclose = () => emit("close")
    return {
      send: (text) => sealed.send(0, text),
      picture: (piece) => sealed.send(2, piece),
      signal: (text) => sealed.send(3, text),
      close: () => sealed.close(),
      terminate: () => sealed.close(),
      on: (event, listen) => heard.set(event, [...(heard.get(event) ?? []), listen]),
    }
  }

  async function up() {
    if (options.portal) {
      portal = openPortal({ home: options.portal.home, at: options.portal.at, now: Date.now })
      portal.onLine((_, sealed) => meet(sealedPeer(sealed)))
      await new Promise<void>((done) => {
        const off = portal!.onChange(() => portal!.reached() && (off(), done()))
      })
      return
    }
    server = createServer((request, response) => void answer(request, response))
    server.on("upgrade", (request, socket, head) => {
      if (request.url !== "/line") return socket.destroy()
      sockets.handleUpgrade(request, socket, head, (ws) => meet(Object.assign(ws, { picture: (piece: Uint8Array) => ws.send(piece) }) as unknown as Peer))
    })
    await new Promise<void>((done) => server.listen(port, "127.0.0.1", done))
    port = (server.address() as { port: number }).port
  }

  async function down() {
    if (options.portal) {
      watching.clear()
      peers.clear()
      return portal!.close()
    }
    for (const socket of sockets.clients) socket.terminate()
    watching.clear()
    server.closeAllConnections()
    await new Promise((done) => server.close(done))
  }

  const stand = {
    commands: [] as { do: string; with: Record<string, unknown> }[],
    hellos: [] as Hello["hello"][],
    watches: [] as Record<string, number>[],
    hidden: false, // what a window last said of itself
    lives: [] as { do: string; with: Record<string, unknown> }[],
    lost: new Set<string>(), // files that aren't there, for a paired browser
    fetched: [] as string[], // the file of every piece one has asked for
    ...store,
    films, // a recording's name → the film on the disk, for a paired browser
    taken: [] as string[], // what a paired browser has asked of them: "name size piece part"
    gate: undefined as ((size: string, piece: number) => Promise<unknown> | undefined) | undefined, // holds an answer back
    get address() {
      return options.portal?.at ?? `http://127.0.0.1:${port}`
    },
    /** An address with a fresh code, which works once. */
    url(path = "/") {
      if (options.portal) return `${options.portal.at}${path}`
      const code = randomBytes(16).toString("base64url")
      codes.add(code)
      return `http://127.0.0.1:${port}${path}#code=${code}`
    },
    open: () => watching.size,
    /** Every answer to this command is now these words. Without words it works again. */
    fail(command: string, why?: string) {
      if (why) failing.set(command, why)
      else failing.delete(command)
    },
    /** Keeps back the answers to a command, until what this returns is called. */
    hold(command: string) {
      held.set(command, [])
      return () => {
        const waiting = held.get(command) ?? []
        held.delete(command)
        for (const reply of waiting) reply()
      }
    },
    silent(on: boolean) {
      silent = on
    },
    drop() {
      for (const socket of [...peers]) socket.terminate()
      watching.clear()
    },
    /** Never answers a watch for these, as if the view were long on its way. */
    withhold(names: (name: string) => boolean) {
      withheld = names
    },
    down,
    up,
    /** Stopped and started again: it keeps the keys and what it knows, but not what changed when. */
    async restart() {
      await down()
      for (const view of views.values()) view.log = []
      await up()
    },
    shutOut() {
      keys.clear()
      codes.clear()
      for (const browser of portal?.list() ?? []) portal!.end(browser.id)
      for (const socket of [...peers]) socket.close(4401)
    },
    async close() {
      await down()
      if (made) rmSync(made, { recursive: true, force: true })
    },
  }
  await up()
  return stand
}

export type StandIn = Awaited<ReturnType<typeof standIn>>

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const stand = await standIn({ scene: (process.argv[2] as Scene) ?? "full", port: Number(process.env.PORT ?? 4190) })
  console.log(`Pact's pages with made-up views: ${stand.url("/")}`)
  console.log("Each address works once. Press Return for another.")
  process.stdin.on("data", () => console.log(stand.url("/")))
}
