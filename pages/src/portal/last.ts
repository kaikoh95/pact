import { onSeen, seenNow } from "../line.ts"

// Kept in this browser only, so that the portal opens while every Mac of the person is off. No question, chat or
// screen is in it, and it goes when the browser is signed out or removed.
const KEY = "pact.last"
const KEPT = new Set(["me", "settings", "myMacs", "macs", "account", "allNow", "promises", "circles", "limits", "ais", "browsers", "recipes", "update", "stamps"])
export const keeps = (name: string) => KEPT.has(name) || name.startsWith("allHistory/")

export type Last = { meet: string; at: number; views: Record<string, unknown> }

export function last(): Last | undefined {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "null") as Last | null) ?? undefined
  } catch {
    return undefined
  }
}
export function forgetLast() {
  try {
    localStorage.removeItem(KEY)
  } catch {
  }
}

export function keepLast(meet: string): () => void {
  let due = false
  const save = () => {
    if (!due) return
    due = false
    const now = seenNow(keeps), views = { ...last()?.views, ...now }
    const all = views.allNow as { asks?: unknown } | undefined
    if (all) views.allNow = { ...all, asks: [] }
    try {
      localStorage.setItem(KEY, JSON.stringify({ meet, at: Date.now(), views } satisfies Last))
    } catch {
      forgetLast()
    }
  }
  const off = onSeen(() => void (due = true)), timer = setInterval(save, 5000)
  addEventListener("pagehide", save)
  document.addEventListener("visibilitychange", save)
  return () => {
    off()
    clearInterval(timer)
    removeEventListener("pagehide", save)
    document.removeEventListener("visibilitychange", save)
  }
}

/** For a browser that never saw a Mac of the person yet. */
export const firstViews = (macs: { meet: string; name: string }[]): Record<string, unknown> => ({
  me: { name: "", avatar: "fire", pact: "Pact", setUp: "done", paused: false, switches: { see: true, click: true, mic: true }, print: "", currency: "USD", you: "mine", mac: { id: macs[0]?.meet, name: macs[0]?.name, awake: true, hands: true } },
  myMacs: { self: macs[0]?.meet, macs: macs.map(({ meet, name }) => ({ id: meet, meet, name, reach: "away", running: 0, has: { recipes: [], apps: [], sites: [] }, jobs: [], asks: [] })) },
  allNow: { jobs: [], asks: [] },
})
