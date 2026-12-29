// A Mac from before it could update itself doesn't say `updates` in the view "me", which is how the page tells.
import { useEffect, useState } from "react"
import { older, versionNews } from "../../../service/src/newer.ts"
import { away, direct } from "../wire.ts"
import { send, useView } from "../line.ts"
import { Act, Button } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { useEveryMac } from "./every-mac.ts"
import { otherMacs, UPDATE_STEPS, type OtherMac } from "../look/macs.ts"
import { cut, day } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { go, Link } from "./router.tsx"

const VERSION = __PACT_VERSION__
export const RELEASE = __PACT_RELEASE__

export function useVersionNews() {
  const me = useView("me")
  const mine = me?.you === "mine" ? me.mac : undefined
  const mac = away() ? mine?.version : undefined, newer = mine?.newer
  const news = versionNews({ page: VERSION, away: away(), mac, newer })
  const to = news && mine?.updates ? (newer !== undefined && !older(newer, VERSION) ? newer : VERSION) : undefined
  return { mac, newer, news, to }
}

export const UPDATE = "/settings/update"
export const updateOf = (mac: string) => `${UPDATE}/${encodeURIComponent(mac)}`

export function useOtherMacs(): OtherMac[] {
  const me = useView("me")
  const mine = me?.you === "mine" ? me.mac : undefined
  return otherMacs(useEveryMac(), [mine?.version, mine?.newer])
}

export const VersionLine = () => <p className="note small version">Pact {VERSION}</p>

export function RailVersion() {
  const { news, newer, to } = useVersionNews()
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

export function MacUpdate({ id, onClose }: { id: string; onClose: () => void }) {
  const macs = useView("myMacs")
  const mac = useOtherMacs().find((one) => one.id === id)
  // A browser that is paired with that Mac goes to it: there its own key says the yes.
  const hop = mac && mac.reach !== "away" && mac.meet !== undefined ? direct(mac.meet) : undefined
  const there = !!hop
  useEffect(() => {
    if (there) hop!(UPDATE)
  }, [there])
  if (!macs || there) return null
  const name = cut(mac?.name ?? "That Mac"), pact = mac?.pact, to = pact?.to
  const later = () => {
    if (pact?.at || pact?.said) void send("update", { later: true, mac: id }).catch(() => {})
    onClose()
  }
  if (!mac || !pact || pact.away || to === undefined) {
    return (
      <Dialog title={pact && !pact.away ? `${name} has Pact ${pact.version}` : mac ? `Can’t reach ${name} right now` : "That Mac isn’t one of yours any more"} onClose={onClose}>
        <p role="status">{pact?.away ? `It had Pact ${pact.version} when it was last here.` : pact ? "No newer Pact is out for it." : mac ? "Its Pact shows here when it is on and within reach." : "Pair it again to see it here."}</p>
        <div className="buttons">
          <Button onClick={onClose}>Close</Button>
        </div>
      </Dialog>
    )
  }
  return (
    <Dialog title={`A newer Pact is out for ${name}: ${to}`} onClose={onClose}>
      {pact.at ? (
        <p role="status">{UPDATE_STEPS[pact.at](to)}</p>
      ) : (
        <>
          {pact.said && <p role="alert">{pact.said}</p>}
          <p>Update {name}? Pact closes there for a moment and opens again by itself.</p>
        </>
      )}
      <div className="buttons">
        {!pact.at && (
          <Act look="go" onPress={() => send("update", { to, mac: id })}>
            {pact.said ? "Try again" : "Update"}
          </Act>
        )}
        {pact.at !== "going" && <Act onPress={later}>Later</Act>}
      </div>
    </Dialog>
  )
}

export function Versions({ open = false }: { open?: boolean }) {
  const { mac, newer, news, to } = useVersionNews()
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

export function PastUpdates() {
  const lines = useView("update")?.lines ?? []
  const [open, setOpen] = useState(false)
  if (!lines.length) return null
  return (
    <section className="past-updates">
      <button type="button" className="fold" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>Past updates</span>
        <Icon name="chevron-right" size={16} />
      </button>
      {open && (
        <ul>
          {lines.map((line) => (
            <li key={line.at + line.words}>
              <span>{line.words}</span>
              <span className="note small">{day(line.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
