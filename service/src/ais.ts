// The AIs on this Mac: which are here, which the person allows, and which one does the next job.
import type { Brain, News } from "./brains/brain.ts"
import type { Ai } from "./contract.ts"
import { Sorry, type Handlers } from "./line.ts"
import type { Private } from "./private.ts"

/** there: what the AI itself can tell. The state shown also says what the person chose. */
type Kept = Ai & { there: Ai["state"]; allowed?: boolean; refused?: boolean; chosen?: boolean; until?: number }

export type Ais = {
  handlers: Pick<Handlers, "ai">
  look(): Promise<void>
  list(): Ai[]
  pick(not?: string[]): { brain: Brain; model?: string } | undefined
  heard(id: string, news: News): void
  onRoom(listen: (id: string) => void): () => void // one that couldn't be picked can be now
  close(): void
}

const gone = new Set<Ai["state"]>(["signed out", "at its limit", "not here"])

export function openAis(o: {
  brains: Brain[]; private: Private; now: () => number; later?: (ms: number, done: () => void) => () => void
  changed?(): void // something shown has changed that isn't kept
}): Ais {
  const later = o.later ?? ((ms, done) => { const timer = setTimeout(done, ms).unref(); return () => clearTimeout(timer) })
  const listeners = new Set<(id: string) => void>()
  const timers = new Map<string, () => void>()
  const plans = new Map<string, NonNullable<Ai["plan"]>>() // what each last said of its plan

  const kept = () => o.brains.flatMap(brain => (o.private.get("ai", brain.id) as Kept | undefined) ?? [])
  const usable = (ai: Kept) => ai.allowed === true && !gone.has(ai.there)
  const first = (all: Kept[]) => all.find(ai => usable(ai) && ai.chosen) ?? all.find(usable)

  /** Writes what changed, with every state worked out in one place, and says who has room again. */
  function settle(change: (all: Kept[]) => void) {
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

  async function look() {
    const seen = await Promise.all(o.brains.map(async brain => {
      try { return await brain.look() } catch { return { id: brain.id, name: brain.name, about: "", state: "not here" as const, local: brain.local } }
    }))
    for (const ai of seen) if (!o.private.get("ai", ai.id)) o.private.put("ai", ai.id, { ...ai, state: "not asked", there: "ready" } as Kept)
    settle(all => {
      for (const one of all) {
        const now = seen.find(ai => ai.id === one.id)!
        const limited = one.until !== undefined && one.until > o.now() && !gone.has(now.state)
        Object.assign(one, { name: now.name, about: now.about, local: now.local, note: now.note, billed: now.billed, get: now.get, models: now.models })
        one.there = limited ? "at its limit" : gone.has(now.state) ? now.state : "ready"
        if (!limited) delete one.until
      }
    })
  }

  return {
    look,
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
      if (news.is === "limit" && news.until !== undefined) {
        // the one time set here: an AI says when it has room, and nothing asks before then
        timers.set(id, later(Math.max(0, Math.min(news.until - o.now(), 2 ** 31 - 1)), () => settle(all => {
          const ai = all.find(one => one.id === id)
          if (ai?.there === "at its limit") { ai.there = "ready"; delete ai.until }
        })))
      }
    },
    onRoom(listen) {
      listeners.add(listen)
      return () => { listeners.delete(listen) }
    },
    close() {
      for (const stop of timers.values()) stop()
      listeners.clear()
    },
    handlers: {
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
      },
    },
  }
}
