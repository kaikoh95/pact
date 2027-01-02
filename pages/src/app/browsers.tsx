import { useState } from "react"
import { written } from "../../../engine/src/money.ts"
import type { Browser } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { away } from "../wire.ts"
import { useAction } from "../look/action.ts"
import { Button, Card, Chip, Problem } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { Rows, useShown } from "../look/rows.tsx"
import { day, time } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { Devices } from "./devices.tsx"
import { useViewOf } from "../look/there.ts"
import { apart, type OtherMac } from "../look/macs.ts"
import { useOtherMacs } from "./version.tsx"
import { Ask } from "./pair.tsx"

export function Remove({ browser, self, onClose }: { browser: Browser; self?: boolean; onClose: () => void }) {
  const { busy, why, run } = useAction()
  const limits = useView("limits")
  const above = limits?.second && written({ cents: limits.second.cents, currency: limits.currency }, limits.currency)
  return (
    <Dialog title={self ? "Remove this browser?" : `Remove ${browser.what === "second" ? browser.called : browser.name}?`} onClose={onClose}>
      <p>{self ? `You are using it now. It is out at once${browser.by === "account" ? " and signed out" : ""}, and you have to ${browser.by === "account" ? "sign in" : "pair it"} again to come back.` : browser.by === "account" ? "It is out at once, and has to sign in again to come back." : "It is out at once, and has to be paired again to come back."}</p>
      {browser.what === "second" && above && (
        <p>
          <b>
            {browser.called} then no longer says yes as well. Purchases over {above} ask only you.
          </b>
        </p>
      )}
      <Problem why={why} />
      <div className="buttons end">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          look="danger"
          busy={busy}
          onClick={() =>
            void run(async () => {
              await send("browser", { id: browser.id, end: true })
              onClose()
            })
          }
        >
          Remove
        </Button>
      </div>
    </Dialog>
  )
}

/** mac: another Mac of the person, which the device is paired with. */
export function PairButton({ label, mac }: { label: string; mac?: string }) {
  const [pairing, setPairing] = useState(false)
  return (
    <>
      <Button onClick={() => setPairing(true)}>{label}</Button>
      {pairing && <Devices mac={mac} onClose={() => setPairing(false)} />}
    </>
  )
}

function Paired({ browser, self }: { browser: Browser; self: boolean }) {
  const [removing, setRemoving] = useState(false)
  return (
    <Card className="kept browser">
      <Icon name="monitor" size={22} />
      <span>
        <b>{browser.name}</b>
        {self && <Chip tone="good">This browser</Chip>}
        {browser.what === "second" && <span className="note">{browser.called} says a second yes</span>}
        <span className="note">{browser.by === "account" ? "Added by signing in" : "Paired with a code"}</span>
        <span className="note">{browser.here ? "Here now" : `Last here ${day(browser.seen)}, ${time(browser.seen)}`}</span>
      </span>
      <Button aria-label={`Remove ${browser.name}`} onClick={() => setRemoving(true)}>
        Remove
      </Button>
      {removing && <Remove browser={browser} self={self} onClose={() => setRemoving(false)} />}
    </Card>
  )
}

/** The browsers of another Mac on the same account. One that is only paired with a code doesn't show them. */
function BrowsersThere({ mac }: { mac: OtherMac }) {
  const view = useViewOf(mac.id, "browsers")
  const [many, more] = useShown()
  if (!view?.whole) return null
  const id = `browsers-${mac.id}`, list = view.list.filter((one) => one.what !== "friend" && !one.mac)
  return (
    <section aria-labelledby={id}>
      <div className="row">
        <h2 id={id}>On {mac.name}</h2>
        <PairButton label={`Add one to ${mac.name}`} mac={mac.id} />
      </div>
      {(view.asks ?? []).filter((ask) => !ask.friend).map((ask) => (
        <Ask key={ask.id} ask={ask} />
      ))}
      {list.length === 0 && <p className="note">None yet.</p>}
      <Rows scroll items={list.slice(0, many)} total={list.length} more={more} label={`Browsers on ${mac.name}`} className="rows" tall={84}>
        {(browser) => <Paired browser={browser} self={false} />}
      </Rows>
    </section>
  )
}

export function Browsers() {
  const others = useOtherMacs().filter((mac) => !apart(mac) && mac.reach !== "away")
  return (
    <>
      <BrowsersHere />
      {others.map((mac) => (
        <BrowsersThere key={mac.id} mac={mac} />
      ))}
    </>
  )
}

function BrowsersHere() {
  const view = useView("browsers")
  const [many, more] = useShown()
  if (!view) return null
  const self = away() ? view.signer?.device : undefined
  const list = view.list.filter((one) => !one.mac).sort((a, b) => Number(b.id === self) - Number(a.id === self))
  return (
    <section aria-labelledby="browsers">
      <div className="row">
        <h2 id="browsers">Browsers</h2>
        <PairButton label="Add a browser" />
      </div>
      {(view.asks ?? []).map((ask) => (
        <Ask key={ask.id} ask={ask} />
      ))}
      {list.length === 0 && <p className="note">None yet. A paired browser, on a phone too, can use Pact from anywhere.</p>}
      <Rows scroll items={list.slice(0, many)} total={list.length} more={more} label="Browsers" className="rows" tall={84}>
        {(browser) => <Paired browser={browser} self={browser.id === self} />}
      </Rows>
    </section>
  )
}

export function PairPhoneRow() {
  const view = useView("browsers")
  const [pairing, setPairing] = useState(false)
  if (away() || !view) return null
  const dialog = pairing && <Devices onClose={() => setPairing(false)} />
  if (view.list.some((browser) => browser.what === "mine")) return dialog || null
  return (
    <Card className="job-row your-mac" role="group" aria-labelledby="pair-phone">
      <span className="still">
        <Icon name="smartphone" size={28} />
      </span>
      <div className="row-words">
        <h2 id="pair-phone">Use Pact from your phone</h2>
        <p>Open the portal on your phone and add this Mac.</p>
      </div>
      <Button onClick={() => setPairing(true)}>Pair a phone</Button>
      {dialog}
    </Card>
  )
}
