// What a button did when Pact pressed it: it only opened the next step, or it did the thing. The next time, on a page
// that looks the same, that says more than the button's name. It is kept only for what books, sends, shares or signs
// in, never for paying, deleting or giving access. It stays on the Mac that saw it: an easing never comes from afar.
import { print } from "../../engine/src/crypto.ts"
import { confirms, meaningOf, receiptsOn } from "../../engine/src/meaning.ts"
import type { Meaning } from "../../engine/src/types.ts"
import type { Pressed } from "./contract.ts"
import type { Control, Sight } from "./hand.ts"
import { placeOf } from "./likes.ts"
import { hideText, privateField, visible } from "./private-fields.ts"
import type { Private } from "./private.ts"

/** page: what the page looked like, so that one that changed is judged afresh. */
export type PressedKept = Omit<Pressed, "on"> & { page: string }
declare module "./private.ts" {
  interface Kinds { pressed: PressedKept }
}

const even = (text: string) => text.normalize("NFKC").replace(/\p{N}+/gu, "#").replace(/\s+/g, " ").trim().toLowerCase()
const pathOf = (url: string | undefined) => { const at = url === undefined ? undefined : URL.parse(url); return at ? even(at.pathname) : "" }

export type Opener = { id: string; page: string; name: string; where: string; meaning: Meaning; before: Pressed["did"] | undefined; /** All that could be pressed or filled in there before, also further down. */ had: Set<string> }

const called = (one: Control) => `${one.role} ${even(one.name)}`

/** The page's own buttons and fields, without its numbers: news and prices may change, what can be pressed may not. */
export function openerOf(store: Private, sight: Sight, control: Control, meaning: Meaning): Opener {
  const where = placeOf(sight.window), name = visible(hideText(control.name)).trim().slice(0, 80)
  const id = print(JSON.stringify([where, pathOf(sight.window.url), control.role, even(control.name), meaning]), "pressed")
  const parts = [...new Set(sight.controls.filter(one => one.role === "button" || one.role === "field").map(called))].sort()
  const page = print(JSON.stringify(parts), "page")
  const kept = store.get("pressed", id)
  return { id, page, name, where, meaning, had: new Set(sight.controls.map(called)), before: kept?.page === page ? kept.did : undefined }
}

/** Only what the window plainly shows counts. A receipt means it acted. A new step that still has to be confirmed, or
 *  a field to fill in, means it only opened. Anything else teaches nothing. */
export function whatItDid(opener: Pick<Opener, "meaning" | "had">, before: Sight, after: Sight): Pressed["did"] | undefined {
  const had = new Set(receiptsOn(before.words))
  if (receiptsOn(after.words).some(line => !had.has(line))) return "acts"
  const fresh = after.controls.filter(one => !opener.had.has(called(one)))
  const field = fresh.some(one => one.role === "field" && !one.search || !!privateField(one))
  const step = fresh.some(one => one.role === "button" && (confirms(one) || ["pay", opener.meaning].includes(meaningOf({ act: "press", app: after.window.bundle, page: [], control: { role: one.role, name: one.name } }).meaning)))
  return field || step ? "opens" : undefined
}

/** Once it acted there, it is taken to act until the page changes. */
export function keepPress(store: Private, { id, page, name, where, before }: Opener, did: Pressed["did"], at: number) {
  store.put("pressed", id, { id, page, name, where, did: before === "acts" ? "acts" : did, at })
}

export const pressesShown = (store: Private): Pressed[] => store.list("pressed").map(({ page: _, ...one }) => one).sort((a, b) => b.at - a.at)
