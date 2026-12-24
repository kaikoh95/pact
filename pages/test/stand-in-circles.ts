// The stand-in's circles and rooms: made-up views, and what each command does to them.
import type { Circle, JobLine, Joining, Person, Room } from "../../service/src/contract.ts"
import type { Kind } from "../../engine/src/types.ts"
import type { Scene } from "./stand-in.ts"

type Store = { get<T = any>(name: string): T; set(name: string, value: unknown): void; change<T = any>(name: string, edit: (value: T) => void): void; names(): string[] }

const MIN = 60_000, HOUR = 60 * MIN
const LONG_NAME = "Anneliese-Margarethe von Hohenzollern-Sigmaringen"

export const person = (id: string, name: string, avatar: Kind, more: Partial<Person> = {}): Person => ({ id, name, avatar, pact: { fire: "Ember", water: "Dew", grass: "Fern" }[avatar], here: true, macs: 1, ...more })

const WORDS = ["lantern", "maple", "harbour"]

export function circleViews(which: Scene, now: number): Record<string, unknown> {
  const ana = person("ana", "Ana", "fire", { you: true })
  const ben = person("ben", "Ben", "water"), chi = person("chi", "Chi", "grass"), dee = person("dee", "Dee", "fire"), eli = person("eli", "Eli", "water", { here: false })
  const line = { id: "lamps", circle: "friends", title: "Five desk lamps", people: 5, state: "in" as const }
  const friends: Circle = { id: "friends", name: "Friends", people: [ana, ben, chi, dee, eli], starter: "ana", invites: [], rooms: [line], shows: "plain" }
  const family: Circle = {
    id: "family", name: "Family", people: [person("me-f", "Ana", "water", { you: true }), person("mum", "Mum", "grass"), person("leo", "Leo", "fire", { here: false })], starter: "me-f",
    asks: [{ id: "ask-mia", name: "Mia", words: WORDS }], invites: [{ id: "inv-1", until: now + 20 * HOUR }], rooms: [], shows: "plain",
  }
  const lamps: Room = {
    ...line, rule: { by: "all" }, opener: "ana", until: now + HOUR, chat: [
      { id: "c1", who: "ben", words: "I found them cheaper at lamps.example", at: now - 8 * MIN },
      { id: "c2", who: "ana", words: "Lamp C is the one", at: now - 6 * MIN },
    ],
    people: [ana, ben, chi, dee, eli].map((one, i) => ({ ...one, state: i === 4 ? "asked" as const : "in" as const })),
    mine: { jobs: [], shares: {} }, lists: [], shares: [], usedCents: 0,
    steps: [{ step: "s1", by: "ana", title: "Pay $31.00?", lines: ["lamps.example", "Lamp C"], answers: { ana: true, ben: true, dee: true }, without: ["eli"], need: 4, of: 4, until: now + 30 * MIN, you: true, sign: { log: "lamps", asked: "h1", circle: "friends" }, state: "waiting", checked: {} }],
  }
  const circles = [friends, family]
  if (which === "empty" || which === "setup") return { circles: [], joining: [] }
  if (which === "long") {
    const long = { ...friends, name: LONG_NAME, people: friends.people.map((one, i) => i === 1 ? { ...one, name: LONG_NAME } : one) }
    const room = { ...lamps, title: `${LONG_NAME} ${LONG_NAME}`, people: lamps.people.map((one, i) => i === 1 ? { ...one, name: LONG_NAME } : one), chat: [{ id: "c", who: "ben", words: "Donaudampfschifffahrtsgesellschaft".repeat(4), at: now }] }
    return views([long, family], [room])
  }
  return views(circles, [lamps])
}

function views(circles: Circle[], rooms: Room[]): Record<string, unknown> {
  const out: Record<string, unknown> = { circles, joining: [] satisfies Joining[] }
  for (const circle of circles) out[`circle/${circle.id}`] = circle
  for (const room of rooms) out[`room/${room.id}`] = room
  return out
}

/** Changes a circle in both the views that hold it. */
export function changeCircle(store: Store, id: string, edit: (circle: Circle) => void) {
  store.change<Circle>(`circle/${id}`, edit)
  store.change<Circle[]>("circles", (circles) => void circles.forEach((one) => one.id === id && edit(one)))
}
function addCircle(store: Store, circle: Circle) {
  store.set(`circle/${circle.id}`, circle)
  store.change<Circle[]>("circles", (circles) => void circles.push(circle))
}
function dropCircle(store: Store, id: string) {
  store.set(`circle/${id}`, null)
  store.change<Circle[]>("circles", (circles) => void circles.splice(circles.findIndex((one) => one.id === id), 1))
}
function changeRoom(store: Store, id: string, edit: (room: Room) => void) {
  store.change<Room>(`room/${id}`, edit)
  const room = store.get<Room>(`room/${id}`)
  changeCircle(store, room.circle, (circle) => circle.rooms.forEach((line) => line.id === id && Object.assign(line, { state: room.state, people: room.people.filter((one) => one.state === "in").length })))
}

