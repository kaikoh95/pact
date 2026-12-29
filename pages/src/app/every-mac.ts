import { useMemo, useSyncExternalStore } from "react"
import { useView } from "../line.ts"
import { everyMac } from "../look/macs.ts"
import { ownMacs, watchOwnMacs } from "../wire.ts"

export function useEveryMac() {
  const view = useView("myMacs"), own = useSyncExternalStore(watchOwnMacs, ownMacs)
  return useMemo(() => view && everyMac(view, own), [view, own])
}
