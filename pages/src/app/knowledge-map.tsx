import { useMemo, useRef, useState } from "react"
import type { Kind } from "../../../engine/src/types.ts"
import { Face } from "../look/face.tsx"
import { useWide } from "../look/narrow.ts"
import { HUBS, inView, many, placed, ties, type Group } from "./knowledge.ts"

const MIDDLE = { around: { rules: [50, 50], you: [50, 27], recipes: [37, 68], promises: [63, 68] }, sides: { rules: [50, 46], you: [50, 28], recipes: [50, 62], promises: [50, 73] } } as const
const NAMES = { rules: "Pact", you: "You", recipes: "Recipes", promises: "Promises" } as const

/** It scrolls under a pane that stays: the middle is always there, and only the places in view are drawn around it. */
export function KnowledgeMap({ places, kind, counts, at, onPick }: { places: Group[]; kind: Kind; counts: Record<(typeof HUBS)[number], number>; at: string | undefined; onPick: (id: string) => void }) {
  const wide = useWide()
  const frame = useRef<HTMLDivElement>(null)
  const next = useRef(0)
  const [top, setTop] = useState(0)
  const all = useMemo(() => placed(places, wide), [places, wide])
  const groups = useMemo(() => new Map(places.map((group) => [group.id, group])), [places])
  const spots = inView(all.spots, Math.min(top, all.high - 100))
  const shown = spots.map((spot) => groups.get(spot.id)!)
  const lines = ties(shown)
  const middle = MIDDLE[all.around ? "around" : "sides"]
  const where = new Map<string, readonly [number, number]>([...HUBS.map((hub) => [`hub ${hub}`, middle[hub]] as const), ...spots.map((spot) => [spot.id, [spot.x, spot.y]] as const)])
  const near = new Set(at === undefined ? [] : lines.flatMap((line) => (line.from === at ? [line.to] : line.to === at ? [line.from] : [])))
  const stand = (id: string) => { const [x, y] = where.get(id)!; return { left: `${x}%`, top: `${y}%` } }
  const scrolled = () => (next.current ||= requestAnimationFrame(() => { next.current = 0; const box = frame.current; if (box) setTop((100 * box.scrollTop) / box.clientHeight) }))
  return (
    <div ref={frame} className="map" role="region" aria-label={`Map of ${places.length} sites and apps`} tabIndex={all.high > 100 ? 0 : undefined} data-picked={at !== undefined || undefined} onScroll={scrolled}>
      <div style={{ height: `${all.high}%` }}>
        <div className="map-pane" style={{ height: `${10_000 / all.high}%` }}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {lines.map((line) => {
              const [x1, y1] = where.get(line.from)!, [x2, y2] = where.get(line.to)!
              const bend = line.kind === "task" ? 0.35 : 0.12, x = (x1 + x2) / 2, y = (y1 + y2) / 2
              return <path key={`${line.kind} ${line.from} ${line.to}`} data-kind={line.kind} data-near={line.from === at || line.to === at || undefined} d={`M${x1} ${y1} Q${x + (50 - x) * bend} ${y + (50 - y) * bend} ${x2} ${y2}`} />
            })}
          </svg>
          {HUBS.map((hub) => (
            <button key={hub} type="button" className="map-spot" data-hub={hub} data-near={near.has(`hub ${hub}`) || undefined} aria-pressed={at === `hub ${hub}`} style={stand(`hub ${hub}`)} onClick={() => onPick(`hub ${hub}`)}>
              {hub === "rules" ? <Face kind={kind} size={56} /> : null}
              <b>{NAMES[hub]}</b>
              {hub !== "rules" && <span>{counts[hub]}</span>}
            </button>
          ))}
          {shown.map((group) => (
            <button key={group.id} type="button" className="map-spot" data-near={near.has(group.id) || undefined} aria-pressed={at === group.id} style={stand(group.id)} title={group.name} onClick={() => onPick(group.id)}>
              <b>{group.name}</b>
              <span>{many(group)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
