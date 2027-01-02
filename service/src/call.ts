import { mkdirSync, renameSync } from "node:fs"
import { callName } from "./call-files.ts"
import { ringsOf } from "./call-rings.ts"
import { freeFile, roomIn, roomNeeded } from "./recordings.ts"
import { answerTo, openAloud, reading, type Line } from "./aloud.ts"
import type { Call, Caption, Commands, Job, Question } from "./contract.ts"
import type { RoomCalls } from "./room-call.ts"
import type { ForPact, Heard } from "./for-pact.ts"
import { heardCounts, openSpokenYes, SIGNED_WITHIN } from "./spoken.ts"
import { newId } from "./keys.ts"
import { hideText } from "./private-fields.ts"
import { meant, named as saysPact, ownWords, wordsFor, type Meant } from "./phrases.ts"
import { en } from "./phrases/en.ts"
import { readPacket, writePacket } from "./sound.ts"
import { openTurns, type Turn } from "./turns.ts"
import type { CallLine } from "./weave.ts"
import { limits } from "../../engine/src/limits.ts"
import { CANT_HEAR, type FromVoice, type Voice } from "./voice.ts"
import { Sorry } from "./line.ts"
import type { Views } from "./views.ts"

const PACKET = 20 // ms
const AGAIN_SORRY = 20_000
const ASKS_AGAIN = 6000
const AFTER_SOMEONE = 1000
const AWAY = 60_000
const GONE_QUIET = 10_000
const IDLE = 120_000, STILL_THERE = 30_000
const CAPTIONS = 50
const LOOKS_AT_DISK = 10_000
const YES_SHOWS = 2000
const TAIL = 2000
const BEFORE = 15
const NOT_AGAIN = 30_000 // a room that talks on isn't asked about every sentence
const GATHERS = 1200 // what is said in bursts is one thing to ask, not several
const LETS_GO = 450 // the end of the last word is still on its way when the button comes up

export type Ear = {
  call(on: boolean): void
  speak(packet: Uint8Array): void
  listen(take: (packet: Uint8Array) => void): void
}

export type CallJobs = {
  handlers: {
    answer(details: Commands["answer"][0]): Promise<void>
    take(details: { job: string }): Promise<void>
    back(details: { job: string }): Promise<void>
    stop(details: { job: string }): Promise<void>
  }
  spoke(job: string | undefined, words: string): Promise<{ job: string } | void>
  typing(job: string): boolean
}

type Saying = {
  id: number; line: Line | { words: string; why: "asked" }
  first?: number; packets: number; whole: boolean
  before?: Uint8Array
}

