import assert from "node:assert/strict"
import { test } from "node:test"
import { openShop } from "../../shop/serve.ts"
import { meant, ownWords, wordOf, type Meant } from "../src/phrases.ts"

// The trial's sentences, as the Mac's own voices said them. The number says which sentence it is in every language.
const said: Record<string, string[]> = {
  en: ["Find me a brass desk lamp under forty dollars and put it in the basket.", "What are you doing right now?", "Stop.", "Wait a moment.", "How much is it?", "The cheaper one, please.",
    "Book the dentist for Tuesday the fourteenth at half past nine.", "No, not that one, the one with the wooden handle.", "Send Sam a message that I will be ten minutes late.", "I'll do it myself.", "Yes, pay it.",
    "Pay thirteen dollars and fifty cents, not fifty dollars."],
  zh: ["帮我找一个四十块钱以下的黄铜台灯，放进购物车。", "你现在在做什么？", "停。", "等一下。", "多少钱？", "便宜的那个。", "帮我预约下周二上午九点半的牙医。", "不是那个，是木头把手的那个。", "给小明发消息说我会晚到十分钟。", "我自己来。", "好的，付款。", "付十三块五，不是五十块。"],
  de: ["Such mir eine Schreibtischlampe aus Messing unter vierzig Euro und leg sie in den Warenkorb.", "Was machst du gerade?", "Stopp.", "Warte kurz.", "Wie viel kostet das?", "Die billigere, bitte.",
    "Buche den Zahnarzt am Dienstag, dem vierzehnten, um halb zehn.", "Nein, nicht die, die mit dem Holzgriff.", "Schreib Sam, dass ich zehn Minuten später komme.", "Ich mache das selbst.", "Ja, bezahlen.", "Zahle dreizehn Euro fünfzig, nicht fünfzig Euro."],
  ja: ["四十ドル以下の真鍮のデスクランプを探してカートに入れて。", "今何をしていますか？", "止めて。", "ちょっと待って。", "いくらですか？", "安い方をお願いします。", "火曜日の九時半に歯医者を予約して。", "それじゃなくて、木の取っ手のほう。", "十分遅れるとサムに伝えて。", "自分でやります。", "はい、払ってください。", "十三ドル五十セントです、五十ドルではありません。"],
}
const phrase: Record<number, Meant> = { 1: "doing", 2: "stop", 3: "wait", 4: "price", 9: "mine", 10: "yes" }

for (const [language, sentences] of Object.entries(said)) {
  test(`the trial's sentences in ${language}`, () => {
    assert.deepEqual(sentences.map(words => meant(words, language, true)), sentences.map((_, i) => phrase[i] ?? null))
  })
}
test("each of the other things that can be said", () => {
  const all: [string, Meant][] = [["Why?", "why"], ["What's left?", "left"], ["Go on.", "go"], ["Say that again.", "again"], ["Quiet.", "quiet"], ["No.", "no"], ["Not now.", "no"], ["Bye.", "bye"],
    ["Stop it, please.", "stop"], ["Can you stop now?", "stop"], ["OK, thank you, bye!", "bye"]]
  assert.deepEqual(all.map(([words]) => meant(words, "en", true)), all.map(([, what]) => what))
})
test("what Pact was heard as doesn't count at the start", () => {
  assert.equal(meant("Fact, stop.", "en", false), "stop")
  assert.equal(meant("In fact, what are you doing?", "en", false), "doing")
  assert.equal(meant("Hey packed, stop", "en", false), "stop")
  assert.equal(meant("Stay tact, wait", "en", false), "wait")
})
test("the whole sentence has to match", () => {
  for (const words of ["Don't stop", "Stop at the first shop", "Send Sam a message to stop", "Packed stock.", "Stop the music and buy a lamp", "", "Please.", "Pact."]) assert.equal(meant(words, "en", true), null, words)
})
test("yes and no mean something only while something is asked", () => {
  assert.equal(meant("Yes.", "en", false), null)
  assert.equal(meant("No.", "en", false), null)
  assert.equal(meant("Yes.", "en", true), "yes")
  assert.equal(meant("停。", "zh-CN", false), "stop")
  assert.equal(meant("Stop.", "fr", true), null) // no list for it yet
})

