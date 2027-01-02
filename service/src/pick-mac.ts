// Used by the pages too, so nothing in here needs Node.
import type { MacLine } from "./contract.ts"

export type Needs = { recipe?: { id: string; name: string }; apps: string[]; sites: string[] }
export const NOTHING: Needs = { apps: [], sites: [] }

type Facts = Pick<MacLine, "id" | "name" | "main" | "here" | "reach" | "locked" | "paused" | "running" | "has">
const cannot = (mac: Facts) => (mac.reach === "asleep" ? `${mac.name} is asleep` : `Pact can't reach ${mac.name}`)

/**
 * The Mac for a new ask, with no AI in it. A Mac counts when it is on, within reach and Pact is open there. A locked
 * one counts too: its Pact asks the person to unlock it, and never unlocks by itself.
 * A paused one is taken only when all are: the job then waits there until it is resumed.
 * forced: the person named the Mac for this one ask.
 */
export function pickMac(macs: Facts[], needs: Needs = NOTHING, forced?: string): { mac: string } | { no: string } {
  const lacks = (mac: Facts) => (needs.recipe && !mac.has.recipes.includes(needs.recipe.id) ? `${mac.name} doesn't have the recipe “${needs.recipe.name}”` : undefined)
  const why = (mac: Facts) => (mac.reach !== "here" ? cannot(mac) : lacks(mac))
  if (forced !== undefined) {
    const mac = macs.find(one => one.id === forced)
    if (!mac) return { no: "That Mac isn't one of yours any more. Pick another." }
    const no = why(mac)
    return no ? { no: `${no}, so it can't take this. Pick another Mac, or let Pact pick.` } : { mac: mac.id }
  }
  const can = macs.filter(mac => !why(mac)), going = can.filter(mac => !mac.paused), able = going.length ? going : can
  if (!able.length) return { no: `No Mac of yours can take this right now: ${macs.map(why).join(", ")}.` }
  const known = able.filter(mac => needs.apps.every(app => mac.has.apps.includes(app)) && needs.sites.every(site => mac.has.sites.includes(site)))
  const having = known.length ? known : able
  const unlocked = having.filter(mac => !mac.locked)
  const open = unlocked.length ? unlocked : having
  const fewest = Math.min(...open.map(mac => mac.running))
  const least = open.filter(mac => mac.running === fewest)
  const best = least.find(mac => mac.here) ?? least.find(mac => mac.main) ?? least.toSorted((a, b) => a.id.localeCompare(b.id))[0]!
  return { mac: best.id }
}
