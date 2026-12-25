// Which Pact this is, said quietly: in the foot of the side bar, and where there is no side bar at the bottom of
// Settings. The pages' number is package.json's, put in when they are built. A browser away from the Mac has pages
// built apart from the Mac's app, so there Settings names both, and says so when the Mac's is older.
import { away } from "../wire.ts"
import { useView } from "../line.ts"
import { Link } from "./router.tsx"

export const VERSION = __PACT_VERSION__
export const RELEASE = "https://github.com/kaikoh95/pact/releases"

/** Whether one version comes before another, part by part as numbers. */
export function older(one: string, than: string) {
  const a = one.split(".").map(Number), b = than.split(".").map(Number)
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0)
  return false
}

/** The Mac's own version, where this is a browser away from it and its person's. A Mac from before it said so: nothing. */
function useMac() {
  const me = useView("me")
  return away() && me?.you === "mine" ? me.mac.version : undefined
}

/** The line for the portal's screens that have no Mac yet. */
export const VersionLine = () => <p className="note small version">Pact {VERSION}</p>

/** In the side bar's foot, between its two buttons. A dot when the Mac is older: Settings says what to do. */
export function RailVersion() {
  const mac = useMac()
  if (mac && older(mac, VERSION)) {
    return (
      <Link className="rail-version small" to="/settings" aria-label={`Pact ${VERSION}. Your Mac has an older Pact: see Settings`}>
        v{VERSION}
        <i />
      </Link>
    )
  }
  return <span className="rail-version small" aria-label={`Pact ${VERSION}`}>v{VERSION}</span>
}

/** The line under Settings. With a side bar the page's own number is in its foot, so the Mac's app says it here only without one. */
export function Versions() {
  const mac = useMac()
  if (!away()) return <p className="note small version no-rail">Pact {VERSION}</p>
  if (mac && older(mac, VERSION)) {
    return (
      <p className="note small version" role="status">
        Your Mac has an older Pact: {mac}. Update it to match.{" "}
        <a className="link" href={RELEASE} target="_blank" rel="noreferrer">
          Download Pact for Mac
        </a>
        <br />
        This page {VERSION}
      </p>
    )
  }
  return (
    <p className={mac ? "note small version" : "note small version no-rail"}>
      This page {VERSION}
      {mac && ` · Your Mac ${mac}`}
    </p>
  )
}
