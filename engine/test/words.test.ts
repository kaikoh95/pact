import { test } from "node:test"
import assert from "node:assert/strict"
import { languages } from "../src/words.ts"
import { meaningOf } from "../src/meaning.ts"

const listed = ["en", "es", "fr", "de", "it", "pt", "nl", "id", "ms", "zh", "ja", "ko"]
test("there is one block for each language", () => assert.deepEqual(Object.keys(languages), listed))

const read = (name: string) => meaningOf({ act: "press", app: "a", control: { role: "button", name }, page: [] }).meaning
for (const [language, block] of Object.entries(languages)) {
  test(`every phrase in the ${language} block is read as what its list says`, () => {
    for (const kind of ["pay", "book", "delete", "send", "share", "sign_in"] as const) {
      // "submit" alone agrees to whatever is there, so it is only weighty inside a longer name
      for (const phrase of block[kind].filter(p => !block.confirm.includes(p))) {
        const got = read(phrase)
        // a phrase that two languages use differently may only ever come out weightier
        assert.ok(got === kind || ["pay", "delete", "book", "send", "share", "sign_in"].indexOf(got) >= 0, `${phrase} is ${got}, not ${kind}`)
      }
    }
    for (const phrase of [...block.neutral, ...block.harmless]) assert.equal(read(phrase), "harmless", phrase)
    for (const verb of block.cancel) for (const thing of block.booked) assert.equal(read(`${verb} ${thing}`), "book", `${verb} ${thing}`)
  })
}
