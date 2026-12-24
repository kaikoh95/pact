// What each kind of window may see and do. A window on the Mac may do everything. A paired browser only what is in
// the tables below: what isn't in them is refused, so that something new is never open by accident.
import type { Browser, Commands, Views } from "./contract.ts"

export type Reach = {
  view(name: string): boolean
  show<T>(name: string, value: T): T // the view as this window may see it: the same one if nothing is kept back
  may(command: keyof Commands, details: unknown): boolean
}

type May = boolean | ((details: Record<string, unknown>) => boolean)

/** Every view, and whether your own browser may see it. A name ending in "/" stands for all that start with it. */
export const VIEWS: Record<string, boolean> = {
  me: true, now: true, history: true, recipes: true, limits: true, machine: true, ais: true, likes: true, settings: true,
  stage: true, browsers: true, call: true, joining: false, circles: false, "room/": false, "circle/": false, helping: false, "job/": true, "recipe/": true, "draft/": true,
  second: false, // only for the one who says a second yes
  friends: true, visit: false, // visit: only for a friend, whose own it is
  "sharing/": false, // 0.3: Watch and Control are the Mac's, as its circles are
  theirs: false, // 0.3: recipes from one's circles
  macs: false, // 0.3: which of the person's Macs this is
}

/** Every command, and whether your own browser may ask for it. */
export const COMMANDS: Record<keyof Commands, May> = {
  ask: true, say: true, answer: true, take: true, back: true, stop: true, carryOn: true, pause: true, me: true, ai: true,
  look: true, settings: true, like: true, saveRecipe: true, changeRecipe: true, tidy: true, forget: true, saveProof: true, saveCopy: true, browser: true,
  switch: false, show: false, door: false, // only mean something at the Mac
  call: true, onCall: true, hangUp: true,
  voice: details => details.spoken === undefined || details.spoken === null, hearIn: true, // a yes out loud is turned on and raised at the Mac only. Turning it off works from everywhere
  live: true, touch: true, keys: true, enter: true,
  notices: true, // for itself: the Mac's own windows have no such command
  limits: true, // from a browser a second yes can only be made stricter, which the settings see to
  second: false,
  code: false, pair: false, // another browser of one's own is added at the Mac
  newCircle: false, invite: false, joinCircle: false, stopJoining: false, tryRoom: false, openRoom: false, room: false, vote: false, check: false, getHelp: false, list: false, help: false, checkPart: false, addFile: false, paid: false, letIn: false, circle: false, // circles are the Mac's until a phone has its own key for them
  give: true, // control to a friend they let in
  share: false, reach: false, // 0.3: Watch and Control in a room
  sendRecipe: false, keepRecipe: false, // 0.3: recipes in a circle
  mac: false, till: true, // 0.3: another Mac of the person's is paired as their own browser is, and asks the main one for the month's total
}

// 0.5: what the Mac hears and speaks, and the calls a job was part of. A room's call is the Mac's, as rooms are.
VIEWS.voices = true
VIEWS["calls/"] = true
VIEWS["roomCall/"] = false

export const everything: Reach = { view: () => true, show: (_, value) => value, may: () => true }

const nothing: Reach = { view: () => false, show: (_, value) => value, may: () => false }

const mine: Reach = {
  view(name) {
    const slash = name.indexOf("/")
    const key = slash < 0 ? name : name.slice(0, slash + 1)
    return Object.hasOwn(VIEWS, key) && VIEWS[key]!
  },
  show(name, value) {
    if (name !== "browsers" || !value || !Object.hasOwn(value as object, "asks")) return value
    const { asks: _, ...rest } = value as unknown as NonNullable<Views["browsers"]>
    return rest as unknown as typeof value
  },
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

/** A friend is refused everything until Task 8 says what is theirs. */
export const reachOf = (who: "mine" | Browser): Reach => who === "mine" || who.what === "mine" ? mine : who.what === "second" ? second(who.id) : nothing
