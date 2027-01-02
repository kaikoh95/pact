import { limits } from "../../../engine/src/limits.ts"
import type { Call, CallFile, Caption, Voices } from "../../../service/src/contract.ts"

type On = NonNullable<Call>

export const STATE_WORDS: Record<On["state"] | "muted", string> = {
  starting: "Starting", listening: "Listening", heard: "Heard you", thinking: "One moment", speaking: "Speaking", away: "Reconnecting…", muted: "Muted",
}
export const stateWord = (call: Pick<On, "state" | "muted">) => (call.muted && call.state !== "away" ? STATE_WORDS.muted : STATE_WORDS[call.state])

export function clock(since: number, now: number): string {
  const all = Math.max(0, Math.floor((now - since) / 1000)), two = (n: number) => String(n).padStart(2, "0")
  const hours = Math.floor(all / 3600), rest = `${two(Math.floor((all % 3600) / 60))}:${two(all % 60)}`
  return hours ? `${hours}:${rest}` : rest
}

/** A device whose clock is off never counts past the whole wait. */
export const overWords = (ends: number, now: number): string => `Say more, or the call ends in ${Math.min(limits.call.overSeconds, Math.max(0, Math.ceil((ends - now) / 1000)))} s.`

export function rings(state: On["state"], level: number, still: boolean): { count: 0 | 1 | 2; scale: number } {
  const count = state === "speaking" ? 2 : state === "listening" || state === "heard" ? 1 : 0
  if (still || !count) return { count, scale: 1 }
  return { count, scale: 1 + Math.min(1, Math.max(0, level) * 4) * 0.35 }
}

export function keyOf(key: string, o: { typing: boolean; hold: boolean; modified?: boolean }): "mute" | "hold" | undefined {
  if (o.modified) return
  if (o.typing) return
  if (key === "m" || key === "M") return "mute"
  if (key === " " && o.hold) return "hold"
}

export const lastSaid = (captions: Caption[]): Caption | undefined => captions.at(-1)

export const announced = (caption: Caption | undefined, here: boolean): string => (!caption || caption.draft || (here && caption.who === "pact") ? "" : `${caption.name}: ${caption.words}`)

export const languageOf = (tag: string) => tag.toLowerCase().split(/[-_]/)[0]!
export const pageLanguage = () => languageOf(document.documentElement.lang || navigator.language || "en")
const named = (language: string) => {
  try { return new Intl.DisplayNames(["en"], { type: "language" }).of(language) ?? language } catch { return language }
}

/** Hearing is Apple's own, which came with macOS 26. */
export const needs26 = (mac: string) => `Pact’s voice needs macOS 26 or newer. On ${mac} you can type, and Pact answers on the screen.`

export function hearing(voices: Pick<Voices, "hears" | "old"> | null | undefined, language: string, mac: string): { ok: true } | { download: string; done?: number } | { cannot: string } {
  if (voices?.old) return { cannot: needs26(mac) }
  if (!voices || !voices.hears.length) return { ok: true }
  const one = voices.hears.find(hears => hears.language === language)
  if (one?.state === "ready") return { ok: true }
  if (!one || one.state === "none") return { cannot: `Pact can’t hear ${named(language)} yet. You can type, and it can read to you.` }
  return {
    download: `${mac} needs to download ${named(language)} to understand you. ${one.bytes ? `It is about ${Math.round(one.bytes / 1e6)} MB.` : "Apple doesn’t say how big it is. English takes about 140 MB."}`,
    ...(one.state === "downloading" && { done: one.done ?? 0 }),
  }
}

export function mouth(level: number, still: boolean): number {
  if (!(level > 0.004)) return 0
  return still ? 1 : Math.min(1, 0.25 + level * 6)
}

export const MOUTH_AT = { fire: { x: 0.5, y: 0.556, w: 0.066 }, water: { x: 0.5, y: 0.594, w: 0.066 }, grass: { x: 0.502, y: 0.426, w: 0.052 } } as const

export function filmSecond(call: Pick<CallFile, "started"> & { films: { from: number; started: number; seconds: number }[] }, second: number): number | undefined {
  const at = call.started + second * 1000
  const film = call.films.find(one => at >= one.started && at < one.started + one.seconds * 1000)
  return film && film.from + (at - film.started) / 1000
}

export const movedWords = (on: string, mine?: string) =>
  mine !== undefined && on === mine ? "Your call is still on." : `Your call moved to ${on === "mac" ? "your Mac" : "another device"}.`

export const KEEP_OPEN = "Keep Pact open while you talk."
export const HEARS_ITSELF = "Pact hears itself. Headphones help."
export const TOOK_MICROPHONE = "Your phone took the microphone"

type PhoneSound = { hidden: boolean; told: boolean; keepOpen: boolean; taken: boolean }
export const phoneStart: PhoneSound = { hidden: false, told: false, keepOpen: false, taken: false }
export function phoneSound(state: PhoneSound, event: "hidden" | "shown" | "taken" | "on" | "read"): PhoneSound {
  if (event === "hidden") return { ...state, hidden: true }
  if (event === "shown") return state.hidden ? { ...state, hidden: false, keepOpen: !state.told, told: true } : state
  if (event === "taken") return { ...state, taken: true }
  if (event === "on") return { ...state, taken: false }
  return { ...state, keepOpen: false }
}

export function callSecond(call: Pick<CallFile, "started" | "seconds"> & { films: { from: number; started: number; seconds: number }[] }, at: number): number | undefined {
  const film = call.films.findLast(one => at >= one.from) ?? call.films[0]
  if (!film) return
  const second = (film.started + (at - film.from) * 1000 - call.started) / 1000
  return second >= 0 && second < call.seconds ? second : undefined
}

export const SPOKEN_NOTE = "Pact gives you a new word each time, so a video or a recording can’t say yes for you. Someone in the room with you still could."
