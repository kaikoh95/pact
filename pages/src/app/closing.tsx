// Asked before Pact closes under a job that runs, in every window of the person's own: at the Mac and away from it.
import { inApp } from "../bridge.ts"
import { send, useView } from "../line.ts"
import { Act, Card } from "../look/button.tsx"

export const CLOSING_WORDS = {
  update: { ask: "A job is running. Stop it and update?", yes: "Stop and update" },
  quit: { ask: "A job is running. Stop it and quit Pact?", yes: "Stop and quit" },
} as const

export function ClosingAsk() {
  const closing = useView("closing")
  // In the app a quit is asked in a window of the Mac's own, over this page.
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
