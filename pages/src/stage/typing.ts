// WebKit says nothing when the box that had the keyboard loses it or is taken away, so the page tells the app.
const BOX = "input:not([type=checkbox]), textarea"

export function watchTyping(tell: (typing: boolean) => void) {
  let typing = false
  const check = () => {
    const next = !!document.activeElement?.matches(BOX)
    if (next !== typing) tell((typing = next))
  }
  const later = () => queueMicrotask(check)
  const pressed = (event: Event) => {
    if (event.target instanceof Element && event.target.matches(BOX)) tell((typing = true))
  }
  const gone = new MutationObserver(check)
  gone.observe(document.body, { childList: true, subtree: true })
  addEventListener("focusin", later)
  addEventListener("focusout", later)
  addEventListener("pointerdown", pressed, true)
  return () => {
    gone.disconnect()
    removeEventListener("focusin", later)
    removeEventListener("focusout", later)
    removeEventListener("pointerdown", pressed, true)
  }
}
