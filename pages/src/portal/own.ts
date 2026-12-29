import { listed, type Paired } from "../../../sealed/src/browser.ts"
import { keep, kept } from "../../../sealed/src/keep.ts"
import type { OwnMac } from "../wire.ts"

let list: OwnMac[] = []
const watchers = new Set<() => void>()
const become = (next: OwnMac[]) => {
  if (JSON.stringify(next) === JSON.stringify(list)) return
  list = next
  watchers.forEach((changed) => changed())
}

export const own = {
  list: () => list,
  watch(changed: () => void) {
    watchers.add(changed)
    return () => void watchers.delete(changed)
  },
}

let turn = 0
/** others: the person's own Macs besides the one this page talks to. signedIn: those on the account's line now. */
export async function tellOwn(others: Paired[], signedIn: ReadonlySet<string>): Promise<void> {
  const mine = ++turn
  const said = (reach: (mac: Paired, i: number) => OwnMac["reach"]) => others.map((mac, i): OwnMac => ({ meet: mac.meet, name: mac.name, reach: reach(mac, i) }))
  become(said((mac) => list.find((one) => one.meet === mac.meet)?.reach ?? "here"))
  const here = await Promise.all(others.map((mac) => signedIn.has(mac.meet) || listed(mac)))
  if (mine === turn) become(said((_, i) => (here[i] ? "here" : "away")))
}

export async function named(meet: string, name: string): Promise<void> {
  const now = (await kept()).find((one) => one.meet === meet)
  if (now && !now.as && now.name !== name) await keep({ ...now, name })
}
