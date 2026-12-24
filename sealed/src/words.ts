// The words that two people compare: the English list of BIP-39 without those that nobody wants to read out.
import { wordlist } from "@scure/bip39/wordlists/english.js"

const LEFT_OUT = new Set(`abuse accident accuse addict alcohol anger angry anxiety armed arrest assault attack awful betray blame blast bleak blind
blood bomb bullet burden cannon casino chaos cigar crash crazy crime cruel crush cry damage danger debris demise denial deny despair destroy disease
disorder divorce drama dumb enemy evil execute exile expire fat fatal fault fever fury garbage ghost grief guilt gun harsh hazard horror hurt ill
illegal illness inflict inject injury inmate insane jealous junk knife lawsuit lazy liar lonely mad misery monster mosquito naive nasty negative
neglect nuclear orphan panic penalty pistol poverty prison problem punch razor rebel reject rib rifle riot risk rough rude sad sadness scare
scorpion shoot shove sick siege skull slam smoke snake sorry sting struggle suffer suspect swear sword tattoo tobacco toilet tragic trap trash
trigger trouble ugly unfair unhappy useless vicious virus warfare waste weapon weird whip wolf worry wreck wrong`.split(/\s+/))

export const words: readonly string[] = wordlist.filter(word => !LEFT_OUT.has(word))
