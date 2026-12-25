// Friends: the people who accepted an invitation that this Mac's person mailed. A plain invitation makes a friend and
// nothing else. One to say a second yes, or to a circle, makes a friend as well. The list is kept on this Mac alone, in
// its private store, and is in no record and at no server.
//
// Being a friend grants nothing. It only saves the link: on a job the owner picks a friend and what they may do there,
// for that visit, and the friend's browser is let in with the keys it showed when its person accepted. Outside a visit
// that browser is on no list of who may come.
//
// Who a friend is: the address the invitation went to. Only whoever is signed in with that address, confirmed, can
// accept, and whoever mails the invitation holds the key their browser accepted with and tells this Mac that key. The
// account's own id never reaches this Mac: it would have to be kept with the invitation, or come with a token that
// could act for the friend. One address is one account at the sign-in server, so one address is one friend here.
import type { Id } from "../../engine/src/types.ts"
import type { Known } from "./contract.ts"
import type { Theirs } from "./portal.ts"

/** browser: the keys their browser has for being let into a job, and for nothing else. It showed them when its person
 *  accepted a plain invitation, or with the code that came sealed beside a circle's, or over the line it has as the
 *  second yes. They are never the keys of a pairing. Without them they are listed, and let in with a link as anybody is. second: the paired browser they say a second yes from, if they were invited to.
 *  circles: the circles they came into by a mailed invitation, and who they are there. */
export interface FriendKept { id: Id; to: string; name: string; at: number; browser?: Omit<Theirs, "name">; second?: Id; circles?: { circle: Id; member: Id }[] }
export type Came = { to: string; name: string; at: number; browser?: Omit<Theirs, "name">; second?: Id; circle?: { circle: Id; member: Id } }

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Someone accepted. One person is on the list once, by their address: what they accepted now is added to what is
 *  known of them. The day they first accepted stays, a newer browser takes the older one's place, and a name is kept
 *  until they give another. id: for someone new. */
export function befriend(all: FriendKept[], came: Came, id: () => Id): FriendKept {
  const before = all.find(one => same(one.to, came.to))
  const name = came.name.trim() && !same(came.name, came.to) ? came.name.trim() : before?.name ?? ""
  const circles = [...before?.circles ?? [], ...came.circle && !before?.circles?.some(one => one.circle === came.circle!.circle) ? [came.circle] : []]
  const browser = came.browser ?? before?.browser, second = came.second ?? before?.second
  return {
    id: before?.id ?? id(), to: before?.to ?? came.to.trim().toLowerCase(), name, at: before?.at ?? came.at,
    ...browser && { browser }, ...second !== undefined && { second }, ...circles.length && { circles },
  }
}

/** A friend as their list shows them. second: the browser that says a second yes now. circle: its name, if they are
 *  still in it. visiting: the job that the paired browser with their pass is in. */
export function shownAs(one: FriendKept, now: { second?: Id | undefined; circle(circle: Id, member: Id): string | undefined; visiting(print: string): Id | undefined }): Known {
  const circles = (one.circles ?? []).flatMap(({ circle, member }) => now.circle(circle, member) ?? [])
  const job = one.browser && now.visiting(one.browser.print)
  return {
    id: one.id, name: one.name || one.to, to: one.to, at: one.at, reach: !!one.browser,
    ...one.second !== undefined && one.second === now.second && { second: true as const },
    ...circles.length && { circles }, ...job !== undefined && { job },
  }
}
