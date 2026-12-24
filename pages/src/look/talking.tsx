import type { Kind } from "../../../engine/src/types.ts"
import { MOUTH_AT, mouth } from "../app/call-words.ts"

const still = import.meta.glob<string>("../../../site/public/assets/{fire,water,grass}.webp", { eager: true, query: "?url", import: "default" })

/**
 * The avatar while it talks on a call. Its mouth follows the loudness of the sound this page plays, so it can't run
 * ahead of the voice. The picture stands still, so that the mouth stays where the face is. quiet: reduced motion.
 */
export function Talking({ kind, size, level, quiet }: { kind: Kind; size: number; level: number; quiet: boolean }) {
  const at = MOUTH_AT[kind], open = mouth(level, quiet)
  return (
    <span className="face talking" data-kind={kind} aria-hidden="true" style={{ display: "inline-block", position: "relative", width: size, height: size, flex: "none" }}>
      <img src={still[`../../../site/public/assets/${kind}.webp`]} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
      {open > 0 && <i className="mouth" data-open={open === 1 || undefined} style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%`, width: size * at.w, height: size * at.w * (0.35 + 0.75 * open) }} />}
    </span>
  )
}
