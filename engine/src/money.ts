// Amounts of money as they are written on a page. Cents are hundredths of any currency.
// Where an amount can't be read for certain, the answer is nothing, so that the person is asked.
import { languages } from "./words.ts"
import type { Money } from "./types.ts"

const codes = "USD|EUR|GBP|SGD|AUD|NZD|CAD|HKD|JPY|CNY|INR|KRW|CHF|SEK|NOK|DKK|ISK|IDR|MYR|BRL|MXN|THB|PHP|VND|TWD"
const marker = `(?:CN¥|JP¥|US\\$|S\\$|A\\$|HK\\$|NZ\\$|CA\\$|C\\$|MX\\$|NT\\$|R\\$|[$€£¥₹₩₫₱฿₪₺]|\\b(?:${codes})\\b|\\bRp|\\bRM|\\b[Kk][Rr]\\b|\\bFr\\.|元|円|원)`
const number = /(?:\d+(?:(?:[.,'’](?=\d)|[ \u00a0\u202f](?=\d{3}(?!\d)))\d+)*|(?<![\d.,])[.,]\d{1,2}(?!\d))/g
const before = new RegExp(`(${marker})[ \\u00a0\\u202f]*$`)
const after = new RegExp(`^(?:[.,][-–—])?[ \\u00a0\\u202f]*(${marker})(?![ \\u00a0\\u202f]*[.,]?\\d)`)
/** "1.2k" or "5万" is far more than its digits say. */
const times = /^\s?(?:[kKmMbB](?![\p{L}\p{N}])|thousand|million|billion|万|萬|億|亿|천|만|억)/u

const symbols: Record<string, string> = {
  "CN¥": "CNY", "JP¥": "JPY", "US$": "USD", "S$": "SGD", "A$": "AUD", "HK$": "HKD", "NZ$": "NZD", "CA$": "CAD", "C$": "CAD", "MX$": "MXN", "NT$": "TWD", "R$": "BRL",
  "€": "EUR", "£": "GBP", "₹": "INR", "₩": "KRW", "원": "KRW", "₫": "VND", "₱": "PHP", "฿": "THB", "₪": "ILS", "₺": "TRY", "元": "CNY", "円": "JPY",
  Rp: "IDR", RM: "MYR", "Fr.": "CHF",
}
const dollars = new Set(["USD", "SGD", "AUD", "NZD", "CAD", "HKD", "MXN", "TWD"])
const crowns = new Set(["SEK", "NOK", "DKK", "ISK"])

/** American English writes the bare sign for these two, whoever reads it. */
const spelled: Record<string, string> = { USD: "en-GB", JPY: "zh-CN" }
/** "$24.00" in the person's own currency, and "US$24.00" in another that shares its sign. */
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

/** Every marked number, in order. money is missing where it is marked as money but can't be read. */
type Found = { money?: Money; start: number }

const plain = (text: string) => String(text).normalize("NFKC").replace(/\p{Default_Ignorable_Code_Point}/gu, "")

// A page may put <small>, <sup> or a comment inside a price, and then it arrives in pieces.
/** A marked amount at the end of a piece. */
const open = new RegExp(`${marker}[ \\u00a0\\u202f]*\\d(?:[.,'’ \\u00a0\\u202f]?\\d)*$`)
const cents = /[.,]\d{1,2}$/
/** The same inside one string, such as a button's name put together from its pieces. */
const apart = new RegExp(`(${marker}[ \\u00a0\\u202f]*\\d(?:[.,'’]?\\d)*)\\s+(?=[.,]\\d)`, "g")

/** The pieces of a page, with an amount that one of them breaks off put together again. */
function lines(page: string[]): string[] {
  const out: string[] = []
  for (const piece of page.map(plain)) {
    const last = out.at(-1)
    const goesOn = last !== undefined && open.test(last) && !cents.test(last)
    if (goesOn && /^[.,'’]\d/.test(piece)) out[out.length - 1] = last + piece
    // digits straight after it: cents, or the rest of the figure. Nobody can tell, and find() says so
    else if (goesOn && /^\d+$/.test(piece)) out[out.length - 1] = `${last}\t${piece}`
    else out.push(piece)
  }
  return out
}

function find(said: string, mine: string): Found[] {
  const found: Found[] = []
  const text = said.replace(apart, (all, amount: string) => (cents.test(amount) ? all : amount))
  for (const match of text.matchAll(number)) {
    const end = match.index + match[0].length
    const rest = text.slice(end)
    const multiplied = times.exec(rest)
    const tail = multiplied ? rest.slice(multiplied[0].length) : rest
    const front = before.exec(text.slice(0, match.index))
    const back = after.exec(tail)
    const mark = back && /^[A-Z]{3}$/.test(back[1]!) ? back[1]! : (front?.[1] ?? back?.[1])
    if (!mark) continue
    const start = front ? front.index : match.index
    if (/(^|[^\p{L}\p{N}])[-−]$/u.test(text.slice(0, start))) continue // money back, not money to pay
    const unsure = multiplied || front && !cents.test(match[0]) && /^\s+\d+\s*$/.test(rest)
    const value = unsure ? undefined : centsOf(match[0])
    found.push(value === undefined ? { start } : { money: { cents: value, currency: currencyOf(mark, mine) }, start })
  }
  return found
}

export function amounts(words: string[], mine: string): Money[] {
  return words.flatMap(text => find(plain(text), mine).flatMap(f => (f.money ? [f.money] : [])))
}

// ---------- The total ----------

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
/** Latin labels must stand as words of their own, so that a subtotal is not a total. */
const label = (name: string) =>
  /^\p{Script=Latin}/u.test(name) ? `(?<![\\p{L}\\p{N}])(?<!sub[ -])${escape(name)}(?![\\p{L}\\p{N}])` : escape(name)
const labels = (kind: "total" | "bareTotal") => Object.values(languages).flatMap(block => block[kind])
const anyLabel = new RegExp([...labels("total"), ...labels("bareTotal")].map(label).join("|"), "gu")
const sureLabel = new RegExp(labels("total").map(label).join("|"), "u")
const between = /^(?:[\s:：=.\-–—]|\([^)]*\)|（[^）]*）)*/

/** The amounts that come straight after a word for the total. */
function totals(page: string[], mine: string): Found[] {
  const found: Found[] = []
  const joined = lines(page)
  joined.forEach((line, i) => {
    const lower = line.toLowerCase()
    for (const match of lower.matchAll(anyLabel)) {
      let tail = line.slice(match.index + match[0].length).replace(between, "")
      if (tail === "") tail = (joined[i + 1] ?? "").replace(between, "")
      const first = find(tail, mine)[0]
      if (first?.start === 0) found.push(first)
      // a figure or a lone sign, or nothing at all: there is a total here that can't be read
      else if (tail === "" || /^[\p{Sc}\p{N}]/u.test(tail)) found.push({ start: 0 })
    }
  })
  return found
}

/** Whether the page shows a total to pay. */
export function showsTotal(page: string[]): boolean {
  return page.some(text => sureLabel.test(plain(text).toLowerCase())) || totals(page, "USD").some(t => t.money)
}

/** The one amount they all say, or nothing if they differ or one can't be read. */
function agreed(found: Found[]): Money | undefined {
  const [first] = found
  if (found.every(f => f.money && f.money.cents === first?.money?.cents && f.money.currency === first?.money?.currency)) return first?.money
}

/** What it costs, if the button or a total says so. */
export function toPay(button: string, page: string[], mine: string): Money | undefined {
  const inButton = find(plain(button), mine)
  const total = totals(page, mine)
  const amount = agreed(inButton.length ? inButton : total)
  // a button can't be trusted to say less than the page's own total
  if (amount && total.every(t => t.money && t.money.currency === amount.currency && t.money.cents <= amount.cents)) return amount
}

/** The one price on a page without a total. How many, delivery and tax may come on top. */
export function atLeast(page: string[], mine: string): Money | undefined {
  if (!totals(page, mine).length) return agreed(lines(page).flatMap(text => find(text, mine)))
}
