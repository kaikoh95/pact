// German. No native speaker has checked this list yet.
import type { Language, Sum } from "./words.ts"

const ones = "null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn".split(" ")
const tens = "_ _ zwanzig dreißig vierzig fünfzig sechzig siebzig achtzig neunzig".split(" ")
/** "ein" where another word follows, "eins" at the end. */
function number(n: number, end = true): string {
  if (n === 1) return end ? "eins" : "ein"
  if (n < 20) return ones[n]!
  if (n < 100) return (n % 10 ? `${number(n % 10, false)}und` : "") + tens[Math.floor(n / 10)]!
  if (n < 1000) return `${number(Math.floor(n / 100), false)}hundert${n % 100 ? number(n % 100, end) : ""}`
  if (n < 1e6) return `${number(Math.floor(n / 1000), false)}tausend${n % 1000 ? number(n % 1000, end) : ""}`
  const [size, one, many] = n >= 1e9 ? [1e9, "Milliarde", "Milliarden"] : [1e6, "Million", "Millionen"]
  const count = Math.floor(n / size), rest = n % size
  return `${count === 1 ? `eine ${one}` : `${number(count, false)} ${many}`}${rest ? ` ${number(rest, end)}` : ""}`
}

const money: Record<string, string> = {
  USD: "US-Dollar", SGD: "Singapur-Dollar", AUD: "australische Dollar", NZD: "Neuseeland-Dollar", CAD: "kanadische Dollar", HKD: "Hongkong-Dollar",
  EUR: "Euro", GBP: "Pfund", CHF: "Franken", JPY: "Yen", CNY: "Yuan",
}
function sum({ symbol, currency, cents }: Sum): string {
  const whole = Math.floor(cents / 100), rest = cents % 100
  return `${number(whole, false)} ${symbol === "$" ? "Dollar" : money[currency] ?? currency}${rest ? ` und ${number(rest, false)} Cent` : ""}`
}

export const de: Language = {
  meant: {
    stop: ["stopp", "stop", "halt", "abbrechen"],
    wait: ["warte kurz", "warte", "moment", "einen moment"],
    doing: ["was machst du gerade", "was machst du"],
    price: ["wie viel kostet das", "was kostet das", "wie viel"],
    why: ["warum", "wieso", "warum die"],
    left: ["was kommt noch", "was fehlt noch", "was kommt als nächstes"],
    mine: ["ich mache das selbst", "ich mach das selbst"],
    go: ["mach weiter", "weiter"],
    again: ["sag das noch mal", "wie bitte"],
    quiet: ["sei still", "ruhe", "leise"],
    yes: ["ja bezahlen", "bezahlen", "ja"],
    no: ["nein", "nicht jetzt", "nein danke"],
    bye: ["tschüss", "auf wiedersehen", "auflegen"],
  },
  polite: ["bitte", "mal", "okay", "ok", "danke", "hey", "pact", "also", "äh"],
  waiting: title => `Ich warte auf dich. ${title}`,
  yours: "Du hast das Fenster.",
  left: steps => `Noch zu tun: ${steps.join(", ")}.`,
  last: "Das ist der letzte Schritt.",
  at: (sum, place, what) => `${sum} bei ${place} ${what === "pay" ? "bezahlen" : "buchen"}?`,
  orMore: sum => `${sum} oder mehr`,
  press: (button, on, word) => `Drücke auf deinem ${on === "mac" ? "Mac" : "Handy"} auf ${button}${word ? `, oder sag: yes, ${word}` : ""}.`,
  done: "Fertig.", stopped: "Angehalten.", failed: "Das hat nicht geklappt.", rest: "Der Rest steht im Chat.", screen: "Der Rest steht auf deinem Bildschirm.",
  call: {
    hi: doing => doing ? `Hallo. Gerade: ${doing}.` : "Hallo. Was kann ich für dich tun?",
    oneMoment: "Einen Moment.", sorry: "Wie bitte?", forMe: "War das für mich?", failed: "Das hat nicht geklappt. Du kannst es tippen.",
    waiting: "Ich warte. Sag weiter, wenn du so weit bist.", yoursNow: "Du bist dran. Sag weiter, wenn ich weitermachen soll.", goingOn: "Es geht weiter.", wont: "Gut, ich mache es nicht.",
    pressIt: (button, on) => `Bitte drück ${button} auf deinem ${on === "mac" ? "Mac" : "Handy"}.`,
    bye: "Tschüss.", byeOn: "Tschüss. Ich mache weiter.",
    stillThere: "Bist du noch da?", moved: "Dein Anruf ist jetzt hier.",
    back: doing => doing ? `Ich hatte dich kurz verloren. Gerade: ${doing}.` : "Ich hatte dich kurz verloren.",
    recorded: "Dieser Anruf wird aufgezeichnet, nur auf deinem Mac. Mancherorts müssen alle am Anruf einverstanden sein.",
    noRoom: "Dieser Anruf wird nicht aufgezeichnet: Auf deiner Festplatte ist kaum Platz.",
    roomGone: "Auf deiner Festplatte ist kaum Platz, deshalb wurde die Aufnahme beendet. Der Anruf geht weiter.",
    hearsItself: "Pact hört sich selbst. Kopfhörer helfen.", notListening: "Pact hört nicht zu, während du das tippst.",
  },
  sum, dot: "Punkt", dash: "Bindestrich",
}
