// Named by where a key lies, as on a US keyboard, which is how mac/Sources/Hand/Shortcut.swift finds it again.
const NAMED: Record<string, string> = {
  Space: "space", Enter: "return", Tab: "tab", Backspace: "backspace", Delete: "forwarddelete", ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  PageUp: "pageup", PageDown: "pagedown", Home: "home", End: "end", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'",
  Comma: ",", Period: ".", Slash: "/", Backquote: "`",
}
const HELD = [["ctrl", "ctrlKey", "⌃"], ["alt", "altKey", "⌥"], ["shift", "shiftKey", "⇧"], ["cmd", "metaKey", "⌘"]] as const
const SHOWN: Record<string, string> = { space: "Space", return: "↩", tab: "⇥", backspace: "⌫", forwarddelete: "⌦", up: "↑", down: "↓", left: "←", right: "→", pageup: "Page Up", pagedown: "Page Down", home: "Home", end: "End" }

type Pressed = Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">

/** What was pressed, or nothing while it isn't a whole shortcut yet: a plain letter would be taken from everything they type. */
export function keysOf(event: Pressed): string | undefined {
  const key = NAMED[event.code] ?? /^(?:Key|Digit)(\w)$/.exec(event.code)?.[1]?.toLowerCase() ?? /^F(?:[1-9]|1[0-2])$/.exec(event.code)?.[0].toLowerCase()
  if (!key || !(event.ctrlKey || event.altKey || event.metaKey || /^f\d/.test(key))) return
  return [...HELD.filter(([, is]) => event[is]).map(([name]) => name), key].join("+")
}

export const heldOf = (event: Pressed) => HELD.filter(([, is]) => event[is]).map(([, , sign]) => sign).join("")

export function shownKeys(keys: string): string {
  const parts = keys.split("+"), key = parts.pop()!
  return [...parts.map((part) => HELD.find(([name]) => name === part)?.[2] ?? part), SHOWN[key] ?? key.toUpperCase()].join(" ")
}
