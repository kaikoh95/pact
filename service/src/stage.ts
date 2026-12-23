// Where the avatar is, for the layer over the window Pact is working in: the window in front, or else the one that moved last.
import type { Stage } from "./contract.ts"
import type { Hands } from "./hands.ts"
import type { Views } from "./views.ts"

/** One job that has a window. moved: a count that grows each time it does something. */
export type OnStage = NonNullable<Stage> & { moved: number }

const TRIP = 400 // the avatar's way there takes less than half a second

export function openStage(o: { views: Views; hands: Hands; later: (ms: number, done: () => void) => () => void; jobs: () => OnStage[] }) {
  let front: number | null = null
  let over: number | null = null // the window the hands keep the layer over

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
    /** New hands have no layer yet. */
    reset() { over = null; change() },
    /** Gives the avatar time to get there, if anybody sees it. */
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
