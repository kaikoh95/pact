import { useState } from "react"
import type { JobLine } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"
import { Dialog } from "./dialog.tsx"

export const StopButton = ({ onStop }: { onStop: () => void }) => (
  <Button look="danger" icon="square" onClick={onStop}>
    Stop
  </Button>
)

function Ask({ title, does, note, what, press, onClose }: { title: string; does: string; note: string; what: string; press: () => Promise<unknown>; onClose: () => void }) {
  const { busy, why, run } = useAction()
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{does}, with every tab in those windows. What you had open yourself stays open.</p>
      <p className="note">{note}</p>
      <Problem why={why} />
      <div className="buttons end">
        <Button onClick={onClose}>Cancel</Button>
        <Button look="danger" busy={busy} onClick={() => void run(async () => (await press(), onClose()))}>
          {what}
        </Button>
      </div>
    </Dialog>
  )
}

export function StopDialog({ job, onClose }: { job: { id: string }; onClose: () => void }) {
  const pact = useView("me")?.pact ?? "Pact"
  return <Ask title="Stop this job?" does={`${pact} stops working on it, and the windows and apps it opened for this job will close`} note="What was already done isn’t undone. The job stays in History." what="Stop" press={() => send("stop", { job: job.id })} onClose={onClose} />
}

/** For a job that is over, while something it opened is still open. */
export function CleanUp({ job }: { job: Pick<JobLine, "id" | "title" | "closes"> }) {
  const pact = useView("me")?.pact ?? "Pact"
  const [asking, setAsking] = useState(false)
  if (!job.closes) return null
  return (
    <>
      <Button className="clean-up" aria-label={`Clean up after ${job.title || "Untitled"}`} onClick={() => setAsking(true)}>
        Clean up
      </Button>
      {asking && <Ask title="Clean up after this job?" does={`The windows and apps ${pact} opened for this job will close`} note="The job and its result stay in History." what="Clean up" press={() => send("close", { job: job.id })} onClose={() => setAsking(false)} />}
    </>
  )
}
