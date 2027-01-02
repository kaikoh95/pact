// What isn't in the tables below is refused, so that something new is never open by accident.
import type { Browser, Commands } from "./contract.ts"
import { farOf } from "./mac-id.ts"

export type Reach = {
  view(name: string): boolean
  show<T>(name: string, value: T): T
  may(command: keyof Commands, details: unknown): boolean
  no?(): string
  whole?(job: string): boolean
  /** Another Mac of the person: it asks only for what is on this one, and goes on to no third. */
  ends?: true
}

// A name ending in "/" stands for all that start with it.
export const VIEWS: Record<string, boolean> = {
  me: true, now: true, "history/": true, recipes: true, limits: true, machine: true, ais: true, likes: true, "like/": true, settings: true,
  stage: true, browsers: true, call: true, joining: true, circles: true, "room/": true, "circle/": true, helping: true, "job/": true, "recipe/": true, "draft/": true,
  second: true, friends: true, visit: true, closing: true,
  update: true,
  "sharing/": true, theirs: true, macs: true, myMacs: true, allNow: true, "allHistory/": true, forMac: true, stamps: true, "on/": true, "my/": true,
  voices: true, "calls/": true, "roomCall/": true,
  account: true, known: true, invites: true, asked: true,
  "chat/": true,
  learnings: true, suggestion: true,
  promises: true, "promises/": true, "promise/": true, "roomPromises/": true,
  "offer/": true,
  eyes: true, "eyes/": true,
  macNews: true,
}

export const COMMANDS: Record<keyof Commands, true> = {
  ask: true, say: true, answer: true, take: true, back: true, stop: true, close: true, carryOn: true, pause: true, stamp: true, resetPassport: true, me: true, ai: true,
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
  share: true, reach: true, sendRecipe: true, keepRecipe: true, mac: true, bringMac: true, updateMac: true, onOther: true, till: true, ownMac: true, onMac: true, macTells: true, filePart: true, note: true, letMac: true,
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

type Details = Record<string, unknown>
const DEVICES = "The person's own devices are let in and taken off where they are kept, or from a Mac on the same account."
const THIRD = "It would go on to a third Mac."
const BY_MAIN = "It is said over the line to the main Mac, which knows which Mac says it."
const AT_IT = "It is for who sits at that Mac, or is signed in to its account."
/**
 * What another Mac of the person may not do here, and why. Everything else it may, as a browser paired with this Mac.
 * but: what of it is allowed all the same. friend: whether an id is a friend's visit, or a friend asking to come in.
 * same: what of it a Mac may that this one knows to be on its own account, as the portal signed in to it may.
 */
export const NOT_FROM_A_MAC: Partial<Record<keyof Commands, { why: string; but?: (details: Details, friend: (id: unknown) => boolean) => boolean; same?: (details: Details) => boolean }>> = {
  pair: { why: DEVICES, but: ({ id }, friend) => friend(id), same: () => true },
  browser: { why: DEVICES, but: ({ id }, friend) => friend(id), same: () => true },
  code: { why: DEVICES, but: ({ what }) => what === "friend", same: () => true },
  circle: { why: DEVICES, but: ({ phone, lostMac }) => phone === undefined && lostMac === undefined, same: ({ phone }) => phone === undefined },
  door: { why: DEVICES, same: () => true },
  account: { why: DEVICES, same: () => true },
  notices: { why: "Each device is sent its own notices." },
  second: { why: "A second yes is another person's, said in their own browser." },
  invitePeople: { why: "Who says a second yes is chosen at the Mac, in a browser paired with it or on its account.", but: ({ second }) => second === undefined, same: () => true },
  invitation: { why: "It could let in who says a second yes.", but: ({ back }) => back === true, same: () => true },
  stamp: { why: "A Mac's key is taken back by the person's own devices.", but: ({ do: what }) => what === "pause" || what === "resume", same: ({ do: what }) => what !== "off" },
  resetPassport: { why: "It gives that Mac's Pact another key, and can't be undone.", same: () => true },
  mac: { why: "Which Macs are one Pact is settled by the Mac that joins or leaves.", but: ({ main, ...more }) => main === true && !Object.keys(more).length, same: details => !("by" in details) && !("both" in details) },
  bringMac: { why: THIRD }, updateMac: { why: THIRD }, onOther: { why: THIRD }, onMac: { why: THIRD },
  update: { why: "It goes by the main Mac, so that a Mac whose Pact is older than this line can be updated too." },
  letMac: { why: BY_MAIN }, macTells: { why: BY_MAIN }, ownMac: { why: BY_MAIN }, till: { why: BY_MAIN }, work: { why: BY_MAIN },
  show: { why: AT_IT, same: () => true }, closing: { why: AT_IT, same: () => true },
}
// Views over all the Macs and of another one would come from a third. The rest is for one window or one device.
const NOT_TO_A_MAC = new Set(["my/", "on/", "myMacs", "allNow", "allHistory/", "forMac", "stamps", "second", "account", "macs"])

/** my/<view>: that view of this Mac alone, for another Mac of the person. */
export const MY = "my/"
const keyOf = (name: string) => { const slash = name.indexOf("/"); return slash < 0 ? name : name.slice(0, slash + 1) }

/** same: whether this Mac knows that the other one is on its own account. It is asked each time, as either can sign out. */
export const ownMac = (friend: (id: unknown) => boolean, same: () => boolean = () => false): Reach => ({
  ends: true,
  view(name) {
    if (name === "browsers") return true
    const of = name.startsWith(MY) ? name.slice(MY.length) : ""
    return (of === "notes" || mine.view(of)) && !NOT_TO_A_MAC.has(keyOf(of)) && !farOf(of.slice(keyOf(of).length))
  },
  show: (_, value) => value,
  may(command, details) {
    if (!Object.hasOwn(COMMANDS, command) || !ownPhone(details, undefined)) return false
    if (!Object.hasOwn(NOT_FROM_A_MAC, command)) return true
    const { but, same: too } = NOT_FROM_A_MAC[command]!, asked = Object(details) as Details
    return but?.(asked, friend) === true || (too?.(asked) === true && same())
  },
  no: () => "That can't be done from another Mac, unless both are signed in to the same account.",
})

export const reachOf = (who: "mine" | Browser): Reach => {
  if (who !== "mine" && who.what === "mine" && who.of !== undefined) return ownMac(() => false)
  if (who !== "mine" && who.what !== "mine") return who.what === "second" ? second(who.id) : nothing
  const id = who === "mine" ? undefined : who.id
  return { ...mine, may: (command, details) => mine.may(command, details) && (command !== "circle" || ownPhone(details, id)) }
}

export const PRACTICE = "practice"
/** The pages name everything they make up for Practice with this in front. No real thing is: their ids come from newId. */
export const madeUp = (id: unknown): boolean => typeof id === "string" && (id === PRACTICE || id.startsWith(`${PRACTICE}-`))
