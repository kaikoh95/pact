// What isn't in the tables below is refused, so that something new is never open by accident.
import type { Browser, Commands } from "./contract.ts"

export type Reach = {
  view(name: string): boolean
  show<T>(name: string, value: T): T
  may(command: keyof Commands, details: unknown): boolean
  no?(): string
  whole?(job: string): boolean
}

// A name ending in "/" stands for all that start with it.
export const VIEWS: Record<string, boolean> = {
  me: true, now: true, "history/": true, recipes: true, limits: true, machine: true, ais: true, likes: true, "like/": true, settings: true,
  stage: true, browsers: true, call: true, joining: true, circles: true, "room/": true, "circle/": true, helping: true, "job/": true, "recipe/": true, "draft/": true,
  second: true, friends: true, visit: true, closing: true,
  update: true,
  "sharing/": true, theirs: true, macs: true, myMacs: true, allNow: true, "allHistory/": true, forMac: true, "at/": true, "macMachine/": true,
  voices: true, "calls/": true, "roomCall/": true,
  account: true, known: true, invites: true,
  "chat/": true,
  learnings: true, suggestion: true,
  promises: true, "promises/": true, "promise/": true, "roomPromises/": true,
  "offer/": true,
  eyes: true, "eyes/": true,
  macNews: true,
}

export const COMMANDS: Record<keyof Commands, true> = {
  ask: true, say: true, answer: true, take: true, back: true, stop: true, close: true, carryOn: true, pause: true, resetPassport: true, me: true, ai: true,
  look: true, settings: true, newer: true, like: true, saveRecipe: true, changeRecipe: true, tidy: true, forget: true, saveProof: true, saveCopy: true, joinFilm: true, browser: true,
  switch: true, login: true, door: true,
  update: true,
  closing: true,
  show: true,
  call: true, onCall: true, hangUp: true, voice: true, hearIn: true,
  live: true, touch: true, keys: true, enter: true, unlock: true, copy: true, paste: true,
  notices: true, limits: true, second: true,
  code: true, pair: true, invitePeople: true, invitation: true, friend: true, letFriendIn: true,
  newCircle: true, invite: true, joinCircle: true, stopJoining: true, comeIn: true, openRoom: true, room: true, vote: true, check: true, getHelp: true, list: true, help: true, checkPart: true, addFile: true, paid: true, letIn: true, circle: true,
  give: true, keepShowing: true, showScreen: true,
  share: true, reach: true, sendRecipe: true, keepRecipe: true, mac: true, bringMac: true, updateMac: true, onOther: true, till: true, ownMac: true, onMac: true, macTells: true, filePart: true,
  work: true,
  account: true,
  chat: true,
  suggest: true, learn: true,
  offer: true,
  eyes: true,
  promise: true, changePromise: true, steerPromise: true, addPromise: true,
}

// No job has this id: it stands for the Mac's whole screen with no job running.
export const YOUR_MAC = "mac"

export const ownScreen = (reach: Reach): boolean => !reach.whole && reach.may("live", { job: YOUR_MAC, on: true }) && reach.may("enter", { job: YOUR_MAC })

// A key goes on the card only under the id of the browser that sent it: one browser never sets another's key.
export function ownPhone(details: unknown, id: string | undefined): boolean {
  const phone = (Object(details) as Record<string, unknown>).phone
  return phone === undefined || (id !== undefined && typeof phone === "object" && phone !== null && (phone as Record<string, unknown>).id === id)
}

export const everything: Reach = { view: () => true, show: (_, value) => value, may: (command, details) => command !== "circle" || ownPhone(details, undefined) }

const nothing: Reach = { view: () => false, show: (_, value) => value, may: () => false }

const mine: Reach = {
  view(name) {
    const slash = name.indexOf("/")
    const key = slash < 0 ? name : name.slice(0, slash + 1)
    return Object.hasOwn(VIEWS, key) && VIEWS[key]!
  },
  show: (_, value) => value,
  may: command => Object.hasOwn(COMMANDS, command),
}

const second = (id: string): Reach => ({
  view: name => name === "second",
  show: (_, value) => value,
  may: (command, details) => command === "second" || command === "notices" ||
    (command === "browser" && typeof details === "object" && details !== null && (details as Record<string, unknown>).id === id),
})

export const reachOf = (who: "mine" | Browser): Reach => {
  if (who !== "mine" && who.what !== "mine") return who.what === "second" ? second(who.id) : nothing
  const id = who === "mine" ? undefined : who.id
  return { ...mine, may: (command, details) => mine.may(command, details) && (command !== "circle" || ownPhone(details, id)) }
}

export const PRACTICE = "practice"
/** The pages name everything they make up for Practice with this in front. No real thing is: their ids come from newId. */
export const madeUp = (id: unknown): boolean => typeof id === "string" && (id === PRACTICE || id.startsWith(`${PRACTICE}-`))
