// Friends: the people who confirmed an invitation that this Mac's person made. Every invitation makes a friend, and
// some ask its person into a circle or to say a second yes as well. The list is kept on this Mac alone, in its private
// store, and is in no record and at no server.
//
// Being a friend grants nothing. It only saves the link: on a job the owner picks a friend and what they may do there,
// for that visit, and the browsers of the friend's account are let in with the public keys they left. Outside a visit
// those browsers are on no list of who may come.
//
// Who a friend is: an account, which the place that keeps invitations names by a hash, with the address that the
// sign-in server confirmed for it. That place checked the account when it confirmed, and checks it again whenever one
// of its browsers leaves its keys. Nothing of the account's sign-in ever reaches this Mac: no token, and so nothing
// that could act for the friend. One address is one account at the sign-in server, so one address is one friend here.
import type { Id } from "../../engine/src/types.ts"
import type { Known } from "./contract.ts"
import type { Theirs } from "./portal.ts"

export type Keys = Omit<Theirs, "name">
/** The keys one browser of the account left to be let into a job with. seen: when it last said it is there. */
export type Device = Keys & { seen: number }
/** them, tie: the account, and what the place that keeps invitations calls its link with this Mac's person. Without
 *  them the friend accepted under an older Pact, and is known by one browser alone until that browser is next signed in.
 *  devices: the browsers of the account, for a visit to a job. browser: the one browser an older Pact knew.
 *  second: the paired browser that said a second yes under an older Pact. secondFor: they say a second yes above this
 *  amount, from any browser of their account. circles: the circles they came into by an invitation, and who they are there. */
export interface FriendKept { id: Id; to: string; name: string; at: number; them?: string; tie?: string; devices?: Device[]; browser?: Keys; second?: Id; secondFor?: number; circles?: { circle: Id; member: Id }[] }
export type Came = { to: string; name: string; at: number; them?: string; tie?: string; circle?: { circle: Id; member: Id } }

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Someone confirmed. One person is on the list once, by their account and else by their address: what they confirmed
 *  now is added to what is known of them. The day they first accepted stays, and a name is kept until they give
 *  another. id: for someone new. */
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

/** The keys a friend is let into a job with: those of their account's browsers, the one seen last first, and the one
 *  browser an older Pact knew. Each once. */
export function keysOf(one: Pick<FriendKept, "devices" | "browser">): Keys[] {
  const all = [...[...one.devices ?? []].sort((a, b) => b.seen - a.seen), ...one.browser ? [one.browser] : []]
  return all.filter((keys, i) => all.findIndex(other => other.print === keys.print) === i).map(({ print, key, sign }) => ({ print, key, sign }))
}

/** A friend as their list shows them. second: they say a second yes now. circle: its name, if they are still in it.
 *  visiting: the job that a browser of theirs is in. */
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
