// The one key a browser signs with: its own yes, its second yes, and later its vote in a room. The secret half stays
// in the browser, beside the keys of its line. The record's own rules check what it signs.
import { newKeys, sign } from "../../engine/src/crypto.ts"
import type { Body, Event, Id, Signer } from "../../engine/src/types.ts"

export type Signing = { key: string; secret: string } // both as hex

export const newSigning = (): Signing => newKeys(crypto.getRandomValues(new Uint8Array(32)))

export function signEntry<B extends Body>(signing: Signing, log: Id, by: Signer, body: B): Event<B> {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("")
  const unsigned = { log, nonce, by, body }
  return { ...unsigned, sig: sign(unsigned, signing.secret) }
}
