// The published Noise test cases, run with the library we use and noble underneath. If these fail, nothing else counts.
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { x25519 } from "@noble/curves/ed25519.js"
import { Handshake, noble } from "../src/noise.ts"

type Case = Record<string, any>
const hex = (s?: string) => s === undefined ? undefined : new Uint8Array(Buffer.from(s, "hex"))
const show = (b: Uint8Array) => Buffer.from(b).toString("hex")
const keys = (s?: string) => s === undefined ? undefined : { secret: hex(s)!, public: x25519.getPublicKey(hex(s)!) }
const OURS = /^Noise_([A-Za-z0-9+]+)_25519_ChaChaPoly_BLAKE2s$/

function run(v: Case, pattern: string) {
  const side = (role: "initiator" | "responder", at: "init" | "resp") => new Handshake(noble, pattern, role, {
    prologue: hex(v[`${at}_prologue`]), staticKeypair: keys(v[`${at}_static`]), remoteStaticPublicKey: hex(v[`${at}_remote_static`]),
    pregeneratedEphemeralKeypair: keys(v[`${at}_ephemeral`]), preSharedKeys: v[`${at}_psks`]?.map(hex),
  } as never)
  const I = side("initiator", "init"), R = side("responder", "resp")
  const oneWay = /^(N|K|X)(psk\d)?$/.test(pattern)
  let a: any, b: any, mine = true
  for (const message of v.messages) {
    const from: Handshake = mine ? I : R, to: Handshake = mine ? R : I, payload: Uint8Array = hex(message.payload)!
    if (!a) {
      const wrote = from.writeMessage(payload)
      assert.equal(show(wrote.packet), message.ciphertext, pattern)
      const read = to.readMessage(wrote.packet)
      assert.deepEqual(read.message, payload, pattern)
      if (wrote.finished) {
        a = mine ? wrote.finished : read.finished
        b = mine ? read.finished : wrote.finished
        if (v.handshake_hash) assert.equal(show(I.handshakeHash), v.handshake_hash, pattern)
        assert.equal(show(I.handshakeHash), show(R.handshakeHash), pattern)
      }
    } else {
      const s: any = mine ? a : b, t: any = mine ? b : a
      const sealed: Uint8Array = s.send.encrypt(payload)
      assert.equal(show(sealed), message.ciphertext, pattern)
      assert.deepEqual(t.recv.decrypt(sealed), payload, pattern)
    }
    if (!oneWay) mine = !mine
  }
}

for (const [file, count] of [["snow", 51], ["cacophony", 59]] as const) test(`every published case for our ciphers in ${file}`, () => {
  const { from, vectors: all }: { from: string; vectors: Case[] } = JSON.parse(readFileSync(new URL(`../../relay/test/vectors/${file}.txt`, import.meta.url), "utf8"))
  assert.match(from ?? "", /snow/, "it says where the cases come from")
  const ran: string[] = []
  for (const v of all) {
    const pattern = OURS.exec(v.protocol_name ?? v.name)?.[1]
    if (!pattern) continue
    run(v, pattern)
    ran.push(pattern)
  }
  assert.equal(ran.length, count, "none is left out")
  assert.equal(all.length, count, "and only what is run is kept")
  assert.ok(ran.includes("KK"))
  if (file === "cacophony") assert.ok(ran.includes("XKpsk3"))
})
