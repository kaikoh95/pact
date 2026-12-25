import { useSyncExternalStore } from "react"
import { send, useView } from "../line.ts"
import type { Told } from "../look/circle.tsx"
import { cut, time } from "../look/words.ts"
import { useCallNews } from "./call.tsx"
import { newLines, roomNews } from "./news.ts"

type LetIn = { name: string; open: () => void }
let letIn: LetIn | undefined
const watchers = new Set<() => void>()
const watch = (changed: () => void) => (watchers.add(changed), () => void watchers.delete(changed))

/** A browser that is also in someone else's Circle is told here when they let it into a job. */
export function tellLetIn(next: LetIn | undefined) {
  letIn = next
  watchers.forEach((changed) => changed())
}

/** All that Pact has to tell besides its jobs, for the avatar circle's list: what is new first, then what lasts while it goes on. */
export function useNews(path: string, open: (path: string) => void): { list: Told[]; fresh: number; lasting: string | undefined } {
  const circles = useView("circles")
  const friends = useView("friends")
  const me = useView("me")
  const promises = useView("promises")
  const in_ = useSyncExternalStore(watch, () => letIn)
  const call = useCallNews(path, open)
  const [, first, id] = path.split("/")
  const fresh: Told[] = [
    ...(in_ ? [{ id: "let in", title: `${cut(in_.name)} let you into a job`, note: "Open it", open: in_.open }] : []),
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
  const lasting = [...(call ? [call] : []), ...watching, ...lost]
  return { list: [...fresh, ...lasting], fresh: fresh.length, lasting: lasting[0]?.title }
}
