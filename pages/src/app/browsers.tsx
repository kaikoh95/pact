import { useState, type ReactNode } from "react"
import { written } from "../../../engine/src/money.ts"
import type { Browser } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { away } from "../wire.ts"
import { useAction } from "../look/action.ts"
import { Button, Card, Problem } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { Rows, useShown } from "../look/rows.tsx"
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

export function PairButton({ mac }: { mac?: true }) {
  const asks = useView("browsers")?.asks ?? []
  const [pairing, setPairing] = useState(false)
  return (
    <>
      <Button onClick={() => setPairing(true)}>{mac ? "Pair a Machine" : "Pair a Browser"}</Button>
      {pairing && <Pair {...(mac && { mac })} asks={asks} onClose={() => setPairing(false)} />}
    </>
  )
}

/** more: a line under the others. act: a button before Remove. */
export function Paired({ browser, more, act }: { browser: Browser; more?: string | undefined; act?: ReactNode }) {
  const [removing, setRemoving] = useState(false)
  return (
    <Card className={act ? "kept" : "kept browser"}>
      <Icon name={browser.mac ? "laptop" : "monitor"} size={22} />
      <span>
        <b>{browser.name}</b>
        {browser.what === "second" && <span className="note">{browser.called} says a second yes</span>}
        <span className="note">{browser.by === "account" ? "Added by signing in" : "Paired with a code"}</span>
        <span className="note">{browser.here ? "Here now" : `Last here ${day(browser.seen)}, ${time(browser.seen)}`}</span>
        {more && <span className="note">{more}</span>}
      </span>
      {act}
      <Button aria-label={`Remove ${browser.name}`} onClick={() => setRemoving(true)}>
        Remove
      </Button>
      {removing && <Remove browser={browser} onClose={() => setRemoving(false)} />}
    </Card>
  )
}

export function Browsers() {
  const view = useView("browsers")
  const [many, more] = useShown()
  if (!view) return null
  const list = view.list.filter((one) => !one.mac)
  return (
    <section aria-labelledby="browsers">
      <div className="row">
        <h2 id="browsers">Browsers</h2>
        <PairButton />
      </div>
      {(view.asks ?? []).map((ask) => (
        <Ask key={ask.id} ask={ask} />
      ))}
      {list.length === 0 && <p className="note">None yet. A paired browser, on a phone too, can use Pact from anywhere.</p>}
      <Rows scroll items={list.slice(0, many)} total={list.length} more={more} label="Browsers" className="rows" tall={84}>
        {(browser) => <Paired browser={browser} />}
      </Rows>
    </section>
  )
}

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
