// The person unlocks their own Mac without its picture. The password goes to the hands and nowhere else: no error, log
// or answer of this holds it.
import { limits, seconds } from "../../engine/src/limits.ts"
import type { Commands } from "./contract.ts"
import type { Hands } from "./hands.ts"
import { Sorry } from "./line.ts"

const STILL = "Your Mac is still locked. Check the password and try again."

export function openUnlock(o: {
  hands: Pick<Hands, "ask">
  locked(): boolean
  onLocked(listen: () => void): () => void
  later(ms: number, done: () => void): () => void
}) {
  let going = false

  const opens = () => new Promise<boolean>(done => {
    const end = (open: boolean) => { off(); stop(); done(open) }
    const off = o.onLocked(() => { if (!o.locked()) end(true) })
    const stop = o.later(seconds(limits.app.unlockSeconds), () => end(!o.locked()))
  })

  return {
    async unlock(details: Commands["unlock"][0]): Promise<void> {
      const { password } = Object(details) as { password?: unknown }
      if (typeof password !== "string" || !password || password.length > 200) throw new Sorry("Write your Mac's password.")
      if (!o.locked()) return
      // Two at once would mix their keys in the one field.
      if (going) throw new Sorry("Your Mac is being unlocked already.")
      going = true
      try {
        const opened = opens()
        const answer = await o.hands.ask("unlock", { password }).catch(() => undefined)
        if (!answer?.did && o.locked()) throw new Sorry(answer?.why === "not allowed" ? "Pact isn't allowed to type on your Mac. Unlock it there." : "Your Mac's locked screen didn't take that. Try again, or unlock it at your Mac.")
        if (!await opened) throw new Sorry(STILL)
      } finally { going = false }
    },
  }
}
