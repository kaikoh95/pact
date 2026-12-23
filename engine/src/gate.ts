// The gate: plain code that says what may be done. The order of its checks matters, and it stops at the first that applies.
import { own, type Deed, type State } from "./state.ts"
import type { Limits, Money, Outcome, Reason, Where } from "./types.ts"

export function decide(state: State, action: string, mine: { limits: Limits; spentCents: number }, now: number): { outcome: Outcome; reason: Reason } {
  const allow = (reason: Reason) => ({ outcome: "allow" as const, reason })
  const ask = (reason: Reason) => ({ outcome: "ask" as const, reason })
  const refuse = (reason: Reason) => ({ outcome: "refuse" as const, reason })
  /** Nothing weighty goes ahead until the record up to here is signed. */
  const proven = (reason: Reason) => (state.sealed ? allow(reason) : refuse("unproven"))

  if (state.status === "closed") return refuse("closed")
  if (state.terms && now >= state.terms.until) return refuse("expired")
  const deed = own(state.deeds, action)
  if (!deed) return refuse("no_grant")
  if (deed.outcome === "allow" || deed.outcome === "refuse") return refuse("already_decided")
  const grant = own(state.grants, deed.action.grant)
  if (!grant || grant.ended || now >= grant.until) return refuse("no_grant")
  if (deed.stopped === "paused" || own(state.passports, grant.to)?.paused) return refuse("paused")
  if (deed.stopped || state.control === "person") return refuse("person_in_control")

  const { limits } = mine
  const { meaning, where, to } = deed.action
  if (limits.off.some(off => isAt(where, off))) return refuse("switched_off")
  if (deed.answer === "no") return refuse("declined")
  if (meaning === "look" || meaning === "harmless") return allow("ok")
  if (meaning === "send") {
    if (limits.messages === "never") return refuse("messages_off")
    if (limits.messages === "draft") return refuse("drafts_only")
  }

  // Anything with a price is paying, whatever else it also is.
  const pays = meaning === "pay" || deed.action.money !== undefined
  const trouble = pays ? money(state, deed, mine) : undefined
  if (trouble === "amount_unclear") return deed.answer ? proven("ok") : ask(trouble)
  if (trouble) return deed.answer === "over" ? proven("ok") : ask(trouble)
  if (deed.answer) return proven("ok")

  const price = deed.action.money?.cents
  if (pays ? price! <= limits.freeCents && limits.freeCents > 0 : ahead()) return proven("allowed_ahead")
  return ask(meaning === "unsure" ? "unsure" : "needs_yes")

  function ahead(): boolean {
    if (meaning === "send" && limits.messages === "people" && to !== undefined && limits.people.some(p => same(p, to))) return true
    // only the weighty things can be freed, and paying never is
    return meaning !== "unsure" && limits.free.some(f => f.what === meaning && now < f.until && (f.where === undefined || isAt(where, f.where)))
  }
}

function money(state: State, deed: Deed, { limits, spentCents }: { limits: Limits; spentCents: number }): "amount_unclear" | "over_limit" | "over_month" | undefined {
  const price = deed.action.money
  if (!price || !amount(price.cents) || price.currency !== limits.currency) return "amount_unclear"
  if (!(price.cents <= limits.oneCents) || overJob(state, deed, price)) return "over_limit"
  if (!amount(spentCents) || !(spentCents + price.cents <= limits.monthCents)) return "over_month"
}

const amount = (cents: number) => Number.isSafeInteger(cents) && cents >= 0

/** A job's own limit is for everything it pays, this included. A payment that may have happened counts. */
function overJob(state: State, deed: Deed, price: Money): boolean {
  const most = own(state.grants, deed.action.grant)?.most
  if (!most) return false
  if (most.currency !== price.currency) return true
  const before = Object.values(state.deeds)
    .filter(d => d.action.grant === deed.action.grant && d.action.id !== deed.action.id && d.outcome === "allow" && d.result !== "failed")
    .reduce((sum, d) => sum + (d.action.money?.cents ?? 0), 0)
  return !(before + price.cents <= most.cents)
}

const same = (a: string, b: string) => a.trim() !== "" && a.normalize("NFKC").trim().toLowerCase() === b.normalize("NFKC").trim().toLowerCase()

/** A host name as a person might have typed it. */
const host = (name: string) => name.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, "").replace(/\.+$/, "").replace(/^www\./, "")

/** This app, or this site, or a longer host name ending in it. */
function isAt(where: Where, name: string): boolean {
  const wanted = host(name)
  if (wanted === "") return false
  if (where.app.toLowerCase() === wanted) return true
  const site = where.site === undefined ? "" : host(where.site)
  return site === wanted || site.endsWith(`.${wanted}`)
}
