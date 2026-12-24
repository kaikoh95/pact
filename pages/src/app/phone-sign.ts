// Away from the Mac, what a person does in a room about a list is signed here, in this browser, with a key it never
// gives away. The Mac checks that it is exactly what the command says. On the Mac itself nothing is signed here.
import type { ListBody, RoomBody } from "../../../engine/src/types.ts"
import type { Room, Views, WorkList } from "../../../service/src/contract.ts"
import { signs } from "../wire.ts"

type Signer = NonNullable<Views["browsers"]>["signer"]

/** The entry, signed as this person in the room's own record. Nothing on the Mac, or where the room isn't known. */
export function signedIn(room: Room | undefined, list: WorkList, signer: Signer, body: ListBody) {
  const me = room?.people.find((person) => person.you), sign = signs()
  if (!sign || !signer || !me || !list.sign) return {}
  // the signer's own type knows a job's record; a room's entries are signed the same way
  return { signed: sign(list.sign.log, { as: "person", id: me.id, device: signer.device }, body as never) }
}

/** The same for anything else this person says in a room, such as that a share came back. */
export function signedRoom(room: Room, signer: Signer, body: RoomBody) {
  const me = room.people.find((person) => person.you), sign = signs()
  if (!sign || !signer || !me) return {}
  return { signed: sign(room.id, { as: "person", id: me.id, device: signer.device }, body as never) }
}

export { checkBody } from "./check-body.ts"
