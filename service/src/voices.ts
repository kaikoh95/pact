// What the Mac can hear and speak, and how the person likes their calls: how fast Pact speaks, whether the microphone
// listens only while a button is held, and what a yes out loud may answer. Kept on this Mac only.
import type { Commands, Hearing, Voices } from "./contract.ts"
import { Sorry } from "./line.ts"
import type { Private } from "./private.ts"
import { spokenShape, type Spoken } from "./spoken.ts"
import type { Views } from "./views.ts"
import type { FromVoice, Voice } from "./voice.ts"

export type VoiceKept = { speed: Voices["speed"]; hold: boolean; spoken?: Spoken; told?: true } // told: the first call has said that it is recorded
declare module "./private.ts" {
  interface Kinds { voice: VoiceKept }
}

const SPEEDS = [0.8, 1, 1.25, 1.5]
const invalid = () => new Sorry("Pact couldn't use that. Check what you entered and try again.")

export function openVoices(o: {
  private: Private; views: Views
  /** PactVoice, which is asked and let go again: nothing of it runs while nobody calls or looks. */
  voice(listener: { heard(message: FromVoice): void }): Pick<Voice, "say" | "close">
}) {
  let hears: Hearing[] = [], speaks: Voices["speaks"] = []
  let asked = false
  const loading = new Set<string>()
  const kept = (): VoiceKept => o.private.get("voice", "voice") ?? { speed: 1, hold: false }
  const changed = () => o.views.changed("voices")

  /** Asks once what this Mac hears and speaks. It only looks: nothing is downloaded or reserved by it. */
  function look() {
    asked = true
    const voice = o.voice({
      heard(message) {
        if ("voices" in message) ({ hears, speaks } = message.voices)
        else if (!("failed" in message)) return
        changed()
        void voice.close()
      },
    })
    voice.say({ languages: true })
  }

  o.views.provide("voices", (): Voices => {
    if (!asked) look()
    const { speed, hold, spoken } = kept()
    return {
      hears: hears.map(one => loading.has(one.language) && one.state !== "ready" ? { ...one, state: "downloading" as const } : one), speaks,
      speed, hold, ...(spoken && { spoken }),
    }
  })

  const handlers = {
    async voice(details: Commands["voice"][0]) {
      const { speed, hold, spoken } = Object(details) as Commands["voice"][0]
      if ((speed !== undefined && !SPEEDS.includes(speed)) || (hold !== undefined && typeof hold !== "boolean")) throw invalid()
      if (spoken !== undefined && spoken !== null && !spokenShape(spoken)) throw invalid()
      const { spoken: before, ...rest } = kept()
      const next = spoken === undefined ? before : spoken ?? undefined
      o.private.put("voice", "voice", { ...rest, ...(speed !== undefined && { speed }), ...(hold !== undefined && { hold }), ...(next && { spoken: next }) })
      changed()
    },
    /** The Mac downloads a language, for all its apps. Only because the person asked. */
    async hearIn({ language }: Commands["hearIn"][0]) {
      if (typeof language !== "string" || !/^[a-z]{2,3}$/.test(language)) throw invalid()
      if (loading.has(language)) return
      loading.add(language)
      changed()
      const done = () => {
        loading.delete(language)
        void voice.close()
        look()
      }
      const voice = o.voice({
        heard(message) {
          if ("failed" in message || ("loading" in message && message.done >= 1)) return done()
          if (!("loading" in message)) return
          hears = hears.map(one => one.language === language ? { ...one, done: message.done } : one)
          changed()
        },
      })
      voice.say({ load: language })
    },
  }

  return {
    handlers,
    speed: () => kept().speed,
    hold: () => kept().hold,
    spoken: () => kept().spoken,
    /** True once: the first recorded call says that it is. */
    firstRecorded(): boolean {
      const now = kept()
      if (now.told) return false
      o.private.put("voice", "voice", { ...now, told: true })
      return true
    },
  }
}
export type VoiceSettings = ReturnType<typeof openVoices>