export function openCalls(o: {
  jobs: CallJobs; views: Views
  voice(listener: { heard(message: FromVoice): void; samples(voice: number, number: number, samples: Int16Array): void; packet(body: Uint8Array): void }): Voice
  model: string
  now(): number
  later(ms: number, done: () => void): () => void
  record?: { on(): boolean; folder: string; first?(): boolean; title?(job: string): string | undefined }
  speed?(): number
  spoken?: { covers(question: Question): boolean; yes(question: string): Promise<void>; pick?(below: number): number }
  rooms?: Pick<RoomCalls, "join">
  /** Whether words were said to Pact. Nothing when it can't tell, and then they count as said to it. */
  forPact?: { warm(): void; ask(heard: Heard, signal: AbortSignal): Promise<ForPact | undefined> }
  /** A call has ended and all of it is written down. */
  over?(jobs: string[]): void
  recorded?(file: { file: string; started: number; seconds: number; bytes: number; jobs: string[]; lines?: CallLine[] }): void
}) {
  type One = ReturnType<typeof begin>
  let one: One | undefined

  o.views.provide("call", () => (one ? one.view() : null))

  function begin(who: string, ear: Ear, job: string | undefined, hold: boolean, room?: string, asked?: string) {
    const language = asked ?? "en"
    const words = wordsFor(language) ?? en, say = words.call
    const id = newId(), since = o.now()
    const captions: Caption[] = []
    const lines: CallLine[] = [] // all of them, for the job's one video
    let state: Call extends infer C ? C extends { state: infer S } ? S : never : never = "starting"
    let ready = false, muted = false, note: string | undefined, talking = false, open = !hold
    let newest = -1, shift = 0, fresh = false
    let toPact = false
    let silent = false
    let quiet = false
    let drafted: Caption | undefined
    let saying: Saying | undefined, spoken = 0, number = 0
    let lastSaid = "", interrupted: Saying["line"] | undefined
    let echoes = 0, barge = true
    let during: string | undefined
    let someone = false, quietSince = 0
    const stretches = new Map<number, string | undefined>()
    const wordsDue = new Set<number>()
    let turn: { ids: number[]; done: boolean; acted: boolean; began: number; ended: number; own?: string | undefined } | undefined
    let sorry = -AGAIN_SORRY
    let ends: number | undefined
    let gathered: { words: string; id: string; sure: boolean }[] = []
    let judging: AbortController | undefined
    let doubt: string | undefined, askedMe = -NOT_AGAIN
    const lineOf = new Map<string, CallLine>()
    let seen: Job | undefined, unwatch: (() => void) | undefined
    const yes = o.spoken && room === undefined ? openSpokenYes({ now: o.now, ...(o.spoken.pick && { pick: o.spoken.pick }) }) : undefined
    const reads = new Map<string, string>()
    let heardYes: { question: string; until: number } | undefined
    const read = (question: Question) => {
      const word = yes && question.kind === "yes" && o.spoken!.covers(question) ? yes.ask(question.id) : undefined
      const words = reading(question, word ? { word } : "press", who === "mac" ? "mac" : "phone", language)
      reads.set(words, question.id)
      return words
    }
    let aloud = openAloud({ now: o.now, language, on: who === "mac" ? "mac" : "phone", read })
    const jobsOn = new Set<string>()
    let file: string | undefined, named = false
    const timers = new Map<string, () => void>()
    let pending = 0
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
      if (recording) {
        const line = { who: from === "you" ? "You" : "Pact", words: text, at: from === "you" ? turn?.began ?? o.now() : o.now() }
        lines.push(line)
        if (from === "you") lineOf.set(id, line)
      }
      captions.push({ id, who: from, name: from === "you" ? "You" : "Pact", words: text, at: o.now() })
      captions.splice(0, captions.length - CAPTIONS)
      changed()
      return id
    }

    let recording = false
    async function keepRoom() {
      if (!o.record?.on()) return
      const { free, total } = await roomIn(o.record.folder)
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
        named = job !== undefined
        voice.say({ record: file = freeFile(o.record.folder, callName(since, job === undefined ? undefined : o.record.title?.(job) ?? ""), ".m4a") })
        recording = true
        leg?.recording(true)
        changed()
      }
      after("room", LOOKS_AT_DISK, () => void keepRoom())
    }

    const playing = () => !!saying && (!saying.whole || saying.first === undefined || o.now() < saying.first + saying.packets * PACKET)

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
      idle()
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
    }

    function next() {
      // What there is to say waits for a line that is gone.
      if (over || !ready || state === "away" || someone || (turn && !turn.done)) return
      if (playing()) {
        // A timer can come a millisecond before its time by this clock.
        if (saying?.whole && saying.first !== undefined) after("next", Math.max(1, saying.first + saying.packets * PACKET - o.now()), next)
        return
      }
      saying = undefined
      if (state === "speaking") show("listening")
      const wait = quietSince + AFTER_SOMEONE - o.now()
      if (wait > 0) return after("next", wait, next)
      if (seen && ends === undefined) idle()
      if (quiet) return
      const line = aloud.next()
      if (line && (!leg || line.why === "question")) speak(line)
      else if (leg) turnOf()
    }

    function answer(words: string) {
      hush()
      speak({ words, why: "asked" })
    }

    function sounds(body: Uint8Array) {
      if (!saying || over) return
      const opus = body.slice(5)
      if (!saying.packets) saying.first = o.now()
      saying.packets++
      leg?.pact(number, opus)
      ear.speak(writePacket({ voice: 0, number: number++, opus, ...(saying.before && { before: saying.before }) }))
      saying.before = opus
    }

    function heardFrom(message: FromVoice) {
      if ("recorded" in message && file !== undefined) {
        try {
          const [first] = jobsOn
          if (!named && first !== undefined && o.record) {
            const to = freeFile(o.record.folder, callName(since, o.record.title?.(first) ?? ""), ".m4a")
            renameSync(file, to)
            file = to
          }
          o.recorded?.({ file, ...message.recorded, jobs: [...jobsOn], lines: lines.splice(0) })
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
        // The words of the last stretch alone come before those of the whole turn, under the same number.
        const alone = wordsDue.delete(message.heard) && turn?.done && turn.ids.length > 1 && turn.ids.at(-1) === message.heard
        if (!alone) stretches.set(message.heard, message.words)
        turns.words(message.heard, message.words)
        understand()
      } else if ("failed" in message) {
        note = message.failed
        if (/record/i.test(message.failed)) { recording = false; leg?.recording(false) }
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
        during = part()
        if (during && barge) {
          interrupted = saying!.line
          hush()
        }
        turn = turn && !turn.done ? { ...turn, ids: [...turn.ids, t.began], acted: false } : { ids: [t.began], done: false, acted: false, began: o.now(), ended: 0, own: during }
        drop("sorry")
        drop("send")
        idle()
        show("listening")
      } else if ("paused" in t) {
        someone = false
        quietSince = o.now()
        if (!turn) return
        turn.ended = o.now()
        wordsDue.add(t.paused.at(-1)!)
        voice.say({ end: t.paused.at(-1)! })
      } else if ("done" in t) {
        if (!turn) return
        turn.done = true
        if (hold && (!leg || toPact)) show("heard")
        if (t.done.length > 1) {
          stretches.delete(t.done.at(-1)!)
          voice.say({ again: t.done })
        } else understand()
      } else {
        const short = turn && turn.ended - turn.began < 800
        turn = undefined
        if (gathered.length) after("send", GATHERS, sendOn)
        else if (state === "heard") show("listening")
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

    function understand() {
      if (!turn || turn.acted) return
      const last = turn.ids.at(-1)!
      const all = turn.done && turn.ids.length > 1 ? [stretches.get(last)] : turn.ids.map(id => stretches.get(id))
      if (all.some(words => words === undefined)) return
      const heard = all.join(" ").trim()
      if (!heard) return
      const asked = !!seen?.questions.length || doubt !== undefined
      const answered = yes?.hear({ words: heard, language, began: turn.began, muted })
      if (answered) {
        turn.acted = turn.done = true
        interrupted = undefined
        caption("you", hideText(heard))
        const question = seen?.questions.find(one => one.id === (answered === "press" ? yes!.current()?.question : answered.question)) ?? seen?.questions[0]
        if (answered === "press" || !question) return answer(question ? say.pressIt(question.yes, who === "mac" ? "mac" : "phone") : say.sorry)
        heardYes = { question: question.id, until: o.now() + YES_SHOWS }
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
      const mine = caption("you", hideText(heard))
      leg?.said(mine, hideText(heard), false)
      const wrong = (error: unknown) => answer(error instanceof Sorry ? error.message : say.failed)
      if (!what) {
        gathered.push({ words: hideText(heard), id: mine, sure: hold || !!leg || saysPact(heard) || !!seen?.questions.some(one => one.kind === "open") })
        show("heard")
        return after("send", GATHERS, sendOn)
      }
      if (doubt !== undefined && (what === "yes" || what === "no") && !seen?.questions.length) {
        const words = doubt
        doubt = undefined
        return what === "yes" ? void act(null, words).catch(wrong) : show("listening")
      }
      // Who says stop, no or wait takes back what wasn't sent yet.
      if (["stop", "no", "wait", "mine"].includes(what)) {
        const took = gathered.length > 0 || judging !== undefined
        gathered = []
        judging?.abort()
        judging = doubt = undefined
        if (took && (!seen || ["done", "stopped", "failed"].includes(seen.state))) return answer(words.stopped)
      } else if (gathered.length) sendOn()
      void act(what, hideText(heard)).catch(wrong)
    }

    function sendOn() {
      if (!gathered.length) return
      // What is asked while the one before is still on its way would become a second job.
      if (pending || judging) return after("send", GATHERS, sendOn)
      const all = gathered, words = all.map(one => one.words).join(" ")
      gathered = []
      void (async () => {
        const mine = judging = all.some(one => one.sure) ? undefined : new AbortController()
        const meant = mine && await judge(words, all.map(one => one.id), mine)
        if (mine && judging !== mine) return
        judging = undefined
        if (over) return meant === "no" || meant === "unsure" ? undefined : void await o.jobs.spoke(seen?.id, words)
        doubt = undefined
        if (meant === "no" || meant === "unsure" && o.now() - askedMe < NOT_AGAIN) return aside(all.map(one => one.id))
        if (meant === "unsure") {
          doubt = words
          askedMe = o.now()
          return answer(say.forMe)
        }
        await act(null, words)
      })().catch(error => answer(error instanceof Sorry ? error.message : say.failed))
    }

    async function judge(words: string, ids: string[], cut: AbortController): Promise<ForPact | undefined> {
      if (!o.forPact) return
      const before = captions.filter(one => !ids.includes(one.id) && !one.aside && (one.who === "you" || one.who === "pact")).map(one => ({ who: one.who as "you" | "pact", words: one.words }))
      let late = () => {}
      const waited = new Promise<undefined>(done => { late = o.later(limits.call.forPactSeconds * 1000, () => done(undefined)) })
      const stopped = new Promise<undefined>(done => cut.signal.addEventListener("abort", () => done(undefined)))
      const asked = o.forPact.ask({ words, before, ...(seen?.title && { job: seen.title }) }, cut.signal).catch(() => undefined)
      const meant = await Promise.race([asked, waited, stopped])
      late()
      if (meant === undefined && judging === cut) cut.abort()
      return meant
    }

    function aside(ids: string[]) {
      for (const [i, one] of captions.entries()) if (ids.includes(one.id)) captions[i] = { ...one, aside: true }
      for (const id of ids) {
        const at = lines.indexOf(lineOf.get(id)!)
        if (at >= 0) lines.splice(at, 1)
      }
      if (state === "heard") show("listening")
      changed()
    }

    function echo() {
      drafted = undefined
      show("listening")
      echoes++
      if (echoes >= 2) {
        barge = false
        note = say.hearsItself
        changed()
      }
      if (interrupted) aloudAgain()
    }

    async function act(what: Meant | null, heard: string) {
      const view = seen, running = view && !["done", "stopped", "failed"].includes(view.state)
      quiet = what === "quiet"
      if (heardYes && (what === "no" || what === "stop" || what === "wait")) notNow()
      if (what && view) {
        if (what === "stop" && running) return await o.jobs.handlers.stop({ job: view.id }), answer(words.stopped)
        if ((what === "wait" || what === "mine") && running) return await o.jobs.handlers.take({ job: view.id }), answer(what === "wait" ? say.waiting : say.yoursNow)
        if (what === "go") {
          if (view.control === "you") return await o.jobs.handlers.back({ job: view.id }), answer(say.goingOn)
          if (view.state === "stopped") {
            const made = await o.jobs.spoke(view.id, heard)
            if (made) follow(made.job)
            return answer(say.goingOn)
          }
        }
        if (what === "doing" || what === "price" || what === "why" || what === "left") {
          const told = answerTo(what, view, language)
          if (told) return answer(told)
        }
        const [question] = view.questions
        if (what === "no" && question?.kind === "yes") return await o.jobs.handlers.answer({ question: question.id, yes: false }), answer(say.wont)
        if (what === "yes" && question) {
          // A yes alone is never enough.
          const word = yes?.current()
          return answer(word?.question === question.id ? `Say: yes, ${word.word}.` : say.pressIt(question.yes, who === "mac" ? "mac" : "phone"))
        }
      }
      if (what === "again") return answer(lastSaid)
      if (what === "quiet") return hush(), show("listening"), idle()
      if (what === "bye") {
        answer(running ? say.byeOn : say.bye)
        return after("bye", 3000, () => end())
      }
      pending++
      try {
        const made = await o.jobs.spoke(view?.id, heard)
        if (made) follow(made.job)
        show("thinking")
        answer(say.oneMoment)
        after("still", ASKS_AGAIN, () => { if (seen && !playing() && !someone) speak({ words: answerTo("doing", seen, language)!, why: "asked" }) })
      } finally {
        pending--
      }
    }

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
        const word = yes?.current()
        if (word && !now.questions.some(one => one.id === word.question)) yes!.gone(word.question)
        if (heardYes && !now.questions.some(one => one.id === heardYes!.question)) notNow()
        const before = seen?.state
        seen = structuredClone(now)
        if (before !== now.state) idle()
        setImmediate(soon)
      })
      changed()
    }
    const soon = () => next()

    /** While its job goes on, or others are on it too, only a person ends a call. */
    const active = () => room !== undefined || (!!seen && !["done", "stopped", "failed"].includes(seen.state) && !seen.promise?.asleep)
    const giveUp = (ms: number) => { if (!active()) after("end", ms, () => end()) }

    function idle() {
      drop("idle")
      drop("gone")
      if (ends !== undefined) { ends = undefined; changed() }
      if (active()) return drop("end")
      if (seen) {
        // Taken up again once it is quiet. A line that is gone hears nothing more.
        if (state !== "away" && (someone || playing() || (turn && !turn.done))) return
        ends = o.now() + limits.call.overSeconds * 1000
        after("gone", limits.call.overSeconds * 1000, () => end())
        return changed()
      }
      after("idle", IDLE, () => {
        speak({ words: say.stillThere, why: "asked" })
        after("gone", STILL_THERE, () => end())
      })
    }

    function packet(bytes: Uint8Array) {
      const got = readPacket(bytes)
      if (!got || over) return
      after("away", GONE_QUIET, () => {
        show("away")
        giveUp(AWAY - GONE_QUIET)
      })
      drop("end")
      if (state === "away") {
        show("listening")
        speak({ words: say.back(seen ? seen.line : undefined), why: "asked" })
      }
      // A page that took the call over counts from nothing, and PactVoice would pass over its packets as old ones.
      if (fresh) { shift = newest + 2 - got.number; fresh = false }
      got.number += shift
      newest = Math.max(newest, got.number)
      if (muted || !open) return
      if (job && o.jobs.typing(job)) return // nothing of it is heard, written down or recorded
      // The one before comes first: PactVoice passes over what it has had.
      if (got.before) voice.packet(0, got.number - 1, got.before)
      voice.packet(0, got.number, got.opus)
      if (!leg) return
      if (someone || o.now() < quietSince + TAIL) {
        for (const [n, opus] of before.splice(0)) leg.voice(n, opus)
        leg.voice(got.number, got.opus)
      } else {
        before.push([got.number, got.opus.slice()])
        before.splice(0, before.length - BEFORE)
      }
    }
    const before: [number: number, opus: Uint8Array][] = []

    const leg = room === undefined ? undefined : o.rooms?.join(room, {
      packet(bytes, person) {
        if (over) return
        const got = readPacket(bytes)
        if (!got) return
        ear.speak(bytes)
        if (got.opus.length) voice.packet(got.voice, got.number, got.opus)
        if (person && got.opus.length && saying && playing()) {
          waits.unshift(saying.line)
          hush()
          after("turn", leg!.wait(), turnOf)
        }
      },
      said(one) {
        if (over) return
        if (recording) lines.push({ who: one.name, words: one.words, at: one.at })
        captions.push(one)
        captions.splice(0, captions.length - CAPTIONS)
        changed()
      },
      changed,
    }, false)
    if (room !== undefined && !leg) throw new Sorry("Join that shared job first.")

    if (!hold && !leg) o.forPact?.warm()
    const turns = openTurns({ model: o.model, turn: turned })
    const voice = o.voice({ heard: heardFrom, samples: (from, _, samples) => { if (from === 0 && !over) turns.hear(samples) }, packet: sounds })

    function end() {
      if (over) return
      over = true
      if (gathered.length) {
        const job = seen?.id, all = gathered, words = all.map(one => one.words).join(" ")
        void (all.some(one => one.sure) ? Promise.resolve(undefined) : judge(words, all.map(one => one.id), new AbortController()))
          .then(meant => meant === "no" || meant === "unsure" ? undefined : o.jobs.spoke(job, words)).catch(() => {})
      }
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
      ending.add(self)
      const closed = voice.close()
      void Promise.resolve(closed).catch(() => {}).then(() => {
        ending.delete(self)
        o.over?.([...jobsOn])
      })
      return closed
    }

    function letGo() {
      drop("let go")
      talking = open = false
      turns.press(false)
    }

    const self = {
      id, who, follow,
      signs(from: string, question: string): boolean {
        if (!heardCounts(heardYes, who, from, question, o.now())) return false
        notNow()
        return true
      },
      press(question: string) {
        const asked = seen?.questions.find(one => one.id === question)
        if (asked) answer(say.pressIt(asked.yes, who === "mac" ? "mac" : "phone"))
      },
      on: (other: Ear) => other === ear,
      about: (job: string) => jobsOn.has(job) && file !== undefined,
      end,
      lost() {
        if (hold) letGo()
        show("away")
        giveUp(AWAY)
      },
      view: (): Call => ({
        id, since, language, on: who, state: job && o.jobs.typing(job) ? "listening" : state, muted, hold, talking: leg ? toPact : talking, captions: drafted ? [...captions, drafted] : captions, recording,
        ...(job !== undefined && { job }),
        ...(ends !== undefined && { ends }),
        ...(room !== undefined && { room, people: leg!.people() }),
        ...(yes?.current() && { word: yes.current()! }),
        ...(heardYes && { heard: heardYes }),
        ...(job !== undefined && o.jobs.typing(job) ? { note: say.notListening } : note !== undefined && { note }),
      }),
      set(details: Commands["onCall"][0]) {
        if (details.muted !== undefined) muted = details.muted
        if (details.pressed !== undefined && hold) {
          talking = details.pressed
          if (talking) {
            drop("let go")
            open = true
            turns.press(true)
          } else if (open) after("let go", LETS_GO, letGo)
        }
        if (details.hold !== undefined) {
          hold = details.hold
          open = !hold || talking
        }
        if (details.talking !== undefined && leg) toPact = details.talking === true
        if (details.notNow) notNow()
        if (details.interrupt) { hush(); interrupted = undefined; show("listening") }
        changed()
      },
      move(to: string, next: Ear) {
        const back = to === who
        if (hold) letGo()
        hush()
        ear.call(false)
        ear.listen(() => {})
        drop("end")
        drop("away")
        self.who = who = to
        ear = next
        ear.call(true)
        ear.listen(packet)
        fresh = true
        show("listening")
        idle()
        speak({ words: back ? say.back(seen ? seen.line : undefined) : say.moved, why: "asked" })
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

  const ending = new Set<ReturnType<typeof begin>>()
  const invalid = () => new Sorry("Pact couldn't use that. Check what you entered and try again.")

  return {
    /** A recorded call about this job goes on, or its sound is still being written. */
    about: (job: string): boolean => [one, ...ending].some(call => call?.about(job)),
    window(who: string, ear: Ear) {
      return {
        async call({ job, hold, room, language, again }: Commands["call"][0]) {
          if ((job !== undefined && typeof job !== "string") || (room !== undefined && typeof room !== "string")) throw invalid()
          if (language !== undefined && (typeof language !== "string" || !/^[a-z]{2,3}$/.test(language))) throw invalid()
          if (again !== undefined && (one?.id !== again || one.who !== who)) throw new Sorry("That call has ended, or went on somewhere else.")
          if (one) {
            if (!one.on(ear)) one.move(who, ear)
            else if (job !== undefined) one.follow(job)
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
    signs: (from: string, question: string) => one?.signs(from, question) ?? false,
    press: (question: string) => one?.press(question),
    slept() {
      void one?.end()
    },
    stage: (): "listening" | "speaking" | undefined => one ? ringsOf(one.view()!) : undefined,
    async close() {
      await one?.end()
    },
  }
}
export type Calls = ReturnType<typeof openCalls>
