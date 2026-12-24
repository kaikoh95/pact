// English. No native speaker has checked this list yet.
import type { Language, Sum } from "./words.ts"

const ones = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ")
const tens = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split(" ")
function number(n: number): string {
  if (n < 20) return ones[n]!
  if (n < 100) return tens[Math.floor(n / 10)]! + (n % 10 ? `-${ones[n % 10]}` : "")
  const [size, name] = n >= 1e9 ? [1e9, "billion"] : n >= 1e6 ? [1e6, "million"] : n >= 1000 ? [1000, "thousand"] : [100, "hundred"] as const
  const rest = n % (size as number)
  return `${number(Math.floor(n / (size as number)))} ${name}${rest ? `${rest < 100 ? " and" : ""} ${number(rest)}` : ""}`
}

/** one, many, and the same for the hundredth part. */
const money: Record<string, [string, string, string, string]> = {
  USD: ["US dollar", "US dollars", "cent", "cents"], SGD: ["Singapore dollar", "Singapore dollars", "cent", "cents"], AUD: ["Australian dollar", "Australian dollars", "cent", "cents"],
  NZD: ["New Zealand dollar", "New Zealand dollars", "cent", "cents"], CAD: ["Canadian dollar", "Canadian dollars", "cent", "cents"], HKD: ["Hong Kong dollar", "Hong Kong dollars", "cent", "cents"],
  EUR: ["euro", "euros", "cent", "cents"], GBP: ["pound", "pounds", "penny", "pence"], CHF: ["Swiss franc", "Swiss francs", "centime", "centimes"],
  JPY: ["yen", "yen", "sen", "sen"], CNY: ["yuan", "yuan", "fen", "fen"],
}
function sum({ symbol, currency, cents }: Sum): string {
  // a sign by itself says no more out loud than it does on the screen
  const [one, many, part, parts] = symbol === "$" ? ["dollar", "dollars", "cent", "cents"] : money[currency] ?? [currency, currency, "hundredth", "hundredths"]
  const whole = Math.floor(cents / 100), rest = cents % 100
  return `${number(whole)} ${whole === 1 ? one : many}${rest ? ` and ${number(rest)} ${rest === 1 ? part : parts}` : ""}`
}

const lower = (words: string) => words.charAt(0).toLowerCase() + words.slice(1)

export const en: Language = {
  meant: {
    stop: ["stop", "stop it", "stop that", "cancel", "cancel that", "stop everything"],
    wait: ["wait", "wait a moment", "wait a minute", "wait a second", "one moment", "pause", "hold on", "hang on"],
    doing: ["what are you doing", "what are you doing right now", "what's happening", "how is it going", "how far are you", "where are you"],
    price: ["how much is it", "how much", "how much is that", "what does it cost", "what's the price"],
    why: ["why", "why is that", "why that one", "why are you doing that"],
    left: ["what's left", "what is left", "what's next", "what comes next", "how much is left"],
    mine: ["i'll do it", "i'll do it myself", "let me do it", "i'll take over", "take over"],
    go: ["go on", "carry on", "continue", "hand back", "your turn"],
    again: ["say that again", "what did you say", "repeat that", "pardon"],
    quiet: ["be quiet", "quiet", "shh", "stop talking"],
    yes: ["yes", "yes pay it", "pay it", "yes do it"],
    no: ["no", "not now", "no thanks", "no stop"],
    bye: ["bye", "goodbye", "hang up", "end the call"],
  },
  polite: ["please", "pact", "hey", "ok", "okay", "now", "just", "can you", "could you", "thanks", "thank you", "so", "um", "uh", "well", "right"],
  waiting: title => `I'm waiting for you. ${title}`,
  yours: "You have the window.",
  left: steps => `Still to do: ${steps.join(", ")}.`,
  last: "This is the last step.",
  at: (sum, place, what) => `${what === "pay" ? "Pay" : "Book for"} ${sum} at ${place}?`,
  orMore: sum => `${sum} or more`,
  press: (button, on, word) => `Press ${button} on your ${on === "mac" ? "Mac" : "phone"}${word ? `, or say: yes, ${word}` : ""}.`,
  done: "Done.", stopped: "Stopped.", failed: "That didn't work.", rest: "The rest is in the chat.", screen: "The rest is on your screen.",
  call: {
    hi: doing => doing ? `Hi. I'm ${lower(doing)}.` : "Hi. What can I do for you?",
    oneMoment: "One moment.", sorry: "Sorry?", failed: "That didn't work. You can type it.",
    waiting: "I'm waiting. Say go on when you're ready.", yoursNow: "It's yours. Say go on when I should carry on.", goingOn: "Going on.", wont: "OK, I won't.",
    pressIt: (button, on) => `Please press ${button} on your ${on === "mac" ? "Mac" : "phone"}.`,
    bye: "Bye.", byeOn: "Bye. I'll carry on.",
    stillThere: "Are you still there?", moved: "Your call moved here.",
    back: doing => doing ? `I lost you for a moment. Now: ${doing}.` : "I lost you for a moment.",
    recorded: "This call is recorded, on your Mac only. Some places need everyone on a call to agree.",
    noRoom: "This call isn't being recorded: your disk is nearly full.",
    roomGone: "Your disk is nearly full, so the recording stopped. The call goes on.",
    hearsItself: "Pact hears itself. Headphones help.", notListening: "Pact isn't listening while you type this.",
  },
  sum, dot: "dot", dash: "dash",
}
