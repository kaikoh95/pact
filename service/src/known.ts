import type { Id } from "../../engine/src/types.ts"
import type { Known } from "./contract.ts"
import type { Theirs } from "./portal.ts"

export type Keys = Omit<Theirs, "name">
export type Device = Keys & { seen: number }
/** Without them and tie the friend accepted under an older Pact, and is known by browser alone until that browser is next signed in. second: also from an older Pact. */
export interface FriendKept { id: Id; to: string; name: string; at: number; them?: string; tie?: string; devices?: Device[]; browser?: Keys; second?: Id; secondFor?: number; circles?: { circle: Id; member: Id }[] }
export type Came = { to: string; name: string; at: number; them?: string; tie?: string; circle?: { circle: Id; member: Id } }

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export function befriend(all: FriendKept[], came: Came, id: () => Id): FriendKept {
  const before = (came.them !== undefined ? all.find(one => one.them === came.them) : undefined) ?? all.find(one => same(one.to, came.to))
  const name = came.name.trim() && !same(came.name, came.to) ? came.name.trim() : before?.name ?? ""
  const circles = [...before?.circles ?? [], ...came.circle && !before?.circles?.some(one => one.circle === came.circle!.circle) ? [came.circle] : []]
  const { id: _, to: __, name: ___, at: ____, circles: _____, ...rest } = before ?? {} as Partial<FriendKept>
  return {
    ...rest, id: before?.id ?? id(), to: before?.to ?? came.to.trim().toLowerCase(), name, at: before?.at ?? came.at,
    ...came.them !== undefined && { them: came.them }, ...came.tie !== undefined && { tie: came.tie }, ...circles.length && { circles },
  }
}

export function keysOf(one: Pick<FriendKept, "devices" | "browser">): Keys[] {
  const all = [...[...one.devices ?? []].sort((a, b) => b.seen - a.seen), ...one.browser ? [one.browser] : []]
  return all.filter((keys, i) => all.findIndex(other => other.print === keys.print) === i).map(({ print, key, sign }) => ({ print, key, sign }))
}

export function shownAs(one: FriendKept, now: { second?: Id | undefined; account(id: Id): string | undefined; circle(circle: Id, member: Id): string | undefined; visiting(print: string): Id | undefined }): Known {
  const circles = (one.circles ?? []).flatMap(({ circle, member }) => now.circle(circle, member) ?? [])
  const keys = keysOf(one), job = keys.map(keys => now.visiting(keys.print)).find(job => job !== undefined)
  const second = now.second !== undefined && (one.second === now.second || (one.them !== undefined && now.account(now.second) === one.them))
  return {
    id: one.id, name: one.name || one.to, to: one.to, at: one.at, reach: keys.length > 0,
    ...second && { second: true as const },
    ...circles.length && { circles }, ...job !== undefined && { job },
  }
}
