import { useEffect, useSyncExternalStore, type ReactNode } from "react"
import { send, useNoMac, useView } from "../line.ts"
import { Act } from "../look/button.tsx"
import { away } from "../wire.ts"
import { stillDismissed } from "./news.ts"
import { useNoticesOffer } from "./notices.tsx"
import { Link } from "./router.tsx"

/** `to`: the page of Settings that has it too. `stops`: Pact can't work as it is. */
export type Note = { id: string; words: string; more?: string; to: string; stops?: true; act?: ReactNode }

const DISMISSED = "pact.notes.dismissed"
const EARLIER = { home: "pact.home.offered", notices: "pact.notices.offered" }
function kept(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(DISMISSED) ?? "[]")
    return [...(Array.isArray(list) ? list.filter((id) => typeof id === "string") : []), ...Object.entries(EARLIER).flatMap(([id, key]) => (localStorage.getItem(key) ? [id] : []))]
  } catch {
    return []
  }
}
let dismissed: string[] | undefined
const watchers = new Set<() => void>()
const watch = (changed: () => void) => (watchers.add(changed), () => void watchers.delete(changed))
const now = () => (dismissed ??= [...new Set(kept())])
function keep(next: string[]) {
  dismissed = next
  try { localStorage.setItem(DISMISSED, JSON.stringify(next)) } catch {}
  watchers.forEach((changed) => changed())
}
export const dismiss = (id: string) => keep([...new Set([...now(), id])])

/** What Pact asks the person to set right, also what they dismissed. */
export function useAllNotes(): Note[] {
  const me = useView("me")
  const ais = useView("ais")
  const none = useNoMac()
  const offer = useNoticesOffer(() => dismiss("notices"))
  const notes: Note[] = []
  if (me && !none) {
    if (me.paused) notes.push({ id: "paused", words: "Paused. Nothing runs", to: "/settings/passport", stops: true, act: <Act look="go" onPress={() => send("pause", { on: false })}>Resume</Act> })
    for (const which of (["see", "click"] as const).filter((which) => !me.switches[which])) {
      notes.push({ id: which, words: which === "see" ? "See the screen is off" : "Click and type is off", ...(away() && { more: "Opens on your Mac" }), to: "/settings/screen", stops: true, act: <Act look="go" onPress={() => send("switch", { which })}>Turn on</Act> })
    }
    if (!me.mac.hands) notes.push({ id: "hands", words: "The Pact app isn’t connected", more: `Open it on ${me.mac.name}`, to: "/settings/mac", stops: true })
    if (ais && !ais.some((ai) => ai.state === "in use" || ai.state === "ready")) notes.push({ id: "ai", words: ais.find((ai) => ai.note)?.note ?? "No AI is ready", to: "/settings/ai", stops: true, act: <Link className="btn go" to="/settings/ai">Open</Link> })
  }
  if (offer) notes.push(offer)
  const known = !!me && !none && !!ais, here = notes.map((note) => note.id).join()
  useEffect(() => {
    if (!known) return
    const left = stillDismissed(now(), here.split(","), Object.keys(EARLIER))
    if (left.length !== now().length) keep(left)
  }, [known, here])
  return notes
}

/** For the list under the avatar: without what they dismissed, until it is set right and goes wrong again. */
export function useNotes(): Note[] {
  const gone = useSyncExternalStore(watch, now)
  return useAllNotes().filter((note) => !gone.includes(note.id))
}
