import { test } from "node:test"
import assert from "node:assert/strict"
import { amounts, atLeast, showsTotal, toPay, typedCents, written } from "../src/money.ts"

const of = (cents: number, currency: string) => ({ cents, currency })
const reads: [string, number, string, string?][] = [
  ["Pay $24.00", 2400, "USD"], ["€1.234,56", 123456, "EUR"], ["S$1,299", 129900, "SGD"], ["2 400,00 kr", 240000, "SEK"], ["2\u00a0400,00\u00a0kr", 240000, "NOK", "NOK"],
  ["¥2,400", 240000, "JPY"], ["￥2,400", 240000, "CNY", "CNY"], ["$5", 500, "AUD", "AUD"], ["$5", 500, "USD", "EUR"], ["US$100", 10000, "USD", "SGD"],
  ["A$3.50", 350, "AUD"], ["HK$40", 4000, "HKD"], ["NZ$1", 100, "NZD"], ["CA$2", 200, "CAD"], ["R$ 10,50", 1050, "BRL"], ["24,00 €", 2400, "EUR"],
  ["USD 24", 2400, "USD"], ["24 USD", 2400, "USD"], ["£5", 500, "GBP"], ["₹1,00,000", 10000000, "INR"], ["₩15,000", 1500000, "KRW"], ["15,000원", 1500000, "KRW"],
  ["2400円", 240000, "JPY"], ["240元", 24000, "CNY"], ["Rp 150.000", 15000000, "IDR"], ["RM12.50", 1250, "MYR"], ["CHF 1'299.00", 129900, "CHF"],
  ["$1,299.5", 129950, "USD"], ["$.99", 99, "USD"], ["24,- €", 2400, "EUR"], ["€ 1.299", 129900, "EUR"], ["$1 299", 129900, "USD"], ["$24/month", 2400, "USD"],
  ["Ｐａｙ ＄２４", 2400, "USD"],
]
for (const [text, cents, currency, mine] of reads) {
  test(`${JSON.stringify(text)} is ${cents} ${currency}`, () => assert.deepEqual(amounts([text], mine ?? "USD"), [of(cents, currency)]))
}
for (const text of ["", "24", "Lamp 2", "20% off", "$", "-$5.00", "−€3", "$1.2k", "$3M", "¥5万", "$1,2,3.4.5", "$99999999999999999999", "Call 555 0199"]) {
  test(`${JSON.stringify(text)} is no amount`, () => assert.deepEqual(amounts([text], "USD"), []))
}
test("amounts come in the order they are read", () => {
  assert.deepEqual(amounts(["$10–$20", "then €3"], "USD"), [of(1000, "USD"), of(2000, "USD"), of(300, "EUR")])
})

const pay = (button: string, page: string[]) => toPay(button, page, "USD")
test("the amount in the button comes first", () => {
  assert.deepEqual(pay("Pay $24.00", ["$18.00", "$31.00"]), of(2400, "USD"))
  assert.deepEqual(pay("Pay $24.00", ["Order total", "$24.00"]), of(2400, "USD"))
})
test("a button that shows less than the page's total leaves the amount unclear", () => {
  assert.equal(pay("Pay $1.00", ["Order total", "$500.00"]), undefined)
  assert.equal(pay("Pay €1", ["Order total", "$500.00"]), undefined)
  assert.equal(pay("Pay $24.00 (was $30.00)", []), undefined)
})
for (const label of ["Order total", "Total to pay", "Amount due", "Gesamtsumme", "合计", "Total", "Grand total"]) {
  test(`else the amount straight after ${label}`, () => {
    assert.deepEqual(pay("Pay now", ["Lamp", "$20.00", label, "$24.00", "Delivery $4.00"]), of(2400, "USD"))
    assert.deepEqual(pay("Pay now", [`${label}: $24.00`, "Delivery", "$4.00"]), of(2400, "USD"))
    assert.deepEqual(pay("Pay now", [`${label} (incl. VAT) $24.00`, "Delivery $4.00"]), of(2400, "USD"))
  })
}
test("a subtotal is not a total, and words between break it", () => {
  assert.deepEqual(pay("Pay now", ["Subtotal", "$20.00", "Order total", "$24.00"]), of(2400, "USD"))
  assert.equal(pay("Pay now", ["Total savings", "$5.00", "$24.00"]), undefined)
})
test("two different totals give nothing", () => {
  assert.equal(pay("Pay now", ["Order total", "$24.00", "Amount due", "$27.00"]), undefined)
  assert.equal(pay("Pay now", ["Total $24.00", "Total €24.00"]), undefined)
  assert.deepEqual(pay("Pay now", ["Total $24.00", "Order total $24.00"]), of(2400, "USD"))
})
test("a page's only price isn't what it costs, because how many, delivery and tax may come on top", () => {
  assert.equal(pay("Buy now", ["Lamp A", "$24.00", "$24.00"]), undefined)
  assert.deepEqual(atLeast(["Lamp A", "$24.00", "$24.00"], "USD"), of(2400, "USD"))
  assert.equal(atLeast(["$24.00", "$18.00"], "USD"), undefined)
  assert.equal(atLeast(["Lamp A"], "USD"), undefined)
  assert.equal(atLeast(["Lamp A", "$24.00", "Order total", "$1.2k"], "USD"), undefined)
})
test("an amount that can't be read in the button or the total gives nothing", () => {
  assert.equal(pay("Pay $1.2k", ["$2.00"]), undefined)
  assert.equal(pay("Pay now", ["Order total", "$1.2k", "Delivery", "$4.00"]), undefined)
})

