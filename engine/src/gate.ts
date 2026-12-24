// The gate: plain code that says what may be done. The order of its checks matters, and it stops at the first that applies.
import { messagePlaces } from "./messaging.ts"
import { spokenCovers } from "./spoken.ts"
import { controller, overJob, own, paused, standing, type Deed, type State } from "./state.ts"
import type { Action, Grant, Limits, Outcome, Reason, Where } from "./types.ts"

export function decide(state: State, action: string, mine: { limits: Limits; spentCents: number | null }, now: number): { outcome: Outcome; reason: Reason; also?: "month_unknown" } {
  const allow = (reason: Reason) => ({ outcome: "allow" as const, reason })
  const ask = (reason: Reason) => ({ outcome: "ask" as const, reason })
  const refuse = (reason: Reason) => ({ outcome: "refuse" as const, reason })
  /** Nothing weighty goes ahead until the record up to here is signed. */
  const proven = (reason: Reason) => {
    // asked whether the unknown total is all right, and not answered: the rules allow nothing before it is, known since or not
    if (state.deeds[action]!.reason === "month_unknown" && !state.deeds[action]!.knewUnknown) return ask("month_unknown")
    return state.sealed ? allow(reason) : refuse("unproven")
  }

  if (state.status === "closed") return refuse("closed")
  if (state.terms && now >= state.terms.until) return refuse("expired")
  const deed = own(state.deeds, action)
  if (!deed) return refuse("no_grant")
  if (deed.outcome === "allow" || deed.outcome === "refuse") return refuse("already_decided")
  const grant = own(state.grants, deed.action.grant)
  if (!standing(state, grant, now)) return refuse("no_grant")
  if (deed.stopped === "paused" || paused(state, grant)) return refuse("paused")
  if (deed.stopped || state.control !== controller(state, grant)) return refuse("person_in_control")

  const { limits } = mine
  const { meaning, where, to, owes } = deed.action
  const off = placeOff(where, limits)
  if (off) return refuse(off)
  if (deed.answer === "no" || Object.values(deed.seconds ?? {}).includes(false)) return refuse("declined")
  const part = grant.part && partLine(grant.part, deed.action)
  if (part) return part === "ok" ? allow("ok") : refuse(part)
  if ((meaning === "look" || meaning === "harmless") && owes === undefined) return allow("ok")
  if (meaning === "send") {
    if (limits.messages === "never") return refuse("messages_off")
    if (limits.messages === "draft") return refuse("drafts_only")
  }

  // Anything with a price is paying, whatever else it also is.
  const pays = meaning === "pay" || deed.action.money !== undefined || owes !== undefined

  // The room is asked first, before any limit. Their own yes may already be there, and counts only once the room's is.
  if (deed.action.step !== undefined) {
    // the question they press on has to say what that press will have covered
    if (deed.heard === undefined) return { ...ask("needs_group"), ...(pays && mine.spentCents === null && { also: "month_unknown" as const }) }
    if (!deed.heard) return refuse("declined")
  }
  const trouble = pays ? money(state, deed, mine) : undefined
  const price = deed.action.money?.cents
  // Above what they chose, or where nobody can tell, someone they trust says yes as well. Once asked for, it stays.
  const second = deed.second || (pays && limits.second !== undefined && (trouble === "amount_unclear" || !(price! <= limits.second.cents)))

  if (deed.answer) {
    // A yes that was heard counts only for what they chose, and never where a question is about something unusual.
    if (deed.spoken && (second || trouble !== undefined || !spokenCovers(limits.spoken, deed, limits.currency, overJob(state, deed)))) return ask("needs_press")
    if (deed.answer !== "over") {
      // where the question said that the amount or the month's total isn't known, a plain yes is to that
      if (trouble === "month_unknown" && !deed.knewUnknown) return ask(trouble)
      if (trouble && trouble !== "amount_unclear" && trouble !== "month_unknown") return ask(trouble)
      // a plain yes to "over your limit" isn't a yes to going over it, even if the limit has been raised since
      if (deed.reason === "over_limit" || deed.reason === "over_month") return ask(deed.reason)
      // a job's limit in the price's own money still counts when the person's limits are in another
      if (trouble && deed.reason !== "amount_unclear" && grant.most?.currency === deed.action.money?.currency && overJob(state, deed)) return ask("over_limit")
    }
    const trusted = Object.entries(deed.seconds ?? {}).some(([id, yes]) => yes && own(state.guests, id)?.key === limits.second?.key)
    return second && !trusted ? ask("needs_second") : proven("ok")
  }

  if (trouble) return ask(trouble)
  // Nothing allowed ahead covers a friend's finger, nor anything that needs a second yes.
  const friend = own(state.guests, grant.to) !== undefined
  if (!friend && !second && (pays ? owes === undefined && price! <= limits.freeCents && limits.freeCents > 0 : ahead())) return proven("allowed_ahead")
  return ask(meaning === "unsure" ? "unsure" : "needs_yes")

  function ahead(): boolean {
    if (meaning === "send" && limits.messages === "people" && to !== undefined && limits.people.some(p => same(p, to))) return true
    // only the weighty things can be freed, and paying never is
    return meaning !== "unsure" && limits.free.some(f => f.what === meaning && now < f.until && (f.where === undefined || isAt(where, f.where)))
  }
}

