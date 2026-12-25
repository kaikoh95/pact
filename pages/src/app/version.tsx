// Which Pact this is, said quietly: in the foot of the side bar, and where there is no side bar at the bottom of
// Settings. The pages' number is package.json's, put in when they are built. A browser away from the Mac has pages
// built apart from the Mac's app, so there Settings names both, and says so when the Mac's is older.
// The Mac asks by itself whether a newer Pact is out (service/src/newer-ask.ts). When one is, both spots say so.
import { useEffect } from "react"
import { older, versionNews } from "../../../service/src/newer.ts"
import { away } from "../wire.ts"
import { send, useView } from "../line.ts"
import { Link } from "./router.tsx"

export const VERSION = __PACT_VERSION__
/** Where the newest Pact for Mac is downloaded: the releases of the repository that package.json names. */
export const RELEASE = __PACT_RELEASE__
export { older }

/** The Mac's own version and the newer Pact it found, where they are this person's to see. A Mac from before it said so: neither. */
function useNews() {
  const me = useView("me")
  const mine = me?.you === "mine" ? me.mac : undefined
  const mac = away() ? mine?.version : undefined, newer = mine?.newer
  return { mac, newer, news: versionNews({ page: VERSION, away: away(), mac, newer }) }
}

/** The line for the portal's screens that have no Mac yet. */
export const VersionLine = () => <p className="note small version">Pact {VERSION}</p>

/** In the side bar's foot, between its two buttons. A dot when the Mac is older or a newer Pact is out: Settings says what to do. */
export function RailVersion() {
  const { news, newer } = useNews()
  if (news) {
    return (
      <Link className="rail-version small" to="/settings" aria-label={`Pact ${VERSION}. ${news === "newer" ? `A newer Pact is out: ${newer}` : "Your Mac has an older Pact"}: see Settings`}>
        v{VERSION}
        <i />
      </Link>
    )
  }
  return <span className="rail-version small" aria-label={`Pact ${VERSION}`}>v{VERSION}</span>
}

/** The line under Settings. With a side bar the page's own number is in its foot, so the Mac's app says it here only without one. */
export function Versions() {
  const { mac, newer, news } = useNews()
  // Settings is open: the Mac looks again, unless it did within the hour. A Mac from before it asked says no, which is nothing.
  useEffect(() => void send("newer", {}).catch(() => {}), [])
  const here = away() ? <>This page {VERSION}{mac && ` · Your Mac ${mac}`}</> : <>Pact {VERSION}</>
  if (news) {
    return (
      <p className="note small version" role="status">
        {news === "newer" ? `A newer Pact is out: ${newer}.` : `Your Mac has an older Pact: ${mac}. Update it to match.`}{" "}
        <a className="link" href={RELEASE} target="_blank" rel="noreferrer">
          {news === "newer" ? "Download it" : "Download Pact for Mac"}
        </a>
        <br />
        {news === "newer" ? here : <>This page {VERSION}</>}
      </p>
    )
  }
  return <p className={away() && mac ? "note small version" : "note small version no-rail"}>{here}</p>
}
