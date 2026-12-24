// The stand-in's job for several people: made-up lists, and what each command about one does to them.
import type { Job, PartLine, Room, WorkList } from "../../service/src/contract.ts"
import { person } from "./stand-in-circles.ts"
import type { StandIn } from "./stand-in.ts"

type Store = Pick<StandIn, "get" | "set" | "change">

export const part = (n: number, title: string, more: Partial<PartLine> = {}): PartLine => ({ id: `p${n}`, n, title, state: "open", minutes: 30, after: [], checks: [], times: {}, ...more })

const ask = (title: string, more: { words?: string; mentions?: string[] } = {}) => ({ title, words: more.words ?? `Find ${title.toLowerCase()} with the price per night.`, columns: ["Place", "Price"], mentions: more.mentions ?? [] })

export function draft(): WorkList {
  const titles = ["Places 1 to 12", "Places 13 to 24", "Places 25 to 36", "Places 37 to 48", "Best three"]
  return {
    id: "l1", room: "places", job: "places", asker: "ana", title: "Places to stay", state: "draft", you: "asker", helpers: [],
    parts: titles.map((title, i) => part(i + 1, title, { state: "waiting", ...(i === 4 && { after: [1, 2, 3, 4] }) })),
    asks: Object.fromEntries(titles.map((title, i) => [`p${i + 1}`, ask(title, i === 2 ? { words: "Find places near 12 Elm Street.", mentions: ["address"] } : {})])),
  }
}

/** Under way: two back and checked, one being worked on. */
export function going(): WorkList {
  const at = Date.now()
  return {
    ...draft(), state: "going", helpers: ["ben", "chi", "dee", "eli"],
    parts: [
      part(1, "Places 1 to 12", { state: "right", who: "ben", ai: "claude", checks: [{ by: "chi", how: "looked", right: true }], times: { taken: at - 600_000, done: at - 300_000 } }),
      part(2, "Places 13 to 24", { state: "checking", who: "chi", times: { taken: at - 600_000, done: at - 60_000 } }),
      part(3, "Places 25 to 36", { state: "working", who: "dee", found: 9, of: 12, times: { taken: at - 300_000 } }),
      part(4, "Places 37 to 48", { state: "open" }),
      part(5, "Best three", { state: "waiting", after: [1, 2, 3, 4] }),
    ],
  }
}

export const places = (more: Partial<Room> = {}): Room => ({
  id: "places", circle: "friends", title: "Places to stay", state: "in", rule: { by: "own" } as unknown as Room["rule"], people: [], opener: "ana", until: Date.now() + 3_600_000, steps: [], chat: [],
  mine: { jobs: [], shares: {} }, lists: [], shares: [], usedCents: 0,
  ...more,
})
export const friends = () => [person("ana", "Ana", "fire", { you: true }), person("ben", "Ben", "water"), person("chi", "Chi", "grass"), person("dee", "Dee", "fire"), person("eli", "Eli", "water")].map((one) => ({ ...one, state: "in" as const }))

/** Puts the job "places", its list and its room on the stand-in. */
export function split(stand: Store, list: WorkList, job: Partial<Job> = {}) {
  stand.set("job/places", { ...stand.get<Job>("job/flights"), id: "places", title: "Places to stay", wish: "Find 48 places to stay", questions: [], result: undefined, chat: [], list, ...job })
  stand.set("room/places", places({ people: friends(), lists: [list] }))
}

/** Changes a list in the job and in the room, which both hold it. */
export function changeList(stand: Store, edit: (list: WorkList) => void) {
  stand.change<Job>("job/places", (job) => void (job.list && edit(job.list)))
  stand.change<Room>("room/places", (room) => void room.lists.forEach(edit))
}

/** What a command about a job for several people does. undefined: it is about something else. */
export function splitEffects(store: Store, command: string, details: any): { got: unknown } | undefined {
  if (command === "getHelp") return { got: { room: "places" } }
  if (command === "addFile") return { got: null }
  if (command === "help") {
    helped(store, details)
    return { got: null }
  }
  if (command === "checkPart") {
    changeList(store, (list) => void list.parts.forEach((each) => each.id === details.part && each.checks.push({ by: "ana", how: "person", right: details.right, why: details.why })))
    return { got: null }
  }
  if (command !== "list") return undefined
  changeList(store, (list) => {
    const one = (id: string) => list.parts.find((each) => each.id === id)!
    if (details.send) Object.assign(list, { state: "going", parts: list.parts.map((each) => ({ ...each, state: each.after.length ? "waiting" : "open" })) })
    if (details.stop) list.state = "stopped"
    if (details.drop) list.parts = list.parts.filter((each) => each.id !== details.drop)
    if (details.use) one(details.use).state = "used"
    if (details.mine) Object.assign(one(details.mine), { state: "working", who: "ana" })
    if (details.drop || details.use || details.mine) delete list.stuck
  })
  return { got: null }
}

function helped(store: Store, details: any) {
  store.change<Room>("room/places", (room) =>
    void room.lists.forEach((list) => {
      list.you = details.yes ? "helping" : "no"
      list.helpers = details.yes ? ["ana"] : []
    }),
  )
}
