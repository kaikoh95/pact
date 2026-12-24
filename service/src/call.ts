// A call with their own Pact. Sound comes from one window, PactVoice turns it into words and words into sound, and
// this decides nothing that a press couldn't: all it does to a job goes through the same handlers as a press.
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { roomNeeded, type Room } from "./recordings.ts"
import { answerTo, openAloud, type Line } from "./aloud.ts"
import type { Call, Caption, Commands, Job } from "./contract.ts"
import { newId } from "./keys.ts"
import { hideText } from "./private-fields.ts"
import { meant, ownWords, wordsFor, type Meant } from "./phrases.ts"
import { en } from "./phrases/en.ts"
import { readPacket, writePacket } from "./sound.ts"
import { openTurns, type Turn } from "./turns.ts"
import type { FromVoice, Voice } from "./voice.ts"
import { Sorry } from "./line.ts"
import type { Views } from "./views.ts"

const PACKET = 20 // ms of sound in one
const AGAIN_SORRY = 20_000 // "Sorry?" comes at most this often
const ASKS_AGAIN = 6000 // without an answer, Pact says once what it is doing
const AFTER_SOMEONE = 1000 // Pact never begins while someone talks or in the second after
const AWAY = 60_000 // without the page, the call has ended
const GONE_QUIET = 10_000 // without a packet, the line is taken to be gone
const IDLE = 120_000, STILL_THERE = 30_000 // nobody talks and nothing runs
const CAPTIONS = 50
const LOOKS_AT_DISK = 10_000

/** The window a call is on: what viewing.ts gives for it. */
export type Ear = {
  call(on: boolean): void
  speak(packet: Uint8Array): void
  listen(take: (packet: Uint8Array) => void): void
}

export type CallJobs = {
  handlers: {
    ask(details: Commands["ask"][0]): Promise<{ job: string }>
    answer(details: Commands["answer"][0]): Promise<void>
    take(details: { job: string }): Promise<void>
    back(details: { job: string }): Promise<void>
    stop(details: { job: string }): Promise<void>
  }
  /** What was said on a call: as `say`, and the AI is told that a word may be wrong. Says which job, if a new one. */
  spoke(job: string | undefined, words: string): Promise<{ job: string } | void>
  /** Whether they are typing something private into the job's window. */
  typing(job: string): boolean
}

type Saying = {
  id: number; line: Line | { words: string; why: "asked" }
  first?: number; packets: number; whole: boolean // when its first packet left, how many have, and whether all have
  before?: Uint8Array
}

