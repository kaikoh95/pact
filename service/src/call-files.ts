// The sound files of calls: one for each call, beside the films, on this Mac only. A job's page lists the calls that it
// was part of, and Replay plays them with its film.
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import type { CallFile } from "./contract.ts"
import type { openFiles } from "./files.ts"
import type { Private } from "./private.ts"
import type { Views } from "./views.ts"

export type CallKept = { file: string; started: number; seconds: number; bytes: number; jobs: string[] }
declare module "./private.ts" {
  interface Kinds { call: CallKept }
}

const asRead = (file: string) => file.startsWith(homedir()) ? `~${file.slice(homedir().length)}` : file

export function openCallFiles(o: { private: Private; views: Views; files: Pick<ReturnType<typeof openFiles>, "address"> }) {
  o.views.provide("calls/", (name): CallFile[] => {
    const job = name.slice("calls/".length)
    const films = (o.private.get("job", job)?.recordings ?? []).flatMap(({ from, started, seconds }) => seconds === undefined ? [] : [{ from, started, seconds }])
    return o.private.list("call").filter(call => call.jobs.includes(job) && existsSync(call.file))
      .map(({ file, started, seconds, bytes }) => ({ url: o.files.address(file), started, seconds, bytes, file: asRead(file), films }))
  })
  return {
    /** A call has ended and its file is whole. One without a job is kept too: it is in the folder, and on no page. */
    kept(call: CallKept): void {
      if (call.seconds <= 0) return
      o.private.put("call", String(call.started), call)
      for (const job of call.jobs) o.views.changed(`calls/${job}`)
    },
  }
}
