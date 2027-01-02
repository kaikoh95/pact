import { useEffect, useState } from "react"
import { limits } from "../../../engine/src/limits.ts"

/** A job's line, with the seconds left while it counts down to going on by itself. A device whose clock is off never counts past the notice. */
export function counted({ line, resumes }: { line: string; resumes?: number | undefined }, now: number): string {
  if (resumes === undefined) return line
  const away = line.startsWith("Handing back")
  const left = Math.min(away ? limits.job.awayNoticeSeconds : limits.job.noticeSeconds, Math.ceil((resumes - now) / 1000))
  const does = away ? "Handing back" : line.startsWith("Starting") ? "Starting" : "Carrying on"
  return left > 0 ? `${does} in ${left}` : `${does} now`
}

export function useCounted(line: string, resumes: number | undefined): string {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (resumes === undefined) return
    setNow(Date.now())
    const beat = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(beat)
  }, [resumes])
  return counted({ line, resumes }, now)
}
