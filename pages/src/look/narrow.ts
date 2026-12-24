// Whether the window is narrow, as the CSS has it: the places are at the bottom edge there.
import { useSyncExternalStore } from "react"

const watching = (media: string) => (changed: () => void) => {
  const found = matchMedia(media)
  found.addEventListener("change", changed)
  return () => found.removeEventListener("change", changed)
}
const NARROW = "(max-width: 61.99em)", WIDE = "(min-width: 75em)"
const watchNarrow = watching(NARROW), watchWide = watching(WIDE)
export const useNarrow = () => useSyncExternalStore(watchNarrow, () => matchMedia(NARROW).matches)
/** Wide enough for a panel beside a list, as at 1280. */
export const useWide = () => useSyncExternalStore(watchWide, () => matchMedia(WIDE).matches)
