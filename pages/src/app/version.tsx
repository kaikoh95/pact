// A Mac from before it could update itself doesn't say `updates` in the view "me", which is how the page tells.
import { useEffect, useState } from "react"
import { older, versionNews } from "../../../service/src/newer.ts"
import { away } from "../wire.ts"
import { send, useView } from "../line.ts"
import { Act, Button } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { useEveryMac } from "./every-mac.ts"
import { apart, otherMacs, UPDATE_STEPS, type OtherMac } from "../look/macs.ts"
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
  if (!macs) return null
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

/** One line for the portal and one for each Mac, with Update where one is behind. What was updated before is under Past updates. */
export function Versions({ open = false }: { open?: boolean }) {
  const me = useView("me")
  const { newer, news, to } = useVersionNews()
  const update = useView("update")
  const others = useOtherMacs()
  const account = useView("account")?.macs
  useEffect(() => void send("newer", {}).catch(() => {}), [])
  const mine = me?.you === "mine" ? me.mac : undefined
  const version = away() ? mine?.version : VERSION
  return (
    <>
      <ul className={away() || others.length || news ? "note small version" : "note small version no-rail"} aria-label="Versions">
        {away() && <li>Portal {VERSION}</li>}
        {version && (
          <li>
            {others.length || away() ? (mine?.name ?? "Your Mac") : "Pact"} {version}
            {news && " · "}
            {news &&
              (to ? (
                <Link className="link" to={UPDATE}>
                  {update?.at ? UPDATE_STEPS[update.at](to) : `Update to ${to}`}
                </Link>
              ) : (
                <a className="link" href={RELEASE} target="_blank" rel="noreferrer">
                  Download {newer ?? VERSION}
                </a>
              ))}
            {update?.said && <span role="alert"> {update.said}</span>}
          </li>
        )}
        {others.map((mac) => {
          const old = apart(mac) && account?.some((one) => one.meet === mac.meet && one.older)
          if (!mac.pact && !old) return null
          return (
            <li key={mac.id}>
              {mac.name} {mac.pact?.version ?? "has an older Pact"}
              {mac.pact?.away && " · Offline"}
              {(old || mac.pact?.to) && (
                <>
                  {" · "}
                  <Link className="link" to={old ? "/settings/mac" : updateOf(mac.id)} aria-label={`Update ${mac.name}`}>
                    {mac.pact?.to ? (mac.pact.at ? UPDATE_STEPS[mac.pact.at](mac.pact.to) : `Update to ${mac.pact.to}`) : "Update"}
                  </Link>
                </>
              )}
            </li>
          )
        })}
      </ul>
      {open && to && <UpdateCard to={to} onClose={() => go("/settings", true)} />}
    </>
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
