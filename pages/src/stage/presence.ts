// In front or behind, as the design's "The avatar's home" says. It is only how the layer looks and what it takes
// clicks on. Stopping the work when they touch the page is the service's job.
import type { Question } from "../../../service/src/contract.ts"
import type { Rect } from "./geometry.ts"

export type Presence = {
  front: boolean
  list: boolean
  card: string | null // the question whose card is on the screen, faint when the layer is behind
  asking: string | null // the question there is now
  pointer: [number, number] | null
  keyboard: boolean // the keyboard is on the circle or its line
}

export type Event =
  | { pointer: [number, number] | null }
  | { clicked: "page" | "outside" }
  | { keyboard: boolean }
  | { line: true } | { circle: true } | { escape: true } | { elsewhere: true }
  | { steered: true } | { tookOver: true } | { handedBack: true }
  | { asked: string | null }

export const start: Presence = { front: true, list: false, card: null, asking: null, pointer: null, keyboard: false }

const forward = (state: Presence): Presence => ({ ...state, front: true, card: state.asking })
const back = (state: Presence): Presence => ({ ...state, front: false, list: false })

export function presence(state: Presence, event: Event): Presence {
  if ("pointer" in event) return { ...state, pointer: event.pointer }
  if ("keyboard" in event) return { ...state, keyboard: event.keyboard }
  if ("asked" in event) {
    if (event.asked === state.asking) return state
    return { ...state, asking: event.asked, card: state.front ? event.asked : null }
  }
  if ("clicked" in event) return event.clicked === "page" ? back(state) : { ...forward(state), list: false }
  if ("steered" in event || "tookOver" in event) return back(state)
  if ("handedBack" in event) return forward(state)
  if ("escape" in event || "elsewhere" in event) return state.list ? { ...state, list: false } : state
  return state.front ? { ...state, list: !state.list } : forward(state)
}

const on = (pieces: Rect[], [x, y]: [number, number]) => pieces.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)

/** How the circle shows. "own" is where Pact's own pieces are: pointing at those is not pointing at the page. */
export function look(state: Presence, own: Rect[]): "solid" | "see" | "behind" {
  if (!state.front) return "behind"
  return state.pointer && !state.keyboard && !state.list && !on(own, state.pointer) ? "see" : "solid"
}

export type Pieces = { circle?: Rect; line?: Rect; card?: Rect; list?: Rect; bar?: Rect; guests?: Rect } // guests: who the owner let in, with End

/** Where a click belongs to the layer. Behind, that is only its line, and the bar, which is how they steer, stop and hand back. */
export function clickable(state: Presence, pieces: Pieces): [number, number, number, number][] {
  const taking = state.front ? [pieces.circle, pieces.line, pieces.card, state.list ? pieces.list : undefined, pieces.bar, pieces.guests] : [pieces.line, pieces.bar, pieces.guests]
  return taking.filter((r) => r !== undefined).map((r) => [Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)])
}

/** The short line. "card" is the kind of the question whose card is on the screen. */
export function lineWords(stage: { line: string; mood: string; control: "pact" | "you" | "friend" }, asks: { job: string; kind: Question["kind"] }[], card: Question["kind"] | null): { words: string; needs: boolean } {
  const tasks = new Set(asks.map((ask) => ask.job)).size
  if (tasks > 1) return { words: `${tasks} need you`, needs: true }
  if (tasks === 1) return { words: card === "yes" ? "Waiting for your yes" : card === "open" ? "Waiting for your answer" : card === "yours" ? "Needs you" : "1 needs you", needs: true }
  if (stage.control === "you") return { words: "You’re in control", needs: false }
  return { words: stage.mood === "resting" ? "Ask Pact" : stage.line, needs: false }
}