test("nothing on the shop's and the clinic's pages is taken for a phrase", async t => {
  const shop = await openShop(0)
  t.after(() => shop.close())
  const found = new Set<string>()
  // every page that a link leads to, from the shop's, the clinic's, the mailbox's and the tricks' front doors
  const paths = ["/", "/search", "/search?q=brass", "/sign-in", "/clinic", "/mail", "/help", "/basket", "/tricks"]
  for (let i = 0; i < paths.length && i < 80; i++) {
    const page = await (await fetch(`${shop.address}${paths[i]}`)).text()
    for (const [, to] of page.matchAll(/href="(\/[^"#.]*)"/g)) if (!paths.includes(to!)) paths.push(to!)
    const text = page.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ")
    const spoken = [...text.matchAll(/(?:alt|title|placeholder|aria-label)="([^"]*)"/g)].map(found => found[1]!)
    // whole lines, their sentences, and their parts between commas
    for (const line of [...spoken, ...text.replace(/<[^>]+>/g, "\n").split("\n")].flatMap(one => [one, ...one.split(/(?<=[.?!])\s/), ...one.split(/[,;:]/)])) {
      const words = line.replace(/&[a-z#0-9]+;/g, " ").trim()
      if (words.split(/\s+/).length >= 2) found.add(words)
    }
  }
  const sentences = [...found]
  assert.ok(sentences.length >= 200, `only ${sentences.length}`)
  assert.deepEqual(sentences.filter(words => meant(words, "en", true) !== null), [])
})

test("the word of a spoken yes", () => {
  assert.equal(wordOf("Yes, river.", "en"), "river")
  assert.equal(wordOf("yes mountain", "en-US"), "mountain")
  for (const words of ["River.", "Yes.", "Yes, river mountain", "I said yes river", "yes river please"]) assert.equal(wordOf(words, "en"), null, words)
  assert.equal(wordOf("Yes, river.", "de"), null)
})
test("Pact's own words are known by their words", () => {
  assert.ok(ownWords("Find me a brass table", "Find me a brass desk lamp"))
  assert.ok(!ownWords("The cheaper one, please", "Lamp B is six dollars cheaper, so I'm adding that one"))
  assert.ok(!ownWords("", "anything"))
  assert.ok(!ownWords("The brass one", "or the black one"))
  assert.ok(ownWords("黄铜台灯", "我找到了黄铜的台灯"))
})

// ---------- Someone who is alarmed ----------

const alarmed: [string, string, Meant | null][] = [
  ["en", "Stop, stop!", "stop"], ["en", "No no no, stop", "stop"], ["en", "Wait, wait", "wait"], ["en", "Wait, stop!", "stop"], ["en", "No, stop!", "stop"],
  ["en", "Stop! Please, stop it now.", "stop"], ["en", "Fact, stop, stop", "stop"], ["en", "Hold on, wait", "wait"], ["en", "Wait, go on", "wait"], ["en", "Bye bye", "bye"],
  ["de", "Stopp, stopp!", "stop"], ["de", "Nein nein, halt!", "stop"], ["de", "Warte, warte", "wait"], ["de", "Warte, stopp!", "stop"],
  ["zh", "停，停！", "stop"], ["zh", "停停停", "stop"], ["zh", "不要，停下！", "stop"], ["zh", "等一下，等一下", "wait"], ["zh", "等等，停！", "stop"],
  ["ja", "止めて、止めて！", "stop"], ["ja", "いいえ、ストップ！", "stop"], ["ja", "待って待って", "wait"], ["ja", "待って、止めて！", "stop"],
  // the opposite, and sentences that are only partly phrases
  ["en", "Don't stop", null], ["en", "No, don't stop", null], ["en", "Don't wait, don't stop", null], ["en", "Stop, the blue one", null], ["en", "No no no", null], ["en", "Yes, go on, bye", null],
  ["de", "Nicht stoppen", null], ["zh", "不要停", null], ["zh", "不要停下来", null], ["ja", "止めないで", null],
]
test("a sentence made only of phrases means the strongest of them", () => {
  assert.deepEqual(alarmed.map(([language, words]) => [words, meant(words, language, false)]), alarmed.map(([, words, what]) => [words, what]))
})
test("while something is asked, a no stays a no, and stop and wait still count", () => {
  assert.equal(meant("No, stop", "en", true), "no")
  assert.equal(meant("No, no, no.", "en", true), "no")
  assert.equal(meant("Stop, stop!", "en", true), "stop")
  assert.equal(meant("Yes, no", "en", true), null)
})
test("stop and wait are never taken for Pact's own voice", () => {
  for (const [heard, said] of [["Stop", "Press Stop on your phone."], ["Stop, stop!", "Say stop to stop."], ["Wait.", "I'm waiting. Say wait, or go on."], ["停", "按停。"], ["Warte", "Warte kurz."]] as const) {
    assert.equal(ownWords(heard, said), false, heard)
  }
  assert.ok(ownWords("Press Stop on your phone", "Press Stop on your phone."))
})
