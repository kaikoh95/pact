// What only the person may see or type: passwords, card details, one-time codes and "are you human?" checks.
// Everything read from a window goes through clean() before anything keeps it or shows it to an AI.
import { languages } from "../../engine/src/words.ts"
import type { Private } from "../../engine/src/types.ts"
import type { Control, Over, Sight } from "./hand.ts"

const latin = (...names: string[]) => names.map(name => `(?<![\\p{L}])(?:${name})(?![\\p{L}])`)

const patterns: Record<Private, string[]> = {
  check: [
    ...latin("captcha", "recaptcha", "hcaptcha", "not a robot", "(?:you['’]?re|you are|i am|i['’]m)(?: a)? human", "no soy un robot", "no un robot", "pas un robot",
      "kein roboter", "non sono un robot", "n[aã]o sou um rob[oô]", "geen robot", "bukan robot"),
    "不是机器人", "不是機器人", "ロボットではありません", "로봇이 아닙니다",
  ],
  code: [
    ...latin("verification code", "one[- ]time (?:code|password|passcode)", "otp", "2fa", "authenticat(?:ion|or) code", "sms code", "\\d[- ]digit code",
      "c[oó]digo de verificaci[oó]n", "code de v[eé]rification", "best[aä]tigungscode", "verifizierungscode", "codice di verifica", "c[oó]digo de verifica[cç][aã]o",
      "verificatiecode", "kode verifikasi", "kod pengesahan"),
    "验证码", "驗證碼", "認証コード", "確認コード", "인증번호", "인증 ?코드",
  ],
  card: [
    ...latin("card (?:number|no|details|verification)", "cvc2?", "cvv2?", "cvn", "expiry(?: date| month| year)?", "expiration(?: date| month| year)?", "numero carta",
      ...Object.values(languages).flatMap(block => block.card).filter(name => /^\p{Script=Latin}/u.test(name))),
    ...Object.values(languages).flatMap(block => block.card).filter(name => !/^\p{Script=Latin}/u.test(name)),
  ],
  password: [
    ...latin("password", "passcode", "passphrase", "pin(?: code| number)?", "contrase[ñn]a", "mot de passe", "passwort", "kennwort", "parola d['’]accesso", "senha",
      "palavra-passe", "wachtwoord", "kata sandi", "kata laluan"),
    "密码", "密碼", "パスワード", "暗証番号", "비밀번호",
  ],
}

/** The names of private fields, for the hands to blank. Each is a regular expression, matched with the flags i and u. */
export const privateNames: string[] = [...patterns.password, ...patterns.card, ...patterns.code]

const order: Private[] = ["check", "code", "card", "password"]
const matchers = Object.fromEntries(order.map(what => [what, new RegExp(patterns[what].join("|"), "iu")])) as Record<Private, RegExp>

/** Whether words ask for something only the person may type: a password, card details or a code. */
export function asksPrivate(words: string): boolean {
  const plain = words.normalize("NFKC")
  return order.some(what => what !== "check" && matchers[what].test(plain))
}

const PROMPT = new RegExp(latin("passkeys?", "pass key", "touch id", "face id", "security key", "sign[- ]?in", "log[- ]?in", "authenticat\\p{L}*").join("|"), "iu")

/** Whether a window that lies over the one worked in is the person's alone to answer: one of the Mac's own prompts, or
 *  one of the app's that asks for a passkey, a password, a code or to sign in. Pact never answers these. */
export function onlyTheirs(over: Over): boolean {
  const said = [over.title, ...over.words].join("\n").normalize("NFKC")
  return over.system === true || asksPrivate(said) || PROMPT.test(said)
}

export function privateField(control: Control): Private | undefined {
  const name = `${control.name} ${control.near ?? ""}`.normalize("NFKC")
  // A button or a link only speaks of a password. A human check is pressed or ticked, so those count for it.
  const typed = control.role === "field" || control.role === "menu"
  const found = order.find(what => (what === "check" ? control.role !== "link" : typed) && matchers[what].test(name))
  return found ?? (control.secret ? "password" : undefined)
}

// ---------- Signs that turn text round, or can't be seen ----------

