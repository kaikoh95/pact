import { useEffect, useRef, type ReactNode } from "react"
import { Icon } from "../look/icon.tsx"
import { Line, Skeleton } from "../look/skeleton.tsx"
import { Link } from "./router.tsx"

let shown = false

export function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · Pact`
  }, [title])
}

export function Page({ title, sub, side, back, children }: { title: string; sub?: ReactNode; side?: ReactNode; back?: { to: string; words: string } | undefined; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useTitle(title)
  useEffect(() => {
    if (shown && !document.activeElement?.matches("input, textarea")) heading.current!.focus({ preventScroll: true })
    shown = true
  }, [])
  return (
    <div className="page">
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

export function PageSkeleton({ back, sub, children }: { back?: boolean; sub?: boolean; children: ReactNode }) {
  return (
    <div className="page">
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
