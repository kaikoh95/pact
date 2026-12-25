// A call with their own Pact. Sound comes from one window, PactVoice turns it into words and words into sound, and
// this decides nothing that a press couldn't: all it does to a job goes through the same handlers as a press.
import { mkdirSync, renameSync } from "node:fs"
import { callName } from "./call-files.ts"
import { ringsOf } from "./call-rings.ts"
import { freeFile, roomNeeded, type Room } from "./recordings.ts"
import { answerTo, openAloud, reading, type Line } from "./aloud.ts"
import type { Call, Caption, Commands, Job, Question } from "./contract.ts"
import type { RoomCalls } from "./room-call.ts"
import { heardCounts, openSpokenYes, SIGNED_WITHIN } from "./spoken.ts"
import { newId } from "./keys.ts"
import { hideText } from "./private-fields.ts"
import { meant, ownWords, wordsFor, type Meant } from "./phrases.ts"
import { en } from "./phrases/en.ts"
import { readPacket, writePacket } from "./sound.ts"
import { openTurns, type Turn } from "./turns.ts"
import { CANT_HEAR, type FromVoice, type Voice } from "./voice.ts"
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
const YES_SHOWS = 2000 // a spoken yes shows this long, with Not now, before it counts
const TAIL = 2000 // in a room, a voice is sent on for this long after it was last heard
const BEFORE = 15 // and these many packets from before it was noticed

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
  record?: { on(): boolean; folder: string; room: Room; first?(): boolean; title?(job: string): string | undefined }
  /** For a test: when each thing happened. No words. */
  timing?(what: string): void
  speed?(): number // how fast Pact speaks: 0.8, 1, 1.25 or 1.5
  /** A yes out loud. covers: the person lets a spoken yes answer this question. yes: answers it, as a press would. */
  spoken?: { covers(question: Question): boolean; yes(question: string): Promise<void>; pick?(below: number): number }
  rooms?: Pick<RoomCalls, "join">
  /** A call's sound file is whole: where it is, and the jobs the call was about. */
  recorded?(file: { file: string; started: number; seconds: number; bytes: number; jobs: string[] }): void
  turns?: typeof openTurns // for a test: turns that are told, not heard
}) {
  type One = ReturnType<typeof begin>
  let one: One | undefined

  o.views.provide("call", () => (one ? one.view() : null))

  function begin(who: string, ear: Ear, job: string | undefined, hold: boolean, room?: string, asked?: string) {
    const language = asked ?? o.language?.() ?? "en"
    const words = wordsFor(language) ?? en, say = words.call
    const id = newId(), since = o.now()
    const captions: Caption[] = []
    let state: Call extends infer C ? C extends { state: infer S } ? S : never : never = "starting"
    let ready = false, muted = false, note: string | undefined, talking = false
    let toPact = false // in a room: what they say now is for their Pact
    let silent = false // PactVoice can't be had: what Pact says is on the screen only
    let quiet = false // they said "Quiet.": nothing is said until they speak to Pact again. Questions still show
    let drafted: Caption | undefined // what is heard just now, in words that can still change. Only for showing
    let saying: Saying | undefined, spoken = 0, number = 0
    let lastSaid = "", interrupted: Saying["line"] | undefined
    let echoes = 0, barge = true // whether a voice silences Pact
    let during: string | undefined // what Pact was saying when this voice began
    let someone = false, quietSince = 0 // whether someone talks now, and when they stopped
    const stretches = new Map<number, string | undefined>() // the words of each stretch, once they are written down
    let turn: { ids: number[]; done: boolean; acted: boolean; began: number; ended: number; own?: string | undefined } | undefined
    let sorry = -AGAIN_SORRY
    let seen: Job | undefined, unwatch: (() => void) | undefined
    // A question is read with its word, where a spoken yes may answer it. Never in a room.
    const yes = o.spoken && room === undefined ? openSpokenYes({ now: o.now, ...(o.spoken.pick && { pick: o.spoken.pick }) }) : undefined
    const reads = new Map<string, string>() // what a reading says, and the question it is of
    let heardYes: { question: string; until: number } | undefined
    const read = (question: Question) => {
      const word = yes && question.kind === "yes" && o.spoken!.covers(question) ? yes.ask(question.id) : undefined
      const words = reading(question, word ? { word } : "press", who === "mac" ? "mac" : "phone", language)
      reads.set(words, question.id)
      return words
    }
    let aloud = openAloud({ now: o.now, language, on: who === "mac" ? "mac" : "phone", read })
    const jobsOn = new Set<string>() // every job this call was about, for its sound file
    let file: string | undefined, named = false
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
      const id = newId()
      if (from === "you") drafted = undefined
      captions.push({ id, who: from, name: from === "you" ? "You" : "Pact", words: text, at: o.now() })
      captions.splice(0, captions.length - CAPTIONS)
      changed()
      return id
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
        leg?.recording(false)
        return changed()
      }
      if (!recording) {
        mkdirSync(o.record.folder, { recursive: true, mode: 0o700 })
        // Named by its job, as a film is. A call that began before there was one gets its name when it ends.
        named = job !== undefined
        voice.say({ record: file = freeFile(o.record.folder, callName(since, job === undefined ? undefined : o.record.title?.(job) ?? ""), ".m4a") })
        recording = true
        leg?.recording(true)
        changed()
      }
      after("room", LOOKS_AT_DISK, () => void keepRoom())
    }

    // ---------- Pact speaking ----------

    const playing = () => !!saying && (!saying.whole || saying.first === undefined || o.now() < saying.first + saying.packets * PACKET)

    // In a room one Pact speaks at a time, and never over a person: each waits for a quiet second and its place.
    const waits: Saying["line"][] = []
    function speak(line: Saying["line"]) {
      if (!leg) return speakNow(line)
      waits.push(line)
      turnOf()
    }
    function turnOf() {
      if (over || !waits.length || playing()) return
      const wait = leg!.wait()
      if (wait > 0) return after("turn", wait, turnOf)
      speakNow(waits.shift()!)
    }

    function speakNow(line: Saying["line"]) {
      if (silent) {
        lastSaid = line.words
        aloud.said(line as Line)
        const id = caption("pact", line.words)
        leg?.said(id, line.words, true)
        return after("next", 0, next)
      }
      saying = { id: ++spoken, line, packets: 0, whole: false }
      lastSaid = line.words
      voice.say({ speak: saying.id, words: line.words, language, speed: o.speed?.() ?? 1 })
      aloud.said(line as Line)
      const id = caption("pact", line.words)
      leg?.said(id, line.words, true)
      show("speaking")
    }

    function hush() {
      if (!saying) return
      voice.say({ hush: true })
      // three times, because one can be lost
      const quiet = writePacket({ voice: 0, number: number++, opus: new Uint8Array(0) })
      for (let times = 0; times < 3; times++) ear.speak(quiet)
      leg?.pact(number, new Uint8Array(0))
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
      if (quiet) return
      const line = aloud.next()
      // To a room, a Pact only answers its own person and reads out what is asked.
      if (line && (!leg || line.why === "question")) speak(line)
      else if (leg) turnOf()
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
      leg?.pact(number, opus)
      ear.speak(writePacket({ voice: 0, number: number++, opus, ...(saying.before && { before: saying.before }) }))
      saying.before = opus
    }

    function heardFrom(message: FromVoice) {
      // The file is whole only after the call has ended.
      if ("recorded" in message && file !== undefined) {
        // Pact may be closing by now. A file that can't be written down is still in the folder.
        try {
          const [first] = jobsOn
          if (!named && first !== undefined && o.record) {
            const to = freeFile(o.record.folder, callName(since, o.record.title?.(first) ?? ""), ".m4a")
            renameSync(file, to)
            file = to
          }
          o.recorded?.({ file, ...message.recorded, jobs: [...jobsOn] })
        } catch (error) {
          console.error(`Pact couldn't write down a call's sound file: ${error instanceof Error ? error.name : "unknown"}`)
        }
        file = undefined
      }
      if (over) return
      if ("ready" in message) {
        ready = true
        show("listening")
        const doing = seen?.state === "working" ? seen.line : undefined
        speak({ words: o.record?.on() && o.record.first?.() ? `${say.hi(doing)} ${say.recorded}` : say.hi(doing), why: "asked" })
      } else if ("spoken" in message && saying?.id === message.spoken) {
        saying.whole = true
        const question = reads.get(saying.line.words)
        if (question !== undefined) yes?.read(question, (saying.first ?? o.now()) + saying.packets * PACKET)
        after("next", Math.max(0, (saying.first ?? o.now()) + saying.packets * PACKET - o.now()), next)
      } else if ("draft" in message) {
        // A draft is only for showing: nothing is done on words that can still change.
        const words = hideText(message.draft).trim()
        if (!words || !(someone || (turn && !turn.done))) return
        drafted = { id: drafted?.id ?? newId(), who: "you", name: "You", words, at: o.now(), draft: true }
        changed()
      } else if ("heard" in message) {
        stretches.set(message.heard, message.words)
        turns.words(message.heard, message.words)
        understand()
      } else if ("failed" in message) {
        note = message.failed
        if (/record/i.test(message.failed)) { recording = false; leg?.recording(false) }
        // Without ears and mouth the call goes on with words on the screen: what is typed is answered there.
        if (message.failed === CANT_HEAR || !ready) {
          const first = !ready
          ready = silent = true
          saying = undefined
          if (state === "starting" || state === "speaking") state = "listening"
          if (first) speak({ words: say.hi(seen?.state === "working" ? seen.line : undefined), why: "asked" })
        }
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
        if (drafted) { drafted = undefined; changed() }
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
      const answered = yes?.hear({ words: heard, language, began: turn.began, muted })
      if (answered) {
        turn.acted = turn.done = true
        interrupted = undefined
        caption("you", hideText(heard))
        const question = seen?.questions.find(one => one.id === (answered === "press" ? yes!.current()?.question : answered.question)) ?? seen?.questions[0]
        if (answered === "press" || !question) return answer(question ? say.pressIt(question.yes, who === "mac" ? "mac" : "phone") : say.sorry)
        // It shows for a moment, with Not now. Then it counts as a press would, if that question is still the one asked.
        heardYes = { question: question.id, until: o.now() + YES_SHOWS }
        // On the Mac the service signs it. A phone signs it with its own key, once it has shown: until then it waits.
        if (who === "mac") after("yes", YES_SHOWS, () => {
          heardYes = undefined
          changed()
          void o.spoken!.yes(question.id).catch(error => answer(error instanceof Sorry ? error.message : say.failed))
        })
        else after("yes", YES_SHOWS + SIGNED_WITHIN, () => {
          heardYes = undefined
          changed()
          answer(say.pressIt(question.yes, "phone"))
        })
        return changed()
      }
      // In a room, what they say is for the others unless they hold the button for their Pact.
      if (leg && !toPact) {
        if (!turn.done) return
        turn.acted = true
        const said = hideText(heard)
        return void leg.said(caption("you", said), said, false)
      }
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
      const mine = caption("you", hideText(heard))
      leg?.said(mine, hideText(heard), false)
      void act(what, hideText(heard)).catch(error => answer(error instanceof Sorry ? error.message : say.failed))
    }

    function echo() {
      drafted = undefined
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
      quiet = what === "quiet" // anything else they say is speaking to Pact again
      if (heardYes && (what === "no" || what === "stop" || what === "wait")) notNow()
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
        if (what === "yes" && question) {
          // A yes alone is never enough. With a word it can be said: the word is English, as the trial's were.
          const word = yes?.current()
          return answer(word?.question === question.id ? `Say: yes, ${word.word}.` : say.pressIt(question.yes, who === "mac" ? "mac" : "phone"))
        }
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

    function notNow() {
      drop("yes")
      heardYes = undefined
      changed()
    }

    function follow(next: string) {
      unwatch?.()
      job = next
      jobsOn.add(next)
      seen = undefined
      unwatch = o.views.watch(`job/${next}`, 0, (_, value) => {
        const now = value as Job | null
        if (!now || over) return
        aloud.job(seen, now)
        if (seen && now.chat.length > seen.chat.length) drop("still")
        // A question that is no longer asked has no word, and a yes that was heard for it counts for nothing.
        const word = yes?.current()
        if (word && !now.questions.some(one => one.id === word.question)) yes!.gone(word.question)
        if (heardYes && !now.questions.some(one => one.id === heardYes!.question)) notNow()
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
      if (!leg) return
      // To the room only while they speak and a little after, with what came just before the voice was noticed.
      if (someone || o.now() < quietSince + TAIL) {
        for (const [n, opus] of before.splice(0)) leg.voice(n, opus)
        leg.voice(got.number, got.opus)
      } else {
        before.push([got.number, got.opus.slice()])
        before.splice(0, before.length - BEFORE)
      }
    }
    const before: [number: number, opus: Uint8Array][] = []

    // The others in a room: their sound goes to the page as it is, and into this Mac's own recording.
    const leg = room === undefined ? undefined : o.rooms?.join(room, {
      packet(bytes, person) {
        if (over) return
        const got = readPacket(bytes)
        if (!got) return
        ear.speak(bytes)
        if (got.opus.length) voice.packet(got.voice, got.number, got.opus)
        // Never over a person: what Pact was saying waits for its turn again.
        if (person && got.opus.length && saying && playing()) {
          waits.unshift(saying.line)
          hush()
          after("turn", leg!.wait(), turnOf)
        }
      },
      said(one) {
        if (over) return
        captions.push(one)
        captions.splice(0, captions.length - CAPTIONS)
        changed()
      },
      changed,
    }, false)
    if (room !== undefined && !leg) throw new Sorry("Join that shared job first.")

    const turns = (o.turns ?? openTurns)({ model: o.model, turn: turned })
    const voice = o.voice({ heard: heardFrom, samples: (from, _, samples) => { if (from === 0 && !over) turns.hear(samples) }, packet: sounds })

    function end() {
      if (over) return
      over = true
      for (const off of timers.values()) off()
      timers.clear()
      unwatch?.()
      turns.close()
      leg?.leave()
      if (recording) voice.say({ recordEnd: true })
      ear.call(false)
      ear.listen(() => {})
      if (one === self) one = undefined
      changed()
      return voice.close()
    }

    const self = {
      id, who, follow,
      /** A phone has signed the yes that was heard. True once, and only for the window the call is on. */
      signs(from: string, question: string): boolean {
        if (!heardCounts(heardYes, who, from, question, o.now())) return false
        notNow()
        return true
      },
      /** A signed yes out loud wasn't enough: the question is still there, for a press. */
      press(question: string) {
        const asked = seen?.questions.find(one => one.id === question)
        if (asked) answer(say.pressIt(asked.yes, who === "mac" ? "mac" : "phone"))
      },
      on: (other: Ear) => other === ear,
      end,
      /** Its window has closed. The job goes on, and the call ends unless a window takes it up again. */
      lost() {
        show("away")
        after("end", AWAY, () => end())
      },
      view: (): Call => ({
        id, since, language, on: who, state: job && o.jobs.typing(job) ? "listening" : state, muted, hold, talking: leg ? toPact : talking, captions: drafted ? [...captions, drafted] : captions, recording,
        ...(job !== undefined && { job }),
        ...(room !== undefined && { room, people: leg!.people() }),
        ...(yes?.current() && { word: yes.current()! }),
        ...(heardYes && { heard: heardYes }),
        ...(job !== undefined && o.jobs.typing(job) ? { note: say.notListening } : note !== undefined && { note }),
      }),
      set(details: Commands["onCall"][0]) {
        if (details.muted !== undefined) muted = details.muted
        if (details.pressed !== undefined && hold) { talking = details.pressed; turns.press(details.pressed) }
        if (details.hold !== undefined) hold = details.hold
        if (details.talking !== undefined && leg) toPact = details.talking === true
        if (details.notNow) notNow()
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
        async call({ job, hold, room, language }: Commands["call"][0]) {
          if ((job !== undefined && typeof job !== "string") || (room !== undefined && typeof room !== "string")) throw invalid()
          if (language !== undefined && (typeof language !== "string" || !/^[a-z]{2,3}$/.test(language))) throw invalid()
          if (one) {
            if (!one.on(ear)) one.move(who, ear)
            else if (job !== undefined) one.follow(job) // what they typed during the call became a job: the call is about it now
          } else one = begin(who, ear, job, hold === true, room, language)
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
    /** Whether the call on this browser heard a yes to this question that it may now sign as spoken. True once. */
    signs: (from: string, question: string) => one?.signs(from, question) ?? false,
    press: (question: string) => one?.press(question),
    /** The Mac sleeps: the call ends as a lost line does, and nothing starts it again on waking. */
    slept() {
      void one?.end()
    },
    /** What the layer over the work window shows of a call: rings on the avatar. */
    stage: (): "listening" | "speaking" | undefined => one ? ringsOf(one.view()!) : undefined,
    async close() {
      await one?.end()
    },
  }
}
export type Calls = ReturnType<typeof openCalls>
