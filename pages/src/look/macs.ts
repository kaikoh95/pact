import type { MacLine, On, Views } from "../../../service/src/contract.ts"
import type { OwnMac } from "../wire.ts"
import { macVersion, type MacVersion } from "../../../service/src/newer.ts"

export const onMac = (on: On): string => (on.away ? `Can’t reach ${on.name} right now` : `on ${on.name}`)

/**
 * The person's Macs as the Mac that shows the page knows them, and with them those that are only on the account or paired
 * with this browser: they are apart, and have their meeting point for an id.
 * A Mac that is off says no meeting point, so its name is all there is to know it by.
 */
export function everyMac(view: Views["myMacs"], own: OwnMac[]): Views["myMacs"] {
  const known = new Set(view.macs.map((mac) => mac.meet))
  const unmatched = own.filter((one) => !known.has(one.meet))
  const macs = view.macs.map((mac): MacLine => {
    if (mac.id === view.self) return mac
    const at = mac.meet === undefined ? unmatched.findIndex((one) => one.name === mac.name) : -1
    const one = at < 0 ? own.find((one) => one.meet === mac.meet) : unmatched.splice(at, 1)[0]
    if (!one) return mac
    // What it said of its lock and its Pact is from before it was lost, and can't be asked for over that line now.
    const { locked: _, pact: _pact, ...rest } = mac
    return mac.reach === "away" && one.reach === "here" ? { ...rest, meet: one.meet, reach: "here" } : { ...mac, meet: one.meet }
  })
  return { ...view, macs: [...macs, ...unmatched.map(({ meet, name, reach }): MacLine => ({ id: meet, name: name || "Another Mac", reach, meet, running: 0, has: { recipes: [], apps: [], sites: [] }, jobs: [], asks: [] }))] }
}

export type MacChip = { id: string; name: string; off?: "asleep" | "out of reach" }

/** The Macs to pick from for one ask. None when there is only one Mac: then there is nothing to pick. */
export function macChips(macs: MacLine[] | undefined): MacChip[] {
  if (!macs || macs.length < 2) return []
  return macs.map(({ id, name, reach }) => ({ id, name, ...(reach !== "here" && { off: reach === "asleep" ? ("asleep" as const) : ("out of reach" as const) }) }))
}

export type OtherMac = Pick<MacLine, "id" | "name" | "main" | "reach" | "meet"> & { pact?: MacVersion }

/** The person's Macs besides the one that shows the page. known: the versions this Mac runs and has found. */
export function otherMacs(view: Views["myMacs"] | null | undefined, known: (string | undefined)[]): OtherMac[] {
  return (view?.macs ?? []).filter((mac) => mac.id !== view!.self).map((mac) => {
    const pact = macVersion(mac, known)
    return { id: mac.id, name: mac.name, ...(mac.main && { main: true as const }), reach: mac.reach, ...(mac.meet !== undefined && { meet: mac.meet }), ...(pact && { pact }) }
  })
}

export const UPDATE_STEPS = { downloading: (to: string) => `Downloading Pact ${to}…`, checking: () => "Checking the download…", going: () => "Updating Pact…" } as const

export function pactNote({ name, pact }: OtherMac): string | undefined {
  if (pact?.away) return `Pact ${pact.version} · Can’t reach ${name} right now`
  if (!pact) return
  return `Pact ${pact.version}${pact.to === undefined ? "" : ` · ${pact.at ? UPDATE_STEPS[pact.at](pact.to) : "Update ready"}`}`
}

const FEW = 3

export const apart = (mac: Pick<MacLine, "id" | "meet">): boolean => mac.id === mac.meet

export type Machine = Pick<MacLine, "id" | "name" | "reach" | "meet"> & { self?: true; locked?: true }

/** The Mac that shows the page comes first, as Unlock is needed there, and then the ones paired most recently. */
export function machines(view: Views["myMacs"]): { first: Machine[]; more: number; lockedMore: boolean } {
  const order = [...view.macs].sort((a, b) => Number(b.id === view.self) - Number(a.id === view.self) || (b.paired ?? 0) - (a.paired ?? 0))
  const all = order.map(({ id, name, reach, meet, locked }): Machine => {
    const self = id === view.self
    return { id, name, reach, ...(meet !== undefined && { meet }), ...(self && { self }), ...(locked && (self || reach !== "away") && { locked }) }
  })
  return { first: all.slice(0, FEW), more: Math.max(0, all.length - FEW), lockedMore: all.slice(FEW).some((mac) => mac.locked) }
}
