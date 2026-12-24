// Whether the window is narrow, as the CSS has it: the places are at the bottom edge there.
import { useSyncExternalStore } from "react"

const query = () => matchMedia("(max-width: 61.99em)")
const watch = (changed: () => void) => {
  const found = query()
  found.addEventListener("change", changed)
  return () => found.removeEventListener("change", changed)
}
export const useNarrow = () => useSyncExternalStore(watch, () => query().matches)
