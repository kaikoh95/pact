import { useEffect, useRef, useState } from "react"
import type { Kind } from "../../../engine/src/types.ts"
import { ROOM, show } from "../light/faces.ts"
import { rested } from "../light/pose.ts"
import { useView } from "../line.ts"

export type Mood = "resting" | "asleep" | "working" | "asking" | "eyes shut" | "pleased" | "away"

const still = import.meta.glob<string>("../../../site/public/assets/{fire,water,grass,fire-hide,water-hide,grass-hide}.webp", { eager: true, query: "?url", import: "default" })
const picture = (name: string) => still[`../../../site/public/assets/${name}.webp`]

export function Face({ kind, mood = "resting", size, label }: { kind: Kind; mood?: Mood; size: number; label?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [drawn, setDrawn] = useState<"not yet" | "yes" | "cannot">("not yet")
  useEffect(() => {
    let gone = false, leave = () => {}
    show(canvas.current!, kind, mood, size).then(
      (end) => { if (gone) end(); else { leave = end; setDrawn("yes") } },
      () => { if (!gone) setDrawn("cannot") },
    )
    return () => { gone = true; leave() }
  }, [kind, mood, size])
  const spare = size * (ROOM - 1) / 2
  return (
    <span className="face" style={{ display: "inline-block", position: "relative", width: size, height: size, flex: "none" }} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {drawn !== "yes" && mood !== "away" && <img src={picture(mood === "eyes shut" ? `${kind}-hide` : kind)} alt="" style={{ width: "100%", height: "100%", objectFit: "contain", borderRadius: "50%" }} />}
      <canvas ref={canvas} aria-hidden="true" style={{ position: "absolute", left: -spare, top: -spare, width: size * ROOM, height: size * ROOM, pointerEvents: "none" }} />
    </span>
  )
}

/** The avatar of this Pact, which sleeps with its Mac. */
export function OwnFace({ mood = "resting", ...rest }: Parameters<typeof Face>[0]) {
  return <Face {...rest} mood={rested(mood, useView("me")?.mac)} />
}
