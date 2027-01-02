import { useEffect, useId, useRef, type ReactNode } from "react"

/** steady: it keeps one size, whatever its tabs hold. */
export function Dialog({ title, steady, onClose, children }: { title: string; steady?: boolean; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const id = useId()
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const shown = dialog.current!
    // The browser would focus the first button and draw a square around it. A field to type in still gets it.
    const wanted = shown.querySelector<HTMLElement>("input:not([type=checkbox], [type=radio]), textarea")
    shown.showModal()
    const first = wanted ?? heading.current!
    first.focus({ preventScroll: true })
    return () => opener?.focus({ preventScroll: true })
  }, [])
  return (
    <dialog ref={dialog} className="dialog" data-steady={steady || undefined} aria-labelledby={id} onClose={onClose} onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div>
        <h2 ref={heading} id={id} tabIndex={-1}>{title}</h2>
        {children}
      </div>
    </dialog>
  )
}
