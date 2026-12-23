import { test } from "node:test"
import assert from "node:assert/strict"
import { newKeys, print, sign, signed } from "../src/crypto.ts"

const one = newKeys(new Uint8Array(32).fill(1))
const two = newKeys(new Uint8Array(32).fill(2))

test("the same seed gives the same Ed25519 keys (RFC 8032, first vector)", () => {
  const seed = Uint8Array.from(Buffer.from("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60", "hex"))
  const published = "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"
  assert.equal(newKeys(seed).key, published)
})
test("a seed that is not 32 bytes is not a key", () => assert.throws(() => newKeys(new Uint8Array(31))))
test("what was signed is recognised, whatever the order of its keys", () => {
  const sig = sign({ a: 1, b: "x" }, one.secret)
  assert.equal(signed({ b: "x", a: 1 }, sig, one.key), true)
})
test("a changed letter, a wrong key and a broken signature are false, never an exception", () => {
  const sig = sign({ a: "pay" }, one.secret)
  assert.equal(signed({ a: "pax" }, sig, one.key), false)
  assert.equal(signed({ a: "pay" }, sig, two.key), false)
  for (const bad of ["", "zz", sig.slice(2), "0".repeat(128), sig.slice(0, -1) + (sig.endsWith("0") ? "1" : "0"), 5 as never, undefined as never]) {
    assert.equal(signed({ a: "pay" }, bad, one.key), false)
  }
  for (const key of ["", "zz", "0".repeat(64), "f".repeat(64), null as never]) assert.equal(signed({ a: "pay" }, sig, key), false)
  assert.equal(signed({ a: 1.5 }, sig, one.key), false)
})
test("the same contents with two salts give two prints", () => {
  assert.match(print("ab", "c"), /^[0-9a-f]{64}$/)
  assert.notEqual(print("lamp", "salt1"), print("lamp", "salt2"))
})
test("where the contents end and the salt begins is never in doubt", () => {
  assert.notEqual(print("ab", "c"), print("b", "ca"))
  assert.notEqual(print("c", "ab"), print("bc", "a"))
  assert.equal(print("lamp", "s"), print(new TextEncoder().encode("lamp"), "s"))
})
