import type { Found, Message } from "./contract.ts"

/** What was said on a call, and when it began. */
export type CallLine = { who: string; words: string; at: number }
type Film = { file: string; started: number; seconds: number }
type Call = { file: string; started: number; seconds: number; lines?: CallLine[] }
type Part = { file: string; at: number; from: number; seconds: number }
/** from: when it happened, where at is the video's own second. typed: it is there for what was typed then. */
export type Piece = { at: number; from: number; seconds: number } & ({ film: string } | { scenes: { at: number; who: string; words: string }[]; typed?: true })
/** One line of the chat beside the films, at a moment and for as long as it takes to come: at 0 what was there already. */
export type ChatLine = { at: number; long: number; who: "you" | "pact"; words: string; typed?: true }
type Told = Omit<ChatLine, "long">
export type Woven = { pieces: Piece[]; calls: Part[]; films: Part[]; seconds: number }

const lasts = (words: string) => 1500 + words.length * 75 // ms to say it, for where nothing tells when it ended
const SHORTEST = 700, TOGETHER = 2000
const typing = (words: string) => Math.min(2.6, 0.5 + Array.from(words).length * 0.035)
const READ = 1.2, WRITTEN_DOWN = 5000

/** What a call holds of one job: from the words that began it to what was told of its end. Another job's words on the same call are left out. */
export function linesOf(lines: CallLine[], job: { started: number; ended?: number | undefined }): CallLine[] {
  const began = lines.findLastIndex(one => one.who === "You" && one.at <= job.started)
  const first = began >= 0 ? began : lines.findIndex(one => one.at > job.started)
  if (first < 0) return []
  const next = job.ended === undefined ? -1 : lines.findIndex((one, i) => i > first && one.who === "You" && one.at > job.ended!)
  return lines.slice(first, next < 0 ? undefined : next)
}

/** What was typed and what was said, in one order. What was said on a call is in the chat too, and is told once: as the call has it. What the video ends with isn't told before it. */
export function chatOf(messages: Pick<Message, "from" | "words" | "at" | "about" | "spoken">[], calls: Call[], job: { started: number; ended?: number | undefined }): Told[] {
  const heard = calls.flatMap(call => linesOf(call.lines ?? [], job)), same = (words: string) => words.trim().replace(/\s+/g, " ")
  const aloud = new Set(heard.filter(one => one.who === "Pact").map(one => same(one.words)))
  const onCall = (at: number) => calls.some(call => call.lines?.length && at >= call.started && at <= call.started + call.seconds * 1000 + WRITTEN_DOWN)
  const last = Math.max(0, ...messages.filter(one => one.from === "you").map(one => one.at), ...heard.filter(one => one.who === "You").map(one => one.at))
  return [
    ...heard.map(({ who, words, at }) => ({ who: who === "You" ? "you" as const : "pact" as const, words, at })),
    ...messages.filter(one => !(one.spoken && onCall(one.at)) && !(one.from === "pact" && aloud.has(same(one.words))) && !(one.about === "result" && one.at >= last))
      .map(({ from, words, at, spoken }) => ({ who: from, words, at, ...(!spoken && { typed: true as const }) })),
  ].sort((a, b) => a.at - b.at)
}

/** The order of one video in the order things happened: every film as it is, and a picture of what was said wherever a call goes on without one. */
export function weaving(films: Film[], calls: Call[], job: { started: number; ended?: number | undefined }, chat: Told[] = []): Woven {
  const shots = films.map(film => ({ film, from: film.started, to: film.started + film.seconds * 1000 })).sort((a, b) => a.from - b.from)
  const spans: { from: number; to: number; call: Call; lines: CallLine[] }[] = [], outside = (one: { from: number; to: number }, taken: { from: number; to: number }[]) =>
    taken.reduce((left, by) => left.flatMap(one => by.to <= one.from || by.from >= one.to ? [one] : [{ from: one.from, to: by.from }, { from: by.to, to: one.to }].filter(part => part.to > part.from)), [one])
  for (const call of calls) {
    const ends = call.started + call.seconds * 1000, lines = linesOf(call.lines ?? [], job)
    for (const [i, line] of lines.entries()) {
      const pieces = outside({ from: Math.max(call.started, line.at - 200), to: Math.min(ends, line.at + lasts(line.words), (lines[i + 1]?.at ?? Infinity) - 200) }, shots)
      for (const { from, to } of pieces) {
        const before = spans.at(-1)
        if (before?.call === call && from - before.to < TOGETHER && !shots.some(shot => shot.from < from && shot.to > before.to)) {
          before.to = to
          before.lines.push(line)
        } else spans.push({ from, to, call, lines: [line] })
      }
    }
  }
  const said = spans.filter(span => span.to - span.from >= SHORTEST), typed: { from: number; to: number; typed: true }[] = []
  for (const one of chat) {
    if (!one.typed || one.who !== "you" || !shots.length || one.at <= shots[0]!.from) continue
    const whole = { from: one.at, to: one.at + (typing(one.words) + READ) * 1000 }
    typed.push(...outside(whole, [...shots, ...said, ...typed]).filter(part => part.to - part.from >= SHORTEST).map(part => ({ ...part, typed: true as const })))
  }
  const all = [...shots, ...said, ...typed].sort((a, b) => a.from - b.from)
  const woven: Woven = { pieces: [], calls: [], films: [], seconds: 0 }
  for (const one of all) {
    const at = woven.seconds, seconds = "film" in one ? one.film.seconds : (one.to - one.from) / 1000
    if ("film" in one) {
      woven.pieces.push({ film: one.film.file, at, from: one.from, seconds })
      woven.films.push({ file: one.film.file, at, from: 0, seconds })
    } else if ("typed" in one) woven.pieces.push({ at, from: one.from, seconds, scenes: [], typed: true })
    else woven.pieces.push({ at, from: one.from, seconds, scenes: one.lines.map(line => ({ at: Math.max(0, (line.at - one.from) / 1000), who: line.who, words: line.words })) })
    for (const call of calls) {
      if ("call" in one && one.call !== call) continue
      const from = Math.max(one.from, call.started), to = Math.min(one.from + seconds * 1000, call.started + call.seconds * 1000)
      if (to > from) woven.calls.push({ file: call.file, at: at + (from - one.from) / 1000, from: (from - call.started) / 1000, seconds: (to - from) / 1000 })
    }
    woven.seconds += seconds
  }
  return woven
}

