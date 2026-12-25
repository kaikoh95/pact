// The shape every page has: one heading, then what is under it.
import { useEffect, useRef, type ReactNode } from "react"
import { Icon } from "../look/icon.tsx"
import { Line, Skeleton } from "../look/skeleton.tsx"
import { Link } from "./router.tsx"

let shown = false

export function Page({ title, sub, side, back, wide, children }: { title: string; sub?: ReactNode; side?: ReactNode; back?: { to: string; words: string } | undefined; wide?: boolean; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    document.title = `${title} · Pact`
  }, [title])
  // After going somewhere, a screen reader starts from the new page's name.
  useEffect(() => {
    // unless they are writing, such as when the page changes under them
    if (shown && !document.activeElement?.matches("input, textarea")) heading.current!.focus({ preventScroll: true })
    shown = true
  }, [])
  return (
    <div className={wide ? "page wide" : "page"}>
      <header className="page-head">
        <div className="page-title">
          {back && (
            <Link className="back" to={back.to}>
              <Icon name="chevron-left" size={16} />
              {back.words}
            </Link>
          )}
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {sub && <div className="page-sub">{sub}</div>}
        </div>
        {side && <div className="page-side">{side}</div>}
      </header>
      {children}
    </div>
  )
}

/** The same shape for a page whose own name has not arrived: a job, a room, a circle. */
export function PageSkeleton({ back, sub, wide, children }: { back?: boolean; sub?: boolean; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? "page wide" : "page"}>
      <Skeleton>
        <header className="page-head">
          <div className="page-title">
            {back && (
              <span className="back">
                <Line w="5em" />
              </span>
            )}
            <h1>
              <Line w="9em" />
            </h1>
            {sub && (
              <div className="page-sub">
                <Line w="14em" />
              </div>
            )}
          </div>
        </header>
        {children}
      </Skeleton>
    </div>
  )
}

/** Rows of a list of settings: a name, and what it is set to. */
export function LinesSkeleton({ rows }: { rows: number }) {
  return (
    <ul className="lines">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i}>
          <Line w="45%" />
          <Line w="20%" />
        </li>
      ))}
    </ul>
  )
}

export function PanelSkeleton({ rows }: { rows: number }) {
  return (
    <section className="panel gel">
      <h2>
        <Line w="7em" />
      </h2>
      <LinesSkeleton rows={rows} />
    </section>
  )
}
