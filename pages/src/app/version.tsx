// A Mac from before it could update itself doesn't say `updates` in the view "me", which is how the page tells.
import { useEffect } from "react"
import { older, versionNews } from "../../../service/src/newer.ts"
import { away } from "../wire.ts"
import { send, useView } from "../line.ts"
import { Act } from "../look/button.tsx"
import { day } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { go, Link } from "./router.tsx"

export const VERSION = __PACT_VERSION__
export const RELEASE = __PACT_RELEASE__
export { older }

function useNews() {
  const me = useView("me")
  const mine = me?.you === "mine" ? me.mac : undefined
  const mac = away() ? mine?.version : undefined, newer = mine?.newer
  const news = versionNews({ page: VERSION, away: away(), mac, newer })
  const to = news && mine?.updates ? (newer !== undefined && !older(newer, VERSION) ? newer : VERSION) : undefined
  return { mac, newer, news, to }
}

export const UPDATE = "/settings/update"

export const VersionLine = () => <p className="note small version">Pact {VERSION}</p>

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

export function Versions({ open = false }: { open?: boolean }) {
  const { mac, newer, news, to } = useNews()
  const update = useView("update")
  useEffect(() => void send("newer", {}).catch(() => {}), [])
  const here = away() ? <>This page {VERSION}{mac && ` · Your Mac ${mac}`}</> : <>Pact {VERSION}</>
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
