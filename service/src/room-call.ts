import { readPacket, soundWay, TOGETHER, unbundle, writePacket } from "./sound.ts"

/** A voice's number is its place in the room's list of members. */
export type RoomSaid =
  | { call: { room: string; on: boolean; voice: number; pact: number; recording: boolean } }
  | { callSaid: { room: string; id: string; words: string; at: number; pact?: true } }
  | { callAsk: { room: string } }

export type RoomNet = {
  room(id: string): { people: { id: string; name: string; in: boolean }[]; me: string } | undefined
  tell(room: string, to: string | "all", said: RoomSaid): void
  sound(room: string, to: string, message: Uint8Array): void
  cut(room: string, member: string): void
}

export type Person = { id: string; name: string; on: boolean; voice: number; pact: number }
export type RoomCall = { people: Person[]; recording: boolean }

const AFTER = 1000
const PLACE = 250

export const voiceOf = (place: number) => 2 * place + 1
export const pactOf = (place: number) => 2 * place + 2

type Listener = {
  packet(packet: Uint8Array, person: boolean): void
  said(caption: { id: string; who: string; name: string; words: string; at: number; pact?: true }): void
  changed(): void
}

export function openRoomCalls(o: { net: RoomNet; now(): number; changed?(room: string): void }) {
  const on = new Map<string, Map<string, { recording: boolean }>>()
  const asked = new Set<string>()
  let mine: { room: string; listener: Listener; recording: boolean; spoke: number; ways: Map<string, ReturnType<typeof soundWay>> } | undefined

  const others = (room: string) => on.get(room) ?? new Map<string, { recording: boolean }>()
  const placeOf = (room: string, member: string) => {
    const known = o.net.room(room)
    const place = known ? known.people.findIndex(person => person.id === member && person.in) : -1
    return place < 0 ? undefined : place
  }
  const state = (room: string): RoomSaid | undefined => {
    const known = o.net.room(room), place = known && placeOf(room, known.me)
    if (place === undefined) return
    const here = mine?.room === room
    return { call: { room, on: here, voice: voiceOf(place), pact: pactOf(place), recording: here && mine!.recording } }
  }
  const changed = (room: string) => {
    if (mine?.room === room) mine.listener.changed()
    o.changed?.(room)
  }

  function view(room: string): RoomCall | null {
    const known = o.net.room(room)
    if (!known) return null
    const there = others(room)
    const people = known.people.flatMap((person, place) => !person.in ? [] : [{ id: person.id, name: person.name, on: person.id === known.me ? mine?.room === room : there.has(person.id), voice: voiceOf(place), pact: pactOf(place) }])
    return { people, recording: (mine?.room === room && mine.recording) || [...there.values()].some(one => one.recording) }
  }

  function send(voice: (place: number) => number, number: number, opus: Uint8Array) {
    if (!mine) return
    const { room, ways } = mine, known = o.net.room(room), place = known && placeOf(room, known.me)
    if (place === undefined) return
    const packet = writePacket({ voice: voice(place), number, opus })
    for (const member of others(room).keys()) {
      if (placeOf(room, member) === undefined) continue
      let way = ways.get(member)
      if (!way) ways.set(member, (way = soundWay({ send: message => o.net.sound(room, member, message), together: TOGETHER })))
      way.send(packet)
    }
  }

  return {
    view,
    heard(from: string, said: RoomSaid): void {
      const room = "call" in said ? said.call.room : "callSaid" in said ? said.callSaid.room : said.callAsk.room
      const place = placeOf(room, from)
      if (place === undefined) return
      if ("callAsk" in said) return void (mine?.room === room && o.net.tell(room, from, state(room)!))
      if ("callSaid" in said) {
        if (mine?.room !== room || !others(room).has(from)) return
        const { id, words, at, pact } = said.callSaid
        const name = o.net.room(room)!.people[place]!.name
        return mine.listener.said({ id, who: from, name: pact ? `${name}’s Pact` : name, words, at, ...(pact && { pact }) })
      }
      if (said.call.voice !== voiceOf(place) || said.call.pact !== pactOf(place)) return o.net.cut(room, from)
      const there = on.get(room) ?? new Map<string, { recording: boolean }>()
      const news = !there.has(from)
      if (said.call.on) there.set(from, { recording: said.call.recording })
      else { there.delete(from); mine?.ways.delete(from) }
      if (there.size) on.set(room, there)
      else on.delete(room)
      if (said.call.on && news && mine?.room === room) o.net.tell(room, from, state(room)!)
      changed(room)
    },
    sounded(from: string, message: Uint8Array): void {
      if (!mine || !others(mine.room).has(from)) return
      const place = placeOf(mine.room, from)
      if (place === undefined) return
      for (const bytes of unbundle(message)) {
        const packet = readPacket(bytes)
        if (!packet) continue
        if (packet.voice !== voiceOf(place) && packet.voice !== pactOf(place)) return o.net.cut(mine.room, from)
        if (packet.opus.length) mine.spoke = o.now()
        mine.listener.packet(bytes, packet.voice === voiceOf(place))
      }
    },
    looked(room: string): void {
      if (!asked.has(room) && o.net.room(room)) {
        asked.add(room)
        if (mine?.room !== room) o.net.tell(room, "all", { callAsk: { room } })
      }
      const there = on.get(room)
      if (!there) return
      for (const member of [...there.keys()]) if (placeOf(room, member) === undefined) { there.delete(member); mine?.ways.delete(member) }
      if (!there.size) on.delete(room)
    },
    join(room: string, listener: Listener, recording: boolean) {
      if (placeOf(room, o.net.room(room)?.me ?? "") === undefined) return
      const leg = mine = { room, listener, recording, spoke: o.now(), ways: new Map() }
      o.net.tell(room, "all", state(room)!)
      o.changed?.(room)
      const here = () => mine === leg
      return {
        people: (): Person[] => view(room)?.people ?? [],
        voice(number: number, opus: Uint8Array): void { if (here()) { leg.spoke = o.now(); send(voiceOf, number, opus) } },
        pact(number: number, opus: Uint8Array): void { if (here()) { if (opus.length) leg.spoke = o.now(); send(pactOf, number, opus) } },
        said(id: string, words: string, pact: boolean): void { if (here()) o.net.tell(room, "all", { callSaid: { room, id, words, at: o.now(), ...(pact && { pact: true as const }) } }) },
        wait(): number {
          const known = o.net.room(room), place = (known && placeOf(room, known.me)) ?? 0
          return Math.max(0, leg.spoke + AFTER + PLACE * place - o.now())
        },
        recording(now: boolean): void {
          if (!here() || leg.recording === now) return
          leg.recording = now
          o.net.tell(room, "all", state(room)!)
          o.changed?.(room)
        },
        leave(): void {
          if (!here()) return
          mine = undefined
          o.net.tell(room, "all", state(room) ?? { call: { room, on: false, voice: 0, pact: 0, recording: false } })
          o.changed?.(room)
        },
      }
    },
  }
}
export type RoomCalls = ReturnType<typeof openRoomCalls>
