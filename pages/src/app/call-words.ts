// What a call's screen says and shows, worked out from its view alone: the word for each state, the time, the rings,
// what a key does, and whether the Mac can hear the page's language. Pure, so that it is tested without a screen.
import type { Call, CallFile, Caption, Voices } from "../../../service/src/contract.ts"

type On = NonNullable<Call>

/** Every state has a word, for whoever doesn't hear the tone or see the rings. */
export const STATE_WORDS: Record<On["state"] | "muted", string> = {
  starting: "Starting", listening: "Listening", heard: "Heard you", thinking: "One moment", speaking: "Speaking", away: "Lost the line. Trying again", muted: "Muted",
}
export const stateWord = (call: Pick<On, "state" | "muted">) => (call.muted && call.state !== "away" ? STATE_WORDS.muted : STATE_WORDS[call.state])

/** "02:14", and "1:02:14" from an hour on. */
export function clock(since: number, now: number): string {
  const all = Math.max(0, Math.floor((now - since) / 1000)), two = (n: number) => String(n).padStart(2, "0")
  const hours = Math.floor(all / 3600), rest = `${two(Math.floor((all % 3600) / 60))}:${two(all % 60)}`
  return hours ? `${hours}:${rest}` : rest
}

/**
 * The rings around the avatar. They follow the loudness of what is played or heard. With reduced motion they stand
 * still: one for listening, two for speaking, and the word says the rest.
 */
export function rings(state: On["state"], level: number, still: boolean): { count: 0 | 1 | 2; scale: number } {
  const count = state === "speaking" ? 2 : state === "listening" || state === "heard" ? 1 : 0
  if (still || !count) return { count, scale: 1 }
  return { count, scale: 1 + Math.min(1, Math.max(0, level) * 4) * 0.35 }
}

/** What a key does on the call's page. In a box all of them are only letters. */
export function keyOf(key: string, o: { typing: boolean; hold: boolean; modified?: boolean }): "mute" | "hold" | "close" | undefined {
  if (o.modified) return
  if (key === "Escape") return "close" // the page closes. The call goes on
  if (o.typing) return
  if (key === "m" || key === "M") return "mute"
  if (key === " " && o.hold) return "hold"
}

/** The sentence shown large: the newest that isn't a draft of somebody else's. */
export const lastSaid = (captions: Caption[]): Caption | undefined => captions.at(-1)

/** While a call is on, a screen reader is given only what Pact doesn't say itself, so that two voices never talk at once. */
export const announced = (caption: Caption | undefined, here: boolean): string => (!caption || (here && caption.who === "pact") ? "" : `${caption.name}: ${caption.words}`)

export const languageOf = (tag: string) => tag.toLowerCase().split(/[-_]/)[0]!
const named = (language: string) => {
  try { return new Intl.DisplayNames(["en"], { type: "language" }).of(language) ?? language } catch { return language }
}

/** Before a call: whether the Mac can hear the page's language. Nothing is downloaded before the person has said so. */
export function hearing(voices: Pick<Voices, "hears"> | null | undefined, language: string): { ok: true } | { download: string; done?: number } | { cannot: string } {
  if (!voices || !voices.hears.length) return { ok: true } // the Mac hasn't said yet, or has no ears: the call itself says so
  const one = voices.hears.find(hears => hears.language === language)
  if (one?.state === "ready") return { ok: true }
  if (!one || one.state === "none") return { cannot: `Pact can’t hear ${named(language)} yet. You can type, and it can read to you.` }
  return {
    download: `Your Mac needs to download ${named(language)} to understand you. ${one.bytes ? `It is about ${Math.round(one.bytes / 1e6)} MB.` : "Apple doesn’t say how big it is. English takes about 140 MB."}`,
    ...(one.state === "downloading" && { done: one.done ?? 0 }),
  }
}

/** Where a call's sound is while a job's films are at `at`, in seconds, or nothing while that call wasn't on. */
export function callSecond(call: Pick<CallFile, "started" | "seconds"> & { films: { from: number; started: number; seconds: number }[] }, at: number): number | undefined {
  const film = call.films.findLast(one => at >= one.from) ?? call.films[0]
  if (!film) return
  const second = (film.started + (at - film.from) * 1000 - call.started) / 1000
  return second >= 0 && second < call.seconds ? second : undefined
}

/** What "Say yes out loud" says under itself, exactly. */
export const SPOKEN_NOTE = "Pact gives you a new word each time, so a video or a recording can’t say yes for you. Someone in the room with you still could."
