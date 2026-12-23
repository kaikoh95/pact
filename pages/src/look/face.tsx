import type { Kind } from "../../../engine/src/types.ts"

export type Mood = "resting" | "working" | "asking" | "eyes shut" | "pleased" | "away"

const still = import.meta.glob<string>("../../../site/public/assets/{fire,water,grass,fire-hide,water-hide,grass-hide}.webp", { eager: true, query: "?url", import: "default" })
const picture = (name: string) => still[`../../../site/public/assets/${name}.webp`]

/** The avatar in its round window. size is in pixels. Without a label it is only decoration. */
export function Face({ kind, mood = "resting", size, label }: { kind: Kind; mood?: Mood; size: number; label?: string }) {
  return (
    <span className="face" style={{ display: "inline-block", width: size, height: size }} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {mood !== "away" && <img src={picture(mood === "eyes shut" ? `${kind}-hide` : kind)} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />}
    </span>
  )
}
