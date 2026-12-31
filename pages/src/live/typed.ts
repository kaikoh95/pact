export type Pressed = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing" | "keyCode">

const NAMED: Record<string, string> = {
  Escape: "escape", Tab: "tab", Enter: "return", Backspace: "backspace", Delete: "forwarddelete", " ": "space",
  ArrowUp: "arrowup", ArrowDown: "arrowdown", ArrowLeft: "arrowleft", ArrowRight: "arrowright", PageUp: "pageup", PageDown: "pagedown", Home: "home", End: "end",
}
const PLACES: Record<string, string> = {
  Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backquote: "`",
}
const FUNCTION = /^F([1-9]|1[0-2])$/
const PLAIN = /^[a-z0-9\-=[\]\\;',./`]$/

/** The modifiers that are down, as the hands take them. */
export const withHeld = (event: Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "altKey" | "shiftKey">): string =>
  [event.metaKey && "cmd", event.ctrlKey && "ctrl", event.altKey && "alt", event.shiftKey && "shift"].filter(Boolean).join("+")

/** The key or shortcut a real keyboard gave. Nothing for what the field itself takes in: letters, also with Option, and what is still being composed. */
export function shortcut(event: Pressed): string | undefined {
  if (event.isComposing || event.keyCode === 229 || event.key === "Dead" || event.key === "Process") return
  const chord = event.metaKey || event.ctrlKey, held = withHeld(event)
  const named = NAMED[event.key] ?? (FUNCTION.test(event.key) ? event.key.toLowerCase() : undefined)
  if (named) {
    // A phone's own keyboard takes back words through these, so without a modifier the field reads them.
    if (!held && (named === "backspace" || named === "return")) return
    if (named === "space" && !chord) return
    return held ? `${held}+${named}` : named
  }
  if (!chord || (event.ctrlKey && event.altKey && !event.metaKey && event.key.length === 1 && !/^[a-z]$/i.test(event.key))) return // AltGr writes signs
  const letter = event.key.toLowerCase()
  const key = PLAIN.test(letter) ? letter : /^Key[A-Z]$/.test(event.code) ? event.code[3]!.toLowerCase() : /^Digit\d$/.test(event.code) ? event.code[5]! : PLACES[event.code]
  return key && `${held}+${key}`
}
