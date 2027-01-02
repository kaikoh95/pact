import type { RevokedMac, Stamp, Views } from "../../../service/src/contract.ts"
import { day } from "../look/words.ts"

const jobs = (n: number) => `${n} ${n === 1 ? "job" : "jobs"} running`

/** What a Mac with an older Pact says: only of itself, and it can't be revoked. */
export const stampsOf = (me: Pick<Views["me"], "print" | "paused" | "mac">): Views["stamps"] => ({
  active: [{ id: "this", name: me.mac.name, self: true, main: true, ...(me.print && { print: me.print }), ...(me.paused && { paused: true as const }), reach: "here", running: 0 }],
  revoked: [], may: false,
})

export const allPaused = (active: Pick<Stamp, "paused">[]): boolean => active.length > 0 && active.every((one) => one.paused)

/** here: the page is on the Mac itself. none: no Mac can be reached, so this is what was seen last. */
export function stampNote(stamp: Stamp, { here, none }: { here: boolean; none: boolean }): string {
  const off = none || stamp.reach === "away"
  return [
    stamp.self && here && "This Mac",
    stamp.waits ? (stamp.waits === "pause" ? "Pauses when it’s back" : "Resumes when it’s back") : off ? "Offline" : stamp.reach === "asleep" ? "Asleep or locked" : stamp.running > 0 ? jobs(stamp.running) : stamp.paused ? "Paused by you" : "Nothing running",
  ].filter(Boolean).join(" · ")
}

/** leads: the Mac that shows the page is the main one, where a code can be made. */
export function outNote(mac: RevokedMac, leads: boolean): string {
  if (mac.back) return "Comes back when it’s on"
  const since = mac.at ? `Revoked ${day(mac.at).replace(/^(Today|Yesterday|Last week)$/, (word) => word.toLowerCase())}` : "Taken off"
  return mac.code ? `${since} · Comes back with a code${leads ? "" : " from your main Mac"}` : since
}

/** What revoking it does. alone: it is the person's only Mac. */
export function revoking(stamp: Stamp, alone: boolean): string[] {
  const { name, running } = stamp
  if (stamp.code) return [
    `${name} leaves your Pact at once and goes on by itself. Jobs running there go on too.`,
    "It isn’t on your account, so it comes back with a code, and then it has a new key.",
    "Its history stays and can still be checked.",
  ]
  return [
    stamp.reach === "away" ? "Jobs left unfinished there stop when it’s back." : running > 0 ? `${running === 1 ? "The job" : `The ${running} jobs`} running there ${running === 1 ? "stops" : "stop"} now.` : "No job is running there now.",
    ...(alone
      ? ["This is your only Mac, so it gets a new key and number at once. You can go on using it."]
      : [`${name} leaves your Pact at once. It can still be used by itself.`, ...(stamp.main ? ["Another Mac of yours becomes the main one."] : []), "Stamp it again to let it back in, with a new key."]),
    "The old key never comes back. Its history stays and can still be checked.",
  ]
}