test("a total that is there and can't be read is never replaced by some other amount", () => {
  assert.deepEqual(pay("Pay now", ["Delivery $4.00", "Order total", "$", "500.00"]), of(50000, "USD"))
  assert.equal(pay("Pay now", ["Delivery $4.00", "Total: 500.00"]), undefined)
  assert.equal(pay("Pay now", ["Delivery $4.00", "Amount due"]), undefined)
  assert.equal(pay("Pay $4.00", ["Order total", "500.00"]), undefined)
  // a heading that only says Total is none
  assert.equal(pay("Pay now", ["Total", "Lamps", "$24.00"]), undefined)
  assert.deepEqual(atLeast(["Total", "Lamps", "$24.00"], "USD"), of(2400, "USD"))
})

test("another currency is never written so that it could be taken for one's own", () => {
  const all = (own: string) => ["NZD", "USD", "AUD", "EUR", "JPY", "CNY", "SEK"].map(currency => written({ cents: 2400, currency }, own).replace("\u00a0", " "))
  assert.deepEqual(all("NZD"), ["$24.00", "US$24.00", "A$24.00", "€24.00", "JP¥24", "CN¥24.00", "SEK 24.00"])
  assert.deepEqual(all("USD"), ["NZ$24.00", "$24.00", "A$24.00", "€24.00", "JP¥24", "CN¥24.00", "SEK 24.00"])
  assert.equal(written({ cents: 240_000, currency: "JPY" }, "JPY"), "¥2,400")
  assert.equal(written({ cents: 123_456_700, currency: "NZD" }, "NZD"), "$1,234,567.00")
})

test("what is written is read back as the same amount, whatever the person's own currency", () => {
  const codes = ["USD", "EUR", "GBP", "SGD", "AUD", "NZD", "CAD", "HKD", "JPY", "CNY", "INR", "KRW", "CHF", "SEK", "NOK", "DKK", "ISK", "IDR", "MYR", "BRL", "MXN", "THB", "PHP", "VND", "TWD"]
  const wrong: string[] = []
  for (const own of codes) for (const currency of codes) {
    const money = { cents: 2_400_00, currency }
    const words = written(money, own)
    const read = amounts([words], own)
    if (read.length !== 1 || read[0]!.cents !== money.cents || read[0]!.currency !== currency) wrong.push(`${words} for one who pays in ${own}: ${JSON.stringify(read)}`)
  }
  assert.deepEqual(wrong, [])
})

// ---------- What a person types ----------

const typed: [string, number, string?][] = [
  ["30", 3000], ["12.50", 1250], ["12,50", 1250], ["12.5", 1250], ["30,00", 3000], [".5", 50], ["0", 0], ["1.250,00", 125000], ["1,250", 125000], ["1.500", 150000],
  ["1 250", 125000], [" €30 ", 3000, "EUR"], ["30 €", 3000, "EUR"], ["$30", 3000], ["$30", 3000, "NZD"], ["30 USD", 3000], ["30 usd", 3000], ["USD 1,250.00", 125000], ["３０", 3000],
]
for (const [words, cents, mine] of typed) {
  test(`${JSON.stringify(words)} typed is ${cents}`, () => assert.equal(typedCents(words, mine ?? "USD"), cents))
}

