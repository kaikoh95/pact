import type { Job } from "../../../service/src/contract.ts"
import { send } from "../line.ts"
import { Live } from "../live/live.tsx"
import { Act } from "../look/button.tsx"
import { pictured } from "./job-box.tsx"
import { Picture } from "./picture.tsx"

const TakeOver = ({ job }: { job: Job }) => (
  <Act data-turn="take" next="[data-turn]" icon="hand" onPress={() => send("take", { job: job.id })}>
    Take over
  </Act>
)

/** A job's screen as it works. turn: with Take over, where no box of the job's has it. */
export function Seen({ job, turn }: { job: Job; turn?: true }) {
  if (!pictured(job)) return null
  return <Live key={String(job.desktop)} job={job.id} control={job.control === "you" ? "you" : "pact"} line={job.line} turn={turn && job.control !== "you" && <TakeOver job={job} />} still={job.picture ? <Picture address={job.picture} /> : <p className="note">The picture is on its way.</p>} />
}
