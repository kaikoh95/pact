// A yes out loud. It counts where the person's signed limits say so, and never where a question is about something
// unusual or about someone else: there only a press does. Pure: the gate and the rules both ask here.
import type { Deed } from "./state.ts"
import type { Limits, Weighty } from "./types.ts"

type Asked = Pick<Deed, "action" | "reason" | "also" | "second">

const kinds: readonly Weighty[] = ["book", "send", "delete", "share", "sign_in"]

/**
 * What the record itself shows: whether this question is one that a spoken yes could answer at all. An unclear amount,
 * a price over a limit, a month that isn't known, a second yes, anything Pact is unsure about and a room's step are not.
 * over: it goes over the job's own limit.
 */
export function pressFree(deed: Asked, over = false): boolean {
  const { meaning, money, step, owes } = deed.action
  if (deed.reason !== "needs_yes" || deed.also !== undefined || deed.second || over || step !== undefined || owes !== undefined) return false
  if (meaning === "pay" || money !== undefined) return money !== undefined && Number.isSafeInteger(money.cents) && money.cents >= 0
  return kinds.includes(meaning as Weighty)
}

/** Whether the person lets a spoken yes answer this: payments up to an amount in their own money, and each other kind by a tick. */
export function spokenCovers(spoken: Limits["spoken"], deed: Asked | undefined, currency: string, over = false): boolean {
  if (!spoken || !deed || !pressFree(deed, over)) return false
  const { meaning, money } = deed.action
  if (money !== undefined) return money.currency === currency && money.cents <= spoken.cents
  return (spoken.also as string[]).includes(meaning)
}
