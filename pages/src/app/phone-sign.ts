import type { Event, ListBody, RoomBody } from "../../../engine/src/types.ts"
import type { Room, Views, WorkList } from "../../../service/src/contract.ts"
import { send } from "../line.ts"
import { says, type Parts } from "../look/vote.ts"
import { phones } from "../wire.ts"

type Signer = NonNullable<Views["browsers"]>["signer"]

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

export async function signedIn(room: Room | undefined, list: WorkList, signer: Signer, body: ListBody) {
  const event = room && list.sign ? await signed(room, says(room, signer?.device, body)) : undefined
  return event ? { signed: event as unknown as Event } : {}
}

export async function signedRoom(room: Room, signer: Signer, body: RoomBody) {
  const event = await signed(room, says(room, signer?.device, body))
  return event ? { signed: event as unknown as Event } : {}
}

export { checkBody } from "./check-body.ts"
