// Away from the Mac, what a person does in a room is signed here, in this browser, with a key it never gives away.
// The Mac checks that it is exactly what the command says. On the Mac itself nothing is signed here.
import type { Event, ListBody, RoomBody } from "../../../engine/src/types.ts"
import type { Room, Views, WorkList } from "../../../service/src/contract.ts"
import { send } from "../line.ts"
import { says, type Parts } from "../look/vote.ts"
import { phones } from "../wire.ts"

type Signer = NonNullable<Views["browsers"]>["signer"]

/** Signed with this browser's own key for the room's circle, the only key of a browser that a room's record takes. The
 *  Mac hears of that key first, and again where the room doesn't know it: neither this browser, nor, where the Mac says
 *  which keys the room has, this key, as after the browser lost the one it had. Nothing: at the Mac, where the service
 *  signs, or where this can't be signed yet. */
export async function signed<B extends RoomBody>(room: Pick<Room, "circle" | "sign">, parts: Parts<B> | undefined) {
  const phone = phones()
  if (!phone || !parts || parts.by.as !== "person") return undefined
  const mine = await phone(room.circle), device = parts.by.device
  if (!mine.told || !room.sign?.devices.includes(device) || room.sign.keys?.includes(mine.key) === false) {
    await send("circle", { id: room.circle, phone: { id: device, key: mine.key } })
    await mine.heard()
  }
  return mine.write(parts.log, parts.by, parts.body, parts.seen)
}

/** The entry about a list, signed as this person in the room's own record. Nothing on the Mac, or where the room isn't known. */
export async function signedIn(room: Room | undefined, list: WorkList, signer: Signer, body: ListBody) {
  const event = room && list.sign ? await signed(room, says(room, signer?.device, body)) : undefined
  // a command's own type knows a job's record; a room's entries are signed the same way
  return event ? { signed: event as unknown as Event } : {}
}

/** The same for anything else this person says in a room, such as that a share came back. */
export async function signedRoom(room: Room, signer: Signer, body: RoomBody) {
  const event = await signed(room, says(room, signer?.device, body))
  return event ? { signed: event as unknown as Event } : {}
}

export { checkBody } from "./check-body.ts"
