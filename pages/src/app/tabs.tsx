// The parts of one page, side by side under its heading. Each is an address of its own, so Back and a link find it.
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
