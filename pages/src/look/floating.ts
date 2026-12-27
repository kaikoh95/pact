import { useEffect, type RefObject } from "react"

/** Closes what floats over the page at a press or a focus anywhere else. */
export function useFloating(root: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => void (root.current?.contains(event.target as Node) || close())
    document.addEventListener("pointerdown", outside, true)
    document.addEventListener("focusin", outside)
    return () => {
      document.removeEventListener("pointerdown", outside, true)
      document.removeEventListener("focusin", outside)
    }
  }, [open])
}
