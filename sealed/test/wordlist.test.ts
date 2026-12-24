// The words that the three on both screens are taken from. Families read them out to each other.
import test from "node:test"
import assert from "node:assert/strict"
import { words } from "../src/words.ts"
import { threeOf } from "../src/seal.ts"
import { two } from "./two.ts"

const UNWANTED = `abuse accident accuse alcohol anger angry assault attack betray blame blast bleak blind blood bomb bullet burden casino chaos crash
crazy crime cruel crush cry damage danger debris deny destroy disease disorder divorce drama dumb enemy evil execute exile expire fat fatal fault
fever garbage ghost guilt gun harsh hazard hurt ill insane jealous junk knife lawsuit liar lonely mad monster mosquito naive nasty negative nuclear
orphan panic penalty pistol poverty prison problem punch rebel reject rib rifle riot risk rough sad scare scorpion shoot sick skull slam smoke snake
sorry sting struggle suffer suspect swear tattoo tobacco toilet tragic trap trash trouble ugly unfair unhappy useless vicious virus warfare waste
weapon weird whip wolf worry wrong addict anxiety armed arrest awful cannon cigar demise denial despair fury grief horror illegal illness inflict
inject injury inmate lazy misery neglect razor rude sadness shove siege sword trigger wreck`.split(/\s+/)

test("both sides show the same three words, none that nobody wants to read is among them, and none is there twice", () => {
  assert.deepEqual(words.filter(word => UNWANTED.includes(word)), [])
  assert.equal(new Set(words).size, words.length)
  assert.ok(words.length > 1800, `${words.length} words`)
  for (let n = 0; n < 50; n++) {
    const line = two({ pattern: "XKpsk3" })
    line.carry()
    assert.deepEqual(line.A.about!.words!.map(i => words[i]!), line.B.about!.words!.map(i => words[i]!))
    assert.ok(line.A.about!.words!.every(i => words[i] !== undefined))
  }
  assert.ok(threeOf(new Uint8Array(32).fill(255)).every(i => i < words.length))
})
