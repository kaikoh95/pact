// The clipboard goes straight through: never kept, logged or said to anyone here.
import { setTimeout as sleep } from "node:timers/promises"
import type { Commands, Finger } from "./contract.ts"
import type { Did, Do } from "./hand.ts"
import type { Hands } from "./hands.ts"
import { Sorry } from "./line.ts"
import { privateNames } from "./private-fields.ts"
import type { Seen } from "./viewing.ts"

const bad = () => new Sorry("Pact couldn't use that. Check what you entered and try again.")
const CHANGED = "The window has changed there since that picture. This is how it looks now."
const SCREEN_CHANGED = "The screen has changed there since that picture. This is how it looks now."
const PRIVATE = "Pact couldn't type into that private field. Tap it in the picture and try again."
const NO_WITH = "Shift, Cmd and the like with a click work only where you see the whole screen."
const PROMPT = "That prompt is your Mac's own, outside this window. Open Your Mac to answer it."
const SCREEN = "Your Mac's screen didn't take that. Tap the field in the picture and try again."
const NO_COPY = "Pact couldn't copy from your Mac. Try again."
const NO_PASTE = "Pact couldn't paste to your Mac. Try again."
const MOST_COPIED = 200_000
const STILL = 0.006 // of the picture: a mouse that moved less was only pressed
const COPIES = 250 // ms an app gets to put what was copied on the clipboard
const LOCKED = "Your Mac's locked screen didn't take that. Try again, or unlock it at your Mac."
const ONLY_TYPING = "Your Mac's locked screen takes only what you type, Delete and Return."
// One key as the hands take it (mac/Sources/Hand/Shortcut.swift).
const KEY = /^((cmd|ctrl|alt|shift)\+){0,4}(return|tab|space|escape|backspace|forwarddelete|arrow(up|down|left|right)|pageup|pagedown|home|end|f([1-9]|1[0-2])|[a-z0-9]|[-=[\]\\;',./`])$/
const WITH = /^((cmd|ctrl|alt|shift)(\+(?=.)|$)){0,4}$/
const share = (value: unknown, least = 0): number => {
  if (typeof value !== "number" || !(value >= least && value <= 1)) throw bad()
  return value
}
const spot = (value: unknown, least = 0): [number, number] => {
  if (!Array.isArray(value) || value.length !== 2) throw bad()
  return [share(value[0], least), share(value[1], least)]
}

type At = { picture: Seen["picture"]; window: number }

export function openFingers(o: { hands: Hands; jobs: {
    /** What their picture shows, which is what their finger reaches. */
    seen(job: string): Seen
    holds(job: string): boolean
    /** Their hand is on the Mac from afar, whichever way. */
    used?(job: string, how: "move" | "use"): void
    note?(job: string, words: string): void
  } }) {
  const queues = new Map<string, Promise<unknown>>()
  const scrolls = new Map<string, { from: string; by: [number, number]; done: Promise<unknown> }>()
  function inTurn<T>(job: unknown, work: (at: At) => Promise<T>, how: "move" | "use" | "nothing" = "use"): Promise<T> {
    if (typeof job !== "string" || job.length > 100) throw bad()
    const mine = async () => {
      // Looked at when its turn comes: they may have given it back while it waited.
      if (!o.jobs.holds(job)) throw new Sorry("Take over first.")
      const { picture, window } = o.jobs.seen(job)
      if (picture === "nothing" || window === undefined) throw new Sorry("There is nothing of this job to use just now.")
      if (how !== "nothing") o.jobs.used?.(job, how)
      return work({ picture, window })
    }
    scrolls.delete(job)
    const done = (queues.get(job) ?? Promise.resolve()).then(mine, mine)
    const last: Promise<void> = done.then(() => forget(), () => forget())
    const forget = () => void (queues.get(job) === last && queues.delete(job))
    queues.set(job, last)
    return done
  }

  const did = (answer: Did) => {
    if (answer.did) return
    throw new Sorry(answer.why === "gone" ? CHANGED : answer.why === "locked" ? "Your Mac is locked."
      : answer.why === "secret" ? "That prompt is your Mac's own. Open Your Mac to answer it." : "Your Mac couldn't do that there.")
  }

  /** What is typed there may be a password: nothing here holds it. */
  async function screen(what: Do["screen"][0]) {
    const answer = await o.hands.ask("screen", what).catch(() => undefined)
    if (!answer?.did) throw new Sorry(answer?.why === "locked" ? "Your Mac is locked." : answer?.why === "gone" ? SCREEN_CHANGED : answer?.why === "theirs" ? "Your Mac was being used just then, so that stopped. Try again." : "Your Mac's screen didn't take that. Try again.")
  }

  /** What is typed there is a password: no error, log or answer of this holds it. */
  async function unlock(what: Do["unlock"][0]) {
    const answer = await o.hands.ask("unlock", what).catch(() => undefined)
    if (!answer?.did) throw new Sorry(LOCKED)
  }

  function read(finger: Finger) {
    const one = Object(finger) as Record<string, unknown>
    const kind = (["tap", "hold", "drag", "scroll"] as const).find((name) => name in one)
    if (!kind) throw bad()
    const from = spot(one[kind])
    const to = kind === "drag" ? spot(one.to) : undefined
    const by = kind === "scroll" ? spot(one.by, -1) : undefined
    if (one.again !== undefined && one.again !== true) throw bad()
    return { kind, from, to, by, again: one.again === true }
  }

  async function act({ picture, window }: At, { kind, from, to, by, again }: ReturnType<typeof read>, seen: number | undefined) {
    if (picture === "lock") return kind === "tap" && !again ? unlock({ at: from }) : undefined
    if (picture === "screen") {
      if (by) return screen({ at: from, by })
      if (seen === undefined) throw new Sorry(SCREEN_CHANGED)
      return screen({ at: from, ...(to && { to }), ...(kind === "hold" && { right: true as const }), ...(again && { again: true as const }), seen })
    }
    const found = (await o.hands.ask("windows", {})).windows.find((w) => w.id === window)
    if (!found) throw new Sorry("This job has no window open.")
    const [, , width, height] = found.frame
    const at = ([x, y]: [number, number]): [number, number] => [Math.round(x * width), Math.round(y * height)]
    // A finger moves shares of the picture; the hands count both ways in window heights.
    if (by) return did(await o.hands.ask("scroll", { window, at: at(from), by: [Math.round((by[0] * width * 10_000) / height) / 10_000, by[1]] }))
    if (seen === undefined) throw new Sorry(CHANGED)
    if (to) return did(await o.hands.ask("drag", { window, from: at(from), to: at(to), seen }))
    did(await o.hands.ask("point", { window, at: at(from), ...(again && { again: true as const }), ...(kind === "hold" && { right: true }), seen }))
  }

  type Press = { at: [number, number]; right: boolean; again: boolean; seen: number | undefined; window: number }
  const presses = new Map<string, Press>() // where only a window is shown, a press waits to be lifted, and is then one tap or one drag

  function moused(finger: Finger) {
    const one = Object(finger) as Record<string, unknown>
    const kind = (["move", "press", "lift", "leave"] as const).find((name) => name in one)
    if (!kind) return
    // A friend's finger is weighed by its tap, hold or drag: one that is also a mouse would land somewhere else.
    if (["tap", "hold", "drag"].some((name) => name in one)) throw bad()
    const { right, times, with: held, saw } = one
    if ((right !== undefined && right !== true) || (times !== undefined && times !== 1 && times !== 2 && times !== 3) || (held !== undefined && (typeof held !== "string" || !WITH.test(held)))
      || (saw !== undefined && (typeof saw !== "string" || saw.length > 40))) throw bad()
    return { act: kind, at: spot(one[kind]), ...(right && { right }), ...(times && { times }), ...(held && { with: held }), ...(saw !== undefined && { saw }) } as Do["mouse"][0]
  }

  async function mouse(job: string, at: At, what: Do["mouse"][0], seen: number | undefined) {
    if (at.picture === "lock") return what.act === "press" ? unlock({ at: what.at }) : undefined
    if (at.picture === "screen") {
      const answer = await o.hands.ask("mouse", what)
      if (!answer.did) throw new Sorry(answer.why === "locked" ? "Your Mac is locked." : "Your Mac's screen didn't take that. Try again.")
      return answer.cursor && { cursor: answer.cursor }
    }
    if (what.act === "press") {
      if (what.with) throw new Sorry(NO_WITH)
      return void presses.set(job, { at: what.at, right: what.right === true, again: (what.times ?? 1) > 1, seen, window: at.window })
    }
    const from = presses.get(job)
    if (what.act !== "lift" || !from) return
    presses.delete(job)
    if (from.window !== at.window) throw new Sorry(CHANGED)
    const far = Math.hypot(what.at[0] - from.at[0], what.at[1] - from.at[1]) > STILL && !from.right
    await act(at, { kind: far ? "drag" : from.right ? "hold" : "tap", from: from.at, to: far ? what.at : undefined, by: undefined, again: from.again && !far }, from.seen)
  }

  return {
    async touch({ job, finger }: Commands["touch"][0], seen?: number): Promise<Commands["touch"][1]> {
      const pointed = "scroll" in Object(finger) ? undefined : moused(finger)
      if (pointed) return inTurn(job, (at) => mouse(job, at, pointed, seen), pointed.act === "move" ? "move" : pointed.act === "leave" ? "nothing" : "use")
      const what = read(finger)
      if (!what.by) return void (await inTurn(job, (at) => act(at, what, seen)))
      const from = String(what.from), waiting = scrolls.get(job)
      if (waiting?.from === from) {
        waiting.by[0] += what.by[0]
        waiting.by[1] += what.by[1]
        return void (await waiting.done)
      }
      const by = what.by
      const done = inTurn(job, (at) => {
        if (scrolls.get(job)?.by === by) scrolls.delete(job)
        return act(at, what, seen)
      })
      scrolls.set(job, { from, by, done })
      await done
    },

    async keys({ job, back = 0, words = "", key }: Commands["keys"][0]) {
      const pressed = key === "Return" ? "return" : key
      if (!Number.isSafeInteger(back) || back < 0 || back > 1000 || typeof words !== "string" || words.length > 10_000 || (pressed !== undefined && (typeof pressed !== "string" || !KEY.test(pressed)))) throw bad()
      await inTurn(job, async ({ picture, window }) => {
        if (picture === "lock") {
          const one = pressed === "return" || pressed === "backspace" ? pressed : undefined
          if (pressed && !one) throw new Sorry(ONLY_TYPING)
          for (let i = 0; i < back; i++) await unlock({ keys: "backspace" })
          if (words) await unlock({ words })
          if (one) await unlock({ keys: one })
          return
        }
        if (picture === "screen") {
          for (let i = 0; i < back; i++) await screen({ keys: "backspace" })
          if (words) await screen({ words })
          if (pressed) await screen({ keys: pressed })
          return
        }
        for (let i = 0; i < back; i++) did(await o.hands.ask("keys", { window, keys: "backspace" }))
        if (words) did(await o.hands.ask("type", { window, words }))
        if (pressed) did(await o.hands.ask("keys", { window, keys: pressed }))
      })
    },

    /** The words go to the hands and nowhere else: no error, log or answer of this holds them. */
    async enter({ job, what, words }: Commands["enter"][0]) {
      if (!["password", "card", "code", "check"].includes(what) || typeof words !== "string" || !words || words.length > 200) throw bad()
      await inTurn(job, async ({ picture, window }) => {
        if (picture === "lock") return unlock({ password: words })
        if (picture === "screen") {
          const typed = await o.hands.ask("screen", { words }).catch(() => undefined)
          if (!typed?.did) throw new Sorry(SCREEN)
          return
        }
        const answer = await o.hands.ask("type", { window, words, secret: true, blank: privateNames }).catch(() => undefined)
        if (!answer?.did) throw new Sorry(answer?.why === "gone" ? PROMPT : PRIVATE)
      })
    },

    async copy({ job }: Commands["copy"][0]): Promise<Commands["copy"][1]> {
      return inTurn(job, async ({ picture }) => {
        if (picture === "lock") throw new Sorry("Your Mac is locked.")
        await sleep(COPIES)
        const got = await o.hands.ask("clipGet", {}).catch(() => undefined)
        if (typeof got?.text !== "string") throw new Sorry(NO_COPY)
        if (got.text.length > MOST_COPIED) throw new Sorry("That is too much to copy across at once.")
        if (got.text) o.jobs.note?.(job, "You copied from your Mac")
        return { text: got.text }
      })
    },

    async paste({ job, text }: Commands["paste"][0]) {
      if (typeof text !== "string" || !text) throw new Sorry("There is no text to paste.")
      if (text.length > MOST_COPIED) throw new Sorry("That is too much to paste across at once.")
      await inTurn(job, async ({ picture, window }) => {
        if (picture === "lock") throw new Sorry("Your Mac is locked.")
        const set = await o.hands.ask("clipSet", { text }).then(() => true, () => false)
        if (!set) throw new Sorry(NO_PASTE)
        const pasted = await (picture === "screen" ? o.hands.ask("screen", { keys: "cmd+v" }) : o.hands.ask("keys", { window, keys: "cmd+v" })).catch(() => undefined)
        if (!pasted?.did) throw new Sorry("It is on your Mac's clipboard, but Pact couldn't press Paste there. Tap where it should go and try again.")
        o.jobs.note?.(job, "You pasted to your Mac")
      })
    },
  }
}
