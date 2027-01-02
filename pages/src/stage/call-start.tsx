import { useView } from "../line.ts"
import { tell } from "../bridge.ts"
import { farOf } from "../../../service/src/mac-id.ts"
import { hearing, pageLanguage } from "../app/call-words.ts"
import { Button } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { callMac } from "../look/macs.ts"

/** The sound of a call is the app's own window's. What still has to be downloaded or chosen first is asked there. */
export function CallStart({ job, onStarted }: { job?: string | undefined; onStarted: () => void }) {
  const call = useView("call"), voices = useView("voices"), macs = useView("myMacs"), me = useView("me")
  const taker = job === undefined ? callMac(macs) : undefined
  const ready = !call && !farOf(job) && "ok" in hearing(voices, pageLanguage(), me?.mac.name ?? "Your Mac") && !(taker && "no" in taker)
  const words = call ? "Go to your call" : "Call Pact"
  return (
    <Button className="round" aria-label={words} title={words} onClick={() => (tell(ready ? { call: job ?? true } : { go: call || job === undefined ? "/" : `/job/${job}` }), onStarted())}>
      <Icon name="phone" size={18} />
    </Button>
  )
}
