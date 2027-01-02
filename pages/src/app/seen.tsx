import type { Job } from "../../../service/src/contract.ts"
import { send } from "../line.ts"
import { Live } from "../live/live.tsx"
import { Act } from "../look/button.tsx"
import { ended } from "../look/words.ts"
import { afar } from "../look/there.ts"
import { Picture } from "./picture.tsx"

// A job that has the desktop can be watched before any still of it was kept.
const pictured = (job: Job) => !job.on?.away && !ended(job.state) && !!(job.picture || job.unlocking || job.desktop) && (job.control !== "you" || afar(job.id))

const TakeOver = ({ job }: { job: Job }) => (
  <Act data-turn="take" next="[data-turn]" icon="hand" onPress={() => send("take", { job: job.id })}>
    Take over
  </Act>
)

/** A job's screen as it works, with Take over. */
export function Seen({ job }: { job: Job }) {
  if (!pictured(job)) return null
  return <Live key={String(job.desktop)} job={job.id} control={job.control === "you" ? "you" : "pact"} line={job.line} turn={job.control !== "you" && <TakeOver job={job} />} still={job.picture ? <Picture address={job.picture} /> : <p className="note">The picture is on its way.</p>} />
}
