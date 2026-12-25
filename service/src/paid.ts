// It counts as paid unless the window afterwards shows a refusal or an error: no receipt line is needed.

const REFUSED = [
  /\bdeclined\b/i, /\b(was|were|been|is) (refused|rejected)\b/i, /\bnot (been )?(accepted|authori[sz]ed|processed|completed|successful)\b/i,
  /\b(did not|didn['’]t|could not|couldn['’]t|cannot|can['’]t|unable to) (go through|be processed|be completed|process|complete|take|charge|authori[sz]e)\b/i,
  /\b(payment|card|transaction|order) (has |was )?(failed|unsuccessful|invalid|expired)\b/i, /\b(invalid|expired|incorrect) (card|number|code|expiry|security code)\b/i,
  /\binsufficient funds\b/i, /\bsomething went wrong\b/i, /\ban? error\b/i, /^error\b/i,
  /\bplease (fill in|enter|check|try again|correct)\b/i, /\btry again\b/i, /\b(is|are) (required|missing)\b/i,
]

export function payRefused(shown: string): boolean {
  return shown.split("\n").some(line => REFUSED.some(one => one.test(line.replace(/^\|\s*/, "").trim())))
}

export const notPaid = (amount: string | undefined, place: string): string => `The payment${amount ? ` of ${amount}` : ""} at ${place} did not go through.`

export const counted = <R extends string>(result: R, meaning: string, shown: string): R | "failed" => (result === "done" && meaning === "pay" && payRefused(shown) ? "failed" : result)
