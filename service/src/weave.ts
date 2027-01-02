import type { Found } from "./contract.ts"

/** What was said on a call, and when it began. */
export type CallLine = { who: string; words: string; at: number }
type Film = { file: string; started: number; seconds: number }
type Call = { file: string; started: number; seconds: number; lines?: CallLine[] }
type Part = { file: string; at: number; from: number; seconds: number }
export type Piece = { film: string; at: number; seconds: number } | { scenes: { at: number; who: string; words: string }[]; at: number; seconds: number }
export type Woven = { pieces: Piece[]; calls: Part[]; films: Part[]; seconds: number }

const lasts = (words: string) => 1500 + words.length * 75 // ms to say it, for where nothing tells when it ended
const SHORTEST = 700, TOGETHER = 2000

/** What a call holds of one job: from the words that began it to what was told of its end. Another job's words on the same call are left out. */
export function linesOf(lines: CallLine[], job: { started: number; ended?: number | undefined }): CallLine[] {
  const began = lines.findLastIndex(one => one.who === "You" && one.at <= job.started)
  const first = began >= 0 ? began : lines.findIndex(one => one.at > job.started)
  if (first < 0) return []
  const next = job.ended === undefined ? -1 : lines.findIndex((one, i) => i > first && one.who === "You" && one.at > job.ended!)
  return lines.slice(first, next < 0 ? undefined : next)
}

/** The order of one video in the order things happened: every film as it is, and a picture of what was said wherever a call goes on without one. */
export function weaving(films: Film[], calls: Call[], job: { started: number; ended?: number | undefined }): Woven {
  const shots = films.map(film => ({ film, from: film.started, to: film.started + film.seconds * 1000 })).sort((a, b) => a.from - b.from)
  const spans: { from: number; to: number; call: Call; lines: CallLine[] }[] = []
  for (const call of calls) {
    const ends = call.started + call.seconds * 1000, lines = linesOf(call.lines ?? [], job)
    for (const [i, line] of lines.entries()) {
      let pieces = [{ from: Math.max(call.started, line.at - 200), to: Math.min(ends, line.at + lasts(line.words), (lines[i + 1]?.at ?? Infinity) - 200) }]
      for (const shot of shots) pieces = pieces.flatMap(one => shot.to <= one.from || shot.from >= one.to ? [one] : [{ from: one.from, to: shot.from }, { from: shot.to, to: one.to }].filter(left => left.to > left.from))
      for (const { from, to } of pieces) {
        const before = spans.at(-1)
        if (before?.call === call && from - before.to < TOGETHER && !shots.some(shot => shot.from < from && shot.to > before.to)) {
          before.to = to
          before.lines.push(line)
        } else spans.push({ from, to, call, lines: [line] })
      }
    }
  }
  const all = [...shots, ...spans.filter(span => span.to - span.from >= SHORTEST)].sort((a, b) => a.from - b.from)
  const woven: Woven = { pieces: [], calls: [], films: [], seconds: 0 }
  for (const one of all) {
    const at = woven.seconds, seconds = "film" in one ? one.film.seconds : (one.to - one.from) / 1000
    if ("film" in one) {
      woven.pieces.push({ film: one.film.file, at, seconds })
      woven.films.push({ file: one.film.file, at, from: 0, seconds })
    } else woven.pieces.push({ at, seconds, scenes: one.lines.map(line => ({ at: Math.max(0, (line.at - one.from) / 1000), who: line.who, words: line.words })) })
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
export type Directed = { scenes: Scene[]; calls: Part[]; films: Part[]; seconds: number }

/** One video from its opening to its end: the ask, the way to the Mac, the films, what came of it. */
export function directed(woven: Woven, o: { asked: string; result?: string | undefined; found?: Found | undefined }): Directed {
  const out: Directed = { scenes: [], calls: [], films: [], seconds: 0 }
  const isFilm = (piece: Piece) => "film" in piece
  const first = woven.pieces.findIndex(isFilm), last = woven.pieces.findLastIndex(isFilm)
  const add = (scene: Record<string, unknown> & { what: Scene["what"] }, seconds: number) => {
    out.scenes.push({ ...scene, at: out.seconds, seconds } as Scene)
    out.seconds += seconds
  }
  const sound = (piece: Piece, at: number) => {
    const moved = (parts: Part[]) => parts.filter(part => part.at >= piece.at - 1e-6 && part.at < piece.at + piece.seconds - 1e-6).map(part => ({ ...part, at: part.at - piece.at + at }))
    out.calls.push(...moved(woven.calls))
    out.films.push(...moved(woven.films))
  }
  if (first <= 0) add({ what: "typed", words: o.asked }, 2.1 + Math.min(1.6, 0.3 + o.asked.length * 0.022))
  for (const [i, piece] of woven.pieces.entries()) {
    if (i === first) add({ what: "reach" }, REACH)
    if (i > last) break
    sound(piece, out.seconds)
    if ("film" in piece) add({ what: "film", file: piece.film }, piece.seconds)
    else add({ what: "said", lines: piece.scenes }, piece.seconds)
  }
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
