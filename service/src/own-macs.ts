// A lost Mac is taken off every circle's card and its line to the main Mac ends, so it can't ask to be put back.
import type { Id } from "../../engine/src/types.ts"

export type CameBy = { id: Id; circle: Id; browser: string }
declare module "./private.ts" {
  interface Kinds { cameBy: CameBy }
}

export function openOwnMacs(o: {
  kept: { put(id: Id, value: CameBy): void; remove(id: Id): void; list(): CameBy[] }
  end(browser: string): void
  lose(circle: Id, mac: Id): void
}) {
  return {
    came(circle: Id, mac: Id, browser: string): void {
      o.kept.put(mac, { id: mac, circle, browser })
    },
    lost(mac: Id): void {
      const browser = o.kept.list().find(one => one.id === mac)?.browser
      if (browser === undefined) return
      for (const one of o.kept.list().filter(one => one.browser === browser)) {
        o.kept.remove(one.id)
        if (one.id !== mac) try { o.lose(one.circle, one.id) } catch { /* that circle is gone, or the Mac is off it already */ }
      }
      o.end(browser)
    },
  }
}
