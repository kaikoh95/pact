import type { Commands, OnOther } from "../../../service/src/contract.ts"
import { send } from "../line.ts"

/** What a Mac's own card has, done on that Mac: the one that shows the page, or another one of the person. */
export const onMacDo = <K extends OnOther>(mac: { id: string; self?: true | undefined }, what: K, details: Commands[K][0] & object): Promise<Commands[K][1]> =>
  mac.self ? send(what, details) : (send("onOther", { mac: mac.id, do: what, with: details as Record<string, unknown> }) as Promise<Commands[K][1]>)