const REACH = 3.3, LEAD = 0.9, END = 3.4, UNSAID = 1, LATER = 1.4
/** Long enough to read, and never so long that the video waits for a reader. */
const readIn = (words: string) => Math.min(9, 3.5 + words.length / 40)
/** What a laid-out result has to be read, without the addresses and buttons that aren't drawn. */
const wordsOf = (value: unknown): string => typeof value === "string" || typeof value === "number" ? `${value} `
  : value && typeof value === "object" ? Object.entries(value).filter(([key]) => !["is", "as", "url", "button", "buttons"].includes(key)).map(([, one]) => wordsOf(one)).join("") : ""

export type Scene = { at: number; seconds: number } & (
  | { what: "typed"; words: string }
  | { what: "said"; lines: { at: number; who: string; words: string }[] }
  | { what: "reach" } | { what: "film"; file: string } | { what: "result" } | { what: "end" }
)
/** chat: absent where nothing was told after the way to the Mac, and the films then have the whole picture. */
export type Directed = { chat?: ChatLine[]; scenes: Scene[]; calls: Part[]; films: Part[]; seconds: number }

/** Each line of the chat at its moment of the video. A line from a time that was cut out comes with what follows it. */
function beside(told: Told[], asked: string | undefined, places: { from: number; to: number; at: number }[], ends: number): ChatLine[] | undefined {
  const begins = places[0]?.from ?? Infinity, before = told.filter(one => one.at <= begins).map(one => ({ ...one, at: 0, long: 0 }))
  const lines = told.filter(one => one.at > begins).flatMap(one => {
    const place = places.find(place => one.at < place.to)
    return place ? [{ ...one, at: place.at + Math.max(0, one.at - place.from) / 1000 }] : []
  })
  if (!lines.length) return
  const shown = lines.map((one, i) => ({ ...one, long: one.typed ? one.who === "you" ? Math.min(typing(one.words), ends - one.at) : 0 : Math.min((lines[i + 1]?.at ?? ends) - one.at, 0.5 + one.words.length * 0.065) }))
  return [...(asked === undefined || before.some(one => one.words === asked) ? [] : [{ at: 0, long: 0, who: "you" as const, words: asked, typed: true as const }]), ...before, ...shown]
}

/** One video from its opening to its end: the ask, the way to the Mac, the films, what came of it. */
export function directed(woven: Woven, o: { asked: string; result?: string | undefined; found?: Found | undefined; chat?: Told[] }): Directed {
  const out: Directed = { scenes: [], calls: [], films: [], seconds: 0 }
  const isFilm = (piece: Piece) => "film" in piece
  const first = woven.pieces.findIndex(isFilm), last = woven.pieces.findLastIndex(piece => "film" in piece || piece.typed || piece.scenes.some(one => one.who === "You"))
  const add = (scene: Record<string, unknown> & { what: Scene["what"] }, seconds: number) => {
    out.scenes.push({ ...scene, at: out.seconds, seconds } as Scene)
    out.seconds += seconds
  }
  const sound = (piece: Piece, at: number) => {
    const moved = (parts: Part[]) => parts.filter(part => part.at >= piece.at - 1e-6 && part.at < piece.at + piece.seconds - 1e-6).map(part => ({ ...part, at: part.at - piece.at + at }))
    out.calls.push(...moved(woven.calls))
    out.films.push(...moved(woven.films))
  }
  const places: { to: number; from: number; at: number }[] = []
  if (first <= 0) add({ what: "typed", words: o.asked }, 2.1 + Math.min(1.6, 0.3 + o.asked.length * 0.022))
  for (const [i, piece] of woven.pieces.entries()) {
    if (i === first) add({ what: "reach" }, REACH)
    if (i > last) break
    sound(piece, out.seconds)
    if (i >= first) places.push({ from: piece.from, to: piece.from + piece.seconds * 1000, at: out.seconds })
    if ("film" in piece) add({ what: "film", file: piece.film }, piece.seconds)
    else add({ what: "said", lines: piece.scenes }, piece.seconds)
  }
  const chat = beside(o.chat ?? [], first <= 0 ? o.asked : undefined, places, out.seconds)
  if (chat) out.chat = chat
  const after = woven.pieces.slice(last + 1)
  const told = o.found ? wordsOf(o.found.blocks) : o.result
  if (after.length || told) {
    let at = out.seconds + LEAD
    for (const piece of after) {
      sound(piece, at)
      at += piece.seconds
    }
    add({ what: "result" }, Math.max(after.length ? at - out.seconds + UNSAID : 0, told ? LATER + readIn(told) : 0))
  }
  add({ what: "end" }, END)
  return out
}
