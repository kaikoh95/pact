// The AIs on this Mac: which are here, which the person allows, and which one does the next job.
import type { Brain, News } from "./brains/brain.ts"
import type { Ai } from "./contract.ts"
import { Sorry, type Handlers } from "./line.ts"
import type { Private } from "./private.ts"

/** there: what the AI itself can tell. The state shown also says what the person chose. */
type Kept = Ai & { there: Ai["state"]; allowed?: boolean; refused?: boolean; chosen?: boolean; until?: number }

export type Ais = {
  handlers: Pick<Handlers, "ai" | "look">
  look(): Promise<void>
  list(): Ai[]
  why(): string // why no AI can be picked
  onOff(listen: (id: string) => void): () => void // the person has switched one off
  pick(not?: string[]): { brain: Brain; model?: string } | undefined
  heard(id: string, news: News): void
  onRoom(listen: (id: string) => void): () => void // one that couldn't be picked can be now
  close(): void
}

const gone = new Set<Ai["state"]>(["signed out", "at its limit", "not here"])

/** "14:05", with the day when it is another one. */
function clockTime(at: number, now: number) {
  const day = (when: number) => new Date(when).toDateString()
  const time = new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
  return day(at) === day(now) ? time : `${new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${time}`
}

/** "Claude Code is at its limit until 14:05". */
export const atLimit = (name: string, until: number | undefined, now: number) => `${name} is at its limit${until !== undefined && until > now ? ` until ${clockTime(until, now)}` : ""}`

export function openAis(o: {
  brains: Brain[]; private: Private; now: () => number; later?: (ms: number, done: () => void) => () => void
  changed?(): void // something shown has changed that isn't kept
}): Ais {
  const later = o.later ?? ((ms, done) => { const timer = setTimeout(done, ms).unref(); return () => clearTimeout(timer) })
  const listeners = new Set<(id: string) => void>()
  const switched = new Set<(id: string) => void>()
  let closed = false
  const timers = new Map<string, () => void>()
  const plans = new Map<string, NonNullable<Ai["plan"]>>() // what each last said of its plan

  const kept = () => o.brains.flatMap(brain => (o.private.get("ai", brain.id) as Kept | undefined) ?? [])
  const usable = (ai: Kept) => ai.allowed === true && !gone.has(ai.there)
  const first = (all: Kept[]) => all.find(ai => usable(ai) && ai.chosen) ?? all.find(usable)

  /** Writes what changed, with every state worked out in one place, and says who has room again. */
  function settle(change: (all: Kept[]) => void) {
    if (closed) return
    const all = kept()
    const before = new Set(all.filter(usable).map(ai => ai.id))
    change(all)
    const inUse = first(all)
    for (const ai of all) {
      ai.state = gone.has(ai.there) ? ai.there : ai.refused ? "off" : !ai.allowed ? "not asked" : ai === inUse ? "in use" : "ready"
      if (JSON.stringify(ai) !== JSON.stringify(o.private.get("ai", ai.id))) o.private.put("ai", ai.id, ai)
    }
    for (const ai of all) if (usable(ai) && !before.has(ai.id)) for (const listen of listeners) listen(ai.id)
  }

  /** The one time set here: an AI says when it has room. Then it is asked how it is, and nothing asks before. */
  function wakeAt(id: string, until: number) {
    timers.get(id)?.()
    timers.set(id, later(Math.max(0, Math.min(until - o.now(), 2 ** 31 - 1)), () => {
      const ai = !closed && (o.private.get("ai", id) as Kept | undefined)
      if (!ai || ai.there !== "at its limit") return
      delete ai.until
      o.private.anyway("ai", id, ai)
      look().catch(error => console.error(`Pact couldn't look for AIs: ${error instanceof Error ? error.name : "unknown"}`))
    }))
  }

  async function look() {
    const seen = await Promise.all(o.brains.map(async brain => {
      try { return await brain.look() } catch { return { id: brain.id, name: brain.name, about: "", state: "not here" as const, local: brain.local } }
    }))
    for (const ai of seen) if (!o.private.get("ai", ai.id)) o.private.put("ai", ai.id, { ...ai, state: "not asked", there: "ready" } as Kept)
    settle(all => {
      for (const one of all) {
        const now = seen.find(ai => ai.id === one.id)!
        const limited = one.until !== undefined && one.until > o.now() && !gone.has(now.state)
        Object.assign(one, { name: now.name, about: now.about, local: now.local, note: now.note, get: now.get, models: now.models })
        one.there = limited ? "at its limit" : gone.has(now.state) ? now.state : "ready"
        if (!limited) delete one.until
      }
    })
  }

  for (const ai of kept()) if (ai.until !== undefined && ai.until > o.now()) wakeAt(ai.id, ai.until)

  return {
    look,
    why() {
      const all = kept().sort((a, b) => Number(!!b.chosen) - Number(!!a.chosen))
      const unready = all.filter(ai => !ai.refused && gone.has(ai.there) && ai.there !== "not here")
      const ai = unready.find(one => one.allowed) ?? unready[0]
      if (ai) return ai.there === "signed out" ? `${ai.name} is signed out` : atLimit(ai.name, ai.until, o.now())
      const off = all.find(one => one.refused && !gone.has(one.there))
      return off ? `${off.name} is switched off` : "No AI is ready. Choose one in Settings"
    },
    onOff(listen) {
      switched.add(listen)
      return () => { switched.delete(listen) }
    },
    list: () => kept().map(({ there: _, allowed: _a, refused: _r, chosen: _c, until: _u, ...ai }) => {
      const plan = plans.get(ai.id)
      return !plan || (plan.until !== undefined && plan.until <= o.now()) ? ai : { ...ai, plan }
    }),
    pick(not = []) {
      const ai = first(kept().filter(one => !not.includes(one.id)))
      const brain = ai && o.brains.find(one => one.id === ai.id)
      return brain && { brain, ...(ai.model !== undefined && { model: ai.model }) }
    },
    heard(id, news) {
      if (news.is === "plan") {
        plans.set(id, { used: news.used, ...(news.until !== undefined && { until: news.until }) })
        return o.changed?.()
      }
      if (news.is !== "limit" && news.is !== "signed out") return
      timers.get(id)?.()
      settle(all => {
        const ai = all.find(one => one.id === id)
        if (!ai) return
        ai.there = news.is === "limit" ? "at its limit" : "signed out"
        if (news.is === "limit" && news.until !== undefined) ai.until = news.until
        else delete ai.until
      })
      if (news.is === "limit" && news.until !== undefined) wakeAt(id, news.until)
    },
    onRoom(listen) {
      listeners.add(listen)
      return () => { listeners.delete(listen) }
    },
    close() {
      closed = true
      switched.clear()
      for (const stop of timers.values()) stop()
      listeners.clear()
    },
    handlers: {
      async look() { await look() },
      async ai(details) {
        const { id, use, model } = details
        const known = o.brains.some(brain => brain.id === id)
        if (!known || typeof use !== "boolean" || !(model === undefined || model === null || typeof model === "string" && model.length <= 200)) {
          throw new Sorry("Pact doesn't know that AI.")
        }
        if (!o.private.get("ai", id)) await look()
        settle(all => {
          for (const ai of all) if (use) ai.chosen = ai.id === id
          const ai = all.find(one => one.id === id)!
          Object.assign(ai, { allowed: use, refused: !use })
          if (!use) ai.chosen = false
          if (model === null) delete ai.model
          else if (model !== undefined) ai.model = model
        })
        if (!use) for (const listen of switched) listen(id)
      },
    },
  }
}
