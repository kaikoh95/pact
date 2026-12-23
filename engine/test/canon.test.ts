import { test } from "node:test"
import assert from "node:assert/strict"
import { canon, NotCanonical } from "../src/canon.ts"

test("key order does not matter", () => {
  assert.equal(canon({ b: 1, a: [true, null, "x"] }), '{"a":[true,null,"x"],"b":1}')
  assert.equal(canon({ a: { d: 2, c: 1 } }), canon({ a: { c: 1, d: 2 } }))
})
test("keys sort by UTF-16 code units, as RFC 8785 says", () => {
  assert.equal(canon({ "\u20ac": 1, "\r": 2, "1": 3, "\ud83d\ude00": 4, "\u0080": 5 }), '{"\\r":2,"1":3,"\u0080":5,"\u20ac":1,"\ud83d\ude00":4}')
})
test("strings are escaped as JSON and numbers are whole", () => {
  assert.equal(canon("a\"\n\u0001"), '"a\\"\\n\\u0001"')
  assert.equal(canon([-0, -5, Number.MAX_SAFE_INTEGER]), "[0,-5,9007199254740991]")
  assert.equal(canon(Object.assign(Object.create(null), { a: 1 })), '{"a":1}')
})
const cyclic: unknown[] = []
cyclic.push(cyclic)
const refused: [string, unknown][] = [
  ["1.5", 1.5], ["undefined", undefined], ["an undefined field", { a: undefined }], ["NaN", NaN], ["Infinity", Infinity],
  ["a date", new Date(0)], ["2^53", 2 ** 53], ["a big integer", 1n], ["a function", () => 1], ["a map", new Map()],
  ["a hole in an array", [1, , 2]], ["a lone surrogate", "\ud800"], ["a lone surrogate in a key", { "\udc00": 1 }],
  ["bytes", new Uint8Array(2)], ["a symbol key", { [Symbol("a")]: 1 }], ["a value that holds itself", cyclic],
]
for (const [name, value] of refused) {
  test(`${name} is refused`, () => assert.throws(() => canon(value), NotCanonical))
}
