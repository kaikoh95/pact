// A notice never says what anybody wrote: it lies on the lock screen and shows while the screen is shared.
import type { MacNotice } from "./contract.ts"
import { chatPush, promisePush } from "./push.ts"

const KEPT = 60_000

export const whoWrote = (by: string[]) => by.length === 0 ? "Someone" : by.length === 1 ? by[0]! : by.length === 2 ? `${by[0]} and ${by[1]}` : `${by[0]} and ${by.length - 1} others`

export function roomNotice(notice: Parameters<typeof chatPush>[0]): Omit<MacNotice, "id"> {
  const { chat } = chatPush(notice), go = `/circles/${encodeURIComponent(notice.circle)}`
  return { title: chat.room || "A room", body: `${whoWrote(chat.by.filter(Boolean))} ${chat.job ? "started a shared job" : "wrote"}`, thread: `room-${notice.circle}`, go, here: [go] }
}

export function promiseNotice(notice: Parameters<typeof promisePush>[0]): Omit<MacNotice, "id"> {
  return { title: "Your Pact has news on a promise", body: promisePush(notice).promise.title, thread: "promises", go: "/promises", here: ["/promises"] }
}

export function askNotice(ask: { job: string }): Omit<MacNotice, "id"> {
  const go = `/job/${encodeURIComponent(ask.job)}`
  return { title: "Pact needs you", thread: "needs", go, here: ["/", go] }
}

export const newerNotice = (version: string): Omit<MacNotice, "id"> => ({ title: `A newer Pact is out: ${version}`, thread: "newer", go: "/settings/update", here: [] })

export function openMacNews(o: { now(): number; changed(): void }) {
  let list: (MacNotice & { at: number })[] = [], n = 0, waiting = new Set<string>()
  const fresh = () => list = list.filter(one => o.now() - one.at < KEPT)
  function add(notice: Omit<MacNotice, "id">) {
    fresh()
    list.push({ ...notice, id: `${o.now()}-${++n}`, at: o.now() })
    o.changed()
  }
  return {
    view: (): { list: MacNotice[] } => ({ list: fresh().map(({ at: _, ...notice }) => notice) }),
    room: (notice: Parameters<typeof chatPush>[0]) => add(roomNotice(notice)),
    promise: (notice: Parameters<typeof promisePush>[0]) => add(promiseNotice(notice)),
    newer: (version: string) => add(newerNotice(version)),
    asks(asks: { id: string; job: string }[]) {
      for (const ask of asks) if (!waiting.has(ask.id)) add(askNotice(ask))
      waiting = new Set(asks.map(ask => ask.id))
    },
  }
}
