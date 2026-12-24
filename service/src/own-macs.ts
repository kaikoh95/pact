// Which of a person's other Macs came into which circle through which paired line of the main Mac. A Mac that is lost
// is lost everywhere: taken off one circle's card, it is taken off the others too, and its line to the main Mac ends,
// so that it can't ask to be put back on a card by itself.
import type { Id } from "../../engine/src/types.ts"

export type CameBy = { id: Id; circle: Id; browser: string } // id: the Mac's own in that circle
declare module "./private.ts" {
  interface Kinds { cameBy: CameBy }
}

export function openOwnMacs(o: {
  kept: { put(id: Id, value: CameBy): void; remove(id: Id): void; list(): CameBy[] }
  /** Ends a paired line of this Mac. */
  end(browser: string): void
  /** Takes a Mac off this person's card in one circle. */
  lose(circle: Id, mac: Id): void
}) {
  return {
    /** A Mac was put on the card in a circle, asked over this paired line. */
    came(circle: Id, mac: Id, browser: string): void {
      o.kept.put(mac, { id: mac, circle, browser })
    },
    /** A Mac was taken off a card as lost: off the other circles' cards too, and its line ends. */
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
