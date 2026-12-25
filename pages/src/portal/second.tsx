// The page of someone who says a second yes. It shows what is waiting for them and nothing else of the other
// person's: who asks, the amount and the site as the signed entry has them, and what their Pact calls it.
import { useState, type ReactNode } from "react"
import { hash } from "../../../engine/src/crypto.ts"
import { written } from "../../../engine/src/money.ts"
import type { Body } from "../../../engine/src/types.ts"
import type { Views } from "../../../service/src/contract.ts"
import { Dialog } from "../app/dialog.tsx"
import { NoticesSetting } from "../app/notices.tsx"
import { send, useLine, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Card, Loading, Problem } from "../look/button.tsx"
import { Logo } from "../look/logo.tsx"
import { ThemeButton, useLook } from "../look/theme.tsx"
import { time } from "../look/words.ts"
import { signs } from "../wire.ts"

type Waiting = NonNullable<Views["second"]>["asks"][number]

function Ask({ ask, guest, of }: { ask: Waiting; guest: string; of: string }) {
  const { busy, why, run } = useAction()
  const [answered, setAnswered] = useState(false)
  const { n, prev, at, event } = ask.entry
  const { action } = event.body as Extract<Body, { kind: "action.asked" }>
  const answer = (yes: boolean) =>
    void run(async () => {
      // What is signed is the very entry that is shown: its hash goes into the yes.
      const signed = signs()!(event.log, { as: "guest", id: guest }, { kind: "action.seconded", action: action.id, asked: hash({ n, prev, at, event }), yes })
      await send("second", { ask: ask.id, yes, signed })
      setAnswered(true)
    })
  const amount = action.money ? written(action.money, action.money.currency) : "The amount isn’t clear."
  return (
    <Card as="li" className="second-ask">
      <p>{of} wants to pay, and asks you to say yes as well.</p>
      <p className="second-amount">{amount}</p>
      <p className="second-site">{action.where.site ?? action.where.app}</p>
      <p className="note">
        {of}’s Pact calls it: {ask.thing}
      </p>
      <p className="note">Waiting since {time(ask.at)}</p>
      <Problem why={why} />
      <div className="buttons end">
        <Button busy={busy || answered} onClick={() => answer(false)}>
          Say no
        </Button>
        <Button look="go" busy={busy || answered} onClick={() => answer(true)}>
          Say yes
        </Button>
      </div>
    </Card>
  )
}

export function Second({ of = "Someone", extra }: { of: string | undefined; extra?: ReactNode }) {
  const view = useView("second")
  const line = useLine()
  const [leaving, setLeaving] = useState(false)
  const { busy, why, run } = useAction()
  useLook()
  return (
    <div className="second-page">
      <header className="second-head">
        <Logo />
        <span className="head-end">
          <ThemeButton />
          {extra}
        </span>
      </header>
      <main className="second">
        <h1>{view && !view.asks.length ? "Nothing is waiting for you" : `${of} is waiting for you`}</h1>
        {!view && <Loading />}
        {view && !view.asks.length && <p>When {of} needs your yes, it shows here.</p>}
        <ul className="rows">
          {view?.asks.map((ask) => (
            <Ask key={ask.id} ask={ask} guest={view.guest} of={of} />
          ))}
        </ul>
        <NoticesSetting />
        <p>
          <button type="button" className="link small" onClick={() => setLeaving(true)}>
            Stop answering for {of}
          </button>
        </p>
        {leaving && view && (
          <Dialog title={`Stop answering for ${of}?`} onClose={() => setLeaving(false)}>
            <p>{of} is told, and you are not asked again.</p>
            <Problem why={why} />
            <div className="buttons end">
              <Button onClick={() => setLeaving(false)}>Cancel</Button>
              <Button look="danger" busy={busy} onClick={() => void run(() => send("browser", { id: view.guest, end: true }))}>
                Stop
              </Button>
            </div>
          </Dialog>
        )}
      </main>
      {line === "coming back" && (
        <p className="away gel" role="status">
          {of}’s Mac can’t be reached. What you see is old. Trying again.
        </p>
      )}
    </div>
  )
}
