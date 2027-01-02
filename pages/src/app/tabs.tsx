import { useRef, type KeyboardEvent } from "react"
import type { ReactNode } from "react"
import { Link } from "./router.tsx"

export type Tab = { id: string; to: string; name: string; mark?: ReactNode }

export function Tabs({ label, at, tabs }: { label: string; at: string; tabs: Tab[] }) {
  return (
    <nav className="tabs" aria-label={label}>
      <ul>
        {tabs.map((tab) => (
          <li key={tab.id}>
            <Link to={tab.to} aria-current={tab.id === at ? "page" : undefined}>
              {tab.name}
              {tab.mark}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Tabs inside a window, where the address stays as it is. */
export function TabList<T extends string>({ id, label, at, tabs, onPick }: { id: string; label: string; at: T; tabs: readonly (readonly [T, string, number?])[]; onPick: (tab: T) => void }) {
  const list = useRef<HTMLDivElement>(null)
  const step = (event: KeyboardEvent) => {
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
    if (!by) return
    event.preventDefault()
    const next = (tabs.findIndex(([tab]) => tab === at) + by + tabs.length) % tabs.length
    onPick(tabs[next]![0])
    list.current?.querySelectorAll("button")[next]?.focus()
  }
  return (
    <div ref={list} className="tabs tab-list" role="tablist" aria-label={label} onKeyDown={step}>
      {tabs.map(([tab, name, many]) => (
        <button key={tab} type="button" role="tab" id={`${id}${tab}`} aria-selected={tab === at} aria-controls={`${id}panel`} tabIndex={tab === at ? 0 : -1} onClick={() => onPick(tab)}>
          {name}
          {!!many && <span className="note"> {many}</span>}
        </button>
      ))}
    </div>
  )
}
