// Amounts of money as they are written on a page. Cents are hundredths of any currency.
// Where an amount can't be read for certain, the answer is nothing, so that the person is asked.
import { languages } from "./words.ts"
import type { Money } from "./types.ts"

const codes = "USD|EUR|GBP|SGD|AUD|NZD|CAD|HKD|JPY|CNY|INR|KRW|CHF|SEK|NOK|DKK|ISK|IDR|MYR|BRL|MXN|THB|PHP|VND|TWD"
const marker = `(?:CN¥|JP¥|US\\$|S\\$|A\\$|HK\\$|NZ\\$|CA\\$|C\\$|MX\\$|NT\\$|R\\$|[$€£¥₹₩₫₱฿₪₺]|\\b(?:${codes})\\b|\\bRp|\\bRM|\\b[Kk][Rr]\\b|\\bFr\\.|元|円|원)`
const number = /(?:\d+(?:(?:[.,'’](?=\d)|[ \u00a0\u202f](?=\d{3}(?!\d)))\d+)*|(?<![\d.,])[.,]\d{1,2}(?!\d))/g
const before = new RegExp(`(${marker})\\s*$`)
const after = new RegExp(`^(?:[.,][-–—])?\\s*(${marker})`)
const times = /^(?:[ \u00a0\u202f]?(?:[kKmMbB](?![\p{L}\p{N}])|thousand|million|billion|万|萬|億|亿|천|만|억)|\t(?:[kK]|thousand|million|billion|万|萬|億|亿|천|만|억)(?![\p{L}\p{N}]))/u

const symbols: Record<string, string> = {
  "CN¥": "CNY", "JP¥": "JPY", "US$": "USD", "S$": "SGD", "A$": "AUD", "HK$": "HKD", "NZ$": "NZD", "CA$": "CAD", "C$": "CAD", "MX$": "MXN", "NT$": "TWD", "R$": "BRL",
  "€": "EUR", "£": "GBP", "₹": "INR", "₩": "KRW", "원": "KRW", "₫": "VND", "₱": "PHP", "฿": "THB", "₪": "ILS", "₺": "TRY", "元": "CNY", "円": "JPY",
  Rp: "IDR", RM: "MYR", "Fr.": "CHF",
}
const dollars = new Set(["USD", "SGD", "AUD", "NZD", "CAD", "HKD", "MXN", "TWD"])
const crowns = new Set(["SEK", "NOK", "DKK", "ISK"])

/** American English writes the bare sign for these two, whoever reads it. */
const spelled: Record<string, string> = { USD: "en-GB", JPY: "zh-CN" }
export const written = ({ cents, currency }: Money, mine: string): string =>
  new Intl.NumberFormat(spelled[currency] ?? "en-US", { style: "currency", currency, currencyDisplay: currency === mine ? "narrowSymbol" : "symbol" }).format(cents / 100)

function currencyOf(mark: string, mine: string): string {
  if (mark === "$") return dollars.has(mine) ? mine : "USD"
  if (mark === "¥") return mine === "CNY" ? "CNY" : "JPY"
  if (mark.toLowerCase() === "kr") return crowns.has(mine) ? mine : "SEK"
  return symbols[mark] ?? mark
}

function centsOf(written: string): number | undefined {
  const digits = written.replace(/[ \u00a0\u202f'’]/g, "")
  const decimal = /[.,](\d{1,2})$/.exec(digits)
  const whole = decimal ? digits.slice(0, decimal.index) : digits
  const grouped = /^(\d*|\d{1,3}([.,])\d{3}(\2\d{3})*|\d{1,2}(,\d{2})*,\d{3})$/
  if (!grouped.test(whole) || (decimal && whole.includes(decimal[0][0]!))) return
  const cents = Number(whole.replace(/[.,]/g, "") || "0") * 100 + Number((decimal?.[1] ?? "0").padEnd(2, "0"))
  return Number.isSafeInteger(cents) ? cents : undefined
}

const amountAlone = new RegExp(`^(${marker})?[ \\u00a0\\u202f]*(${number.source})[ \\u00a0\\u202f]*(${marker})?$`)

export function typedCents(words: string, mine: string): number | undefined {
  const [, front, figure, back] = amountAlone.exec(plain(words).trim().replace(/\b[a-z]{3}\b/g, code => code.toUpperCase())) ?? []
  if (figure === undefined || (front && back)) return
  const mark = front ?? back
  if (!mark || currencyOf(mark, mine) === mine) return centsOf(figure)
}

type Found = { money?: Money; start: number; end: number; marked?: boolean }

const plain = (text: string) => String(text).normalize("NFKC").replace(/\p{Default_Ignorable_Code_Point}/gu, "")

// A page may put the sign, the code, the figure and its cents each in a node of its own, so a price arrives in pieces.
// They are read as one text with a tab between two pieces. A certain amount only where there is one way to read it.
const together = (page: string[]) => page.map(text => plain(text).replaceAll("\t", " ").trim()).join("\t")

const figure = "\\d+(?:[.,'’]\\d+)*"
/** A separator that begins the next words, or ends a figure: "$1" ",299", "$1 ,299". */
const goesOn = new RegExp(`(${figure})\\s+(?=[.,'’]\\d)`, "g")
/** A separator cut off from the figures after it: "24" "." "00", "24." "00". */
const cutOff = new RegExp(`(?<=\\d)(?:\\t([.,])\\t|([.,])\\t)(?=\\d{2,3}(?!\\d)(?:[.,](?:\\d\\d)?)?(?:\\t|$|\\s*${marker}|[Kk][Rr]\\b))`, "g")
const hasCents = /[.,]\d{1,2}$/

const glue = (text: string) =>
  text.replace(goesOn, (all, start: string) => (hasCents.test(start) ? all : start)).replace(cutOff, (_, alone?: string, ending?: string) => (alone ?? ending)!)

const isCode = (mark: string) => /^[A-Z]{3}$/.test(mark)
function named(sign: string | undefined, spelt: string[], mine: string): string | undefined {
  const [code] = spelt
  if (code === undefined) return currencyOf(sign!, mine)
  if (spelt.some(other => other !== code)) return
  if (sign === undefined) return code
  const fits = sign === "$" ? dollars.has(code) : sign === "¥" ? code === "CNY" || code === "JPY" : sign.toLowerCase() === "kr" ? crowns.has(code) : symbols[sign] === code
  return fits ? code : undefined
}

/** A decimal mark the other way round from how this sign's prices are written is more likely thousands cut short. */
const odd = (figure: string, sign: string) => (/,\d\d$/.test(figure) ? /[$£¥₱₹]/ : /\.\d\d$/.test(figure) ? /€|kr|Rp|R\$/i : /(?!)/).test(sign)

const more = new RegExp(`^(?:[.,'’]?\\t\\d+(?:[.,]\\d+)*[.,]?(?=\\t|$|\\s*${marker}(?:\\t|$))|\\s+\\d+\\s*$|[.,'’]?\\t[.,'’](?=\\t?\\d)|[.,'’]\\t\\d)`)

type Mark = { mark: string; at: number }
function marksBefore(text: string, at: number, used: number): Mark[] {
  const found: Mark[] = []
  while (found.length < 2) {
    const from = Math.max(used, at - 16)
    const match = before.exec(text.slice(from, at))
    if (!match || found.length && !isCode(found[0]!.mark) && !isCode(match[1]!)) break
    at = from + match.index
    found.push({ mark: match[1]!, at })
  }
  return found
}

function find(said: string, mine: string): Found[] {
  const found: Found[] = []
  const text = glue(said)
  let used = 0
  const matches = [...text.matchAll(number)]
  for (const match of matches) {
    const written = match[0]
    let end = match.index + written.length
    const multiplied = times.exec(text.slice(end, end + 12))
    if (multiplied) end += multiplied[0].length
    const front = marksBefore(text, match.index, used)
    const back: string[] = []
    let torn = false
    while (back.length < 2) {
      const next = after.exec(text.slice(end, end + 16))
      if (!next) break
      const mark = next[1]!
      const then = end + next[0].length
      const follows = /^\s*(?=[.,]?\d)/.exec(text.slice(then))
      const signed = front.length + back.length > 0
      if (signed) {
        if (!isCode(mark) && !back.length && !front.every(f => isCode(f.mark))) break
        if (follows && !isCode(mark)) break
      } else if (follows) {
        const here = !/^(?:[.,][-–—])?\s/.test(text.slice(end, then)), there = follows[0] === ""
        const rest = text.slice(then + follows[0].length)
        const other = /^[\d.,'’]+/.exec(rest)?.[0] ?? ""
        if (there && !here) break
        if (!(here && !there) && !after.test(rest.slice(other.length)) && !(hasCents.test(written) && !hasCents.test(other))) {
          if (!hasCents.test(written) && hasCents.test(other)) break
          torn = true
        }
      }
      back.push(mark)
      end = then
    }
    const marks = [...front.map(f => f.mark), ...back]
    if (!marks.length) continue
    const sign = [...front.map(f => f.mark), ...back].find(mark => !isCode(mark))
    if (sign === undefined && !/[.,]\d\d$/.test(written)) {
      const gap = front.length ? text.slice(front[0]!.at + 3, match.index) : text.slice(match.index + written.length, end - 3)
      if (gap.includes("\t")) continue
    }
    const start = front.at(-1)?.at ?? match.index
    if (/(^|[^\p{L}\p{N}])[-−]$/u.test(text.slice(Math.max(0, start - 3), start))) continue // money back, not money to pay
    used = end
    const rest = text.slice(match.index + written.length)
    const full = /[.,]\d\d$/.test(written) && !odd(written, sign ?? "")
    const unsure = torn || multiplied
      || front.length > 0 && !full && more.test(rest)
      || !front.length && /(?:^|\t)[\d.,'’ ]*\d[.,'’]?\t(?:[.,'’]\t)?$/.test(text.slice(Math.max(0, match.index - 24), match.index))
    const codes = marks.filter(isCode)
    const currency = named(sign, codes, mine)
    const cents = unsure ? undefined : centsOf(written)
    found.push(cents === undefined || currency === undefined ? { start, end } : { money: { cents, currency }, start, end })
  }
  return found
}

export function amounts(words: string[], mine: string): Money[] {
  return words.flatMap(text => find(plain(text), mine).flatMap(f => (f.money ? [f.money] : [])))
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
/** Latin labels must stand as words of their own, so that a subtotal is not a total. */
const label = (name: string) =>
  /^\p{Script=Latin}/u.test(name) ? `(?<![\\p{L}\\p{N}])(?<!sub[ \\t-])${escape(name)}(?![\\p{L}\\p{N}])` : escape(name)
const labels = (kind: "total" | "bareTotal") => Object.values(languages).flatMap(block => block[kind])
const anyLabel = new RegExp([...labels("total"), ...labels("bareTotal")].map(label).join("|"), "gu")
const sureLabel = new RegExp(labels("total").map(label).join("|"), "u")
const between = /^(?:[\s:：=.\-–—]|\([^)]*\)|（[^）]*）)*/

const signedTail = new RegExp(`^(?:\\p{Sc}|(?:${codes})\\b|[\\d.,'’\\s]*${marker})`, "u")

function totals(page: string[], mine: string): Found[] {
  const found: Found[] = []
  const all = together(page)
  for (const match of all.toLowerCase().matchAll(anyLabel)) {
    const tail = all.slice(match.index + match[0].length, match.index + match[0].length + 300).replace(between, "")
    const [first, second] = find(tail, mine)
    if (first?.start === 0) {
      const two = second?.money && first.money && second.money.currency === first.money.currency && second.money.cents !== first.money.cents
        && !/\S/.test(glue(tail).slice(first.end, second.start))
      found.push({ ...(two ? { start: 0, end: 0 } : first), marked: true })
    }
    else if (tail === "" || new RegExp(`^(?:[\\p{Sc}\\p{N}]|(?:${codes})\\b\\s*\\p{N})`, "u").test(tail)) found.push({ start: 0, end: 0, marked: signedTail.test(tail) })
  }
  return found
}

export function showsTotal(page: string[]): boolean {
  return sureLabel.test(together(page).toLowerCase()) || totals(page, "USD").some(t => t.money || t.marked)
}

function agreed(found: Found[]): Money | undefined {
  const [first] = found
  if (found.every(f => f.money && f.money.cents === first?.money?.cents && f.money.currency === first?.money?.currency)) return first?.money
}

export function toPay(button: string, page: string[], mine: string): Money | undefined {
  const inButton = find(plain(button), mine)
  const total = totals(page, mine)
  const amount = agreed(inButton.length ? inButton : total)
  // a button can't be trusted to say less than the page's own total
  if (amount && total.every(t => t.money && t.money.currency === amount.currency && t.money.cents <= amount.cents)) return amount
}

export function atLeast(page: string[], mine: string): Money | undefined {
  if (!totals(page, mine).length) return agreed(find(together(page), mine))
}
