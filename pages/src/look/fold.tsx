import { useId, useState, type ReactNode } from "react"
import { Icon } from "./icon.tsx"

/** A row of a list that opens to show the rest of it. */
export function Fold({ name, end, start = false, children }: { name: ReactNode; end?: ReactNode; start?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(start)
  const more = useId()
  return (
    <>
      <button type="button" className="fold" aria-expanded={open} aria-controls={open ? more : undefined} onClick={() => setOpen(!open)}>
        {typeof name === "string" ? <b>{name}</b> : name}
        {end !== undefined && <span className="fold-end">{end}</span>}
        <Icon name="chevron-right" size={18} />
      </button>
      {open && (
        <div id={more} className="fold-more">
          {children}
        </div>
      )}
    </>
  )
}
