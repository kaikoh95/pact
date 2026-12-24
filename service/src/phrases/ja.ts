// Japanese. No native speaker has checked this list yet.
import type { Language, Sum } from "./words.ts"

const digits = "零一二三四五六七八九"
/** Below ten thousand. One is left unsaid before ten, a hundred and a thousand. */
function group(n: number): string {
  let words = ""
  for (const [size, unit] of [[1000, "千"], [100, "百"], [10, "十"], [1, ""]] as const) {
    const digit = Math.floor(n / size) % 10
    if (digit) words += (digit === 1 && unit ? "" : digits[digit]!) + unit
  }
  return words
}
function number(n: number): string {
  if (!n) return "零"
  for (const [size, unit] of [[1e8, "億"], [1e4, "万"]] as const) {
    if (n < size) continue
    return number(Math.floor(n / size)) + unit + (n % size ? number(n % size) : "")
  }
  return group(n)
}

const money: Record<string, string> = { USD: "ドル", SGD: "シンガポールドル", AUD: "豪ドル", NZD: "ニュージーランドドル", CAD: "カナダドル", HKD: "香港ドル", EUR: "ユーロ", GBP: "ポンド", CHF: "スイスフラン", JPY: "円", CNY: "元" }
function sum({ currency, cents }: Sum): string {
  const whole = Math.floor(cents / 100), rest = cents % 100
  return `${number(whole)}${money[currency] ?? currency}${rest ? `${number(rest)}セント` : ""}`
}

export const ja: Language = {
  meant: {
    stop: ["止めて", "やめて", "ストップ"],
    wait: ["ちょっと待って", "待って"],
    doing: ["今何をしていますか", "何をしていますか", "何してるの"],
    price: ["いくらですか", "いくら"],
    why: ["なぜ", "どうして", "なんで"],
    left: ["残りは何ですか", "次は何ですか"],
    mine: ["自分でやります"],
    go: ["続けて", "続けてください"],
    again: ["もう一度言って", "もう一回"],
    quiet: ["静かに", "黙って"],
    yes: ["はい払ってください", "はい"],
    no: ["いいえ", "今はいい", "やめておきます"],
    bye: ["さようなら", "バイバイ", "切ります"],
  },
  polite: ["ください", "お願いします", "お願い", "ねえ", "えっと"],
  waiting: title => `お待ちしています。${title}`,
  yours: "今はあなたが操作しています。",
  left: steps => `残りは、${steps.join("、")}です。`,
  last: "これが最後の手順です。",
  at: (sum, place, what) => `${place}で${sum}${what === "pay" ? "支払いますか" : "の予約をしますか"}？`,
  orMore: sum => `${sum}以上`,
  press: (button, on, word) => `${on === "mac" ? " Mac " : "スマートフォン"}で ${button} を押してください${word ? `。または「yes, ${word}」と言ってください` : ""}。`,
  done: "終わりました。", stopped: "止めました。", failed: "うまくいきませんでした。", rest: "残りはチャットにあります。", screen: "残りは画面に表示されています。",
  call: {
    hi: doing => doing ? `こんにちは。今は、${doing}。` : "こんにちは。何をしましょうか？",
    oneMoment: "少々お待ちください。", sorry: "もう一度お願いします。", failed: "うまくいきませんでした。入力もできます。",
    waiting: "お待ちします。よければ「続けて」と言ってください。", yoursNow: "お任せします。続けてほしいときは「続けて」と言ってください。", goingOn: "続けます。", wont: "わかりました。やめておきます。",
    pressIt: (button, on) => `${on === "mac" ? "Mac" : "スマートフォン"}で「${button}」を押してください。`,
    bye: "失礼します。", byeOn: "失礼します。作業は続けます。",
    stillThere: "まだそこにいますか？", moved: "通話はこちらに移りました。",
    back: doing => doing ? `少し途切れました。今は、${doing}。` : "少し途切れました。",
    recorded: "この通話は録音され、お使いの Mac だけに保存されます。地域によっては、通話する全員の同意が必要です。",
    noRoom: "この通話は録音していません。ディスクの空きがわずかです。",
    roomGone: "ディスクの空きがわずかになったため、録音を停止しました。通話は続きます。",
    hearsItself: "Pact に自分の声が聞こえています。ヘッドホンが役立ちます。", notListening: "入力している間、Pact は聞いていません。",
  },
  sum, dot: "ドット", dash: "ハイフン",
}
