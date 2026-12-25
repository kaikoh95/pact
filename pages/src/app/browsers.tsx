import { useState } from "react"
import { written } from "../../../engine/src/money.ts"
import type { Browser } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { away } from "../wire.ts"
import { useAction } from "../look/action.ts"
import { Button, Card, Problem } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { day, time } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { Ask, Pair } from "./pair.tsx"

export function Remove({ browser, onClose }: { browser: Browser; onClose: () => void }) {
  const { busy, why, run } = useAction()
  const limits = useView("limits")
  const above = limits?.second && written({ cents: limits.second.cents, currency: limits.currency }, limits.currency)
  return (
    <Dialog title={`Remove ${browser.what === "second" ? browser.called : browser.name}?`} onClose={onClose}>
      <p>{browser.by === "account" ? "It is out at once, and has to sign in again to come back." : "It is out at once, and has to be paired again to come back."}</p>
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

export function Browsers() {
  const view = useView("browsers")
  const [pairing, setPairing] = useState(false)
  const [removing, setRemoving] = useState<Browser>()
  if (!view) return null
  const asks = view.asks ?? []
  return (
    <section aria-labelledby="browsers">
      <div className="row">
        <h2 id="browsers">Phones and browsers</h2>
        <Button onClick={() => setPairing(true)}>Pair a phone or browser</Button>
      </div>
      {!pairing && asks.map((ask) => <Ask key={ask.id} ask={ask} />)}
      {view.list.length === 0 && <p className="note">None yet. A paired phone can use Pact from anywhere.</p>}
      <ul className="rows">
        {view.list.map((browser) => (
          <Card as="li" key={browser.id} className="kept browser">
            <Icon name="laptop" size={22} />
            <span>
              <b>{browser.name}</b>
              {browser.what === "second" && <span className="note">{browser.called} says a second yes</span>}
              {browser.by === "account" && <span className="note">Added by signing in</span>}
              <span className="note">{browser.here ? "Here now" : `Last here ${day(browser.seen)}, ${time(browser.seen)}`}</span>
            </span>
            <Button aria-label={`Remove ${browser.name}`} onClick={() => setRemoving(browser)}>
              Remove
            </Button>
          </Card>
        ))}
      </ul>
      {pairing && <Pair asks={asks} onClose={() => setPairing(false)} />}
      {removing && <Remove browser={removing} onClose={() => setRemoving(undefined)} />}
    </section>
  )
}

/** At the Mac, until a phone or browser of your own is paired. */
export function PairPhoneRow() {
  const view = useView("browsers")
  const [pairing, setPairing] = useState(false)
  if (away() || !view) return null
  const dialog = pairing && <Pair asks={view.asks ?? []} onClose={() => setPairing(false)} />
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
