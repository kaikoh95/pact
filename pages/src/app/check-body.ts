import { print } from "../../../engine/src/crypto.ts"
import type { ListBody } from "../../../engine/src/types.ts"

/** The reason's fingerprint uses the entry that is checked as its salt, as the Mac does. */
export const checkBody = (list: { id: string }, part: { id: string; done?: string }, right: boolean, why: string): ListBody | undefined =>
  part.done === undefined ? undefined : { kind: "part.checked", list: list.id, part: part.id, done: part.done, how: "person", found: right ? "right" : "wrong", why: print(why.trim().slice(0, 2000), part.done) }
