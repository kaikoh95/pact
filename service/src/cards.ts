// The rules of a person's own devices on their card in a circle, and of what follows when two of their Macs said
// different things. Each is a function of what is given to it, so that it can be tried without a circle.
import { limits } from "../../engine/src/limits.ts"
import { canon } from "../../engine/src/canon.ts"
import type { Device, Hex, Id, RoomBody } from "../../engine/src/types.ts"
import type { Card, List, Mac } from "./between.ts"

export const MACS = limits.room.macs // of one person in one circle, and as many phones, from limits.json

/** The next card with one more Mac of the same person. The card itself if that Mac is on it already. Nothing if there
 *  are ten, or if another Mac of theirs has its id or one of its keys. */
export function withMac(card: Card, mac: Mac): Card | undefined {
  const there = card.macs.find(one => one.id === mac.id)
  if (there) return there.key === mac.key && there.line === mac.line && there.meet === mac.meet ? card : undefined
  if (card.macs.length >= MACS || card.macs.some(one => one.key === mac.key || one.line === mac.line || one.meet === mac.meet)) return
  return { ...card, v: card.v + 1, macs: [...card.macs, { id: mac.id, key: mac.key, line: mac.line, meet: mac.meet }] }
}

/** The next card without a Mac that is lost, and with a new key for their Pact, because the lost Mac has the old one.
 *  Nothing if that Mac isn't on it, if it is the only one, or if the key isn't new. */
export function withoutMac(card: Card, mac: Id, pact: Hex): Card | undefined {
  if (!card.macs.some(one => one.id === mac) || card.macs.length < 2 || pact === card.pact.key) return
  return { ...card, v: card.v + 1, macs: card.macs.filter(one => one.id !== mac), pact: { ...card.pact, key: pact } }
}

/** The next card with a phone's signing key for this circle: the card itself if that phone is on it with that key.
 *  A phone that is on it with another key has lost that one, and the new key takes its place. Whose phone says so is
 *  for the caller to know: only that phone itself may. Nothing if there are ten, if the key is on the card already
 *  as someone else's, or if a Mac has that id. */
export function withPhone(card: Card, phone: { id: Id; key: Hex }): Card | undefined {
  const there = card.phones.find(one => one.id === phone.id)
  if (there?.key === phone.key) return card
  const keys = [card.pact.key, ...card.macs.map(one => one.key), ...card.phones.map(one => one.key)]
  if (keys.includes(phone.key) || card.macs.some(one => one.id === phone.id)) return
  if (there) return { ...card, v: card.v + 1, phones: card.phones.map(one => one === there ? { id: phone.id, key: phone.key } : one) }
  if (card.phones.length >= MACS) return
  return { ...card, v: card.v + 1, phones: [...card.phones, { id: phone.id, key: phone.key }] }
}

/** The next card without these phones. The card itself if none of them is on it. */
export function withoutPhones(card: Card, phones: Id[]): Card {
  const rest = card.phones.filter(one => !phones.includes(one.id))
  return rest.length === card.phones.length ? card : { ...card, v: card.v + 1, phones: rest }
}

/** Whether this Mac is out of the circle: its person isn't on the list, they left, which another Mac of theirs may
 *  have said, or their newest card no longer has this Mac. */
export function isOut(list: List, left: Id[], card: Card | undefined, me: Id, device: Id | undefined): boolean {
  if (!list.members.some(member => member.id === me) || left.includes(me)) return true
  return card !== undefined && device !== undefined && !card.macs.some(mac => mac.id === device)
}

/** The list that follows two lists with one number, which the starter's two Macs signed at the same time. It keeps
 *  every removal: whoever is missing from either is out. Someone new in one of them stays, which is known only with
 *  the list before. Both Macs work out the same one, whichever of the two each of them had. */
export function afterTwo(mine: List, theirs: List, before?: List): List {
  const [first, second] = canon(mine) < canon(theirs) ? [mine, theirs] : [theirs, mine]
  const inFirst = new Set(first.members.map(member => member.id)), inSecond = new Set(second.members.map(member => member.id))
  const was = before && new Set(before.members.map(member => member.id))
  const members = [...first.members, ...second.members.filter(member => !inFirst.has(member.id))]
    .filter(member => (inFirst.has(member.id) && inSecond.has(member.id)) || (was !== undefined && !was.has(member.id)))
  // a name that only one of them changed is the new one
  const name = before && first.name === before.name ? second.name : first.name
  return { circle: mine.circle, v: mine.v + 1, name, starter: mine.starter, members }
}

/** What a circle says when two different signed cards, or lists, have one number: one of their owner's Macs signed
 *  both, or two of them one each. */
export const twoNote = (whose: string, what: "card" | "list") => `${whose}'s Macs told different people different things. Pact kept the ${what} it had.`

/** How long after a Mac's meeting point has turned this one away for good it is dialled once more, or nothing: then it
 *  waits for the next reason. The other Mac may only not have had the newest card yet. */
export const againAfter = (round: number): number | undefined => [2000, 5000, 15_000, 60_000][round]

/** What takes a device that its person's newest card no longer has out of a room. A lost Mac had their Pact's key, so
 *  it goes with the new key that the card names, and then that Mac's Pact key signs nothing any more. Nothing while the
 *  card still names the key the room has: every Mac of theirs writes this, and the engine takes the first. */
export function removal(device: Device, pactInRoom: Hex, pactOnCard: Hex | undefined): (RoomBody & { kind: "device.removed" }) | undefined {
  if (device.name !== "Mac") return { kind: "device.removed", device: device.id }
  return pactOnCard === undefined || pactOnCard === pactInRoom ? undefined : { kind: "device.removed", device: device.id, pact: pactOnCard }
}

/** The devices on a person's newest card that a room doesn't have yet, neither by their id nor by their key. */
export const newDevices = (inRoom: Device[], onCard: Device[]): Device[] => onCard.filter(d => !inRoom.some(one => one.id === d.id || one.key === d.key))

export const WISHES = limits.room.wishes // that a circle's starter is asked at once

/** A wish to bring someone in, as the starter's Mac keeps it. */
export type Wish = { id: Id; by: Id; until: number }

/** The wishes a starter keeps: only of members, only while they last, one for each member, where a new one takes the
 *  place of that member's old one, and five in all: a sixth member's isn't taken. */
export function wishesWith(wishes: Wish[], members: Id[], now: number, more?: Wish): Wish[] {
  const good = wishes.filter(wish => members.includes(wish.by) && wish.until > now && wish.by !== more?.by)
  return more && members.includes(more.by) && more.until > now && good.length < WISHES ? [...good, more] : good
}

/** Whether an invitation that arrives is passed on to the person a wish names, and not shown as brought: only one from
 *  the starter of the circle, while the wish lasts. */
export const passesOn = (wish: { until: number } | undefined, from: Id, starter: Id, now: number): boolean => wish !== undefined && from === starter && wish.until > now
