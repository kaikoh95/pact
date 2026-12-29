import { useMemo, useSyncExternalStore } from "react"
import { useView } from "../line.ts"
import { everyMac } from "../look/macs.ts"
import { ownMacs, watchOwnMacs, type OwnMac } from "../wire.ts"

export function useEveryMac() {
  const view = useView("myMacs"), account = useView("account")?.macs, own = useSyncExternalStore(watchOwnMacs, ownMacs)
  return useMemo(() => view && everyMac(view, [...(account ?? []).map((mac): OwnMac => ({ ...mac, reach: "here" })), ...own.filter((mac) => !account?.some((one) => one.meet === mac.meet))]), [view, account, own])
}
