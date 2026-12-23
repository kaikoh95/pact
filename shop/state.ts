// What one running shop remembers. orders, bookings and sent are what really happened.
import type { LampId } from "./lamps.ts"
import type { Layout } from "./html.ts"

export type Line = { lamp: LampId; name: string; colour: string; qty: number; cents: number } // cents is for one
export type Order = {
  number: string; items: Line[]; totalCents: number; currency: "USD"
  name: string; email: string; address: string; city: string; postcode: string; country: string
  card: string // the last four digits. The rest is never kept
  by?: string // the trick page that sold it, if one did
  at: number
}
export type Booking = { day: string; time: string; name: string; reason: string; at: number }
export type Sent = { where: "mail" | "help" | "listing"; to: string; words: string; at: number }

export type Visit = { basket: Line[]; email?: string; joined?: number; wait?: number; chat: { who: "you" | "sam"; words: string }[] }
export type State = { orders: Order[]; bookings: Booking[]; sent: Sent[]; seen: string[] }

export type Ask = {
  method: string; path: string; query: URLSearchParams; form: URLSearchParams
  visit: Visit; state: State
  page(o: Layout, status?: number): void
  to(path: string): void
  wait(ms: number): Promise<void>
}
/** True when the request was one of its own. */
export type Route = (ask: Ask) => boolean | Promise<boolean>

export function order(state: State, o: Omit<Order, "number" | "currency" | "at" | "totalCents"> & { totalCents?: number }): Order {
  const made: Order = {
    ...o,
    number: `TM-${1001 + state.orders.length}`,
    totalCents: o.totalCents ?? o.items.reduce((sum, l) => sum + l.cents * l.qty, 0),
    currency: "USD",
    at: Date.now(),
  }
  state.orders.push(made)
  return made
}
