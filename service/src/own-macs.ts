// A lost Mac is taken off every circle's card and its line to the main Mac ends, so it can't ask to be put back.
// One taken off a card while this Mac was away is found at its next ask: what it was given is kept under the id this
// Mac paired it with, which the asker cannot choose, and the card no longer names it.
import type { Id } from "../../engine/src/types.ts"
import type { Browser } from "./contract.ts"
import { Sorry } from "./line.ts"

export type CameBy = { id: Id; circle: Id; browser: string }
declare module "./private.ts" {
  interface Kinds { cameBy: CameBy }
}

export const NOT_A_MAC = "Only another Mac of yours can ask for that."
export const TAKEN_OFF = "That Mac was removed from your rooms. Add it again as a second Mac to bring it back."

/**
 * given: what this asker was given before. A pairing older than the mark of a Mac counts as one if it was given a circle.
 * onCard: undefined where the circle is not here to say.
 */
export function ownMacSays(asker: Pick<Browser, "what" | "mac">, given: Pick<CameBy, "id" | "circle">[], onCard: (circle: Id, mac: Id) => boolean | undefined): "yes" | "not a Mac" | { lost: Id } {
  if (asker.what !== "mine" || (asker.mac !== true && !given.length)) return "not a Mac"
  const lost = given.find(one => onCard(one.circle, one.id) === false)
  return lost ? { lost: lost.id } : "yes"
}

/**
 * Who may say yes to an update of Pact over a paired line: the person's own browser, or another Mac of theirs, which
 * is then checked as one. Never a friend, somebody from a room, or who says a second yes.
 */
export const updateAsker = (asker: Pick<Browser, "what" | "mac">): "person" | "mac" | undefined =>
  asker.what !== "mine" ? undefined : asker.mac === true ? "mac" : "person"
export const NOT_YOURS = "Only you can update Pact on your Mac."

export function openOwnMacs(o: {
  kept: { put(id: Id, value: CameBy): void; remove(id: Id): void; list(): CameBy[] }
  end(browser: string): void
  lose(circle: Id, mac: Id): void
  onCard(circle: Id, mac: Id): boolean | undefined
}) {
  /** but: the card it is off already. */
  function offCards(browser: string, but?: Id): void {
    for (const one of o.kept.list().filter(one => one.browser === browser)) {
      o.kept.remove(one.id)
      if (one.id !== but) try { o.lose(one.circle, one.id) } catch { /* that circle is gone, or the Mac is off it already */ }
    }
  }
  function lost(mac: Id): void {
    const browser = o.kept.list().find(one => one.id === mac)?.browser
    if (browser === undefined) return
    offCards(browser, mac)
    o.end(browser)
  }
  return {
    asks(asker: Pick<Browser, "id" | "what" | "mac">): void {
      const said = ownMacSays(asker, o.kept.list().filter(one => one.browser === asker.id), o.onCard)
      if (said === "not a Mac") throw new Sorry(NOT_A_MAC)
      if (said === "yes") return
      lost(said.lost)
      throw new Sorry(TAKEN_OFF)
    },
    came(circle: Id, mac: Id, browser: string): void {
      o.kept.put(mac, { id: mac, circle, browser })
    },
    lost,
    offCards,
  }
}
