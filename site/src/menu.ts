// A key pressed on the button or in its menu. active is the focused option, names are the options'
// trimmed texts, and modified says Alt, Control or Command is held.
export type Press = {
  key: string
  open: boolean
  active: number
  names: readonly string[]
  modified: boolean
}
export type Reply =
  { do: "nothing" } | { do: "open" | "focus"; index: number } | { do: "close"; prevent: boolean }
export function reply({ key, open, active, names, modified }: Press): Reply {
  if (modified) return { do: "nothing" }
  if (!open) {
    if (key !== "ArrowDown" && key !== "ArrowUp") return { do: "nothing" }
    return { do: "open", index: key === "ArrowDown" ? 0 : names.length - 1 }
  }
  if (key === "Tab" || key === "Escape") return { do: "close", prevent: key === "Escape" }
  let index = names.findIndex(name => name[0]!.toLowerCase() === key.toLowerCase())
  if (key === "Home") index = 0
  if (key === "End") index = names.length - 1
  if (key === "ArrowDown") index = (active + 1) % names.length
  if (key === "ArrowUp") index = (active + names.length - 1) % names.length
  return index < 0 ? { do: "nothing" } : { do: "focus", index }
}

// A button that opens a small menu, answering the keyboard the way the one on kaikoh does.
export function menu(picker: HTMLElement, selected: () => number) {
  const trigger = picker.querySelector<HTMLElement>('[aria-haspopup="menu"]')!
  const list = picker.querySelector<HTMLElement>('[role="menu"]')!
  const options = [...list.querySelectorAll<HTMLElement>('[role^="menuitem"]')]

  function open(index: number) {
    list.hidden = false
    trigger.setAttribute("aria-expanded", "true")
    options[index]!.focus()
  }

  function close(restore = false) {
    list.hidden = true
    trigger.setAttribute("aria-expanded", "false")
    if (restore) trigger.focus({ preventScroll: true })
  }

  trigger.addEventListener("click", () => (list.hidden ? open(selected()) : close(true)))
  for (const option of options) option.addEventListener("click", () => close(true))

  picker.addEventListener("keydown", event => {
    const answer = reply({
      key: event.key,
      open: !list.hidden,
      active: options.indexOf(event.target as HTMLElement),
      names: options.map(option => option.textContent.trim()),
      modified: event.altKey || event.ctrlKey || event.metaKey,
    })
    switch (answer.do) {
      case "open":
        event.preventDefault()
        return open(answer.index)
      case "focus":
        event.preventDefault()
        return options[answer.index]!.focus()
      case "close":
        if (answer.prevent) event.preventDefault()
        return close(true)
      case "nothing":
    }
  })

  const outside = (event: Event) => {
    if (!list.hidden && !picker.contains(event.target as Node)) close()
  }
  document.addEventListener("pointerdown", outside, true)
  document.addEventListener("focusin", outside)
  addEventListener("pageshow", event => {
    if (event.persisted) close()
  })
}
