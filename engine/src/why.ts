// The answer to "Why?", read off the record. The words come from the owner's own store;
// in someone else's proof there are none, and it says less.
import { written } from "./money.ts"
import type { Entry, Meaning, Money, Reason, Why } from "./types.ts"

const MONEY = (amount: Money) => written(amount, amount.currency)

type Words = {
  wish?: string
  deed(id: string): { does: string; because?: string } | undefined
  said(print: string): string | undefined
  guest?(id: string): string | undefined // what the owner calls them
  device?(id: string): string | undefined // the owner's name for it. A job's record only says what kind it is
  room?(step: string): { yes: number; of: number } | undefined // how the room counted. A job's record only says yes or no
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
  needs_second: "someone you trust has to say yes as well", needs_group: "the group has to say yes as well",
  month_unknown: "Pact couldn't reach your main Mac",
  for_asker: "that stays with the person who asked", outside: "this part may not be done there",
  needs_press: "saying yes out loud wasn't enough for this",
}
const clock = (at: number) => {
  const time = new Date(at)
  return [time.getHours(), time.getMinutes()].map(part => String(part).padStart(2, "0")).join(":")
}
/** What was kept as a small list of named words, or nothing. */
const kept = (text: string | undefined): Record<string, unknown> | undefined => {
  try {
    const read: unknown = text === undefined ? undefined : JSON.parse(text)
    return typeof read === "object" && read !== null ? read as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}
const sentence = (text: string) => text[0]!.toUpperCase() + text.slice(1)
const ended = { stopped: "The job was stopped", failed: "The job didn't work", expired: "The job ran out of time" }

export function why(entries: Entry[], words: Words): Why[] {
  const bodies = entries.map(e => e.event.body)
  const meanings = new Map(bodies.flatMap(b => (b.kind === "action.asked" ? [[b.action.id, b.action.meaning] as const] : [])))
  // told in full: weighty or unsure things, anything asked about or refused, and anything chosen for a reason.
  // The rest of what Pact did gets one line each once it is done
  const told = new Set(
    [...meanings].filter(([id, meaning]) => (meaning !== "look" && meaning !== "harmless") || words.deed(id)?.because !== undefined).map(([id]) => id),
  )
  for (const body of bodies) if (body.kind === "action.decided" && body.outcome !== "allow") told.add(body.action)
  // whose finger each friend's action was
  const toucher = new Map(entries.flatMap(({ event: { by, body } }) => (body.kind === "touch.made" ? [[body.touch, { id: by.id, pact: by.as === "guest" && by.pact }] as const] : [])))
  const fingers = new Map(bodies.flatMap(b => (b.kind === "action.asked" && b.action.touch !== undefined ? [[b.action.id, toucher.get(b.action.touch) ?? { id: "", pact: false }] as const] : [])))
  const roomNo = new Set<string>() // the actions the room has said no to, so far
  // a friend has a grant; the one asked for a second yes has none, and didn't visit
  const friends = new Set(bodies.flatMap(b => (b.kind === "grant.given" ? [b.grant.to] : [])))
  const name = (id: string) => words.guest?.(id) ?? "Someone"
  const whose = (finger: { id: string; pact?: boolean }) => (finger.pact ? `${name(finger.id)}'s Pact` : name(finger.id))
  const here = new Map<string, number>() // since when

  const lines: Why[] = []
  const devices = new Map<string, string>()
  const answered = new Map<string, boolean>()
  let acted = false
  // Pact's last line of only looking. The next look joins it if nothing came between and it says the same, so no words are lost
  let looked: { line: number; times: number; does?: string } = { line: -1, times: 0 }
  const visit = (id: string, to: number) => {
    const from = here.get(id)
    if (from !== undefined && friends.has(id)) lines.push({ words: `${name(id)} watched from ${clock(from)} to ${clock(to)}`, who: "other", at: to })
    here.delete(id)
  }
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
        const finger = fingers.get(body.action.id)
        if (finger !== undefined) {
          const does = words.deed(body.action.id)?.does
          line("other", `${whose(finger)} went to press ${does === undefined ? "something" : `“${does}”`}`)
          break
        }
        const deed = words.deed(body.action.id)
        line("ai", deed?.does ?? `Its AI chose ${kinds[body.action.meaning] ?? "something"}`, deed?.because)
        break
      }
      case "action.decided": {
        if (!told.has(body.action)) break
        const meaning = meanings.get(body.action)
        if (body.outcome === "ask" && body.reason === "needs_second") line("pact", "Pact asked someone you trust as well")
        else if (body.outcome === "ask" && body.reason === "needs_press") line("gate", "A yes out loud wasn't enough for this, so Pact asked for a press")
        else if (body.outcome === "ask") {
          const about = body.reason === "needs_yes" && meaning && before[meaning]
          line("pact", "Pact asked you first", about ? `It always asks before ${about}` : sentence(reasons[body.reason] ?? "it had to"))
        } else if (body.outcome === "allow") {
          // only a helper's clean window allows what Pact doesn't know, and it can't say that such a thing changes nothing
          const clean = body.reason === "ok" && meaning === "unsure" && "nothing of yours is in that window"
          const reason = answered.get(body.action) ? "you said yes" : clean || (reasons[body.reason] ?? "it may")
          line("gate", `Allowed, because ${reason}`)
        } else {
          // their own no is told as theirs, whatever the room said
          const room = body.reason === "declined" && answered.get(body.action) !== false && roomNo.has(body.action)
          const reason = room ? "the group said no" : (reasons[body.reason] ?? "it may not")
          line("gate", `Not allowed, because ${reason}`)
        }
        break
      }
      case "action.answered": {
        answered.set(body.action, body.yes)
        const device = by.as === "person" ? words.device?.(by.device) ?? devices.get(by.device) : undefined
        line("you", body.spoken ? "You said yes out loud" : body.yes ? "You said yes" : "You said no", device && `On ${device}`)
        break
      }
      case "step.heard": {
        if (!body.yes) roomNo.add(body.action)
        const count = body.yes ? words.room?.(body.step) : undefined
        line("other", `The group said ${body.yes ? "yes" : "no"}${count ? `, ${count.yes} of ${count.of}` : ""}`)
        break
      }
      case "action.done": {
        acted = true
        const does = words.deed(body.action)?.does
        const finger = fingers.get(body.action)
        if (finger !== undefined) {
          const pressed = `${whose(finger)} pressed ${does === undefined ? "something" : `“${does}”`}`
          line("other", body.result === "done" ? pressed : `${pressed}, and ${body.result === "failed" ? "it didn't work" : "it may or may not have happened"}`)
          break
        }
        if (!told.has(body.action) && body.result === "done") {
          const look = meanings.get(body.action) === "look"
          if (look && looked.line === lines.length - 1 && looked.does === does) lines[looked.line]!.words = `${does ?? "Pact looked"}, ${++looked.times} times`
          else {
            line("pact", does ?? (look ? "Pact looked" : "Pact did something"))
            if (look) looked = { line: lines.length - 1, times: 1, ...(does !== undefined && { does }) }
          }
          break
        }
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
        if (by.as === "guest") line("other", `${name(by.id)} took control`)
        else line("you", body.why === "touched" ? "You touched the window, so Pact stopped" : body.why === "private" ? "You took over to type something private" : "You took over")
        break
      case "control.returned":
        if (by.as === "guest") line("other", `${name(by.id)} gave control back`)
        else line("you", body.to === undefined ? "You handed back" : `You gave ${words.guest?.(body.to) ?? "someone you let in"} control`)
        break
      case "guest.added":
        here.set(body.guest.id, entry.at)
        break
      case "guest.ended":
        visit(body.guest, entry.at)
        break
      case "action.seconded":
        line("other", `${name(by.id)} said ${body.yes ? "yes as well" : "no"}`)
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
      // a promise: its word, each look and its ending, in the words that were kept with their prints
      case "promise.made":
      case "promise.changed": {
        const said = kept(words.said(body.terms))?.sentence
        if (body.kind === "promise.changed" && body.paused !== undefined) line("you", body.paused ? "You paused the promise" : "You let the promise go on")
        else if (body.kind === "promise.changed" && body.grant !== undefined) line("you", body.budget ? `You changed the promise’s budget to ${MONEY(body.budget)}` : "You took the promise’s budget away", typeof said === "string" ? said : undefined)
        else line(body.kind === "promise.made" ? "pact" : "you", body.kind === "promise.made" ? "Pact gave its word" : "You changed the promise", typeof said === "string" ? said : undefined)
        break
      }
      case "promise.looked": {
        const found = kept(words.said(body.found))
        const text = typeof found?.trouble === "string" ? `couldn't read it: ${found.trouble}` : typeof found?.found === "string" ? found.found : undefined
        line("pact", `Look ${body.n}${text === undefined ? "" : `: ${text}`}`, body.missed ? `Missed ${body.missed} ${body.missed === 1 ? "look" : "looks"} before it` : undefined)
        break
      }
      case "promise.seen": {
        const found = kept(words.said(body.found))
        line("pact", `Seen along the way${typeof found?.found === "string" ? `: ${found.found}` : ""}`, typeof found?.title === "string" ? `Seen while doing: ${found.title}` : undefined)
        break
      }
      case "promise.ended":
        if (body.outcome === "released") line("you", "You released the promise")
        else line("gate", body.outcome === "kept" ? "The promise was kept" : "The promise was broken", words.said(body.why))
        break
      case "pact.closed":
        for (const id of [...here.keys()]) visit(id, entry.at)
        if (body.outcome === "stopped" && by.as === "person") line("you", "You stopped it")
        else if (body.outcome !== "done") line("pact", ended[body.outcome] ?? "The job ended")
        break
    }
  }
  for (const [id, from] of here) {
    if (friends.has(id)) lines.push({ words: `${name(id)} has been watching since ${clock(from)}`, who: "other", at: entries.at(-1)!.at })
  }
  // someone working alone has no witness, so what was done is only claimed
  if (acted) lines.push({ words: "Nobody else has checked it yet", who: "gate", at: entries.at(-1)!.at })
  return lines
}
