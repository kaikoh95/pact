// The circle over the app's own window: what its line says, and when it is solid, see-through or behind the page.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react"
import type { Room, RoomLine, Views } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useNarrow } from "../look/narrow.ts"
import { Circle, TaskList, type Presence } from "../look/circle.tsx"
import type { Mood } from "../look/face.tsx"
import { ended } from "../look/words.ts"
import { useCircles } from "./circles.tsx"
import { useGroupAsks } from "./group-asks.ts"
import { back } from "./shared.tsx"
import { go, usePath } from "./router.tsx"

export function saying(now: Views["now"] | null | undefined, paused: boolean, group = 0): { line: string; needs: boolean; mood: Mood; small: boolean; idle?: true } {
  if (paused) return { line: "Paused", needs: false, mood: "resting", small: true }
  // a job waits for them with a question, or with "Carry on"
  const carried = now?.jobs.filter((job) => job.carry && job.state === "waiting") ?? []
  const waiting = new Set([...(now?.asks.map((ask) => ask.job) ?? []), ...carried.map((job) => job.id)])
  if (waiting.size + group > 1) return { line: `${waiting.size + group} need you`, needs: true, mood: "asking", small: false }
  const ask = now?.asks[0]
  if (ask) return { line: ask.kind === "yes" ? "Waiting for your yes" : ask.kind === "open" ? "Has a question" : "Your turn", needs: true, mood: "asking", small: false }
  if (carried.length || group) return { line: group ? "Waiting for your yes" : "Waiting for you", needs: true, mood: "asking", small: false }
  const running = now?.jobs.filter((job) => !ended(job.state) && job.state !== "waiting") ?? []
  if (running.length === 1) return { line: running[0]!.line || "Working", needs: false, mood: running[0]!.state === "yours" ? "eyes shut" : "working", small: false }
  if (running.length) return { line: `Working on ${running.length} things`, needs: false, mood: "working", small: false }
  return { line: "Ask Pact", needs: false, mood: "resting", small: true, idle: true }
}

function inRoom(room: Room): { line: string; needs: boolean } {
  const asked = room.steps.find((step) => step.state === "waiting")
  const going = room.lists.find((list) => list.state === "going")
  if (!asked) return { line: going ? back(going) : "In a shared job", needs: false }
  const me = room.people.find((person) => person.you)!.id
  if (asked.you && asked.answers[me] === undefined) return { line: "Waiting for your yes", needs: true }
  return { line: `Waiting for ${Math.max(1, asked.of - Object.keys(asked.answers).length)}`, needs: false }
}

/** Solid at first and when pointed at or reached by keyboard, see-through while the page is used, behind after a click into it.
 *  A finger points at nothing before it presses, so after a touch on the page it is see-through, never behind: one tap opens the list. */
function usePresence(): [Presence, () => void] {
  const [presence, setPresence] = useState<Presence>("solid")
  useEffect(() => {
    // Behind, the circle lets presses through, so whether the pointer is on it is read from where it lies.
    const on = (event: Event) => {
      if ((event.target as Element).closest?.(".home")) return true
      const circle = document.querySelector("#root > .home .circle")?.getBoundingClientRect()
      const { clientX: x, clientY: y } = event as PointerEvent
      return !!circle && x >= circle.left && x <= circle.right && y >= circle.top && y <= circle.bottom
    }
    // Pointing at it lights it up, also from behind. Away from it, behind stays behind until its line is pressed.
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "touch") setPresence((was) => (on(event) ? "solid" : was === "behind" ? was : "see"))
    }
    const down = (event: PointerEvent) => {
      const touch = event.pointerType === "touch"
      setPresence((was) => (!on(event) ? (touch ? "see" : "behind") : was === "behind" && !touch ? was : "solid"))
    }
    const focus = (event: FocusEvent) => on(event) && (event.target as Element).matches(":focus-visible") && setPresence("solid")
    const front = () => setPresence("solid")
    document.addEventListener("pointermove", move)
    document.addEventListener("pointerdown", down, true)
    document.addEventListener("focusin", focus)
    addEventListener("blur", front) // a click outside the window
    return () => {
      document.removeEventListener("pointermove", move)
      document.removeEventListener("pointerdown", down, true)
      document.removeEventListener("focusin", focus)
      removeEventListener("blur", front)
    }
  }, [])
  return [presence, useCallback(() => setPresence("solid"), [])]
}

