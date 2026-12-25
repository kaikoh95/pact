import { useEffect, useRef, useState } from "react"
import { send } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { Dialog } from "./dialog.tsx"

export type Forgotten = { id: string; title: string }
export type Left = Forgotten & { why: string }

export const leftWords = (asked: number, left: Left[]) =>
  `Forgot ${asked - left.length} of ${asked} jobs. Still here: ${left.map((job) => `“${job.title || "Untitled"}”: ${job.why}`).join(" ")}`

export function ForgetDialog({ jobs, onClose, onDone }: { jobs: Forgotten[]; onClose: () => void; onDone: (left: Left[]) => void }) {
  const [record, setRecord] = useState(false)
  const { busy, why, run } = useAction()
  const buttons = useRef<HTMLDivElement>(null)
  const one = jobs.length === 1
  // Cancel first, not the tick: Return on a question like this one should change nothing.
  useEffect(() => buttons.current!.querySelector("button")!.focus(), [])
  const forget = () =>
    void run(async () => {
      const left: Left[] = []
      for (const job of jobs) {
        try {
          await send("forget", { job: job.id, ...(record ? { record: true } : {}) })
        } catch (error) {
          if (one) throw error
          left.push({ ...job, why: error instanceof Error ? error.message : String(error) })
        }
      }
      onDone(left)
    })
  return (
    <Dialog title={one ? "Forget this job?" : `Forget ${jobs.length} jobs?`} onClose={onClose}>
      <p>{one ? "Its words, pictures and recording are deleted. The signed record stays, so you can still prove what happened." : "Their words, pictures and recordings are deleted. The signed records stay, so you can still prove what happened."}</p>
      <label className="tick">
        <input type="checkbox" checked={record} onChange={(event) => setRecord(event.target.checked)} />
        <span>{one ? "Also delete its signed record" : "Also delete their signed records"}</span>
      </label>
      {record && (
        <p className="problem">
          <Icon name="triangle-alert" size={18} />
          <span>{one ? "You can no longer prove that this job happened, what was allowed or who said yes." : "You can no longer prove that these jobs happened, what was allowed or who said yes."}</span>
        </p>
      )}
      <Problem why={why} />
      <div ref={buttons} className="buttons end">
        <Button onClick={onClose}>Cancel</Button>
        <Button look="danger" busy={busy} onClick={forget}>
          Forget
        </Button>
      </div>
    </Dialog>
  )
}

export function ForgetJob({ job, onDone }: { job: Forgotten; onDone: () => void }) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <button type="button" className="link small" onClick={() => setAsking(true)}>
        Forget this job
      </button>
      {asking && <ForgetDialog jobs={[job]} onClose={() => setAsking(false)} onDone={onDone} />}
    </>
  )
}
