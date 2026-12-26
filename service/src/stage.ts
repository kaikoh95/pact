import type { Stage } from "./contract.ts"
import type { Hands } from "./hands.ts"
import type { Views } from "./views.ts"

const TRIP = 400

/** job: the one that has the desktop, which is the one the overlay is about. */
export function openStage(o: { views: Views; hands: Hands; later: (ms: number, done: () => void) => () => void; job: () => Stage }) {
  let over: boolean | null = null

  o.views.provide("stage", o.job)

  function change() {
    o.views.changed("stage")
    const on = o.job() !== null
    if (on === over || !o.hands.here) return
    over = on
    o.hands.ask("stage", { on }).catch(() => { over = null })
  }

  return {
    change,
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
