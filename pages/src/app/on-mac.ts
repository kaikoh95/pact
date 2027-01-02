import { farOf } from "../../../service/src/mac-id.ts"
import type { Commands } from "../../../service/src/contract.ts"
import { send } from "../line.ts"

/** What is about a whole Mac, done on that Mac: the one with that id, or this one when none is named. */
export const sendTo = <K extends keyof Commands>(mac: string | undefined, what: K, details: Commands[K][0] & object): Promise<Commands[K][1]> =>
  mac === undefined ? send(what, details) : (send("onOther", { mac, do: what, with: details as Record<string, unknown> }) as Promise<Commands[K][1]>)

/** The same, on the Mac that holds a job. */
export const sendBeside = <K extends keyof Commands>(job: string, what: K, details: Commands[K][0] & object) => sendTo(farOf(job)?.mac, what, details)
