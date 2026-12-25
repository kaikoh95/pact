import type { Stage } from "./contract.ts"
import type { Hands } from "./hands.ts"
import type { Views } from "./views.ts"

export type OnStage = NonNullable<Stage> & { moved: number }

const TRIP = 400

export function openStage(o: { views: Views; hands: Hands; later: (ms: number, done: () => void) => () => void; jobs: () => OnStage[] }) {
  let front: number | null = null
  let over: number | null = null

  function shown(): Stage {
    const jobs = o.jobs()
    const job = jobs.find(one => one.window === front) ?? jobs.sort((a, b) => b.moved - a.moved)[0]
    if (!job) return null
    const { moved: _, ...stage } = job
    return stage
  }
  o.views.provide("stage", shown)

  function change() {
    o.views.changed("stage")
    const window = shown()?.window ?? null
    if (window === over || !o.hands.here) return
    over = window
    o.hands.ask("stage", { window }).catch(() => { over = null })
  }

  return {
    change,
    front(window: number | null) { front = window; change() },
    reset() { over = null; change() },
    async go(signal: AbortSignal) {
      if (!o.views.watched("stage") || signal.aborted) return
      await new Promise<void>(done => {
        const end = () => { stop(); signal.removeEventListener("abort", end); done() }
        const stop = o.later(TRIP, end)
        signal.addEventListener("abort", end)
      })
    },
  }
}
