import { useEffect, useRef, type ReactNode } from "react"
import type { Job } from "../../../service/src/contract.ts"
import { send } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { afar } from "../look/there.ts"
import { ended } from "../look/words.ts"
import { TaskForm, useTaskBox } from "./ask-box.tsx"
import { usePart } from "./help.tsx"
import { beside } from "../look/there.ts"
import type { useOffers } from "./offer.tsx"

// A job that has the desktop can be watched before any still of it was kept.
export const pictured = (job: Job) => !job.on?.away && !ended(job.state) && !!(job.picture || job.unlocking || job.desktop) && (job.control !== "you" || afar(job.id))

/** What was begun to be written to a job stays with that job. */
const drafts = new Map<string, string>()

type Props = {
  job: Job
  call: ReactNode
  onStop: () => void
  onSaid: (started?: string) => void
  offers?: ReturnType<typeof useOffers>
}

/** The box for one job: what is written, said or pressed here is about that job only. */
export function JobBox({ job, call, onStop, onSaid, offers }: Props) {
  const task = useTaskBox(true)
  const { busy, why, run } = useAction()
  const part = usePart(job.part)
  const over = ended(job.state), yours = job.control === "you", reached = !job.on?.away
  const { words } = task.state()
  const kept = useRef(false)
  useEffect(() => {
    if (!kept.current) {
      kept.current = true
      const draft = drafts.get(job.id)
      if (draft) return task.type(draft)
    }
    if (words) drafts.set(job.id, words)
    else drafts.delete(job.id)
  }, [words])
  const say = () => {
    const said = words.trim()
    if (!said) return
    void run(async () => {
      const started = await send("say", { job: job.id, words: said })
      task.clear()
      if (!started && !over && !job.promise) offers?.wrote()
      onSaid(started?.job)
    })
  }
  return (
    <TaskForm
      task={task}
      label={over ? "Tell Pact more" : job.promise ? "Tell Pact what should change" : "Tell Pact something"}
      busy={busy}
      why={why}
      onSend={say}
      onType={offers?.writing}
      call={reached && call}
      left={
        !over && (
          <>
            {reached && (yours || pictured(job)) && (
              <Act data-turn={yours ? "back" : "take"} look={yours ? "go" : "plain"} onPress={() => send(yours ? "back" : "take", { job: job.id })}>
                {yours ? "Hand back" : "Take over"}
              </Act>
            )}
            {part.list ? (
              <Act look="danger" onPress={() => send("help", { room: job.part!.room!, list: beside(job.id, part.list!.id), yes: false })}>
                Stop helping
              </Act>
            ) : (
              <Button look="danger" className="round" aria-label="Stop" title="Stop" onClick={onStop}>
                <Icon name="square" size={16} />
              </Button>
            )}
          </>
        )
      }
    />
  )
}
