import type { Deed } from "./state.ts"
import type { Limits, Weighty } from "./types.ts"

type Asked = Pick<Deed, "action" | "reason" | "also" | "second">

const kinds: readonly Weighty[] = ["book", "send", "delete", "share", "sign_in"]

export function pressFree(deed: Asked, over = false): boolean {
  const { meaning, money, step, owes } = deed.action
  if (deed.reason !== "needs_yes" || deed.also !== undefined || deed.second || over || step !== undefined || owes !== undefined) return false
  if (meaning === "pay" || money !== undefined) return money !== undefined && Number.isSafeInteger(money.cents) && money.cents >= 0
  return kinds.includes(meaning as Weighty)
}

export function spokenCovers(spoken: Limits["spoken"], deed: Asked | undefined, currency: string, over = false): boolean {
  if (!spoken || !deed || !pressFree(deed, over)) return false
  const { meaning, money } = deed.action
  if (money !== undefined) return money.currency === currency && money.cents <= spoken.cents
  return (spoken.also as string[]).includes(meaning)
}
