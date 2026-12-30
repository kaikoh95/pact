// Asks one thing of another Mac on the person's account that isn't joined with this one: to become its second Mac, or to
// update. This Mac comes to it as a browser that signed in does, asks over the sealed line, and takes itself off it again.
import { open, type Paired } from "../../sealed/src/browser.ts"
import { say } from "../../sealed/src/seal.ts"
import type { Browser, Views } from "./contract.ts"
import { Sorry } from "./line.ts"
import { windowOn } from "./macs.ts"
import type { socketFrom } from "./mesh.ts"

const PATIENCE = 20_000

type Ask = ReturnType<typeof windowOn>["ask"]

export async function visit(to: { paired: Omit<Paired, "sign">; as: string; name: string }, o: {
  socket: ReturnType<typeof socketFrom>
  later(ms: number, done: () => void): () => void
  /** list: the browsers and Macs paired with it. */
  asks(ask: Ask, list: Browser[]): Promise<unknown>
}): Promise<void> {
  const away = () => new Sorry(`Pact can't reach ${to.name} right now. Check that it is on and Pact is open there, then try again.`)
  let window: ReturnType<typeof windowOn> | undefined, off = () => {}, dialled: ReturnType<typeof open> | undefined
  try {
    await new Promise<void>((done, fail) => {
      off = o.later(PATIENCE, () => fail(away()))
      let begun = false, asked = false, left: string[] = []
      // Also what an earlier try left there.
      const leave = () => Promise.allSettled(left.map(id => window!.ask("browser", { id, end: true })))
      async function go() {
        const theirs = new Promise<Browser[]>(heard => { look = heard })
        window!.watch()
        const list = await theirs
        left = list.filter(one => one.by === "account" && one.name === to.as).map(one => one.id)
        try {
          await o.asks(window!.ask, list)
          asked = true
        } catch (error) {
          // Before it takes itself off, as that ends the line.
          why = lost ? away() : new Sorry((error as Error).message)
          await leave()
          throw why
        }
        await leave()
      }
      let look = (_: Browser[]) => {}, lost = false, why: Sorry | undefined
      dialled = open(to.paired, {
        socket: o.socket, later: o.later,
        state: s => { if (s === "removed" && !asked) fail(away()) },
        ready(line) {
          // A line that dropped halfway is not gone on with: whether the other Mac did what was asked isn't known here.
          if (begun) return
          begun = true
          const mine = window = windowOn(line, { more: { names: () => ["browsers"], heard: (_, value) => { if (value) look((value as NonNullable<Views["browsers"]>).list) } } })
          line.onmessage = (kind, data) => { if (kind === 0) mine.heard(say(data)) }
          line.onclose = () => {
            lost = true
            mine.close()
            if (asked) done()
            else fail(why ?? away())
          }
          go().then(done, fail)
        },
      })
    })
  } finally {
    off()
    dialled?.close()
    window?.close()
  }
}
