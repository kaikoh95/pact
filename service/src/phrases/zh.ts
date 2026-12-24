// Mandarin. No native speaker has checked this list yet.
import type { Language, Sum } from "./words.ts"

const digits = "零一二三四五六七八九"
/** Below ten thousand. */
function group(n: number): string {
  let words = "", gap = false
  for (const [size, unit] of [[1000, "千"], [100, "百"], [10, "十"], [1, ""]] as const) {
    const digit = Math.floor(n / size) % 10
    if (!digit) { gap ||= !!words; continue }
    words += (gap ? "零" : "") + (digit === 2 && size === 1000 ? "两" : digits[digit]!) + unit
    gap = false
  }
  return words.replace(/^一十/, "十")
}
function number(n: number): string {
  if (!n) return "零"
  for (const [size, unit] of [[1e8, "亿"], [1e4, "万"]] as const) {
    if (n < size) continue
    const rest = n % size
    return number(Math.floor(n / size)).replace(/^二$/, "两") + unit + (rest ? (rest < size / 10 ? "零" : "") + number(rest) : "")
  }
  return group(n)
}

const money: Record<string, string> = { USD: "美元", SGD: "新加坡元", AUD: "澳元", NZD: "新西兰元", CAD: "加元", HKD: "港元", EUR: "欧元", GBP: "英镑", CHF: "瑞士法郎", JPY: "日元", CNY: "元" }
function sum({ currency, cents }: Sum): string {
  const whole = Math.floor(cents / 100), rest = cents % 100
  return `${number(whole).replace(/^二$/, "两")}${money[currency] ?? currency}${rest ? `${number(rest)}分` : ""}`
}

export const zh: Language = {
  meant: {
    stop: ["停", "停止", "停下", "停下来", "取消"],
    wait: ["等一下", "等等", "等一等", "暂停"],
    doing: ["你在做什么", "你现在在做什么", "现在在做什么", "怎么样了"],
    price: ["多少钱", "这个多少钱"],
    why: ["为什么", "为什么是这个"],
    left: ["还剩什么", "接下来做什么", "还有什么"],
    mine: ["我自己来", "我来"],
    go: ["继续", "继续吧", "你来吧"],
    again: ["再说一遍", "你说什么"],
    quiet: ["安静", "别说话"],
    yes: ["好的付款", "付款", "是的", "好的"],
    no: ["不要", "不用了", "现在不要"],
    bye: ["再见", "拜拜", "挂了"],
  },
  polite: ["请", "麻烦", "嗯", "那个啊", "谢谢"],
  waiting: title => `我在等你。${title}`,
  yours: "窗口现在归你。",
  left: steps => `还要做：${steps.join("，")}。`,
  last: "这是最后一步。",
  at: (sum, place, what) => `在${place}${what === "pay" ? "支付" : "预订，价格"}${sum}？`,
  orMore: sum => `至少${sum}`,
  press: (button, on, word) => `请在${on === "mac" ? " Mac " : "手机"}上按 ${button}${word ? `，或者说：yes, ${word}` : ""}。`,
  done: "完成了。", stopped: "已停止。", failed: "没有成功。", rest: "其余的在聊天里。", screen: "其余内容在屏幕上。",
  call: {
    hi: doing => doing ? `你好。现在：${doing}。` : "你好。需要我做什么？",
    oneMoment: "稍等。", sorry: "什么？", failed: "没有成功。你可以打字。",
    waiting: "我等着。准备好了就说继续。", yoursNow: "交给你了。要我接着做就说继续。", goingOn: "继续。", wont: "好的，我不做。",
    pressIt: (button, on) => `请在你的${on === "mac" ? "电脑" : "手机"}上按${button}。`,
    bye: "再见。", byeOn: "再见。我接着做。",
    stillThere: "你还在吗？", moved: "通话转到这里了。",
    back: doing => doing ? `刚才断了一下。现在：${doing}。` : "刚才断了一下。",
    recorded: "这次通话会录音，只保存在你的电脑上。有些地方要求通话中的每个人都同意。",
    noRoom: "这次通话没有录音：磁盘空间快满了。",
    roomGone: "磁盘空间快满了，录音已停止。通话继续。",
    hearsItself: "Pact 听到了自己的声音。用耳机会好一些。", notListening: "你输入这项内容时，Pact 不在听。",
  },
  sum, dot: "点", dash: "杠",
}
