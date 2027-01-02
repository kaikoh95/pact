import manifest from "../../limits.json" with { type: "json" }

type PlatformLimits = typeof manifest

// Of a Mac's lines at its meeting point, each other person of a room holds one. The rest are for the Mac's own
// phones and browsers: three, as with 32 lines and 30 people.
const OWN = 3
const NOISE = 65_535 // the longest message the sealed lines' protocol has

const NAMES: { [Group in keyof PlatformLimits]: PlatformLimits[Group] extends number ? null : (keyof PlatformLimits[Group])[] } = {
  people: null, devices: null, entries: null, lines: null,
  room: ["macs", "nameLetters", "cardVersions", "sharedJobs", "wishes", "invitationHours", "invitationTries", "invitationWords", "mailedAtOnce", "mailedOpen", "perInvitation", "mailedDays", "mailedBytes", "placeDays", "leftDays"],
  chat: ["lines", "letters"],
  call: ["overSeconds", "forPactSeconds"],
  found: ["blocks", "options", "rows", "columns", "points", "items", "lines", "buttons", "sources", "letters", "wordLetters", "buttonLetters", "addressLetters"],
  film: ["quietSeconds"],
  sharedJob: ["devicesAdded", "questionsOpen", "questionsPerKey", "questionsEver", "joinMinutes", "questionMinutes", "days", "chatLines", "entriesAhead", "signedWaiting"],
  list: ["parts", "versions", "offers", "takings", "places", "perPerson", "partLetters", "files", "megabytes"],
  watch: ["letters", "words", "perPerson", "tipHours"],
  graph: ["offered", "placeNotes", "unhelpful", "tasks"],
  promise: ["whatLetters", "beatSeconds", "daysAfter"],
  job: ["visitMinutes", "recipeSteps", "quietSeconds", "noticeSeconds", "awaySeconds", "awayNoticeSeconds"],
  app: ["codeSeconds", "codes", "windows", "commandsAtOnce", "saidBytes", "unreadBytes", "updateMegabytes", "macAnswerSeconds", "farFiles", "unlockSeconds"],
  portal: ["browsers", "visitors", "codes", "codeSeconds", "homeCodeMinutes", "askSeconds", "savingDays"],
  relay: ["passes", "turnedAway", "packetBytes", "signInMinutes", "wrongCodes", "requests", "requestsSeconds"],
}

const record = (value: unknown): Record<string, unknown> | undefined => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined)

function readLimits(from: unknown): PlatformLimits {
  const given = record(from) ?? {}
  const number = (name: string, value: unknown) => {
    if (!Number.isSafeInteger(value) || (value as number) < 1) throw new Error(`limits.json: "${name}" has to be a whole number above zero.`)
  }
  const extra = (name: string) => new Error(`limits.json: "${name}" is no limit. See architecture/limits.md for the names it holds.`)
  for (const [group, names] of Object.entries(NAMES)) {
    if (names === null) { number(group, given[group]); continue }
    const inside = record(given[group])
    if (!inside) throw new Error(`limits.json: "${group}" has to be a group of limits.`)
    for (const name of names as string[]) number(`${group}.${name}`, inside[name])
    const other = Object.keys(inside).find(key => !(names as string[]).includes(key))
    if (other !== undefined) throw extra(`${group}.${other}`)
  }
  const other = Object.keys(given).find(key => !Object.hasOwn(NAMES, key))
  if (other !== undefined) throw extra(other)

  const all = given as PlatformLimits
  const { people, lines, devices, chat, found, room, sharedJob, portal, relay } = all
  const must = (holds: boolean, why: string) => { if (!holds) throw new Error(`limits.json: ${why}`) }
  must(found.buttonLetters + 3 * found.letters + 10 <= chat.letters, '"chat.letters" has to hold what a press of a result\'s button says: "found.buttonLetters" and three times "found.letters", and 10 more.')
  must(people >= 2, '"people" has to be at least 2, which is what a shared job takes.')
  must(lines >= people - 1 + OWN, `"lines" has to be at least ${people - 1 + OWN} for ${people} people: one for each other person, and ${OWN} for a Mac's own phones and browsers.`)
  must(relay.passes >= people - 1, `"relay.passes" has to be at least ${people - 1} for ${people} people: every other person of a room needs a pass at a Mac's meeting point.`)
  must(relay.passes >= portal.browsers, `"relay.passes" has to be at least "portal.browsers" (${portal.browsers}): the meeting point keeps a pass for each browser a Mac has paired.`)
  must(portal.visitors <= portal.browsers, `"portal.visitors" can't be more than "portal.browsers" (${portal.browsers}): each visitor let in is a paired browser.`)
  must(relay.packetBytes <= NOISE, `"relay.packetBytes" can't be more than ${NOISE}, the longest message a sealed line has.`)
  must(relay.requestsSeconds === 10 || relay.requestsSeconds === 60, '"relay.requestsSeconds" has to be 10 or 60, which is what the meeting point\'s host counts over.')
  must(sharedJob.devicesAdded >= devices, `"sharedJob.devicesAdded" has to be at least "devices" (${devices}): a person adds each device they have there.`)
  must(sharedJob.questionsOpen <= sharedJob.questionsPerKey && sharedJob.questionsPerKey <= sharedJob.questionsEver, '"sharedJob.questionsOpen" can\'t be more than "sharedJob.questionsPerKey", nor that more than "sharedJob.questionsEver".')
  must(sharedJob.questionMinutes <= sharedJob.days * 24 * 60, '"sharedJob.questionMinutes" can\'t be longer than "sharedJob.days".')
  must(sharedJob.joinMinutes <= sharedJob.days * 24 * 60, '"sharedJob.joinMinutes" can\'t be longer than "sharedJob.days".')
  must(room.mailedAtOnce <= room.mailedOpen, '"room.mailedAtOnce" can\'t be more than "room.mailedOpen".')
  return all
}

export const limits = readLimits(manifest)

export const seconds = (n: number) => n * 1000, minutes = (n: number) => n * 60_000, hours = (n: number) => n * 3_600_000, days = (n: number) => n * 86_400_000
export const shown = (n: number) => n.toLocaleString("en-GB")
