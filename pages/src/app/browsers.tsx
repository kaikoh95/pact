// The phones and other browsers that can reach this Mac: who they are, when they were last here, and Remove.
import { useState } from "react"
import type { Browser } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Card, Problem } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { day, time } from "../look/words.ts"
import { away } from "../wire.ts"
import { Dialog } from "./dialog.tsx"
import { Ask, Pair } from "./pair.tsx"

function Remove({ browser, onClose }: { browser: Browser; onClose: () => void }) {
  const { busy, why, run } = useAction()
  return (
    <Dialog title={`Remove ${browser.name}?`} onClose={onClose}>
      <p>It is out at once, and has to be paired again to come back.</p>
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
        {!away() && <Button onClick={() => setPairing(true)}>Pair a phone</Button>}
      </div>
      {!pairing && asks.map((ask) => <Ask key={ask.id} ask={ask} />)}
      {view.list.length === 0 && <p className="note">None yet. A paired phone can use Pact from anywhere.</p>}
      <ul className="rows">
        {view.list.map((browser) => (
          <Card as="li" key={browser.id} className="kept browser">
            <Icon name="laptop" size={22} />
            <span>
              <b>{browser.name}</b>
              <span className="note">{browser.here ? "Here now" : `Last here ${day(browser.seen)}, ${time(browser.seen)}`}</span>
            </span>
            <Button aria-label={`Remove ${browser.name}`} onClick={() => setRemoving(browser)}>
              Remove
            </Button>
          </Card>
        ))}
      </ul>
      {away() && <p className="note">To pair another phone or browser, use your Mac.</p>}
      {pairing && <Pair asks={asks} onClose={() => setPairing(false)} />}
      {removing && <Remove browser={removing} onClose={() => setRemoving(undefined)} />}
    </section>
  )
}