// The joiners U+200C and U+200D stay: other scripts and emoji are spelled with them.
const unseen = /[\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu

/** For what Pact shows from a page or an AI. What it judges by is left as it is. */
export const visible = (text: string): string => text.replace(unseen, "")

// ---------- Card numbers ----------

const HIDDEN = "••••"
const groups = /\d+(?:[ \u00a0\u202f.\-]\d+)*/g
const onlyDigits = /^\s*\d+(?:[ \u00a0\u202f.\-]\d+)*\s*$/

function luhn(digits: string): boolean {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    const digit = Number(digits[digits.length - 1 - i]) * (i % 2 ? 2 : 1)
    sum += digit > 9 ? digit - 9 : digit
  }
  return sum % 10 === 0
}
const isCard = (digits: string) => digits.length >= 13 && digits.length <= 19 && /^[2-6]/.test(digits) && luhn(digits)

/** Each stretch of these digit groups that is a card number, the longest first. */
function cards(parts: string[]): [from: number, to: number][] {
  const found: [number, number][] = []
  for (let from = 0; from < parts.length; from++) {
    for (let to = parts.length; to > from; to--) {
      if (!isCard(parts.slice(from, to).join("").replace(/\D/g, ""))) continue
      found.push([from, to])
      from = to - 1
      break
    }
  }
  return found
}

function hideIn(text: string): string {
  const plain = text.normalize("NFKC")
  let changed = false
  const hidden = plain.replace(groups, run => {
    // digits and what separates them, in turns, so that what stays is put back as it was
    const pieces = run.split(/([ \u00a0\u202f.\-])/)
    const found = cards(pieces.filter((_, i) => i % 2 === 0))
    for (const [from, to] of found.reverse()) pieces.splice(from * 2, (to - from) * 2 - 1, HIDDEN)
    changed ||= found.length > 0
    return pieces.join("")
  })
  return changed ? hidden : text
}

/** Card numbers in a page's words, by their check digit, also when each group of digits is a word of its own. */
export function hide(words: string[]): string[] {
  const out = words.map(hideIn)
  for (let from = 0; from < out.length;) {
    let to = from
    while (to < out.length && onlyDigits.test(out[to]!.normalize("NFKC"))) to++
    for (const [a, b] of cards(out.slice(from, to).map(word => word.normalize("NFKC")))) out.fill(HIDDEN, from + a, from + b)
    from = to + 1
  }
  return out
}

export const hideText = (text: string): string => hide([text])[0]!

function address(url: string): string {
  // what follows ? or # can hold a sign-in or a code
  return hideText(url.split(/[?#]/)[0]!)
}

/** The same sight, with nothing private left in it. */
export function clean(sight: Sight): Sight {
  const secrets: string[] = []
  const controls = sight.controls.map(control => {
    const next: Control = { ...control, name: hideText(control.name) }
    if (next.near !== undefined) next.near = hideText(next.near)
    if (privateField(control)) {
      if (control.value?.trim()) secrets.push(control.value.trim())
      delete next.value
      delete next.options
      return next
    }
    if (next.value !== undefined) next.value = hideText(next.value)
    if (next.options !== undefined) next.options = hide(next.options)
    return next
  })
  const kept = [0] // how many words are left of the first so many
  const words = sight.words.flatMap(word => {
    const theirs = secrets.includes(word.trim())
    kept.push(kept.at(-1)! + (theirs ? 0 : 1))
    if (theirs) return []
    return [secrets.filter(secret => secret.length >= 6).reduce((text, secret) => text.replaceAll(secret, HIDDEN), word)]
  })
  for (const control of controls) control.after = kept[Math.min(control.after, sight.words.length)]!
  const window = { ...sight.window, title: hideText(sight.window.title) }
  if (window.url !== undefined) window.url = address(window.url)
  // a figure goes with its line, and follows it to its new number
  const figures = sight.figures?.flatMap(figure => kept[figure.line + 1]! > kept[figure.line]! ? [{ ...figure, line: kept[figure.line]! }] : [])
  const over = sight.over?.map(one => ({ ...one, title: hideText(one.title), words: hide(one.words) }))
  return { ...sight, window, controls, words: hide(words), ...(figures && { figures }), ...(over && { over }) }
}
