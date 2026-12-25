// From a finger on the live picture, the phone's keyboard or its private field to the Mac's hands. Only while the
// person is in control, one at a time for each job, in the order they came. And their clipboard, to the Mac and from
// it: text that goes straight through, and is never kept, logged or said to anyone here.
import { setTimeout as sleep } from "node:timers/promises"
import type { Commands, Finger } from "./contract.ts"
import { LOCK_SCREEN, type Did, type Do } from "./hand.ts"
import type { Hands } from "./hands.ts"
import type { Jobs } from "./jobs.ts"
import { Sorry } from "./line.ts"
import { privateNames } from "./private-fields.ts"
import { YOUR_MAC } from "./reach.ts"

const bad = () => new Sorry("Pact couldn't use that. Check what you entered and try again.")
const CHANGED = "The window has changed there since that picture. This is how it looks now."
const PRIVATE = "Pact couldn't type into that private field. Tap it in the picture and try again."
const PROMPT = "That prompt is your Mac's own, outside this window. Switch to Whole screen, tap its field there and try again."
const SCREEN = "Your Mac's screen didn't take that. Tap the field in the picture and try again."
const NO_COPY = "Pact couldn't copy from your Mac. Try again."
const NO_PASTE = "Pact couldn't paste to your Mac. Try again."
const WHOLE = -1 // stands for the whole screen in here. No window has this number, and it is never sent
const MOST_COPIED = 200_000 // letters of the clipboard that go through at once
const COPIES = 250 // ms an app gets to put what was copied on the clipboard
const LOCKED = "Your Mac's locked screen didn't take that. Try again, or unlock it at your Mac."
const ONLY_TYPING = "Your Mac's locked screen takes only what you type, Delete and Return."
// One key as the hands take it (mac/Sources/Hand/Shortcut.swift), with at most each of the four held.
const KEY = /^((cmd|ctrl|alt|shift)\+){0,4}(return|tab|space|escape|backspace|forwarddelete|arrow(up|down|left|right)|pageup|pagedown|home|end|f([1-9]|1[0-2])|[a-z0-9]|[-=[\]\\;',./`])$/
const share = (value: unknown, least = 0): number => {
  if (typeof value !== "number" || !(value >= least && value <= 1)) throw bad()
  return value
}
const spot = (value: unknown, least = 0): [number, number] => {
  if (!Array.isArray(value) || value.length !== 2) throw bad()
  return [share(value[0], least), share(value[1], least)]
}

/** `mac`: these are the person's own fingers, which also reach their Mac's whole screen with no job (YOUR_MAC). A friend's have none. */
export function openFingers(o: { hands: Hands; jobs: Pick<Jobs, "window" | "holds"> & Partial<Pick<Jobs, "unlocking" | "whole" | "note">>; mac?: { locked(): boolean }; queues?: Map<string, Promise<unknown>> }) {
  const queues = o.queues ?? new Map<string, Promise<unknown>>() // the last of each job's line, while it has one
  // A scroll that waits for its turn and is last in its job's line: the next one at the same place is added to it.
  const scrolls = new Map<string, { from: string; by: [number, number]; done: Promise<unknown> }>()
  function inTurn<T>(job: unknown, work: (window: number) => Promise<T>): Promise<T> {
    if (typeof job !== "string" || job.length > 100) throw bad()
    const mine = async () => {
      // Their own Mac with no job: nothing to take over, and it is the locked screen or the whole one, as it is now.
      if (job === YOUR_MAC && o.mac) return work(o.mac.locked() ? LOCK_SCREEN : WHOLE)
      // Looked at when its turn comes: they may have given it back while it waited.
      if (!o.jobs.holds(job)) throw new Sorry("Take over first.")
      // While they unlock the Mac, what they touch is its locked screen, whatever window the job has.
      // And once they have switched to the whole screen, it is that.
      const window = o.jobs.unlocking?.(job) ? LOCK_SCREEN : o.jobs.whole?.(job) ? WHOLE : o.jobs.window(job)
      if (window === undefined) throw new Sorry("This job has no window open.")
      return work(window)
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
      : answer.why === "secret" ? "That prompt is your Mac's own. Switch to Whole screen to use it." : "Your Mac couldn't do that there.")
  }

  /** On the whole screen, as their own hand at the Mac. What is typed there may be a password: nothing here holds it. */
  async function screen(what: Do["screen"][0]) {
    const answer = await o.hands.ask("screen", what).catch(() => undefined)
    if (!answer?.did) throw new Sorry(answer?.why === "locked" ? "Your Mac is locked." : "Your Mac's screen didn't take that. Try again.")
  }

  /** On the locked screen. What is typed there is a password: no error, log or answer of this holds it. */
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

  async function act(window: number, { kind, from, to, by, again }: ReturnType<typeof read>, seen: number | undefined) {
    // A tap is all a locked screen needs, and the second of two taps has already been one.
    if (window === LOCK_SCREEN) return kind === "tap" && !again ? unlock({ at: from }) : undefined
    // The whole screen takes every gesture, in shares of itself.
    if (window === WHOLE) return screen({ at: from, ...(to && { to }), ...(by && { by }), ...(kind === "hold" && { right: true as const }), ...(again && { again: true as const }) })
    const found = (await o.hands.ask("windows", {})).windows.find((w) => w.id === window)
    if (!found) throw new Sorry("This job has no window open.")
    const [, , width, height] = found.frame
    const at = ([x, y]: [number, number]): [number, number] => [Math.round(x * width), Math.round(y * height)]
    // A finger moves shares of the picture; the hands count both ways in window heights.
    if (by) return did(await o.hands.ask("scroll", { window, at: at(from), by: [Math.round((by[0] * width * 10_000) / height) / 10_000, by[1]] }))
    // What they saw is what they meant: without knowing which picture that was, nothing is done.
    if (seen === undefined) throw new Sorry(CHANGED)
    if (to) return did(await o.hands.ask("drag", { window, from: at(from), to: at(to), seen }))
    did(await o.hands.ask("point", { window, at: at(from), ...(again && { again: true as const }), ...(kind === "hold" && { right: true }), seen }))
  }

  return {
    async touch({ job, finger }: Commands["touch"][0], seen?: number) {
      const what = read(finger)
      if (!what.by) return void (await inTurn(job, (window) => act(window, what, seen)))
      const from = String(what.from), waiting = scrolls.get(job)
      if (waiting?.from === from) {
        waiting.by[0] += what.by[0]
        waiting.by[1] += what.by[1]
        return void (await waiting.done)
      }
      const by = what.by
      const done = inTurn(job, (window) => {
        // Under way: what comes now waits for the next one.
        if (scrolls.get(job)?.by === by) scrolls.delete(job)
        return act(window, what, seen)
      })
      scrolls.set(job, { from, by, done })
      await done
    },

    async keys({ job, back = 0, words = "", key }: Commands["keys"][0]) {
      const pressed = key === "Return" ? "return" : key
      if (!Number.isSafeInteger(back) || back < 0 || back > 1000 || typeof words !== "string" || words.length > 10_000 || (pressed !== undefined && (typeof pressed !== "string" || !KEY.test(pressed)))) throw bad()
      await inTurn(job, async (window) => {
        if (window === LOCK_SCREEN) {
          const one = pressed === "return" || pressed === "backspace" ? pressed : undefined
          if (pressed && !one) throw new Sorry(ONLY_TYPING)
          for (let i = 0; i < back; i++) await unlock({ keys: "backspace" })
          if (words) await unlock({ words })
          if (one) await unlock({ keys: one })
          return
        }
        if (window === WHOLE) {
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
      await inTurn(job, async (window) => {
        // Their Mac's password goes in and is sent, as when it is typed at the Mac.
        if (window === LOCK_SCREEN) return unlock({ password: words })
        // On the whole screen it goes where the caret is, as keys: a prompt of the Mac's own names no field to check.
        if (window === WHOLE) {
          const typed = await o.hands.ask("screen", { words }).catch(() => undefined)
          if (!typed?.did) throw new Sorry(SCREEN)
          return
        }
        const answer = await o.hands.ask("type", { window, words, secret: true, blank: privateNames }).catch(() => undefined)
        // covered: one of the Mac's own prompts lies over the window, and the field is likely in that
        if (!answer?.did) throw new Sorry(answer?.why === "covered" ? PROMPT : PRIVATE)
      })
    },

    /** What is on the Mac's clipboard, as text, for their own device. It waits its turn behind the ⌘C that came before it. */
    async copy({ job }: Commands["copy"][0]): Promise<Commands["copy"][1]> {
      return inTurn(job, async (window) => {
        if (window === LOCK_SCREEN) throw new Sorry("Your Mac is locked.")
        await sleep(COPIES)
        const got = await o.hands.ask("clipGet", {}).catch(() => undefined)
        if (typeof got?.text !== "string") throw new Sorry(NO_COPY)
        if (got.text.length > MOST_COPIED) throw new Sorry("That is too much to copy across at once.")
        if (got.text) o.jobs.note?.(job, "You copied from your Mac")
        return { text: got.text }
      })
    },

    /** Their device's clipboard, as text, to the Mac's, and then ⌘V where they are. */
    async paste({ job, text }: Commands["paste"][0]) {
      if (typeof text !== "string" || !text) throw new Sorry("There is no text to paste.")
      if (text.length > MOST_COPIED) throw new Sorry("That is too much to paste across at once.")
      await inTurn(job, async (window) => {
        if (window === LOCK_SCREEN) throw new Sorry("Your Mac is locked.")
        const set = await o.hands.ask("clipSet", { text }).then(() => true, () => false)
        if (!set) throw new Sorry(NO_PASTE)
        const pasted = await (window === WHOLE ? o.hands.ask("screen", { keys: "cmd+v" }) : o.hands.ask("keys", { window, keys: "cmd+v" })).catch(() => undefined)
        if (!pasted?.did) throw new Sorry("It is on your Mac's clipboard, but Pact couldn't press Paste there. Tap where it should go and try again.")
        o.jobs.note?.(job, "You pasted to your Mac")
      })
    },
  }
}
