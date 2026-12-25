import type { Kind } from "../../../engine/src/types.ts"

export const ART: Record<Kind, string[]> = {
  fire: ["fire", "fire-hide", "fire-working", "fire-reach"],
  water: ["water", "water-hide"],
  grass: ["grass", "grass-hide"],
}
const files = import.meta.glob<string>("../../../site/public/assets/{fire,fire-hide,fire-working,fire-reach,water,water-hide,grass,grass-hide}.webp", { eager: true, query: "?url", import: "default" })
export const address = (name: string) => files[`../../../site/public/assets/${name}.webp`]!
export const NEST: Record<Kind, [size: number, floor: number]> = { fire: [204, 91], water: [194, 62], grass: [196, 90] }

export const CALM = 12

/** A calm frame is asked of the browser only when it is nearly due: one asked for and not drawn costs about as much as one that is drawn. */
export function nextFrame(draw: FrameRequestCallback, calm: boolean): () => void {
  let frame = 0
  const ask = () => { frame = requestAnimationFrame(draw) }
  const soon = calm ? setTimeout(ask, 1000 / CALM - 8) : (ask(), undefined)
  return () => {
    clearTimeout(soon)
    cancelAnimationFrame(frame)
  }
}

const root = () => document.documentElement
export const dark = () => root().dataset.theme === "dark" || (root().dataset.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches)
export const still = () => root().dataset.still !== undefined || matchMedia("(prefers-reduced-motion: reduce)").matches

export function onLook(changed: () => void): () => void {
  const asked = [matchMedia("(prefers-color-scheme: dark)"), matchMedia("(prefers-reduced-motion: reduce)")]
  const watch = new MutationObserver(changed)
  watch.observe(root(), { attributes: true, attributeFilter: ["data-theme", "data-still"] })
  for (const query of asked) query.addEventListener("change", changed)
  return () => {
    watch.disconnect()
    for (const query of asked) query.removeEventListener("change", changed)
  }
}
