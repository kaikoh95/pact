// The Mac's own notices. The app shows them as macOS's own while Pact's window is closed, hidden or on another page:
// the same news the phone's notice carries, in the same words. A notice names the room and who wrote, or the promise,
// and never what anybody wrote: it lies on the Mac's lock screen and in its Notification Centre, and shows over
// whatever is on the screen, also while the screen is shared. The page it opens shows the rest.
import type { MacNotice } from "./contract.ts"
import { chatPush, promisePush } from "./push.ts"

const KEPT = 60_000 // the app reads each as it comes. This long, so that none is lost between two looks

/** Who wrote, as the phone's notice says it. */
export const whoWrote = (by: string[]) => by.length === 0 ? "Someone" : by.length === 1 ? by[0]! : by.length === 2 ? `${by[0]} and ${by[1]}` : `${by[0]} and ${by.length - 1} others`

export function roomNotice(notice: Parameters<typeof chatPush>[0]): Omit<MacNotice, "id"> {
  const { chat } = chatPush(notice), go = `/circles/${encodeURIComponent(notice.circle)}`
  return { title: chat.room || "A room", body: `${whoWrote(chat.by.filter(Boolean))} ${chat.job ? "started a shared job" : "wrote"}`, thread: `room-${notice.circle}`, go, here: [go] }
}

export function promiseNotice(notice: Parameters<typeof promisePush>[0]): Omit<MacNotice, "id"> {
  return { title: "Your Pact has news on a promise", body: promisePush(notice).promise.title, thread: "promises", go: "/promises", here: ["/promises"] }
}

/** A question that waits for their yes. Now shows every one, and the job's own page shows its own. */
export function askNotice(ask: { job: string }): Omit<MacNotice, "id"> {
  const go = `/job/${encodeURIComponent(ask.job)}`
  return { title: "Pact needs you", thread: "needs", go, here: ["/", go] }
}

/** A newer Pact is out. Settings asks whether to update. */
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
    /** The questions that wait now: each is told of once, when it comes. */
    asks(asks: { id: string; job: string }[]) {
      for (const ask of asks) if (!waiting.has(ask.id)) add(askNotice(ask))
      waiting = new Set(asks.map(ask => ask.id))
    },
  }
}
