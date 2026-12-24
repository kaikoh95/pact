// The shape every page has: one heading, then what is under it.
import { useEffect, useRef, type ReactNode } from "react"
import { Icon } from "../look/icon.tsx"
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
