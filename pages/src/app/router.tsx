import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from "react"

// The portal's pages are under /portal, the Mac's own are at "/". Every address the pages name leaves that out.
const BASE = import.meta.env.BASE_URL.replace(/\/$/, "")

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  addEventListener("popstate", listener)
  return () => {
    listeners.delete(listener)
    removeEventListener("popstate", listener)
  }
}

export function go(to: string, replace = false, still = false) {
  if (BASE + to !== location.pathname + location.search) {
    history[replace ? "replaceState" : "pushState"](null, "", BASE + to)
    if (!still) scrollTo(0, 0)
  }
  listeners.forEach((listener) => listener())
}

/** Where a link leads, without what comes before every address in the portal. */
export const within = (link: HTMLAnchorElement) => link.pathname.slice(BASE.length)

const path = () => location.pathname.slice(BASE.length) || "/"
export const atHome = () => path() === "/"
export const usePath = () => useSyncExternalStore(subscribe, path)

/** still: what it opens stands beside it, so the page stays where it is scrolled to. */
export function Link({ to, still, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; still?: boolean }) {
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event)
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    go(to, false, still)
  }
  return <a {...rest} href={BASE + to} onClick={follow} />
}