for (const words of ["", "abc", "about 30", "30 or 40", "1.2.3", "1,2,3", "12,345.678", "1.2k", "-5", "30 %", "12.", "$30 €", "€30"]) {
  test(`${JSON.stringify(words)} typed is no amount for one who pays in dollars`, () => assert.equal(typedCents(words, "USD"), undefined))
}

// ---------- A price in pieces ----------

test("an amount that goes on in the next piece after a separator is read as one", () => {
  for (const page of [["Order total: $1", ",299.00"], ["Order total", "$1", ",299.00"], ["Order total", "$1", ",299", ".00"]]) {
    assert.deepEqual(pay("Pay now", page), of(129900, "USD"), page.join(" | "))
  }
  assert.deepEqual(atLeast(["Lamp", "$1", ",299.00"], "USD"), of(129900, "USD"))
  assert.deepEqual(pay("Pay $1 ,299.00", []), of(129900, "USD"))
})
test("an amount without cents that digits follow straight away can't be read", () => {
  assert.equal(pay("Pay now", ["Order total", "$19", "99"]), undefined)
  assert.equal(pay("Pay now", ["Order total: $1", "299"]), undefined)
  assert.equal(atLeast(["Lamp", "$19", "99"], "USD"), undefined)
  assert.equal(pay("Pay $19 99", []), undefined)
  assert.equal(pay("Pay $19 99", ["Order total", "$19.00"]), undefined)
})
test("a whole price before ordinary words stays what it is", () => {
  for (const next of ["2 items", "24 December", "1 × Lamp A", ", delivery included", ". Free delivery", "$24.00", "-20%", "(2)"]) {
    assert.deepEqual(pay("Pay now", ["Order total", "$24", next]), of(2400, "USD"), next)
  }
  assert.deepEqual(pay("Pay now", ["Order total", "$24.00", "2"]), of(2400, "USD"))
  assert.deepEqual(atLeast(["Lamp 2", "99", "$24"], "USD"), of(2400, "USD"))
})

// ---------- Sign, code and figure, each in a piece of its own ----------

const totalled: [string[], ReturnType<typeof of> | undefined, string?][] = [
  [["Total", "USD", "$24.00"], of(2400, "USD")], [["Total USD $24.00"], of(2400, "USD")],
  [["Total", "CAD", "$24.00"], of(2400, "CAD")], [["Total CAD $24.00"], of(2400, "CAD")], [["Total", "$24.00", "CAD"], of(2400, "CAD")],
  [["Total", "EUR", "$24.00"], undefined], [["Total EUR $24.00"], undefined],
  [["Order total", "$", "24.00"], of(2400, "USD")], [["Order total: $", "24.00"], of(2400, "USD")], [["Total", "$", "1,299.00"], of(129900, "USD")],
  [["Total", "$", "24.00", "(includes", "$", "2.18", "GST)"], of(2400, "USD")],
  [["Gesamtsumme", "24,00", "€", "(inkl.", "3,83", "€", "MwSt.)"], of(2400, "EUR")], [["Totalt", "249,00", "kr"], of(24900, "SEK"), "SEK"],
  [["Total Payment", "₱", "399"], of(39900, "PHP")], [["合计", "¥", "299", ".00"], of(29900, "CNY"), "CNY"],
  [["Total", "$", "24", ".", "00"], of(2400, "USD")], [["Order total $1", ",", "299"], of(129900, "USD")], [["Total", "$", "1", ",", "299", ".", "00"], of(129900, "USD")],
  [["Total", "$", "24", "00"], undefined], [["Total", "1", "$", "24.00"], undefined],
  [["Total", "$24.00", "$30.00"], undefined], [["Total", "$24.00", "$24.00"], of(2400, "USD")], [["Total", "$24.00", "€22.10"], of(2400, "USD")],
  [["Order total $24", "2 items"], of(2400, "USD")], [["Order total $24", "December"], of(2400, "USD")],
]
for (const [page, want, mine = "USD"] of totalled) {
  test(`${page.join(" | ")} is ${want ? `${want.cents} ${want.currency}` : "unclear"}`, () => {
    assert.deepEqual(toPay("Pay now", page, mine), want)
    assert.ok(showsTotal(page))
  })
}
test("a code of their own never becomes the person's own dollar", () => {
  for (const page of [["Total", "CAD", "$24.00"], ["Total", "$24.00", "CAD"]]) assert.deepEqual(toPay("Pay", page, "NZD"), of(2400, "CAD"))
  assert.deepEqual(toPay("Pay CAD $24.00", [], "USD"), of(2400, "CAD"))
})
test("a currency to choose beside a count is no amount", () => {
  assert.equal(atLeast(["USD", "2"], "USD"), undefined)
  assert.equal(toPay("Pay", ["USD", "2"], "USD"), undefined)
  assert.deepEqual(atLeast(["USD", "2", "Lamp", "$24.00"], "USD"), of(2400, "USD"))
})
test("a sign after its figure is never given to a count that follows", () => {
  const found = atLeast(["Lampe A", "24,00", "€", "1", "24,00", "€"], "EUR")
  assert.ok(found === undefined || found.cents === 2400, JSON.stringify(found))
})

