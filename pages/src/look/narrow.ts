import { useSyncExternalStore } from "react"

const watching = (media: string) => (changed: () => void) => {
  const found = matchMedia(media)
  found.addEventListener("change", changed)
  return () => found.removeEventListener("change", changed)
}
const NARROW = "(max-width: 61.99em)", WIDE = "(min-width: 75em)"
const PHONE = `${NARROW} and (pointer: coarse)`
const watchNarrow = watching(NARROW), watchWide = watching(WIDE), watchPhone = watching(PHONE)
export const useNarrow = () => useSyncExternalStore(watchNarrow, () => matchMedia(NARROW).matches)
export const useWide = () => useSyncExternalStore(watchWide, () => matchMedia(WIDE).matches)
export const usePhone = () => useSyncExternalStore(watchPhone, () => matchMedia(PHONE).matches)
