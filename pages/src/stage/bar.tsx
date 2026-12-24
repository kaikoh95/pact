// The one bar along the bottom: what Pact is doing and why, a box to tell it something, Take over and Stop.
import { useState } from "react"
import type { Stage } from "../../../service/src/contract.ts"
import { usePart } from "../app/help.tsx"
import { tell } from "../bridge.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"
import type { Bar as Place } from "./geometry.ts"

type Props = { stage: NonNullable<Stage>; place: Place; why: string | undefined; onSteer(from: HTMLElement): void; onTake(): Promise<unknown>; onBack(): Promise<unknown> }

export function Bar({ stage, place, why, onSteer, onTake, onBack }: Props) {
  const control = useAction(), stop = useAction(), say = useAction()
  const [words, setWords] = useState("")
  const job = useView(`job/${stage.job}`)
  const part = usePart(job?.part)
  const yours = stage.control === "you"
  const narrow = place.w < 600 && !place.compact
  return (
    <section className={`bar gel frost${narrow ? " narrow" : ""}${place.compact ? " compact" : ""}`} aria-label="Pact" data-own style={{ left: place.x, top: place.y, width: place.w, height: place.h }}>
      <p className={place.compact ? "hidden" : "doing"}>
        <strong>{stage.bar?.words}</strong> {stage.bar?.why && <span>{stage.bar.why}</span>}
      </p>
      {!yours && !place.compact && (
        <form onSubmit={(event) => {
          event.preventDefault()
          const said = words.trim(), from = event.currentTarget
          if (said) void say.run(async () => {
            const started = await send("say", { job: stage.job, words: said })
            setWords("")
            onSteer(from)
            if (started) tell({ go: `/job/${started.job}` }) // the job had just ended
          })
        }}>
          <input className="field" aria-label="Tell Pact something" placeholder="Tell Pact something" value={words} onChange={(event) => setWords(event.target.value)} />
        </form>
      )}
      <Button data-turn={yours ? "back" : "take"} look={yours ? "go" : "plain"} busy={control.busy} onClick={() => void control.run(yours ? onBack : onTake)}>{yours ? "Hand back" : "Take over"}</Button>
      <Button busy={stop.busy} onClick={() => void stop.run(() => (part.list ? send("help", { room: job!.part!.room!, list: part.list.id, yes: false }) : send("stop", { job: stage.job })))}>{part.list ? "Stop helping" : "Stop"}</Button>
      <Problem why={stop.why ?? control.why ?? say.why ?? why} />
    </section>
  )
}
