// The answer to "Why?", read off the record. The words come from the owner's own store;
// in someone else's proof there are none, and it says less.
import type { Entry, Meaning, Reason, Why } from "./types.ts"

type Words = {
  wish?: string
  deed(id: string): { does: string; because?: string } | undefined
  said(print: string): string | undefined
}

const kinds: Record<Meaning, string> = {
  look: "to look", harmless: "something harmless", unsure: "something Pact didn't know", pay: "to pay", book: "to book", send: "to send",
  delete: "to delete", share: "to share", sign_in: "to sign in",
}
const before: Partial<Record<Meaning, string>> = {
  pay: "paying", book: "booking", send: "sending", delete: "deleting", share: "sharing", sign_in: "signing in",
}
const reasons: Record<Reason, string> = {
  ok: "it changes nothing", allowed_ahead: "you had allowed it ahead", needs_yes: "it always asks first",
  unsure: "Pact didn't know what it would do", over_limit: "it is over your limit", over_month: "it would go over your limit for the month",
  amount_unclear: "the amount wasn't clear", declined: "you said no", drafts_only: "you only let Pact write drafts",
  messages_off: "you don't let Pact send messages", switched_off: "you have switched it off there", person_in_control: "you took over",
  paused: "you paused Pact", no_grant: "it had no permission for this", expired: "the job had run out of time", closed: "the job had ended",
  already_decided: "it had already been decided", unproven: "the record wasn't signed up to that point",
}
const sentence = (text: string) => text[0]!.toUpperCase() + text.slice(1)
const ended = { stopped: "The job was stopped", failed: "The job didn't work", expired: "The job ran out of time" }

export function why(entries: Entry[], words: Words): Why[] {
  const bodies = entries.map(e => e.event.body)
  const meanings = new Map(bodies.flatMap(b => (b.kind === "action.asked" ? [[b.action.id, b.action.meaning] as const] : [])))
  // only what mattered: weighty or unsure things, anything asked about or refused, and anything chosen for a reason
  const told = new Set(
    [...meanings].filter(([id, meaning]) => (meaning !== "look" && meaning !== "harmless") || words.deed(id)?.because !== undefined).map(([id]) => id),
  )
  for (const body of bodies) if (body.kind === "action.decided" && body.outcome !== "allow") told.add(body.action)

  const lines: Why[] = []
  const devices = new Map<string, string>()
  const answered = new Map<string, boolean>()
  let acted = false
  for (const entry of entries) {
    const { body, by } = entry.event
    const line = (who: Why["who"], text: string, note?: string) => lines.push({ words: text, who, ...(note !== undefined && { note }), at: entry.at })
    switch (body.kind) {
      case "pact.opened":
        for (const device of body.devices) devices.set(device.id, device.name)
        line("you", words.wish ?? "A job was asked for")
        break
      case "action.asked": {
        if (!told.has(body.action.id)) break
        const deed = words.deed(body.action.id)
        line("ai", deed?.does ?? `Its AI chose ${kinds[body.action.meaning] ?? "something"}`, deed?.because)
        break
      }
      case "action.decided": {
        if (!told.has(body.action)) break
        const meaning = meanings.get(body.action)
        if (body.outcome === "ask") {
          const about = body.reason === "needs_yes" && meaning && before[meaning]
          line("pact", "Pact asked you first", about ? `It always asks before ${about}` : sentence(reasons[body.reason] ?? "it had to"))
        } else if (body.outcome === "allow") {
          const reason = answered.get(body.action) ? "you said yes" : (reasons[body.reason] ?? "it may")
          line("gate", `Allowed, because ${reason}`)
        } else line("gate", `Not allowed, because ${reasons[body.reason] ?? "it may not"}`)
        break
      }
      case "action.answered": {
        answered.set(body.action, body.yes)
        const device = by.as === "person" ? devices.get(by.device) : undefined
        line("you", body.yes ? "You said yes" : "You said no", device && `On ${device}`)
        break
      }
      case "action.done": {
        acted = true
        if (!told.has(body.action)) break
        const does = words.deed(body.action)?.does
        if (body.result === "done") line("gate", does === undefined ? "It was done" : `Done: ${does}`)
        else line("gate", body.result === "failed" ? "It didn't work" : "It may or may not have happened", does)
        break
      }
      case "question.asked":
        line("pact", words.said(body.words) ?? "Pact had a question for you")
        break
      case "question.answered": {
        const said = words.said(body.words)
        line("you", said === undefined ? "You answered" : `You answered: ${said}`)
        break
      }
      case "steer.given": {
        const said = words.said(body.words)
        line("you", said === undefined ? "You told it something" : `You told it: ${said}`)
        break
      }
      case "control.taken":
        line("you", body.why === "touched" ? "You touched the window, so Pact stopped" : body.why === "private" ? "You took over to type something private" : "You took over")
        break
      case "control.returned":
        line("you", "You handed back")
        break
      case "private.done":
        line("you", body.what === "check" ? "You showed that you are a person" : `You typed your ${body.what === "card" ? "card details" : body.what}`)
        break
      case "passport.paused":
        line("you", "You paused Pact")
        break
      case "passport.resumed":
        line("you", "You let Pact go on")
        break
      case "pact.closed":
        if (body.outcome === "stopped" && by.as === "person") line("you", "You stopped it")
        else if (body.outcome !== "done") line("pact", ended[body.outcome] ?? "The job ended")
        break
    }
  }
  // someone working alone has no witness, so what was done is only claimed
  if (acted) lines.push({ words: "Nobody else has checked it yet", who: "gate", at: entries.at(-1)!.at })
  return lines
}