export function openCalls(o: {
  jobs: CallJobs; views: Views
  voice(listener: { heard(message: FromVoice): void; samples(voice: number, number: number, samples: Int16Array): void; packet(body: Uint8Array): void }): Voice
  model: string // Silero's
  now(): number
  later(ms: number, done: () => void): () => void
  language?(): string
  /** Where a call's sound is kept, if the person has recording on. */
  record?: { on(): boolean; folder: string; room: Room; first?(): boolean }
  /** For a test: when each thing happened. No words. */
  timing?(what: string): void
}) {
  type One = ReturnType<typeof begin>
  let one: One | undefined

  o.views.provide("call", () => (one ? one.view() : null))

  function begin(who: string, ear: Ear, job: string | undefined, hold: boolean) {
    const language = o.language?.() ?? "en"
    const words = wordsFor(language) ?? en, say = words.call
    const id = newId(), since = o.now()
    const captions: Caption[] = []
    let state: Call extends infer C ? C extends { state: infer S } ? S : never : never = "starting"
    let ready = false, muted = false, note: string | undefined, talking = false
    let saying: Saying | undefined, spoken = 0, number = 0
    let lastSaid = "", interrupted: Saying["line"] | undefined
    let echoes = 0, barge = true // whether a voice silences Pact
    let during: string | undefined // what Pact was saying when this voice began
    let someone = false, quietSince = 0 // whether someone talks now, and when they stopped
    const stretches = new Map<number, string | undefined>() // the words of each stretch, once they are written down
    let turn: { ids: number[]; done: boolean; acted: boolean; began: number; ended: number; own?: string | undefined } | undefined
    let sorry = -AGAIN_SORRY
    let seen: Job | undefined, unwatch: (() => void) | undefined
    let aloud = openAloud({ now: o.now, language, on: who === "mac" ? "mac" : "phone" })
    const timers = new Map<string, () => void>()
    let pending = 0 // what was said that still waits to go to the job
    let over = false

    const changed = () => o.views.changed("call")
    const after = (name: string, ms: number, done: () => void) => {
      timers.get(name)?.()
      timers.set(name, o.later(ms, () => { timers.delete(name); if (!over) done() }))
    }
    const drop = (name: string) => { timers.get(name)?.(); timers.delete(name) }
    const show = (next: typeof state) => { if (state !== next) { state = next; changed() } }
    const caption = (from: "you" | "pact", text: string) => {
      captions.push({ id: newId(), who: from, name: from === "you" ? "You" : "Pact", words: text, at: o.now() })
      captions.splice(0, captions.length - CAPTIONS)
      changed()
    }

    // ---------- The recording ----------

    let recording = false
    /** The same rule as for a film: without the room, none is begun, and one that runs is ended. */
    async function keepRoom() {
      if (!o.record?.on()) return
      const { free, total } = await o.record.room(o.record.folder)
      if (over) return
      if (free < roomNeeded(total)) {
        if (recording) voice.say({ recordEnd: true })
        note = recording ? say.roomGone : say.noRoom
        recording = false
        return changed()
      }
      if (!recording) {
        mkdirSync(o.record.folder, { recursive: true, mode: 0o700 })
        const when = new Date(since).toISOString().slice(0, 19).replace("T", " ").replaceAll(":", ".")
        voice.say({ record: join(o.record.folder, `${when} Call.m4a`) })
        recording = true
        changed()
      }
      after("room", LOOKS_AT_DISK, () => void keepRoom())
    }

    // ---------- Pact speaking ----------

    const playing = () => !!saying && (!saying.whole || saying.first === undefined || o.now() < saying.first + saying.packets * PACKET)

    function speak(line: Saying["line"]) {
      saying = { id: ++spoken, line, packets: 0, whole: false }
      lastSaid = line.words
      voice.say({ speak: saying.id, words: line.words, language, speed: 1 })
      aloud.said(line as Line)
      caption("pact", line.words)
      show("speaking")
    }

    function hush() {
      if (!saying) return
      voice.say({ hush: true })
      ear.speak(writePacket({ voice: 0, number: number++, opus: new Uint8Array(0) }))
      saying = undefined
      o.timing?.("hushed")
    }

    /** The next thing worth saying, once there is room for it. */
    function next() {
      if (over || !ready || someone || playing() || (turn && !turn.done)) return
      saying = undefined
      if (state === "speaking") show("listening")
      const wait = quietSince + AFTER_SOMEONE - o.now()
      if (wait > 0) return after("next", wait, next)
      const line = aloud.next()
      if (line) speak(line)
    }

    /** An answer at once, ahead of anything that waits. */
    function answer(words: string) {
      hush()
      speak({ words, why: "asked" })
    }

    function sounds(body: Uint8Array) {
      if (!saying || over) return
      const opus = body.slice(5)
      if (!saying.packets) { saying.first = o.now(); o.timing?.("sound") }
      saying.packets++
      ear.speak(writePacket({ voice: 0, number: number++, opus, ...(saying.before && { before: saying.before }) }))
      saying.before = opus
    }

    function heardFrom(message: FromVoice) {
      if (over) return
      if ("ready" in message) {
        ready = true
        show("listening")
        const doing = seen?.state === "working" ? seen.line : undefined
        speak({ words: o.record?.on() && o.record.first?.() ? `${say.hi(doing)} ${say.recorded}` : say.hi(doing), why: "asked" })
      } else if ("spoken" in message && saying?.id === message.spoken) {
        saying.whole = true
        after("next", Math.max(0, (saying.first ?? o.now()) + saying.packets * PACKET - o.now()), next)
      } else if ("heard" in message) {
        stretches.set(message.heard, message.words)
        turns.words(message.heard, message.words)
        understand()
      } else if ("failed" in message) {
        note = message.failed
        if (/record/i.test(message.failed)) recording = false
        changed()
      }
    }

    // ---------- Someone speaking ----------

    /** The part of the sentence that was playing from half a second before now. */
    function part(): string | undefined {
      if (!saying?.first || !playing()) return
      const all = saying.packets * PACKET, at = o.now() - saying.first
      if (!saying.whole) return saying.line.words
      const words = saying.line.words.split(/(?<=\s)/)
      return words.slice(Math.max(0, Math.floor(words.length * (at - 500) / all))).join("")
    }

    function turned(t: Turn) {
      if (over) return
      if ("began" in t) {
        someone = true
        o.timing?.("voice")
        during = part()
        if (during && barge) {
          interrupted = saying!.line
          hush()
        }
        // Going on within what is left of the second: one turn still.
        turn = turn && !turn.done ? { ...turn, ids: [...turn.ids, t.began], acted: false } : { ids: [t.began], done: false, acted: false, began: o.now(), ended: 0, own: during }
        drop("sorry")
        show("listening")
      } else if ("paused" in t) {
        someone = false
        quietSince = o.now()
        if (!turn) return
        turn.ended = o.now()
        voice.say({ end: t.paused.at(-1)! })
      } else if ("done" in t) {
        if (!turn) return
        turn.done = true
        if (t.done.length > 1) {
          stretches.delete(t.done.at(-1)!)
          voice.say({ again: t.done })
        } else understand()
      } else {
        // A voice, and no words. Pact goes on with what it was saying.
        const short = turn && turn.ended - turn.began < 800
        turn = undefined
        if (interrupted) {
          aloudAgain()
        } else if (short && o.now() - sorry >= AGAIN_SORRY) {
          sorry = o.now()
          speak({ words: say.sorry, why: "asked" })
        } else next()
      }
    }

    function aloudAgain() {
      const line = interrupted!
      interrupted = undefined
      speak(line)
    }

    /** What there is of the turn's words. A phrase is answered at the first pause, anything else waits for the second. */
    function understand() {
      if (!turn || turn.acted) return
      const last = turn.ids.at(-1)!
      // After `again` the whole turn is under its last number. Before that, each stretch has its own.
      const all = turn.done && turn.ids.length > 1 ? [stretches.get(last)] : turn.ids.map(id => stretches.get(id))
      if (all.some(words => words === undefined)) return
      const heard = all.join(" ").trim()
      if (!heard) return
      const asked = !!seen?.questions.length
      const what = meant(heard, language, asked)
      if (!what && !turn.done) {
        show("heard")
        return
      }
      const own = turn.own
      turn.acted = true
      turn.done = true
      if (own && ownWords(heard, own)) return echo()
      echoes = 0
      interrupted = undefined
      o.timing?.("understood")
      caption("you", hideText(heard))
      void act(what, hideText(heard)).catch(error => answer(error instanceof Sorry ? error.message : say.failed))
    }

    function echo() {
      echoes++
      if (echoes >= 2) {
        barge = false
        note = say.hearsItself
        changed()
      }
      // What Pact heard was its own: the sentence it broke off for it is said again.
      if (interrupted) aloudAgain()
    }

    // ---------- What is done about it ----------

    async function act(what: Meant | null, heard: string) {
      const view = seen, running = view && !["done", "stopped", "failed"].includes(view.state)
      if (what && view) {
        if (what === "stop" && running) return await o.jobs.handlers.stop({ job: view.id }), answer(words.stopped)
        if ((what === "wait" || what === "mine") && running) return await o.jobs.handlers.take({ job: view.id }), answer(what === "wait" ? say.waiting : say.yoursNow)
        if (what === "go") {
          if (view.control === "you") return await o.jobs.handlers.back({ job: view.id }), answer(say.goingOn)
          if (view.state === "stopped") return follow((await o.jobs.handlers.ask({ words: heard, after: view.id })).job), answer(say.goingOn)
        }
        if (what === "doing" || what === "price" || what === "why" || what === "left") {
          const told = answerTo(what, view, language)
          if (told) return answer(told)
        }
        const [question] = view.questions
        if (what === "no" && question?.kind === "yes") return await o.jobs.handlers.answer({ question: question.id, yes: false }), answer(say.wont)
        if (what === "yes" && question) return answer(say.pressIt(question.yes, who === "mac" ? "mac" : "phone"))
      }
      if (what === "again") return answer(lastSaid)
      if (what === "quiet") return void hush()
      if (what === "bye") {
        answer(running ? say.byeOn : say.bye)
        return after("bye", 3000, () => end())
      }
      // To the job, or a new one.
      pending++
      try {
        const made = await o.jobs.spoke(view?.id, heard)
        if (made) follow(made.job)
        show("thinking")
        o.timing?.("given")
        answer(say.oneMoment)
        after("still", ASKS_AGAIN, () => { if (seen && !playing() && !someone) speak({ words: answerTo("doing", seen, language)!, why: "asked" }) })
      } finally {
        pending--
      }
    }

    // ---------- The job ----------

    function follow(next: string) {
      unwatch?.()
      job = next
      seen = undefined
      unwatch = o.views.watch(`job/${next}`, 0, (_, value) => {
        const now = value as Job | null
        if (!now || over) return
        aloud.job(seen, now)
        if (seen && now.chat.length > seen.chat.length) drop("still")
        seen = structuredClone(now)
        idle()
        setImmediate(soon)
      })
      changed()
    }
    const soon = () => next()

    function idle() {
      drop("idle")
      drop("gone")
      if (seen && ["working", "asking", "yours"].includes(seen.state)) return
      after("idle", IDLE, () => {
        speak({ words: say.stillThere, why: "asked" })
        after("gone", STILL_THERE, () => end())
      })
    }

    // ---------- The sound that comes ----------

    function packet(bytes: Uint8Array) {
      const got = readPacket(bytes)
      if (!got || over || muted || (talking === false && hold)) return
      if (job && o.jobs.typing(job)) return // nothing of it is heard, written down or recorded
      after("away", GONE_QUIET, () => {
        show("away")
        after("end", AWAY - GONE_QUIET, () => end())
      })
      drop("end")
      if (state === "away") {
        show("listening")
        speak({ words: say.back(seen ? seen.line : undefined), why: "asked" })
      }
      // The one before comes first: PactVoice passes over what it has had.
      if (got.before) voice.packet(0, got.number - 1, got.before)
      voice.packet(0, got.number, got.opus)
    }

    const turns = openTurns({ model: o.model, turn: turned })
    const voice = o.voice({ heard: heardFrom, samples: (from, _, samples) => { if (from === 0 && !over) turns.hear(samples) }, packet: sounds })

    function end() {
      if (over) return
      over = true
      for (const off of timers.values()) off()
      timers.clear()
      unwatch?.()
      turns.close()
      if (recording) voice.say({ recordEnd: true })
      ear.call(false)
      ear.listen(() => {})
      if (one === self) one = undefined
      changed()
      return voice.close()
    }

    const self = {
      id, who,
      on: (other: Ear) => other === ear,
      end,
      /** Its window has closed. The job goes on, and the call ends unless a window takes it up again. */
      lost() {
        show("away")
        after("end", AWAY, () => end())
      },
      view: (): Call => ({
        id, since, language, on: who, state: job && o.jobs.typing(job) ? "listening" : state, muted, hold, talking, captions, recording,
        ...(job !== undefined && { job }),
        ...(job !== undefined && o.jobs.typing(job) ? { note: say.notListening } : note !== undefined && { note }),
      }),
      set(details: Commands["onCall"][0]) {
        if (details.muted !== undefined) muted = details.muted
        if (details.pressed !== undefined && hold) { talking = details.pressed; turns.press(details.pressed) }
        if (details.hold !== undefined) hold = details.hold
        if (details.interrupt) { hush(); interrupted = undefined; show("listening") }
        changed()
      },
      /** The call goes to another window: one call at a time. */
      move(to: string, next: Ear) {
        hush()
        ear.call(false)
        ear.listen(() => {})
        drop("end")
        drop("away")
        self.who = who = to
        ear = next
        ear.call(true)
        ear.listen(packet)
        speak({ words: say.moved, why: "asked" })
      },
    }

    ear.call(true)
    ear.listen(packet)
    if (job !== undefined) follow(job)
    else idle()
    voice.say({ hear: language })
    void keepRoom()
    return self
  }

  const invalid = () => new Sorry("Pact couldn't use that. Check what you entered and try again.")

  return {
    /** What one window may ask about a call. who: "mac", or the paired browser's id. */
    window(who: string, ear: Ear) {
      return {
        async call({ job, hold }: Commands["call"][0]) {
          if (job !== undefined && typeof job !== "string") throw invalid()
          if (one) {
            if (!one.on(ear)) one.move(who, ear)
          } else one = begin(who, ear, job, hold === true)
          o.views.changed("call")
          return { call: one.id }
        },
        async onCall(details: Commands["onCall"][0]) {
          if (one?.on(ear)) one.set(details)
        },
        async hangUp() {
          if (one?.on(ear)) await one.end()
        },
      }
    },
    gone(ear: Ear) {
      if (one?.on(ear)) one.lost()
    },
    async close() {
      await one?.end()
    },
  }
}
export type Calls = ReturnType<typeof openCalls>
