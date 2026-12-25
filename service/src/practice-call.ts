import { newId } from "./keys.ts"
import { pactOf, voiceOf, type RoomSaid } from "./room-call.ts"
import { bundle, writePacket } from "./sound.ts"
import type { FromVoice, ToVoice } from "./voice.ts"

const COMES = 600
const FIRST = 2500
const BETWEEN = 5000
const PACKET = 20

export const HELLOS = ["Hi, it's me. I can hear you.", "Hello. I'm here too.", "Hi. Say something, and one of us answers."]
export const ANSWERS = ["Sounds good to me.", "I heard that. Go on.", "Fine by me."]

export type Friend = { id: string; name: string; place: number }
export type Turn = { who: Friend; at: number; words: string }

export const hellos = (friends: Friend[], since: number): Turn[] =>
  friends.map((who, i) => ({ who, at: since + FIRST + i * BETWEEN, words: HELLOS[i % HELLOS.length]! }))

export const answerTo = (friends: Friend[], n: number, at: number): Turn | undefined =>
  friends.length ? { who: friends[n % friends.length]!, at: at + 1200, words: ANSWERS[n % ANSWERS.length]! } : undefined

type Speaker = { say(message: ToVoice): void; close(): Promise<void> }

export function openPracticeCall(o: {
  voice(listener: { heard(message: FromVoice): void; samples(voice: number, number: number, samples: Int16Array): void; packet(body: Uint8Array): void }): Speaker
  room(id: string): { people: { id: string; name: string; in: boolean }[]; me: string } | undefined
  heard(from: string, said: RoomSaid): void
  sounded(from: string, message: Uint8Array): void
  now(): number
  later(ms: number, done: () => void): () => void
  language?(): string
}) {
  let on: { room: string; timers: Set<() => void>; voice?: Speaker; queue: Turn[]; speaking?: { turn: Turn; packets: Uint8Array[]; number: number; whole: boolean }; answered: number; numbers: Map<string, number>; spoken: number } | undefined

  const friends = (room: string): Friend[] => {
    const known = o.room(room)
    return known ? known.people.flatMap((person, place) => person.in && person.id !== known.me ? [{ id: person.id, name: person.name, place }] : []) : []
  }

  function after(ms: number, done: () => void) {
    const call = on
    if (!call) return
    const off = o.later(ms, () => { call.timers.delete(off); if (on === call) done() })
    call.timers.add(off)
  }

  function next() {
    const call = on
    if (!call || call.speaking) return
    const turn = call.queue[0]
    if (!turn) return
    const wait = turn.at - o.now()
    if (wait > 0) return after(wait, next)
    call.queue.shift()
    call.speaking = { turn, packets: [], number: call.numbers.get(turn.who.id) ?? 0, whole: false }
    call.voice ??= o.voice({ heard, samples: () => {}, packet: body => { call.speaking?.packets.push(body.slice(5)); } })
    call.voice.say({ speak: ++call.spoken, words: turn.words, language: o.language?.() ?? "en", speed: 1, voice: turn.who.place })
    o.heard(turn.who.id, { callSaid: { room: call.room, id: newId(), words: turn.words, at: o.now() } })
    after(15_000, () => { if (call.speaking?.turn === turn) call.speaking.whole = true })
    after(PACKET, play)
  }

  function play() {
    const call = on, speaking = call?.speaking
    if (!call || !speaking) return
    const opus = speaking.packets.shift()
    if (opus) o.sounded(speaking.turn.who.id, bundle([writePacket({ voice: voiceOf(speaking.turn.who.place), number: speaking.number++, opus })]))
    else if (speaking.whole) {
      // a gap in the numbers, as after any silence, so that the next sentence isn't taken for a late packet
      call.numbers.set(speaking.turn.who.id, speaking.number + 50)
      call.speaking = undefined
      return after(600, next)
    }
    after(PACKET, play)
  }

  function heard(message: FromVoice) {
    const speaking = on?.speaking
    if (!speaking) return
    if ("spoken" in message || "failed" in message) speaking.whole = true
  }

  function stop() {
    const call = on
    if (!call) return
    on = undefined
    for (const off of call.timers) off()
    for (const friend of friends(call.room)) o.heard(friend.id, { call: { room: call.room, on: false, voice: voiceOf(friend.place), pact: pactOf(friend.place), recording: false } })
    void call.voice?.close()
  }

  return {
    told(room: string, said: RoomSaid): void {
      if ("call" in said) {
        if (!said.call.on) return void (on?.room === room && stop())
        if (on) return
        on = { room, timers: new Set(), queue: [], answered: 0, numbers: new Map(), spoken: 0 }
        const call = on
        after(COMES, () => {
          for (const friend of friends(room)) o.heard(friend.id, { call: { room, on: true, voice: voiceOf(friend.place), pact: pactOf(friend.place), recording: false } })
          call.queue.push(...hellos(friends(room), o.now() - COMES))
          next()
        })
      } else if ("callSaid" in said && on?.room === room && !said.callSaid.pact) {
        const turn = answerTo(friends(room), on.answered++, o.now())
        if (turn && on.queue.length < 2) { on.queue.push(turn); next() }
      }
    },
    close: stop,
  }
}
