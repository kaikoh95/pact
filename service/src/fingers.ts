// From a finger on the live picture, the phone's keyboard or its private field to the Mac's hands. Only while the
// person is in control, one at a time for each job, in the order they came.
import type { Commands, Finger } from "./contract.ts"
import type { Did } from "./hand.ts"
import type { Hands } from "./hands.ts"
import type { Jobs } from "./jobs.ts"
import { Sorry } from "./line.ts"
import { privateNames } from "./private-fields.ts"

const bad = () => new Sorry("Pact couldn't use that. Check what you entered and try again.")
const CHANGED = "The window has changed there since that picture. This is how it looks now."
const PRIVATE = "Pact couldn't type into that private field. Tap it in the picture and try again."
const share = (value: unknown, least = 0): number => {
  if (typeof value !== "number" || !(value >= least && value <= 1)) throw bad()
  return value
}
const spot = (value: unknown, least = 0): [number, number] => {
  if (!Array.isArray(value) || value.length !== 2) throw bad()
  return [share(value[0], least), share(value[1], least)]
}

export function openFingers(o: { hands: Hands; jobs: Pick<Jobs, "window" | "holds"> }) {
  const queues = new Map<string, Promise<unknown>>()
  function inTurn<T>(job: unknown, work: (window: number) => Promise<T>): Promise<T> {
    if (typeof job !== "string" || job.length > 100) throw bad()
    const mine = async () => {
      // Looked at when its turn comes: they may have given it back while it waited.
      if (!o.jobs.holds(job)) throw new Sorry("Take over first.")
      const window = o.jobs.window(job)
      if (window === undefined) throw new Sorry("This job has no window open.")
      return work(window)
    }
    const done = (queues.get(job) ?? Promise.resolve()).then(mine, mine)
    queues.set(job, done.catch(() => {}))
    return done
  }

  const did = (answer: Did) => {
    if (answer.did) return
    throw new Sorry(answer.why === "gone" ? CHANGED : answer.why === "locked" ? "Your Mac is locked." : "Your Mac couldn't do that there.")
  }

  async function act(window: number, finger: Finger, seen: number | undefined) {
    const one = Object(finger) as Record<string, unknown>
    const kind = (["tap", "hold", "drag", "scroll"] as const).find((name) => name in one)
    if (!kind) throw bad()
    const from = spot(one[kind])
    const to = kind === "drag" ? spot(one.to) : undefined
    const by = kind === "scroll" ? spot(one.by, -1) : undefined
    if (one.times !== undefined && one.times !== 2) throw bad()
    const found = (await o.hands.ask("windows", {})).windows.find((w) => w.id === window)
    if (!found) throw new Sorry("This job has no window open.")
    const [, , width, height] = found.frame
    const at = ([x, y]: [number, number]): [number, number] => [Math.round(x * width), Math.round(y * height)]
    // A finger moves shares of the picture; the hands count both ways in window heights.
    if (by) return did(await o.hands.ask("scroll", { window, at: at(from), by: [Math.round((by[0] * width * 10_000) / height) / 10_000, by[1]] }))
    // What they saw is what they meant: without knowing which picture that was, nothing is done.
    if (seen === undefined) throw new Sorry(CHANGED)
    if (to) return did(await o.hands.ask("drag", { window, from: at(from), to: at(to), seen }))
    did(await o.hands.ask("point", { window, at: at(from), ...(one.times === 2 && { times: 2 as const }), ...(kind === "hold" && { right: true }), seen }))
  }

  return {
    async touch({ job, finger }: Commands["touch"][0], seen?: number) {
      await inTurn(job, (window) => act(window, finger, seen))
    },

    async keys({ job, back = 0, words = "", key }: Commands["keys"][0]) {
      if (!Number.isSafeInteger(back) || back < 0 || back > 1000 || typeof words !== "string" || words.length > 10_000 || (key !== undefined && key !== "Return")) throw bad()
      await inTurn(job, async (window) => {
        for (let i = 0; i < back; i++) did(await o.hands.ask("keys", { window, keys: "backspace" }))
        if (words) did(await o.hands.ask("type", { window, words }))
        if (key) did(await o.hands.ask("keys", { window, keys: "return" }))
      })
    },

    /** The words go to the hands and nowhere else: no error, log or answer of this holds them. */
    async enter({ job, what, words }: Commands["enter"][0]) {
      if (!["password", "card", "code", "check"].includes(what) || typeof words !== "string" || !words || words.length > 200) throw bad()
      await inTurn(job, async (window) => {
        const answer = await o.hands.ask("type", { window, words, secret: true, blank: privateNames }).catch(() => undefined)
        if (!answer?.did) throw new Sorry(PRIVATE)
      })
    },
  }
}
