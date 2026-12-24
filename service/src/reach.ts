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
  stage: true, browsers: true, joining: false, circles: false, "room/": false, "circle/": false, helping: false, "job/": true, "recipe/": true, "draft/": true,
}

/** Every command, and whether your own browser may ask for it. */
export const COMMANDS: Record<keyof Commands, May> = {
  ask: true, say: true, answer: true, take: true, back: true, stop: true, carryOn: true, pause: true, me: true, ai: true,
  look: true, settings: true, like: true, saveRecipe: true, changeRecipe: true, tidy: true, forget: true, saveProof: true, saveCopy: true, browser: true,
  switch: false, show: false, door: false, // only mean something at the Mac
  live: true, touch: true, keys: true, enter: true,
  notices: true, // for itself: the Mac's own windows have no such command
  limits: details => !Object.hasOwn(details, "second"), // whether it gets looser can't be told from here, so it isn't changed at all
  code: false, pair: false, // another browser of one's own is added at the Mac
  newCircle: false, invite: false, joinCircle: false, stopJoining: false, openRoom: false, room: false, vote: false, check: false, getHelp: false, list: false, help: false, checkPart: false, addFile: false, paid: false, letIn: false, circle: false, // circles are the Mac's until a phone has its own key for them
}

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

/** A friend and a second are refused everything until Tasks 7 and 8 say what is theirs. */
export const reachOf = (who: "mine" | Browser): Reach => who === "mine" || who.what === "mine" ? mine : nothing
