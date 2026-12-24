// Small things both drawings share: the pictures each avatar needs, the theme, and whether to hold still.
import type { Kind } from "../../../engine/src/types.ts"

export const ART: Record<Kind, string[]> = {
  fire: ["fire", "fire-hide", "fire-working", "fire-reach"],
  water: ["water", "water-hide"],
  grass: ["grass", "grass-hide"],
}
// The built pages only have each picture under its hashed name, so the drawing is told where every one is.
const files = import.meta.glob<string>("../../../site/public/assets/{fire,fire-hide,fire-working,fire-reach,water,water-hide,grass,grass-hide}.webp", { eager: true, query: "?url", import: "default" })
export const address = (name: string) => files[`../../../site/public/assets/${name}.webp`]!
// Where scene.ts stands each one in its round window of radius 100: the side of its picture, and where its feet are.
export const NEST: Record<Kind, [size: number, floor: number]> = { fire: [204, 91], water: [194, 62], grass: [196, 90] }

/** Frames a second while an avatar only works or waits. Every frame drawn costs the same, however little is on it. */
export const CALM = 12

/**
 * Asks for the next frame, and gives the way to call it off. A calm one is asked of the browser only when it is nearly
 * due: a frame asked for and not drawn costs about as much as one that is drawn.
 */
export function nextFrame(draw: FrameRequestCallback, calm: boolean): () => void {
  let frame = 0
  const ask = () => { frame = requestAnimationFrame(draw) }
  // Short of a whole turn, so that the screen's next refresh after it is the one that is due.
  const soon = calm ? setTimeout(ask, 1000 / CALM - 8) : (ask(), undefined)
  return () => {
    clearTimeout(soon)
    cancelAnimationFrame(frame)
  }
}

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
