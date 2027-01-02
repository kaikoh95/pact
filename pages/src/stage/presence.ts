import type { Question } from "../../../service/src/contract.ts"
import type { Rect } from "./geometry.ts"

export type Presence = {
  front: boolean
  list: boolean
  card: string | null
  asking: string | null
  pointer: [number, number] | null
  keyboard: boolean
}

export type Event =
  | { pointer: [number, number] | null }
  | { clicked: "page" | "outside" }
  | { keyboard: boolean }
  | { line: true } | { circle: true } | { escape: true } | { elsewhere: true }
  | { tookOver: true } | { handedBack: true }
  | { asked: string | null }
  | { summoned: boolean }

export const start: Presence = { front: true, list: false, card: null, asking: null, pointer: null, keyboard: false }

const forward = (state: Presence): Presence => ({ ...state, front: true, card: state.asking })
const back = (state: Presence): Presence => ({ ...state, front: false, list: false })

/** The box that had the keyboard goes with the list, and a page isn't told of that. */
export function presence(state: Presence, event: Event): Presence {
  const next = after(state, event)
  return state.list && !next.list ? { ...next, keyboard: false } : next
}

function after(state: Presence, event: Event): Presence {
  if ("pointer" in event) return { ...state, pointer: event.pointer }
  if ("keyboard" in event) return { ...state, keyboard: event.keyboard }
  if ("asked" in event) {
    if (event.asked === state.asking) return state
    return { ...state, asking: event.asked, card: state.front ? event.asked : null }
  }
  if ("clicked" in event) return event.clicked === "page" ? back(state) : { ...forward(state), list: false }
  if ("summoned" in event) return event.summoned ? { ...forward(state), list: true } : { ...state, list: false }
  if ("tookOver" in event) return back(state)
  if ("handedBack" in event) return forward(state)
  if ("escape" in event || "elsewhere" in event) return state.list ? { ...state, list: false } : state
  return state.front ? { ...state, list: !state.list } : { ...forward(state), list: true }
}

const on = (pieces: Rect[], [x, y]: [number, number]) => pieces.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)

/** Solid while Pact works. Only while the person has the screen is it see-through, and solid again under their pointer. */
export function look(state: Presence, own: Rect[], control: "pact" | "you" | "friend" | undefined): "solid" | "see" | "behind" {
  if (control === "pact" || state.keyboard || state.list || (state.pointer && on(own, state.pointer))) return "solid"
  return state.front ? "see" : "behind"
}

export type Pieces = { circle?: Rect; line?: Rect; card?: Rect; list?: Rect; guests?: Rect }

export function clickable(state: Presence, pieces: Pieces): [number, number, number, number][] {
  const taking = state.front ? [pieces.circle, pieces.line, pieces.card, state.list ? pieces.list : undefined, pieces.guests] : [pieces.circle, pieces.line, pieces.guests]
  return taking.filter((r) => r !== undefined).map((r) => [Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)])
}

export function lineWords(stage: { line: string; counts?: boolean; control: "pact" | "you" | "friend" }, asks: { job: string; kind: Question["kind"] }[], card: Question["kind"] | null): { words: string; needs: boolean } {
  const tasks = new Set(asks.map((ask) => ask.job)).size
  if (tasks > 1) return { words: `${tasks} need you`, needs: true }
  if (tasks === 1) return { words: card === "yes" ? "Waiting for your yes" : card === "open" ? "Waiting for your answer" : card === "yours" ? "Needs you" : "1 needs you", needs: true }
  if (stage.counts) return { words: stage.line, needs: false }
  if (stage.control === "you") return { words: "You’re in control", needs: false }
  return { words: stage.line, needs: false }
}
