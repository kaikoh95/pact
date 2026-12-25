// Which Pact this is, said quietly: in the foot of the side bar, and where there is no side bar at the bottom of
// Settings. The pages' number is package.json's, put in when they are built. A browser away from the Mac has pages
// built apart from the Mac's app, so there Settings names both, and says so when the Mac's is older.
// The Mac asks by itself whether a newer Pact is out (service/src/newer-ask.ts). When one is, both spots say so, and
// lead to one card that asks its owner: "Update your Mac?" Their yes there is signed into their own record, and the
// Mac puts the newer Pact in by itself (service/src/update.ts). A Mac from before it could keeps the plain line with
// the download: it doesn't say `updates` in the view "me", which is how the page tells.
import { useEffect } from "react"
import { older, versionNews } from "../../../service/src/newer.ts"
import { away } from "../wire.ts"
import { send, useView } from "../line.ts"
import { Act } from "../look/button.tsx"
import { day } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { go, Link } from "./router.tsx"

export const VERSION = __PACT_VERSION__
/** Where the newest Pact for Mac is downloaded: the releases of the repository that package.json names. */
export const RELEASE = __PACT_RELEASE__
export { older }

/** The Mac's own version and the newer Pact it found, where they are this person's to see. A Mac from before it said so: neither.
 *  to: the version its owner can have it put in by itself, from this window. */
function useNews() {
  const me = useView("me")
  const mine = me?.you === "mine" ? me.mac : undefined
  const mac = away() ? mine?.version : undefined, newer = mine?.newer
  const news = versionNews({ page: VERSION, away: away(), mac, newer })
  // The newest one known: what the Mac found, or this page's own where the Mac hasn't asked yet. The Mac asks again then.
  const to = news && mine?.updates ? (newer !== undefined && !older(newer, VERSION) ? newer : VERSION) : undefined
  return { mac, newer, news, to }
}

/** Where both spots lead when the Mac can update itself: Settings, with the card open. */
export const UPDATE = "/settings/update"

/** The line for the portal's screens that have no Mac yet. */
export const VersionLine = () => <p className="note small version">Pact {VERSION}</p>

/** In the side bar's foot, between its two buttons. A dot when the Mac is older or a newer Pact is out: Settings says what to do. */
export function RailVersion() {
  const { news, newer, to } = useNews()
  if (news) {
    return (
      <Link className="rail-version small" to={to ? UPDATE : "/settings"} aria-label={`Pact ${VERSION}. ${news === "newer" ? `A newer Pact is out: ${newer}` : "Your Mac has an older Pact"}: see Settings`}>
        v{VERSION}
        <i />
      </Link>
    )
  }
  return <span className="rail-version small" aria-label={`Pact ${VERSION}`}>v{VERSION}</span>
}

export const UPDATE_STEPS = { downloading: (to: string) => `Downloading Pact ${to}…`, checking: () => "Checking the download…", going: () => "Updating Pact…" } as const

/** The one card. Update is its owner's yes, which the Mac signs into their record. Later closes it, and calls off a
 *  download that is under way: either way nothing was changed. */
function UpdateCard({ to, onClose }: { to: string; onClose: () => void }) {
  const update = useView("update")
  const at = update?.at
  const later = () => {
    if (at || update?.said) void send("update", { later: true }).catch(() => {})
    onClose()
  }
  return (
    <Dialog title={`A newer Pact is out: ${to}`} onClose={onClose}>
      {at ? (
        <p role="status">{UPDATE_STEPS[at](to)}</p>
      ) : (
        <>
          {update?.said && <p role="alert">{update.said}</p>}
          <p>Update your Mac? Pact closes for a moment and opens again by itself.</p>
        </>
      )}
      <div className="buttons">
        {!at && (
          <Act look="go" onPress={() => send("update", { to })}>
            {update?.said ? "Try again" : "Update"}
          </Act>
        )}
        {at !== "going" && <Act onPress={later}>Later</Act>}
      </div>
    </Dialog>
  )
}

/** The line under Settings. With a side bar the page's own number is in its foot, so the Mac's app says it here only without one.
 *  open: the card is asked for, by the dot or by the Mac's own notice. */
export function Versions({ open = false }: { open?: boolean }) {
  const { mac, newer, news, to } = useNews()
  const update = useView("update")
  // Settings is open: the Mac looks again, unless it did within the hour. A Mac from before it asked says no, which is nothing.
  useEffect(() => void send("newer", {}).catch(() => {}), [])
  const here = away() ? <>This page {VERSION}{mac && ` · Your Mac ${mac}`}</> : <>Pact {VERSION}</>
  // How the last update went, as their record has it: one line, and why a try changed nothing.
  const last = update?.lines[0]
  const outcome = update?.said ? <span role="alert">{update.said}</span> : last && !update?.at ? <>{last.words.replace(/\.$/, "")} · {day(last.at)}</> : undefined
  if (news) {
    return (
      <>
        <p className="note small version" role="status">
          {news === "newer" ? `A newer Pact is out: ${newer}.` : `Your Mac has an older Pact: ${mac}.${to ? "" : " Update it to match."}`}{" "}
          {to ? (
            <Link className="link" to={UPDATE}>
              {update?.at ? UPDATE_STEPS[update.at](to) : "Update"}
            </Link>
          ) : (
            <a className="link" href={RELEASE} target="_blank" rel="noreferrer">
              {news === "newer" ? "Download it" : "Download Pact for Mac"}
            </a>
          )}
          {outcome && (
            <>
              <br />
              {outcome}
            </>
          )}
          <br />
          {news === "newer" ? here : <>This page {VERSION}</>}
        </p>
        {open && to && <UpdateCard to={to} onClose={() => go("/settings", true)} />}
      </>
    )
  }
  return (
    <p className={(away() && mac) || outcome ? "note small version" : "note small version no-rail"}>
      {outcome ? (
        <>
          <span className={away() && mac ? undefined : "no-rail"}>
            {here}
            <br />
          </span>
          {outcome}
        </>
      ) : (
        here
      )}
    </p>
  )
}
