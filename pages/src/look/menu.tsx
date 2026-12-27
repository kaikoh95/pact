import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { useFloating } from "./floating.ts"
import { Icon, type IconName } from "./icon.tsx"

export type MenuItem = { id: string; label: string; icon?: IconName; checked?: boolean }

export function Menu({ label, button, items, onPick, className = "" }: { label: string; button: ReactNode; items: MenuItem[]; onPick: (id: string) => void; className?: string }) {
  const [open, setOpen] = useState(false)
  const [start, setStart] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const options = () => [...root.current!.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]')]

  useEffect(() => {
    if (open) options()[start]?.focus()
  }, [open])
  useFloating(root, open, () => setOpen(false))

  const show = (index: number) => {
    setStart(index)
    setOpen(true)
  }
  const close = () => {
    setOpen(false)
    trigger.current!.focus({ preventScroll: true })
  }
  const chosen = () => Math.max(0, items.findIndex((item) => item.checked))

  function keys(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const { key } = event
    if (!open) {
      if (key !== "ArrowDown" && key !== "ArrowUp") return
      event.preventDefault()
      return show(key === "ArrowDown" ? 0 : items.length - 1)
    }
    if (key === "Tab") return close()
    if (key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      return close()
    }
    const all = options()
    const active = all.indexOf(event.target as HTMLButtonElement)
    let index = items.findIndex((item) => item.label[0]!.toLowerCase() === key.toLowerCase())
    if (key === "Home") index = 0
    if (key === "End") index = all.length - 1
    if (key === "ArrowDown") index = (active + 1) % all.length
    if (key === "ArrowUp") index = (active + all.length - 1) % all.length
    if (index < 0) return
    event.preventDefault()
    all[index]!.focus()
  }

  return (
    <div className={`menu ${className}`} ref={root} onKeyDown={keys}>
      <button ref={trigger} type="button" className="menu-button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} aria-controls={id} onClick={() => (open ? close() : show(chosen()))}>
        {button}
      </button>
      <div id={id} className="menu-list" role="menu" aria-label={label} hidden={!open}>
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            role={item.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={item.checked}
            tabIndex={-1}
            onClick={() => {
              close()
              onPick(item.id)
            }}
          >
            {item.icon && <Icon name={item.icon} size={18} />}
            <span>{item.label}</span>
            {item.checked && (
              <span className="menu-tick">
                <Icon name="check" size={18} />
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  )
}

/** A button with more than a list of choices under it. It floats over the page, as a menu does. */
export function Drop({ label, open, onOpen, children }: { label: string; open: boolean; onOpen: (open: boolean) => void; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  useFloating(root, open, () => onOpen(false))
  function keys(event: KeyboardEvent) {
    if (!open || event.key !== "Escape") return
    event.preventDefault()
    event.stopPropagation()
    onOpen(false)
    trigger.current!.focus({ preventScroll: true })
  }
  return (
    <div className="menu drop" ref={root} onKeyDown={keys}>
      <button ref={trigger} type="button" className="link small" aria-expanded={open} aria-controls={id} onClick={() => onOpen(!open)}>
        {label}
        <Icon name="chevron-down" size={14} />
      </button>
      <div id={id} className="menu-list" role="group" aria-label={label} hidden={!open}>
        {children}
      </div>
    </div>
  )
}
