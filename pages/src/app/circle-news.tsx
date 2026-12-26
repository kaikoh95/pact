import { useSyncExternalStore } from "react"
import { send, useView } from "../line.ts"
import type { Told } from "../look/circle.tsx"
import { cut, time } from "../look/words.ts"
import { useCallNews } from "./call.tsx"
import { newLines, roomNews } from "./news.ts"
import { UPDATE, updateOf, useOtherMacs, useVersionNews } from "./version.tsx"

/** Someone else's Mac that this browser can open: a job they let it into, or one it says a second yes for. */
export type Theirs = { id: string; name: string; second?: true; open: () => void }
const NOBODY: Theirs[] = []
let theirs = NOBODY
const watchers = new Set<() => void>()
const watch = (changed: () => void) => (watchers.add(changed), () => void watchers.delete(changed))

/** A browser that is also in someone else's Circle is told here when they let it into a job. */
export function tellTheirs(next: Theirs[]) {
  theirs = next.length ? next : NOBODY
  watchers.forEach((changed) => changed())
}
const useTheirs = () => useSyncExternalStore(watch, () => theirs)
export const useLetIn = (): Theirs[] => useTheirs().filter((one) => !one.second)

/** All that Pact has to tell besides its jobs, for the avatar circle's list: what is new first, then what lasts while it goes on. */
export function useNews(path: string, open: (path: string) => void): { list: Told[]; fresh: number; lasting: string | undefined } {
  const circles = useView("circles")
  const friends = useView("friends")
  const me = useView("me")
  const promises = useView("promises")
  const others = useTheirs()
  const call = useCallNews(path, open)
  const version = useVersionNews()
  const macs = useOtherMacs()
  const [, first, id] = path.split("/")
  const fresh: Told[] = [
    ...(version.to && path !== UPDATE ? [{ id: "newer", title: version.news === "newer" ? `A newer Pact is out: ${version.newer}` : `${cut(me?.mac.name ?? "Your Mac")} has an older Pact: ${version.mac}`, note: "Update", open: () => open(UPDATE) }] : []),
    ...macs.filter((mac) => mac.pact?.to !== undefined && path !== updateOf(mac.id)).map((mac) => ({ id: `newer ${mac.id}`, title: `${cut(mac.name)} has an older Pact: ${mac.pact!.version}`, note: mac.pact!.at ? "Updating" : "Update", open: () => open(updateOf(mac.id)) })),
    ...others.filter((one) => !one.second).map((one) => ({ id: `let in ${one.id}`, title: `${cut(one.name)} let you into a job`, note: `on ${cut(one.name)}’s Mac`, open: one.open })),
    ...(promises?.open ?? []).filter((one) => one.news && path !== `/promises/${one.id}`).map((one) => ({ id: `promise ${one.id}`, title: cut(one.title), note: one.news?.words, open: () => open(`/promises/${one.id}`) })),
    ...roomNews(circles, path).map((one) => ({ id: `room ${one.circle}`, title: one.words, note: newLines(one.lines), open: () => open(`/circles/${one.circle}`) })),
  ]
  const watching: Told[] = (friends?.list ?? [])
    .filter((one) => !(first === "job" && one.job === id))
    .map((one) => ({
      id: `friend ${one.id}`,
      title: `${cut(one.name)} ${one.control ? "is in control" : "is watching"}`,
      note: `until ${time(one.until)}`,
      open: () => open(`/job/${one.job}`),
      act: { words: "End", danger: true as const, press: () => send("browser", { id: one.id, end: true }) },
    }))
  const lost: Told[] = me?.lost && path !== "/settings/limits" ? [{ id: "lost", title: `${cut(me.lost)} no longer answers for you`, note: "Change it in Limits", open: () => open("/settings/limits") }] : []
  const seconds: Told[] = others.filter((one) => one.second).map((one) => ({ id: `second ${one.id}`, title: `You say a second yes for ${cut(one.name)}`, note: `on ${cut(one.name)}’s Mac`, open: one.open }))
  const lasting = [...(call ? [call] : []), ...watching, ...lost, ...seconds]
  return { list: [...fresh, ...lasting], fresh: fresh.length, lasting: lasting[0]?.title }
}
