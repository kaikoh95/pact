import { useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { Met, Walk } from "../../../service/src/contract.ts"
import { useView } from "../line.ts"
import { Button, Chip } from "../look/button.tsx"
import { Face } from "../look/face.tsx"
import { Rows } from "../look/rows.tsx"
import { Dialog } from "./dialog.tsx"
import { Link } from "./router.tsx"
import { highOf, said, spotAt, stopsOf, wayOf, type Passed, type Stop } from "./run-stops.ts"
import { TabList } from "./tabs.tsx"

export const NOTHING = "It used nothing Pact knew, and learned nothing new."
const HOW = { given: "Used", helped: "Helped", new: "New" } as const
const KIND = { you: "Goes along with every job", note: "Note", recipe: "Recipe", promise: "Promise", button: "What a button does", place: "Place" } as const
const VIEWS = [["map", "Map"], ["list", "List"]] as const
const ON_THE_WAY = 650, MOST = 7000

function PassedRow({ one }: { one: Passed }) {
  const to = one.kind === "recipe" ? `/records/recipes/${one.id}` : one.kind === "promise" ? `/promises/${one.id}` : undefined
  return (
    <>
      <span>
        {to ? <Link className="link" to={to}>{one.title}</Link> : <span>{one.title}</span>}
        <span className="note">{KIND[one.kind]}</span>
      </span>
      <Chip tone={one.how === "new" ? "good" : one.how === "helped" ? "warm" : "soft"}>{HOW[one.how]}</Chip>
    </>
  )
}
const Passings = ({ label, all }: { label: string; all: Passed[] }) => (
  <Rows items={all} total={all.length} more={() => {}} label={label} className="lines" tall={60}>
    {(one) => <PassedRow one={one} />}
  </Rows>
)

const SPRIGS = 7
/** What was met at a stop, as the ends of a nerve: full ones were known, and ringed ones grew on this run. */
function Sprigs({ passed }: { passed: Passed[] }) {
  const some = passed.slice(0, SPRIGS)
  return (
    <svg className="sprigs" viewBox="0 0 140 30" aria-hidden="true">
      {some.map((one, i) => {
        const x = 70 + (i - (some.length - 1) / 2) * 20, y = 22 - Math.abs(i - (some.length - 1) / 2) * 2
        return (
          <g key={one.id} data-how={one.how} style={{ transitionDelay: `${120 + i * 90}ms` }}>
            <path d={`M70 0 Q${70 + (x - 70) * 0.3} ${y * 0.7} ${x} ${y}`} />
            <circle cx={x} cy={y} r="4.5" />
          </g>
        )
      })}
    </svg>
  )
}

function PathMap({ stops, onPick }: { stops: Stop[]; onPick: (stop: Stop) => void }) {
  const me = useView("me"), settings = useView("settings")
  const kind = me?.avatar ?? "fire", still = !!settings?.stillness || matchMedia("(prefers-reduced-motion: reduce)").matches
  const frame = useRef<HTMLDivElement>(null), line = useRef<SVGPathElement>(null), walker = useRef<HTMLSpanElement>(null), trail = useRef<SVGGElement>(null)
  const [reached, setReached] = useState(still ? stops.length : 0)
  const [again, setAgain] = useState(0)
  const [view, setView] = useState({ top: 0, high: 480, wide: 320 })
  const high = highOf(stops.length), way = useMemo(() => wayOf(stops.length, view.wide), [stops.length, view.wide])
  const from = useRef(0)

  useLayoutEffect(() => {
    const path = line.current!, whole = path.getTotalLength()
    const ends = stops.map((_, i) => { let low = 0, top = whole; const { y } = spotAt(i + 1); for (let n = 0; n < 24; n++) { const half = (low + top) / 2; if (path.getPointAtLength(half).y < y) low = half; else top = half } return top })
    const stand = (at: number) => {
      const { x, y } = path.getPointAtLength(at)
      Object.assign(walker.current!.style, { left: `${x}px`, top: `${y}px` })
      for (const one of trail.current!.children) (one as SVGPathElement).style.strokeDashoffset = String(1 - at / whole)
      from.current = ends.filter((end) => end <= at + 0.5).length
      setReached(from.current)
      return y
    }
    // what a run going on adds is walked from where the last walk ended
    const start = Math.min(from.current, stops.length) ? ends[Math.min(from.current, stops.length) - 1]! : 0
    if (still || start >= whole - 0.5) return void stand(whole)
    const lasts = Math.min(MOST, ON_THE_WAY * stops.length) * (1 - start / whole)
    let began = 0, next = 0
    const go = (now: number) => {
      began ||= now
      const p = Math.min(1, (now - began) / lasts), y = stand(start + (whole - start) * p * p * (3 - 2 * p))
      const box = frame.current!
      if (box.scrollHeight > box.clientHeight) box.scrollTop = y - box.clientHeight / 2
      if (p < 1) next = requestAnimationFrame(go)
    }
    stand(start)
    next = requestAnimationFrame(go)
    return () => cancelAnimationFrame(next)
  }, [stops.length, still, again, view.wide])

  useLayoutEffect(() => {
    const box = frame.current!
    const look = () => setView({ top: box.scrollTop, high: box.clientHeight, wide: box.clientWidth })
    const sized = new ResizeObserver(look)
    sized.observe(box)
    look()
    box.addEventListener("scroll", look, { passive: true })
    return () => (sized.disconnect(), box.removeEventListener("scroll", look))
  }, [])

  const dash = { pathLength: 1, strokeDasharray: 1 }
  return (
    <>
      <div ref={frame} className="run-path" data-kind={kind} role="region" aria-label="The way it went through what Pact knows" tabIndex={high > view.high ? 0 : undefined}>
        <div className="run-way" style={{ height: high }}>
          <svg viewBox={`0 0 ${view.wide} ${high}`} aria-hidden="true">
            <path ref={line} className="run-bed" d={way} />
            <g ref={trail}>
              <path className="run-glow" d={way} {...dash} />
              <path className="run-ribbon" d={way} {...dash} />
            </g>
          </svg>
          {stops.map((stop, i) => {
            const { x, y } = spotAt(i + 1)
            if (y < view.top - 120 || y > view.top + view.high + 120) return null
            return (
              <button key={stop.id} type="button" className="run-stop" data-what={stop.kind} data-fresh={stop.fresh || undefined} data-reached={i < reached || undefined} style={{ left: `${x}%`, top: y }} title={stop.name} onClick={() => onPick(stop)}>
                <b>{stop.name}</b>
                <Sprigs passed={stop.passed} />
                <span className="hidden">{stop.passed.map((one) => `${HOW[one.how]}: ${one.title}`).join(". ")}</span>
              </button>
            )
          })}
          <span ref={walker} className="run-walker">
            <Face kind={kind} size={40} />
          </span>
        </div>
      </div>
      <div className="run-key" data-kind={kind}>
        <span data-how="given">Used</span>
        <span data-how="helped">Helped</span>
        <span data-how="new">New</span>
        {!still && (
          <button type="button" className="link small" onClick={() => { from.current = 0; setAgain(again + 1) }}>
            Play again
          </button>
        )}
      </div>
    </>
  )
}

/** What a run used of what Pact knows, and what it found out. */
export function RunPath({ path, met }: { path: Walk[]; met: Met[] }) {
  const id = useId()
  const stops = useMemo(() => stopsOf(path, met), [path, met])
  const [view, setView] = useState<"map" | "list">("map")
  const [picked, setPicked] = useState<string>()
  const stop = stops.find((one) => one.id === picked)
  if (!stops.length) return null
  return (
    <div className="run-knew">
      <div className="row">
        <p className="note">{said(stops)}.</p>
        <TabList id={id} label="How to show it" at={view} tabs={VIEWS} onPick={setView} />
      </div>
      <div id={`${id}panel`} role="tabpanel" aria-labelledby={`${id}${view}`}>
        {view === "map" ? <PathMap stops={stops} onPick={(one) => setPicked(one.id)} /> : <Passings label="What it used and learned" all={stops.flatMap((one) => one.passed)} />}
      </div>
      {stop && (
        <Dialog title={stop.name} onClose={() => setPicked(undefined)}>
          <Passings label={stop.name} all={stop.passed} />
          <div className="buttons end">
            <Button onClick={() => setPicked(undefined)}>Close</Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

export function KnewCard({ path, met, over }: { path: Walk[] | undefined; met: Met[] | undefined; over: boolean }) {
  return (
    <section className="panel gel" aria-labelledby="knew">
      <h2 id="knew">What it knew and learned</h2>
      {path?.length ? <RunPath path={path} met={met ?? []} /> : <p className="note">{over ? NOTHING : "Nothing used or learned yet."}</p>}
    </section>
  )
}
