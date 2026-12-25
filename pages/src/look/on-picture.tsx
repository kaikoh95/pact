// The avatar on a picture of the window it works in, live or played back: at home at the picture's top centre, or out
// beside what it uses. Its trips, the soft line and the ring are the drawing of the layer over other apps.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import type { Kind } from "../../../engine/src/types.ts"
import type { Box } from "../../../service/src/contract.ts"
import { layer, type Layer, type Scene } from "../light/layer.ts"
import { stand, targetAt, tieAt, type Rect, type Stand } from "../stage/geometry.ts"
import { useReturning, useSize } from "../stage/use.ts"
import { Face, type Mood } from "./face.tsx"

const at = (r: Rect): CSSProperties => ({ left: r.x, top: r.y, width: r.w, height: r.h })

/** spot: what it is at, in shares of the picture. used: pressed already, so not outlined. quiet: the picture stands still, and so does it. */
export function OnPicture({ kind, mood, spot, used, quiet }: { kind: Kind; mood: Mood; spot?: Box | undefined; used?: boolean | undefined; quiet?: boolean }) {
  const [ref, win] = useSize<HTMLDivElement>({ w: 0, h: 0 })
  const canvas = useRef<HTMLCanvasElement>(null)
  const [drawing, setDrawing] = useState<Layer | "cannot" | null>(null)
  useEffect(() => {
    let gone = false, made: Layer | undefined
    layer(canvas.current!, kind, () => setDrawing("cannot")).then(
      (next) => { if (gone) next.end(); else setDrawing((made = next)) },
      () => { if (!gone) setDrawing("cannot") },
    )
    return () => { gone = true; made?.end(); setDrawing(null) }
  }, [kind])

  // Its home is smaller than the app's own circle, and a little under the picture's top edge.
  const r = Math.round(Math.max(16, Math.min(28, win.w * 0.04)))
  const circle = { cx: win.w / 2, cy: r + 6, r }
  const disc = { x: circle.cx - r, y: 6, w: 2 * r, h: 2 * r }
  const target = spot && win.w ? targetAt(win, spot) : null
  const held = useRef<Stand | null>(null)
  const beside = target ? stand(win, target, [], held.current, [disc]) : null
  held.current = beside
  const tie = beside && target ? tieAt(win, circle, beside, target) : null
  const outlined = used ? null : target
  const returning = useReturning(!!beside)

  const scene: Scene = { win, circle, behind: false, mood: quiet && mood === "working" ? "resting" : mood, at: beside, tie, target: outlined }
  const drawn = useRef("")
  useLayoutEffect(() => {
    if (!drawing || drawing === "cannot" || !win.w) return
    const next = JSON.stringify([win, scene.mood, beside?.box, outlined, tie?.to, tie?.path.length])
    if (next === drawn.current) return
    drawn.current = next
    drawing.set(scene)
  })
  useEffect(() => { drawn.current = "" }, [drawing])

  const cannot = drawing === "cannot"
  return (
    <div ref={ref} className="on-picture" aria-hidden="true">
      {win.w > 0 && (
        <span className="circle" data-kind={kind} data-out={(!cannot && (!!beside || returning)) || undefined} style={at(disc)}>
          <Face kind={kind} mood={cannot ? mood : beside || returning ? "away" : mood} size={2 * r - 4} />
        </span>
      )}
      <canvas ref={canvas} hidden />
      {cannot && outlined && <span className="spot" data-kind={kind} style={at(outlined)} />}
    </div>
  )
}
