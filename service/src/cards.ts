import { limits } from "../../engine/src/limits.ts"
import { canon } from "../../engine/src/canon.ts"
import type { Device, Hex, Id, RoomBody } from "../../engine/src/types.ts"
import type { Card, List, Mac } from "./between.ts"

export const MACS = limits.room.macs

export function withMac(card: Card, mac: Mac): Card | undefined {
  const there = card.macs.find(one => one.id === mac.id)
  if (there) return there.key === mac.key && there.line === mac.line && there.meet === mac.meet ? card : undefined
  if (card.macs.length >= MACS || card.macs.some(one => one.key === mac.key || one.line === mac.line || one.meet === mac.meet)) return
  return { ...card, v: card.v + 1, macs: [...card.macs, { id: mac.id, key: mac.key, line: mac.line, meet: mac.meet }] }
}

export function withoutMac(card: Card, mac: Id, pact: Hex): Card | undefined {
  if (!card.macs.some(one => one.id === mac) || card.macs.length < 2 || pact === card.pact.key) return
  return { ...card, v: card.v + 1, macs: card.macs.filter(one => one.id !== mac), pact: { ...card.pact, key: pact } }
}

export function withPhone(card: Card, phone: { id: Id; key: Hex }): Card | undefined {
  const there = card.phones.find(one => one.id === phone.id)
  if (there?.key === phone.key) return card
  const keys = [card.pact.key, ...card.macs.map(one => one.key), ...card.phones.map(one => one.key)]
  if (keys.includes(phone.key) || card.macs.some(one => one.id === phone.id)) return
  if (there) return { ...card, v: card.v + 1, phones: card.phones.map(one => one === there ? { id: phone.id, key: phone.key } : one) }
  if (card.phones.length >= MACS) return
  return { ...card, v: card.v + 1, phones: [...card.phones, { id: phone.id, key: phone.key }] }
}

export function withoutPhones(card: Card, phones: Id[]): Card {
  const rest = card.phones.filter(one => !phones.includes(one.id))
  return rest.length === card.phones.length ? card : { ...card, v: card.v + 1, phones: rest }
}

export function isOut(list: List, left: Id[], card: Card | undefined, me: Id, device: Id | undefined): boolean {
  if (!list.members.some(member => member.id === me) || left.includes(me)) return true
  return card !== undefined && device !== undefined && !card.macs.some(mac => mac.id === device)
}

export function afterTwo(mine: List, theirs: List, before?: List): List {
  const [first, second] = canon(mine) < canon(theirs) ? [mine, theirs] : [theirs, mine]
  const inFirst = new Set(first.members.map(member => member.id)), inSecond = new Set(second.members.map(member => member.id))
  const was = before && new Set(before.members.map(member => member.id))
  const members = [...first.members, ...second.members.filter(member => !inFirst.has(member.id))]
    .filter(member => (inFirst.has(member.id) && inSecond.has(member.id)) || (was !== undefined && !was.has(member.id)))
  const name = before && first.name === before.name ? second.name : first.name
  return { circle: mine.circle, v: mine.v + 1, name, starter: mine.starter, members }
}

export const twoNote = (whose: string, what: "card" | "list") => `${whose}'s Macs told different people different things. Pact kept the ${what} it had.`

export const againAfter = (round: number): number | undefined => [2000, 5000, 15_000, 60_000][round]

export function removal(device: Device, pactInRoom: Hex, pactOnCard: Hex | undefined): (RoomBody & { kind: "device.removed" }) | undefined {
  if (device.name !== "Mac") return { kind: "device.removed", device: device.id }
  return pactOnCard === undefined || pactOnCard === pactInRoom ? undefined : { kind: "device.removed", device: device.id, pact: pactOnCard }
}

export const newDevices = (inRoom: Device[], onCard: Device[]): Device[] => onCard.filter(d => !inRoom.some(one => one.id === d.id || one.key === d.key))

export const WISHES = limits.room.wishes

export type Wish = { id: Id; by: Id; until: number }

export function wishesWith(wishes: Wish[], members: Id[], now: number, more?: Wish): Wish[] {
  const good = wishes.filter(wish => members.includes(wish.by) && wish.until > now && wish.by !== more?.by)
  return more && members.includes(more.by) && more.until > now && good.length < WISHES ? [...good, more] : good
}

export const passesOn = (wish: { until: number } | undefined, from: Id, starter: Id, now: number): boolean => wish !== undefined && from === starter && wish.until > now
