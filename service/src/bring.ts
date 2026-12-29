// Makes another Mac on the person's account a second Mac of this one. This Mac comes to it as a browser that signed in
// does, gives it a code of its own over the sealed line, and takes itself off it again. A code carries no words to
// compare here: both ends are on one account, and each Mac asked the sign-in server that itself.
import { open, type Paired } from "../../sealed/src/browser.ts"
import { say } from "../../sealed/src/seal.ts"
import type { Browser, Views } from "./contract.ts"
import { Sorry } from "./line.ts"
import { windowOn } from "./macs.ts"
import type { socketFrom } from "./mesh.ts"

const PATIENCE = 20_000

export async function bring(to: { paired: Omit<Paired, "sign">; as: string; name: string }, o: {
  socket: ReturnType<typeof socketFrom>
  later(ms: number, done: () => void): () => void
  code(): Promise<string>
  /** It said itself that it has no second Macs, so one that is listed there is the Mac that was its main or its second before. */
  alone: boolean
}): Promise<void> {
  const away = () => new Sorry(`Pact can't reach ${to.name} right now. Check that it is on and Pact is open there, then try again.`)
  let window: ReturnType<typeof windowOn> | undefined, off = () => {}, dialled: ReturnType<typeof open> | undefined
  try {
    await new Promise<void>((done, fail) => {
      off = o.later(PATIENCE, () => fail(away()))
      let begun = false, joined = false, left: string[] = []
      // Also what an earlier try left there.
      const leave = () => Promise.allSettled(left.map(id => window!.ask("browser", { id, end: true })))
      async function join() {
        const theirs = new Promise<Browser[]>(heard => { look = heard })
        window!.watch()
        const list = await theirs
        left = list.filter(one => one.by === "account" && one.name === to.as).map(one => one.id)
        try {
          if (!o.alone && list.some(one => one.mac)) throw new Sorry(`${to.name} has second Macs of its own. Join from there, or take them off it first.`)
          await window!.ask("mac", { join: await o.code() })
          joined = true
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
        state: s => { if (s === "removed" && !joined) fail(away()) },
        ready(line) {
          // A line that dropped halfway is not gone on with: whether the other Mac took the code isn't known here.
          if (begun) return
          begun = true
          const mine = window = windowOn(line, { more: { names: () => ["browsers"], heard: (_, value) => { if (value) look((value as NonNullable<Views["browsers"]>).list) } } })
          line.onmessage = (kind, data) => { if (kind === 0) mine.heard(say(data)) }
          line.onclose = () => {
            lost = true
            mine.close()
            if (joined) done()
            else fail(why ?? away())
          }
          join().then(done, fail)
        },
      })
    })
  } finally {
    off()
    dialled?.close()
    window?.close()
  }
}