/** What a job that is somebody's part settles before any limit of the helper's: allowed, refused, or nothing, and then
 *  the lines after it decide. Without `only` it is the clean window, which has nothing of anyone's: there what can't be
 *  undone stays with the person who asked, and what is unclear is allowed. */
export function partLine(part: NonNullable<Grant["part"]>, { meaning, where, money, owes }: Action): "ok" | "for_asker" | "outside" | undefined {
  if (part.only) return part.only.some(name => isAt(where, name, true)) ? undefined : "outside"
  if (where.app.toLowerCase() !== "pact.clean") return "outside"
  const free = money === undefined && owes === undefined && (meaning === "look" || meaning === "harmless" || meaning === "unsure")
  return free ? "ok" : "for_asker"
}

/** Why nothing at all is done there, looking included, and nothing of it goes to an AI. */
export function placeOff(where: Where, { off, messages }: Pick<Limits, "off" | "messages">): "switched_off" | "messages_off" | undefined {
  if (off.some(name => isAt(where, name))) return "switched_off"
  if (messages === "never" && messagePlaces.some(name => isAt(where, name))) return "messages_off"
}

/** spentCents: null when the month's total isn't known. */
function money(state: State, deed: Deed, { limits, spentCents }: { limits: Limits; spentCents: number | null }): "amount_unclear" | "over_limit" | "month_unknown" | "over_month" | undefined {
  const price = deed.action.money
  if (!price || !amount(price.cents) || price.currency !== limits.currency) return "amount_unclear"
  if (!(price.cents <= limits.oneCents) || overJob(state, deed)) return "over_limit"
  if (spentCents === null) return "month_unknown"
  if (!amount(spentCents) || !(spentCents + price.cents <= limits.monthCents)) return "over_month"
}

const amount = (cents: number) => Number.isSafeInteger(cents) && cents >= 0

const same = (a: string, b: string) => a.trim() !== "" && a.normalize("NFKC").trim().toLowerCase() === b.normalize("NFKC").trim().toLowerCase()

/** A host name as a person might have typed it. */
const host = (name: string) => name.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, "").replace(/\.+$/, "").replace(/^www\./, "")

/** This app, or this site, or a longer host name ending in it. whole: a bare ending such as "com", which is also what
 *  "www.com" comes to, has no longer names under it. That is for what a place allows. What it forbids may be an ending. */
function isAt(where: Where, name: string, whole = false): boolean {
  const wanted = host(name)
  if (wanted === "") return false
  if (where.app.toLowerCase() === wanted) return true
  const site = where.site === undefined ? "" : host(where.site)
  return site === wanted || ((!whole || wanted.includes(".")) && site.endsWith(`.${wanted}`))
}
