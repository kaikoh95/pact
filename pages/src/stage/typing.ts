// The app gives the layer the keyboard only while it is in one of its boxes, and takes it back by itself when the
// layer goes away. So the page says when it wants it: on every press in a box, and when the box that had it loses it
// or is taken away, of which WebKit says nothing.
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
