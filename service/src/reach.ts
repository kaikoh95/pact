// What isn't in the tables below is refused, so that something new is never open by accident.
import type { Browser, Commands } from "./contract.ts"

export type Reach = {
  view(name: string): boolean
  show<T>(name: string, value: T): T
  may(command: keyof Commands, details: unknown): boolean
  no?(): string
  whole?(job: string): boolean
}

type May = boolean | ((details: Record<string, unknown>) => boolean)

// A name ending in "/" stands for all that start with it.
export const VIEWS: Record<string, boolean> = {
  me: true, now: true, "history/": true, recipes: true, limits: true, machine: true, ais: true, likes: true, settings: true,
  stage: true, browsers: true, call: true, joining: true, circles: true, "room/": true, "circle/": true, helping: true, "job/": true, "recipe/": true, "draft/": true,
  second: true, friends: true, visit: true, closing: true,
  update: true,
  "sharing/": true, theirs: true, macs: true,
  voices: true, "calls/": true, "roomCall/": true,
  account: true, known: true, invites: true,
  "chat/": true,
  learnings: true, suggestion: true,
  promises: true, "promises/": true, "promise/": true, "roomPromises/": true,
  "offer/": true,
  eyes: true, "eyes/": true,
  macNews: true,
}

export const AT_THE_MAC_ONLY: Partial<Record<keyof Commands, string>> = {
  switch: "It opens the Mac's own settings, where only someone at that Mac can turn a switch on.",
  door: "Its link opens only in a browser on the Mac itself.",
}

export const COMMANDS: Record<keyof Commands, May> = {
  ask: true, say: true, answer: true, take: true, back: true, stop: true, carryOn: true, pause: true, resetPassport: true, me: true, ai: true,
  look: true, settings: true, newer: true, like: true, saveRecipe: true, changeRecipe: true, tidy: true, forget: true, saveProof: true, saveCopy: details => details.into === undefined, browser: true, // where on the Mac a copy goes is chosen at the Mac
  switch: false, door: false,
  update: true,
  closing: details => details.ask === undefined, // their own answer from anywhere. Only the app asks
  show: true,
  call: true, onCall: true, hangUp: true, voice: true, hearIn: true,
  live: true, touch: true, keys: true, enter: true, screen: true, copy: true, paste: true,
  notices: true, limits: true, second: true,
  code: true, pair: true, invitePeople: true, invitation: true, friend: true, letFriendIn: true,
  newCircle: true, invite: true, joinCircle: true, stopJoining: true, comeIn: true, tryRoom: true, openRoom: true, room: true, vote: true, check: true, getHelp: true, list: true, help: true, checkPart: true, addFile: true, paid: true, letIn: true, circle: true,
  give: true, keepShowing: true, showScreen: true,
  share: true, reach: true, sendRecipe: true, keepRecipe: true, mac: true, till: true, ownMac: true,
  work: true,
  account: true,
  chat: true,
  suggest: true, learn: true,
  offer: true,
  eyes: true,
  promise: true, changePromise: true, steerPromise: true,
}

// No job has this id: it stands for the Mac's whole screen with no job running.
export const YOUR_MAC = "mac"

export const ownScreen = (reach: Reach): boolean => !reach.whole && reach.may("screen", { job: YOUR_MAC, on: true }) && reach.may("enter", { job: YOUR_MAC })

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
  may(command, details) {
    if (!Object.hasOwn(COMMANDS, command)) return false
    const may = COMMANDS[command]
    return typeof may === "function" ? typeof details === "object" && details !== null && may(details as Record<string, unknown>) : may
  },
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
