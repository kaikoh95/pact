// What Pact asks before, as the limits are now, in words. It says what the gate does (gate.ts): change them together.
import { written } from "./money.ts"
import type { Limits, Weighty } from "./types.ts"

/** words: "Paying more than $50.00". will: the same after "I'll ask before I". */
export type Asked = { what: Weighty; words: string; will: string }

const DOES: [Weighty, string, string][] = [["pay", "Paying", "pay"], ["book", "Booking", "book"], ["send", "Sending", "send"], ["delete", "Deleting", "delete"], ["share", "Sharing", "share"], ["sign_in", "Signing in", "sign in"]]
const listed = (names: string[]) => new Intl.ListFormat("en-GB").format(names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} others`] : names)

export function asks(limits: Limits, now: number): Asked[] {
  return DOES.flatMap(([what, doing, does]) => {
    let but = ""
    if (what === "pay") {
      // nothing is paid unasked above any of the limits
      const most = Math.min(limits.freeCents, limits.oneCents, limits.monthCents, limits.second?.cents ?? Infinity)
      if (most > 0) but = ` more than ${written({ cents: most, currency: limits.currency }, limits.currency)}`
    } else {
      // Pact sends nothing then, so there is nothing to ask
      if (what === "send" && (limits.messages === "draft" || limits.messages === "never")) return []
      const ahead = limits.free.filter(rule => rule.what === what && now < rule.until)
      if (ahead.some(rule => rule.where === undefined)) return []
      const people = what === "send" && limits.messages === "people" ? limits.people : []
      const places = [...new Set(ahead.map(rule => rule.where!))]
      if (people.length) but = ` to anyone but ${listed(people)}`
      if (places.length) but += people.length ? `, except on ${listed(places)}` : ` anywhere but ${listed(places)}`
    }
    return [{ what, words: doing + but, will: does + but }]
  })
}
