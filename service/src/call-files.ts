// The sound files of calls: one for each call, beside the films, on this Mac only. A job's page lists the calls that it
// was part of, and Replay plays them with its film.
import { randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import type { CallFile } from "./contract.ts"
import type { openFiles } from "./files.ts"
import type { Private } from "./private.ts"
import { day, filePrint, safeName } from "./recordings.ts"
import type { Ledger } from "./record.ts"
import type { Views } from "./views.ts"

/** prints: the fingerprint that went into each job's record. */
export type CallKept = { file: string; started: number; seconds: number; bytes: number; jobs: string[]; prints?: Record<string, string> }
declare module "./private.ts" {
  interface Kinds { call: CallKept }
}

const asRead = (file: string) => file.startsWith(homedir()) ? `~${file.slice(homedir().length)}` : file

/** A call's file is named by its day and its job, as a film is: "2026-12-24 Desk lamp, call". Without a job, "2026-12-24 Call". */
export const callName = (at: number, title: string | undefined): string => title === undefined ? `${day(at)} Call` : `${day(at)} ${safeName(title)}, call`

/**
 * A job is forgotten. Its calls go to the Trash only if no other job uses them: a call can cover several jobs, and
 * the others still play it. trash: the files that go. left: what is still known, without that job.
 */
export function withoutJob(calls: CallKept[], job: string): { trash: string[]; left: CallKept[]; gone: CallKept[] } {
  const trash: string[] = [], left: CallKept[] = [], gone: CallKept[] = []
  for (const call of calls) {
    if (!call.jobs.includes(job)) continue
    const jobs = call.jobs.filter(one => one !== job)
    if (jobs.length) {
      const { [job]: _, ...prints } = call.prints ?? {}
      left.push({ ...call, jobs, ...(call.prints && { prints }) })
    } else {
      trash.push(call.file)
      gone.push(call)
    }
  }
  return { trash, left, gone }
}

const key = (call: CallKept) => String(call.started)

export function openCallFiles(o: {
  private: Private; views: Views; files: Pick<ReturnType<typeof openFiles>, "address">
  /** A call's fingerprint goes into the record of each job it was part of, as a film's does. */
  record?: Pick<Ledger, "state" | "write" | "seal">
}) {
  o.views.provide("calls/", (name): CallFile[] => {
    const job = name.slice("calls/".length)
    const films = (o.private.get("job", job)?.recordings ?? []).flatMap(({ from, started, seconds }) => seconds === undefined ? [] : [{ from, started, seconds }])
    return o.private.list("call").filter(call => call.jobs.includes(job) && existsSync(call.file))
      .map(({ file, started, seconds, bytes }) => ({ url: o.files.address(file), started, seconds, bytes, file: asRead(file), films }))
  })

  /** recording.kept, for a call too: also when the job has ended by then. */
  async function sign(call: CallKept) {
    if (!o.record) return
    for (const job of call.jobs) {
      if (call.prints?.[job] || o.record.state(job).status === "new") continue
      const salt = randomBytes(16).toString("hex")
      const print = await filePrint(call.file, salt)
      const now = o.private.get("call", key(call))
      if (!now || now.prints?.[job] || !now.jobs.includes(job)) continue
      o.private.put("print", print, { salt }, job)
      o.record.write(job, "gate", { kind: "recording.kept", print, seconds: Math.round(call.seconds) })
      o.private.put("call", key(call), { ...now, prints: { ...now.prints, [job]: print } })
      o.record.seal(job)
    }
  }

  return {
    /** A call has ended and its file is whole. One without a job is kept too: it is in the folder, and on no page. */
    kept(call: CallKept): void {
      if (call.seconds <= 0) return
      o.private.put("call", key(call), call)
      for (const job of call.jobs) o.views.changed(`calls/${job}`)
      void sign(call).catch(error => console.error(`Pact couldn't write down a call's sound file: ${error instanceof Error ? error.name : "unknown"}`))
    },
    /** A job is forgotten: the files of its calls that no other job uses, to go to the Trash. */
    forgotten(job: string): string[] {
      const { trash, left, gone } = withoutJob(o.private.list("call"), job)
      for (const call of left) o.private.put("call", key(call), call)
      for (const call of gone) o.private.remove("call", key(call))
      return trash
    },
  }
}
