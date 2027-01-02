import { useCallback, useEffect, useState, useSyncExternalStore } from "react"
import type { Room, RoomLine, Views } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useNarrow } from "../look/narrow.ts"
import { Circle, TaskList, type Presence } from "../look/circle.tsx"
import type { Mood } from "../look/face.tsx"
import { ended } from "../look/words.ts"
import { CallButton } from "./call.tsx"
import { useCircles } from "./circles.tsx"
import { useNews } from "./circle-news.tsx"
import { newCount, pill } from "./news.ts"
import { dismiss, useNotes } from "./notes.tsx"
import { useGroupAsks } from "./group-asks.ts"
import { back } from "./shared.tsx"
import { go, usePath } from "./router.tsx"

export function saying(now: Views["allNow"] | null | undefined, paused: boolean, group = 0): { line: string; needs: boolean; mood: Mood; small: boolean; idle?: true } {
  if (paused) return { line: "Paused", needs: false, mood: "resting", small: true }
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
    addEventListener("blur", front)
    return () => {
      document.removeEventListener("pointermove", move)
      document.removeEventListener("pointerdown", down, true)
      document.removeEventListener("focusin", focus)
      removeEventListener("blur", front)
    }
  }, [])
  return [presence, useCallback(() => setPresence("solid"), [])]
}

let large = false
const watchers = new Set<() => void>()
const setLarge = (seen: boolean) => {
  if (seen === large) return
  large = seen
  watchers.forEach((changed) => changed())
}
const subscribe = (changed: () => void) => (watchers.add(changed), () => void watchers.delete(changed))

export function useLargeAvatar() {
  return useCallback((element: HTMLElement | null) => {
    if (!element) return
    setLarge(true)
    const watch = new IntersectionObserver((entries) => setLarge(entries.at(-1)!.isIntersecting))
    watch.observe(element)
    return () => (watch.disconnect(), setLarge(false))
  }, [])
}

export function useSaying(): { line: string; needs: boolean; mood: Mood; small: boolean; idle: boolean; rooms: RoomLine[] } | undefined {
  const me = useView("me")
  const now = useView("allNow")
  const stage = useView("stage")
  const circles = useCircles()
  const group = useGroupAsks()
  const [, first, id] = usePath().split("/")
  const room = useView(first === "room" && id ? `room/${id}` : undefined)
  if (!me) return
  const rooms = circles?.flatMap((circle) => circle.rooms.filter((room) => room.state !== "over")) ?? []
  const said = saying(now, me.paused, group.length)
  const out = stage?.avatar.at === "out"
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

export function useScrolledDown() {
  const [down, setDown] = useState(false)
  useEffect(() => {
    let last = scrollY
    const look = () => {
      if (Math.abs(scrollY - last) < 8) return
      setDown(scrollY > last && scrollY > 80)
      last = scrollY
    }
    addEventListener("scroll", look, { passive: true })
    return () => removeEventListener("scroll", look)
  }, [])
  return down
}

export function Home() {
  const me = useView("me")
  const now = useView("allNow")
  const call = useView("call")
  const [open, setOpen] = useState(false)
  const [presence, front] = usePresence()
  const shownLarge = useSyncExternalStore(subscribe, () => large)
  const said = useSaying()
  const narrow = useNarrow()
  useEffect(() => {
    if (presence === "behind") setOpen(false)
  }, [presence])
  const news = useNews(usePath(), (path) => (setOpen(false), go(path)))
  const notes = useNotes()
  if (!me || !said || shownLarge) return null
  const words = pill(said, news.lasting ?? notes.find((note) => note.stops)?.words)
  return (
    <Circle kind={me.avatar} name={me.pact} line={words.line} more={newCount(news.fresh, notes.length)} needs={said.needs} mood={said.mood} small={said.small} quiet={words.quiet} size={narrow ? (said.small ? 64 : undefined) : 96} presence={open ? "solid" : presence} open={open} onOpen={setOpen} onFront={front}>
      {open && (
        <TaskList
          jobs={now?.jobs ?? []}
          rooms={said.rooms}
          news={news.list}
          notes={notes}
          onDismiss={dismiss}
          call={!call && <CallButton onStarted={() => (setOpen(false), go("/"))} />}
          onLeave={() => setOpen(false)}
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