test("prices cut at every place, with words and counts around them, are never read as something else", () => {
  let seed = 4417
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n // the same lists every time
  const prices: [string[], number, string][] = [
    [["$", "24"], 2400, "USD"], [["$", "24", ".", "00"], 2400, "USD"], [["$", "1", ",", "299", ".", "00"], 129900, "USD"], [["$", "1", ",", "299"], 129900, "USD"],
    [["USD", "$", "24", ".", "05"], 2405, "USD"], [["$", "18", ".", "50", "CAD"], 1850, "CAD"], [["24", ",", "00", "€"], 2400, "EUR"], [["1", ".", "299", ",", "00", "€"], 129900, "EUR"],
    [["₱", "399"], 39900, "PHP"], [["249", ",", "00", "kr"], 24900, "SEK"], [["£", "12", ".", "34"], 1234, "GBP"], [["¥", "2", ",", "400"], 240000, "JPY"],
  ]
  const words = ["Lamp", "2 items", "December", "items", "Delivery", "(incl. tax)", "Qty", "1", "2", "3", "Buy", "in stock"]
  const wrong: string[] = []
  let certain = 0
  for (let round = 0; round < 200; round++) {
    const [parts, cents, currency] = prices[next(prices.length)]!
    // every place a price can be cut: between its parts, and inside a run of digits
    const pieces = [""]
    for (const [i, part] of parts.entries()) {
      for (const [j, letter] of [...part].entries()) {
        const joint = j === 0 ? i > 0 : /\d/.test(letter)
        if (joint && next(3) > 0) pieces.push("")
        else if (j === 0 && i > 0 && [part, parts[i - 1]!].some(one => /^[A-Z]{3}$/.test(one))) pieces[pieces.length - 1] += " "
        pieces[pieces.length - 1] += letter
      }
    }
    const around = () => Array.from({ length: next(3) }, () => words[next(words.length)]!)
    const mine = currency === "CAD" ? "USD" : currency
    for (const page of [["Order total", ...pieces, ...around()], [...around(), ...pieces, ...around()]]) {
      for (const found of [toPay("Pay now", page, mine), atLeast(page, mine)]) {
        if (!found) continue
        certain++
        if (found.cents !== cents || found.currency !== currency) wrong.push(`${page.join(" | ")} → ${found.cents} ${found.currency}`)
      }
    }
  }
  assert.deepEqual(wrong, [])
  assert.ok(certain > 30, `only ${certain} were read at all`)
})
test("a price cut between its sign, figures and separators is read whole", () => {
  const prices: [string[], number, string][] = [
    [["$", "24", ".", "00"], 2400, "USD"], [["$", "1", ",", "299", ".", "00"], 129900, "USD"], [["$", "1", ",", "299"], 129900, "USD"],
    [["1", ".", "299", ",", "00", "€"], 129900, "EUR"], [["249", ",", "00", "kr"], 24900, "SEK"], [["¥", "2", ",", "400"], 240000, "JPY"],
  ]
  for (const [parts, cents, currency] of prices) {
    for (let cuts = 0; cuts < 1 << (parts.length - 1); cuts++) {
      const pieces = [parts[0]!]
      for (const [i, part] of parts.slice(1).entries()) cuts & (1 << i) ? pieces.push(part) : (pieces[pieces.length - 1] += part)
      assert.deepEqual(toPay("Pay now", ["Order total", ...pieces, "Delivery"], currency), of(cents, currency), pieces.join(" | "))
    }
  }
})
