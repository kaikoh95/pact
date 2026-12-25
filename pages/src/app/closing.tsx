import { useState } from "react"
import { inApp } from "../bridge.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Problem } from "../look/button.tsx"
import { away } from "../wire.ts"
import { Dialog } from "./dialog.tsx"

const CLOSING_WORDS = {
  update: { ask: "A job is running. Stop it and update?", yes: "Stop and update" },
  quit: { ask: "A job is running. Stop it and quit Pact?", yes: "Stop and quit" },
} as const

export const UPDATING = "Updating Pact…"
export const useUpdating = () => {
  const closing = useView("closing")
  return !!closing?.go && closing.why === "update"
}

export function ClosingAsk() {
  const closing = useView("closing")
  if (closing?.go && closing.why === "update") {
    return (
      <Card className="notice closing" role="status">
        <p>{UPDATING}</p>
      </Card>
    )
  }
  if (!closing || closing.go || (inApp && closing.sheet)) return null
  const words = CLOSING_WORDS[closing.why]
  return (
    <Card className="notice closing" role="alertdialog" aria-label={words.ask}>
      <p>{words.ask}</p>
      <div className="buttons">
        <Act look="go" onPress={() => send("closing", { yes: true })}>
          {words.yes}
        </Act>
        <Act onPress={() => send("closing", { yes: false })}>Later</Act>
      </div>
    </Card>
  )
}

export function Quit({ mac }: { mac: string }) {
  const [asking, setAsking] = useState(false)
  const { busy, why, run } = useAction()
  return (
    <section className="quit">
      <Button look="quiet" onClick={() => setAsking(true)}>
        Quit Pact
      </Button>
      {asking && (
        <Dialog title="Quit Pact?" onClose={() => setAsking(false)}>
          <p>{away() ? `Pact will close on ${mac}. It has to be opened there again: nothing can start it from here.` : `Pact will close on ${mac}. Your phones and browsers can’t reach it until you open it again.`}</p>
          <Problem why={why} />
          <div className="buttons end">
            <Button onClick={() => setAsking(false)}>Cancel</Button>
            <Button
              look="go"
              busy={busy}
              onClick={() =>
                void run(async () => {
                  await send("closing", { ask: "quit" })
                  setAsking(false)
                })
              }
            >
              Quit Pact
            </Button>
          </div>
        </Dialog>
      )}
    </section>
  )
}
