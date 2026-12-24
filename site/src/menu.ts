// A button that opens a small menu, answering the keyboard the way the one on kaikoh does.
export function menu(picker, selected) {
  const trigger = picker.querySelector('[aria-haspopup="menu"]')
  const list = picker.querySelector('[role="menu"]')
  const options = [...list.querySelectorAll('[role^="menuitem"]')]

  function open(index) {
    list.hidden = false
    trigger.setAttribute("aria-expanded", "true")
    options[index].focus()
  }

  function close(restore = false) {
    list.hidden = true
    trigger.setAttribute("aria-expanded", "false")
    if (restore) trigger.focus({ preventScroll: true })
  }

  trigger.addEventListener("click", () => (list.hidden ? open(selected()) : close(true)))
  for (const option of options) option.addEventListener("click", () => close(true))

  picker.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const { key } = event
    if (list.hidden) {
      if (key !== "ArrowDown" && key !== "ArrowUp") return
      event.preventDefault()
      return open(key === "ArrowDown" ? 0 : options.length - 1)
    }
    if (key === "Tab" || key === "Escape") {
      if (key === "Escape") event.preventDefault()
      return close(true)
    }
    const active = options.indexOf(event.target)
    let index = options.findIndex(option => option.textContent.trim()[0].toLowerCase() === key.toLowerCase())
    if (key === "Home") index = 0
    if (key === "End") index = options.length - 1
    if (key === "ArrowDown") index = (active + 1) % options.length
    if (key === "ArrowUp") index = (active + options.length - 1) % options.length
    if (index < 0) return
    event.preventDefault()
    options[index].focus()
  })

  const outside = event => { if (!list.hidden && !picker.contains(event.target)) close() }
  document.addEventListener("pointerdown", outside, true)
  document.addEventListener("focusin", outside)
  addEventListener("pageshow", event => { if (event.persisted) close() })
}
