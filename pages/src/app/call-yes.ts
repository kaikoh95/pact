import { useEffect } from "react"
import type { Call } from "../../../service/src/contract.ts"
import { farOf } from "../../../service/src/mac-id.ts"
import { send, useView } from "../line.ts"
import { away, signs } from "../wire.ts"

const SHOWS = 2000
const sent = new Set<string>()

export function useSpokenYes(call: Call | undefined, here: boolean) {
  const signer = useView("browsers")?.signer
  const heard = call?.heard
  const job = useView(heard && call?.job !== undefined ? `job/${call.job}` : undefined)
  const question = heard && job?.questions.find((one) => one.id === heard.question)
  const about = question && question.kind === "yes" ? question.sign : undefined
  const key = heard && about ? `${heard.question} ${heard.until}` : undefined
  useEffect(() => {
    if (!key || !about || !here || (away() ? !signer : !farOf(heard!.question)) || sent.has(key)) return
    const wait = setTimeout(() => {
      if (sent.has(key)) return
      sent.add(key)
      // At another Mac of the person the yes is signed on the way there.
      if (!away()) return void send("answer", { question: heard!.question, yes: true, spoken: true }).catch(() => {})
      const signed = signs()?.(about.log, { as: "person", id: signer!.person, device: signer!.device }, { kind: "action.answered", action: about.action, yes: true, spoken: true })
      if (signed) void send("answer", { question: heard!.question, yes: true, signed }).catch(() => {})
    }, SHOWS)
    return () => clearTimeout(wait)
  }, [key, here, signer?.device])
}