let made = 0

/** What a command about circles or rooms does. undefined: it is about something else. */
export function circleEffects(store: Store, command: string, details: any): { got: unknown } | undefined {
  const me = () => store.get<Circle>(`circle/${details.circle}`).people.find((one) => one.you)!
  switch (command) {
    case "newCircle": {
      const id = `circle${++made}`
      addCircle(store, { id, name: details.name, people: [person("me", details.me.name, details.me.avatar, { you: true })], starter: "me", invites: [], rooms: [], shows: "plain" })
      return { got: { circle: id } }
    }
    case "invite": {
      const id = `inv${++made}`, until = Date.now() + 24 * HOUR
      if (!("person" in details)) changeCircle(store, details.circle, (circle) => void circle.invites.push({ id, until }))
      return { got: { code: `https://pact.example/#join=${"B".repeat(86)}`, until } }
    }
    case "joinCircle": {
      const id = `j${++made}`
      const words = details.code.includes("away") ? undefined : WORDS
      store.change<Joining[]>("joining", (joining) => void joining.push({ id, ...words ? { words } : { waiting: "Waiting for Robin’s Mac. It goes on by itself when it’s there." } }))
      return { got: { id, ...words && { words } } }
    }
    case "stopJoining":
      store.change<Joining[]>("joining", (joining) => void joining.splice(joining.findIndex((one) => one.id === details.id), 1))
      return { got: null }
    case "letIn":
      changeCircle(store, details.circle, (circle) => {
        const ask = circle.asks!.find((one) => one.id === details.id)!
        circle.asks = circle.asks!.filter((one) => one !== ask)
        if (details.yes) circle.people.push(person(ask.id, ask.name, "fire"))
      })
      return { got: null }
    case "circle": {
      const id = details.id as string
      if (details.leave) {
        dropCircle(store, id)
        return { got: null }
      }
      changeCircle(store, id, (circle) => {
        if (details.name !== undefined) circle.name = details.name
        if (details.shows !== undefined) circle.shows = details.shows
        if (details.starter !== undefined) circle.starter = details.starter
        if (details.remove !== undefined) circle.people = circle.people.filter((one) => one.id !== details.remove)
        if (details.uninvite !== undefined) circle.invites = circle.invites.filter((one) => one.id !== details.uninvite)
        if (details.me) Object.assign(circle.people.find((one) => one.you)!, details.me)
      })
      return { got: null }
    }
    case "openRoom": {
      const id = `room${++made}`, circle = store.get<Circle>(`circle/${details.circle}`), mine = me()
      const people = [mine, ...circle.people.filter((one) => details.people.includes(one.id) && !one.you)]
      store.set(`room/${id}`, {
        id, circle: details.circle, title: details.words, state: "in", mine: { jobs: [], shares: {} }, lists: [], shares: [], usedCents: 0, rule: details.rule, opener: mine.id, until: Date.now() + details.minutes * MIN, steps: [], chat: [],
        people: people.map((one) => ({ ...one, state: one.you ? "in" : "asked" })),
      } satisfies Room)
      changeCircle(store, details.circle, (c) => void c.rooms.push({ id, circle: details.circle, title: details.words, people: 1, state: "in" }))
      return { got: { room: id } }
    }
    case "vote":
    case "check": {
      changeRoom(store, details.room, (room) => {
        const mine = room.people.find((one) => one.you)!.id, step = room.steps.find((one) => one.step === details.step)!
        if (command === "vote") step.answers[mine] = details.yes
        else step.checked[mine] = details.right ? "right" : "wrong"
      })
      return { got: null }
    }
    case "ask": {
      if (!details.room) return undefined
      const id = `job${++made}`
      changeRoom(store, details.room, (room) => void room.mine.jobs.push({ id, title: details.words, line: "Getting started", state: "working", started: Date.now(), room: details.room } as JobLine))
      return { got: { job: id } }
    }
    case "room": {
      changeRoom(store, details.id, (room) => {
        const mine = room.people.find((one) => one.you)!
        if (details.join === true) (mine.state = "in"), (room.state = "in")
        if (details.join === false || details.leave) (mine.state = "left"), (room.state = "over")
        if (details.close) room.state = "over"
        if (details.remove) room.people.find((one) => one.id === details.remove)!.state = "left"
        if (details.say !== undefined) room.chat.push({ id: `c${++made}`, who: mine.id, words: details.say, at: Date.now() })
      })
      return { got: null }
    }
  }
  return undefined
}
