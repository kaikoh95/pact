// Small things both drawings share: the pictures each avatar needs, the theme, and whether to hold still.
import type { Kind } from "../../../engine/src/types.ts"

export const ART: Record<Kind, string[]> = {
  fire: ["fire", "fire-hide", "fire-working", "fire-reach"],
  water: ["water", "water-hide"],
  grass: ["grass", "grass-hide"],
}
// Where scene.js stands each one in its round window of radius 100: the side of its picture, and where its feet are.
export const NEST: Record<Kind, [size: number, floor: number]> = { fire: [204, 91], water: [194, 62], grass: [196, 90] }

const root = () => document.documentElement
export const dark = () => root().dataset.theme === "dark" || (root().dataset.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches)
export const still = () => root().dataset.still !== undefined || matchMedia("(prefers-reduced-motion: reduce)").matches

/** Calls when the theme or the wish for stillness changes, from the Mac or from Settings. */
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
