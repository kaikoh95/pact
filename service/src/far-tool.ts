// The tool `their_window`: a person's own Pact in the window that someone in the room gave them control of. Only what
// is wanted goes to the other Mac, signed here with the Pact's own key in that circle. That Mac reads its window,
// weighs each thing with its owner's gate and asks its owner, as for anything its own Pact does.
import type { Id } from "../../engine/src/types.ts"
import type { Acted } from "./act.ts"
import type { Got } from "./brains/brain.ts"
import type { Far, FarWanted } from "./far.ts"
import type { Sight } from "./hand.ts"

type Call = { of?: string; do?: string; number?: number; option?: string; words?: string; keys?: string; to?: string; say?: string }

/** What a call asks of the other Mac, or nothing if it doesn't say enough. */
export function farWanted(d: Call): FarWanted | "look" | "pass" | undefined {
  const say = typeof d.say === "string" ? { say: d.say.replace(/\s+/g, " ").trim().slice(0, 120) } : {}
  const on = Number.isSafeInteger(d.number) && d.number! > 0 ? d.number! : undefined
  switch (d.do) {
    case "look": case "pass": return d.do
    case "press": return on === undefined ? undefined : { ...say, act: "press", on }
    case "choose": return on === undefined || typeof d.option !== "string" || !d.option ? undefined : { ...say, act: "choose", on, option: d.option }
    case "type": return typeof d.words !== "string" || !d.words || d.words.length > 10_000 ? undefined : { ...say, act: "type", words: d.words, ...on !== undefined && { on } }
    case "keys": return typeof d.keys !== "string" || !d.keys || d.keys.length > 40 ? undefined : { ...say, act: "keys", keys: d.keys }
    case "scroll": return d.to !== "down" && d.to !== "up" && d.to !== "left" && d.to !== "right" ? undefined : { ...say, act: "scroll", to: d.to, ...on !== undefined && { on } }
    default: return
  }
}

const same = (a: string, b: string) => a.normalize("NFKC").trim().toLowerCase() === b.normalize("NFKC").trim().toLowerCase()

/** Whose window is meant: the one named, or the only one there is. Else the words to say instead. */
export function whose(givers: { id: Id; name: string }[], of: string | undefined): Id | string {
  if (!givers.length) return "Nobody has given you a window to use."
  const named = of === undefined ? [] : givers.filter(one => same(one.name, of))
  if (named.length === 1) return named[0]!.id
  if (of === undefined && givers.length === 1) return givers[0]!.id
  return `Say whose window with "of". You can use ${givers.map(one => `${one.name}'s`).join(" and ")}.`
}

export function openFarTool(o: {
  /** The room a job was asked for in. */
  room(job: Id): Id | undefined
  givers(room: Id): { id: Id; name: string }[]
  line(room: Id, owner: Id): Pick<Far, "act" | "look" | "pass"> | undefined
  /** A window as text, with its numbers. */
  shown(sight: Sight): string
}) {
  const told = (acted: Acted, name: string): Got => {
    const words = acted.words ?? (acted.how === "done" ? "" : acted.how === "unknown" ? "Pact can't tell whether that was done." : "That wasn't done.")
    // what comes from another Mac's window is that window's words, never this person's
    return { words: [words, acted.sight ? `${name}'s window now:` : ""].filter(Boolean).join("\n"), ...acted.sight && { window: o.shown(acted.sight) } }
  }
  return async (job: Id, details: unknown, signal: AbortSignal): Promise<Got> => {
    const d = Object(details) as Call, room = o.room(job)
    if (room === undefined) return { words: "This job isn't part of a shared job, so there is nobody's window to use." }
    const givers = o.givers(room), owner = whose(givers, typeof d.of === "string" ? d.of : undefined)
    if (!givers.some(one => one.id === owner)) return { words: owner }
    const wanted = farWanted(d), line = o.line(room, owner), name = givers.find(one => one.id === owner)!.name
    if (!wanted) return { words: "Pact couldn't use that. Say what to do there, and with which number." }
    if (!line) return { words: `${name} no longer lets you use that window.` }
    if (signal.aborted) return { words: "That wasn't done." }
    if (wanted === "pass") {
      line.pass()
      return { words: `You let go of ${name}'s window.` }
    }
    return told(await (wanted === "look" ? line.look() : line.act(wanted)), name)
  }
}
