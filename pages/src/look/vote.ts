// What a paired browser signs when it answers the group's question or checks what was done. The Mac's own window
// signs nothing in the page. Here only what is signed is put together: the key is the wire's affair.
import type { Hex, Id, RoomBody, Seen, Signer } from "../../../engine/src/types.ts"
import type { GroupQuestion, Room } from "../../../service/src/contract.ts"

/** What a browser signs about: the question's own sign and, once the step was done, the hash of the entry that says so. */
export type PhoneSign = GroupQuestion["sign"] & { done?: Hex }

type Answered = Extract<RoomBody, { kind: "step.answered" }>
type Checked = Extract<RoomBody, { kind: "step.checked" }>
export type Parts<B extends RoomBody> = { log: Id; by: Signer; seen: Seen; body: B }

const by = (sign: PhoneSign, device: Id): Signer | undefined => (sign.me && sign.seen ? { as: "person", id: sign.me, device } : undefined)

/** A yes or a no to a step. It names the entry that asked, so it counts for nothing else. Nothing: it can't be signed here. */
export function votes(sign: PhoneSign, step: Id, device: Id, yes: boolean): Parts<Answered> | undefined {
  const who = by(sign, device)
  return who && { log: sign.log, by: who, seen: sign.seen, body: { kind: "step.answered", step, asked: sign.asked, yes } }
}

/** "It's right" or "Something's wrong" about a step that was done. It names the entry that says it was done. */
export function checks(sign: PhoneSign, step: Id, device: Id, right: boolean): Parts<Checked> | undefined {
  const who = by(sign, device)
  return who && sign.done ? { log: sign.log, by: who, seen: sign.seen, body: { kind: "step.checked", step, done: sign.done, found: right ? "right" : "wrong" } } : undefined
}

/** Anything else this person says in a room, such as about a list or that a share came back. It names the room's newest
 *  entry. Nothing: it can't be signed here. */
export function says<B extends RoomBody>(room: Pick<Room, "id" | "people" | "sign">, device: Id | undefined, body: B): Parts<B> | undefined {
  const me = room.people.find((person) => person.you)
  return me && device && room.sign?.seen ? { log: room.id, by: { as: "person", id: me.id, device }, seen: room.sign.seen, body } : undefined
}