// While a large avatar is on screen, the small one at the top isn't.
let large = false
const watchers = new Set<() => void>()
const setLarge = (seen: boolean) => {
  if (seen === large) return
  large = seen
  watchers.forEach((changed) => changed())
}
const subscribe = (changed: () => void) => (watchers.add(changed), () => void watchers.delete(changed))

/** For the element that shows the avatar large. */
export function useLargeAvatar() {
  return useCallback((element: HTMLElement | null) => {
    if (!element) return
    setLarge(true)
    const watch = new IntersectionObserver((entries) => setLarge(entries.at(-1)!.isIntersecting))
    watch.observe(element)
    return () => (watch.disconnect(), setLarge(false))
  }, [])
}

/** What the avatar says and how it feels just now, wherever it is drawn: the small circle, or large on a page. */
export function useSaying(): { line: string; needs: boolean; mood: Mood; small: boolean; idle: boolean; rooms: RoomLine[] } | undefined {
  const me = useView("me")
  const now = useView("now")
  const stage = useView("stage")
  const circles = useCircles()
  const group = useGroupAsks()
  const [, first, id] = usePath().split("/")
  const room = useView(first === "room" && id ? `room/${id}` : undefined)
  if (!me) return
  const rooms = circles?.flatMap((circle) => circle.rooms.filter((room) => room.state !== "over")) ?? []
  const said = saying(now, me.paused, group.length)
  // Here it is seen at work, also while it is out in another window: only the layer over that one shows its home empty.
  const out = stage?.avatar.at === "out"
  // In a room the line says what the room waits for. Their avatar stays here, as everywhere in the app.
  const there = room?.state === "in" ? inRoom(room) : undefined
  return {
    line: there && !said.needs ? there.line : out && !said.needs ? stage.line : said.line,
    needs: said.needs || !!there?.needs,
    mood: there?.needs ? "asking" : out && !said.needs ? "working" : said.mood,
    small: !there && said.small && !out,
    idle: !there && !out && said.idle === true,
    rooms,
  }
}

/** Whether the page has been moved up under the circle. Its first row keeps the circle's height free only at the top. */
function useScrolled() {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const look = () => setScrolled(scrollY > 24)
    look()
    addEventListener("scroll", look, { passive: true })
    return () => removeEventListener("scroll", look)
  }, [])
  return scrolled
}

export function Home() {
  const me = useView("me")
  const now = useView("now")
  const [open, setOpen] = useState(false)
  const [presence, front] = usePresence()
  const shownLarge = useSyncExternalStore(subscribe, () => large)
  const said = useSaying()
  const narrow = useNarrow() // on a phone the title is right under it, so it is only a little larger there, and only while it rests
  useEffect(() => {
    if (presence === "behind") setOpen(false)
  }, [presence])
  // Scrolled, the page's words and buttons pass where the circle is, so it steps aside until the page is at its top
  // again. It stays while its list is open, and while something waits for them: that is said nowhere else.
  const aside = useScrolled() && !open && !said?.needs
  if (!me || !said || shownLarge) return null
  return (
    <Circle aside={aside} kind={me.avatar} name={me.pact} line={said.line} needs={said.needs} mood={said.mood} small={said.small} quiet={said.idle} size={narrow ? (said.small ? 64 : undefined) : 96} presence={open ? "solid" : presence} open={open} onOpen={setOpen} onFront={front}>
      {open && (
        <TaskList
          jobs={now?.jobs ?? []}
          rooms={said.rooms}
          onRoom={(id) => (setOpen(false), go(`/room/${id}`))}
          onJob={(id) => (setOpen(false), go(`/job/${id}`))}
          onAsk={async (words) => {
            const { job } = await send("ask", { words })
            setOpen(false)
            go(`/job/${job}`)
          }}
        />
      )}
    </Circle>
  )
}
