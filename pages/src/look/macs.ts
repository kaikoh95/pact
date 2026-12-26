import type { MacLine, On, Views } from "../../../service/src/contract.ts"
import { macVersion, type MacVersion } from "../../../service/src/newer.ts"

export const onMac = (on: On): string => (on.away ? `Can’t reach ${on.name} right now` : `on ${on.name}`)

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
