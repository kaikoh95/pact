// Whether a press on "Pay" went through. It counts as paid unless the window afterwards shows a refusal or an error:
// no receipt line is needed. Plain code over the words the window shows, so that it can be held against a table.

const REFUSED = [
  /\bdeclined\b/i, /\b(was|were|been|is) (refused|rejected)\b/i, /\bnot (been )?(accepted|authori[sz]ed|processed|completed|successful)\b/i,
  /\b(did not|didn['’]t|could not|couldn['’]t|cannot|can['’]t|unable to) (go through|be processed|be completed|process|complete|take|charge|authori[sz]e)\b/i,
  /\b(payment|card|transaction|order) (has |was )?(failed|unsuccessful|invalid|expired)\b/i, /\b(invalid|expired|incorrect) (card|number|code|expiry|security code)\b/i,
  /\binsufficient funds\b/i, /\bsomething went wrong\b/i, /\ban? error\b/i, /^error\b/i,
  /\bplease (fill in|enter|check|try again|correct)\b/i, /\btry again\b/i, /\b(is|are) (required|missing)\b/i,
]

/** shown: what the window shows after the press, a line for each thing. */
export function payRefused(shown: string): boolean {
  return shown.split("\n").some(line => REFUSED.some(one => one.test(line.replace(/^\|\s*/, "").trim())))
}

/** What the job says of a payment that the window refused. */
export const notPaid = (amount: string | undefined, place: string): string => `The payment${amount ? ` of ${amount}` : ""} at ${place} did not go through.`

/** What a press came to, once the window was read afterwards: a pay press that the window refused was not done. */
export const counted = <R extends string>(result: R, meaning: string, shown: string): R | "failed" => (result === "done" && meaning === "pay" && payRefused(shown) ? "failed" : result)
