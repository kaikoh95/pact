import type { Ais } from "./ais.ts"
import type { Quick } from "./brains/brain.ts"
import { SYSTEM } from "./picking.ts"

const WARM_FOR = 5 * 60_000

/** The same quick model that fills in the parts of a task, with a line of its own. Nothing when there is none, or it fails. */
export function openPicker(o: { ais: Pick<Ais, "pick">; later: (ms: number, done: () => void) => () => void }): {
  ask(sent: string, signal: AbortSignal): Promise<string | undefined>
  close(): void
} {
  let helper: { id: string; model: string | undefined; quick: Quick } | undefined
  let rest = () => {}
  return {
    async ask(sent, signal) {
      const picked = o.ais.pick()
      if (!picked?.brain.quick) return
      if (helper && (helper.id !== picked.brain.id || helper.model !== picked.model)) { void helper.quick.rest(); helper = undefined }
      helper ??= { id: picked.brain.id, model: picked.model, quick: picked.brain.quick({ system: SYSTEM, ...(picked.model !== undefined && { model: picked.model }) }) }
      rest()
      rest = o.later(WARM_FOR, () => { void helper?.quick.rest() })
      try { return await helper.quick.ask(sent, signal) } catch { return }
    },
    close() {
      rest()
      void helper?.quick.rest()
    },
  }
}
