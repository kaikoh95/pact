// What each kind of window may see and do. A window on the Mac may do everything. A paired browser only what is in
// the tables below: what isn't in them is refused, so that something new is never open by accident.
import type { Browser, Commands } from "./contract.ts"

export type Reach = {
  view(name: string): boolean
  show<T>(name: string, value: T): T // the view as this window may see it: the same one if nothing is kept back
  may(command: keyof Commands, details: unknown): boolean
  no?(): string // what a refusal says, where it isn't that the Mac's own switches stay at the Mac
  whole?(job: string): boolean // a friend's: whether the owner shows them the whole screen in that job. Without it, the whole screen is only its person's own
}

type May = boolean | ((details: Record<string, unknown>) => boolean)

/** Every view, and whether your own browser may see it. A name ending in "/" stands for all that start with it.
 *  The portal and the app are the same client: a person's own paired browser sees all that the Mac's window does. */
export const VIEWS: Record<string, boolean> = {
  me: true, now: true, "history/": true, recipes: true, limits: true, machine: true, ais: true, likes: true, settings: true,
  stage: true, browsers: true, call: true, joining: true, circles: true, "room/": true, "circle/": true, helping: true, "job/": true, "recipe/": true, "draft/": true,
  second: true, friends: true, visit: true, closing: true,
  update: true, // a newer Pact for this Mac: its owner's windows alone
  "sharing/": true, theirs: true, macs: true, // 0.3
  voices: true, "calls/": true, "roomCall/": true, // 0.5
  account: true, known: true, invites: true,
  "chat/": true,
  learnings: true, suggestion: true,
  promises: true, "promises/": true, "promise/": true, "roomPromises/": true,
  "offer/": true, // their own Pact's offers to them: their own windows alone
  eyes: true, "eyes/": true,
  macNews: true, // the app reads it. A browser of theirs has its own notices, which say the same
}

/** Why each command that stays at the Mac does. Everything else a person's own browser may ask, as the Mac's window may. */
export const AT_THE_MAC_ONLY: Partial<Record<keyof Commands, string>> = {
  switch: "It opens the Mac's own settings, where only someone at that Mac can turn a switch on.",
  door: "Its link opens only in a browser on the Mac itself.",
}

/** Every command, and whether your own browser may ask for it. */
export const COMMANDS: Record<keyof Commands, May> = {
  ask: true, say: true, answer: true, take: true, back: true, stop: true, carryOn: true, pause: true, resetPassport: true, me: true, ai: true,
  look: true, settings: true, newer: true, like: true, saveRecipe: true, changeRecipe: true, tidy: true, forget: true, saveProof: true, saveCopy: details => details.into === undefined, browser: true, // where on the Mac a copy goes is chosen at the Mac
  switch: false, door: false, // see AT_THE_MAC_ONLY
  update: true, // their yes to a newer Pact on this Mac, from the Mac's window or a paired browser of their own. A second yes's and a friend's reach have no such command
  closing: details => details.ask === undefined, // their own answer from anywhere. Only the app asks, when it is told to quit
  show: true,
  call: true, onCall: true, hangUp: true, voice: true, hearIn: true,
  live: true, touch: true, keys: true, enter: true, screen: true, copy: true, paste: true,
  notices: true, limits: true, second: true,
  code: true, pair: true, invitePeople: true, invitation: true, friend: true, letFriendIn: true,
  newCircle: true, invite: true, joinCircle: true, stopJoining: true, comeIn: true, tryRoom: true, openRoom: true, room: true, vote: true, check: true, getHelp: true, list: true, help: true, checkPart: true, addFile: true, paid: true, letIn: true, circle: true,
  give: true, keepShowing: true, showScreen: true,
  share: true, reach: true, sendRecipe: true, keepRecipe: true, mac: true, till: true, ownMac: true, // 0.3
  work: true, // 0.4
  account: true,
  chat: true,
  suggest: true, learn: true, // the person's own windows only: what is learned of them goes to nobody else's
  offer: true, // what their own Pact offers them after a line of theirs: the owner's alone
  eyes: true, // the owner's own say over what their Pact shares with a room
  promise: true, changePromise: true, steerPromise: true, // the owner's own, from the Mac or a paired browser of theirs. Nobody else has them
}

/** Their Mac's whole screen with no job running, asked for as the job of this name: its picture with "live", and their
 *  finger, keys and clipboard on it with the commands a job's whole screen has. No job has this id. */
export const YOUR_MAC = "mac"

/** Whether that is this window's to see: its person's own alone, by what gives them the whole screen inside a job. Never
 *  a friend's, who is shown a whole screen only by its owner and in their one job, nor a second yes's, who may ask neither. */
export const ownScreen = (reach: Reach): boolean => !reach.whole && reach.may("screen", { job: YOUR_MAC, on: true }) && reach.may("enter", { job: YOUR_MAC })

/** Whether a `circle` command names no signing key, or names it for this very browser. A key goes on the person's card
 *  under the id the Mac knows the browser by that sent it, and under no other: one browser never sets another's key. */
export function ownPhone(details: unknown, id: string | undefined): boolean {
  const phone = (Object(details) as Record<string, unknown>).phone
  return phone === undefined || (id !== undefined && typeof phone === "object" && phone !== null && (phone as Record<string, unknown>).id === id)
}

/** A window on the Mac. It signs with the Mac's own key, so it has no browser's key to give a card. */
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

/** Who says a second yes: what waits for them, their answer, their own notices, and leaving. */
const second = (id: string): Reach => ({
  view: name => name === "second",
  show: (_, value) => value,
  may: (command, details) => command === "second" || command === "notices" ||
    (command === "browser" && typeof details === "object" && details !== null && (details as Record<string, unknown>).id === id),
})

/** A friend's own reach is made in friends.ts, for the one job they were let into. Without that, nothing is theirs. */
export const reachOf = (who: "mine" | Browser): Reach => {
  if (who !== "mine" && who.what !== "mine") return who.what === "second" ? second(who.id) : nothing
  const id = who === "mine" ? undefined : who.id
  return { ...mine, may: (command, details) => mine.may(command, details) && (command !== "circle" || ownPhone(details, id)) }
}
