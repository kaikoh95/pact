// The platform's limits, from limits.json at the top of the repository: whoever builds Pact sets them there and
// rebuilds. Nothing changes them while it runs. No bound of the platform is written anywhere else: see "Platform
// limits" in the README, which says what each one bounds.
import manifest from "../../limits.json" with { type: "json" }

export type PlatformLimits = typeof manifest

// Of a Mac's lines at its meeting point, each other person of a room holds one. The rest are for the Mac's own
// phones and browsers: three, as with 32 lines and 30 people.
const OWN = 3
const NOISE = 65_535 // the longest message the sealed lines' protocol has

// Every name the file holds. One that is missing, or one too many, stops the build.
const NAMES: { [Group in keyof PlatformLimits]: PlatformLimits[Group] extends number ? null : (keyof PlatformLimits[Group])[] } = {
  people: null, devices: null, entries: null, lines: null,
  room: ["macs", "nameLetters", "cardVersions", "sharedJobs", "wishes", "invitationHours", "invitationTries", "invitationWords", "mailedAtOnce", "mailedOpen", "mailedDays", "placeDays", "leftDays"],
  chat: ["lines", "letters", "answersAnHour", "answerSecondsApart", "answerLetters"],
  sharedJob: ["devicesAdded", "questionsOpen", "questionsPerKey", "questionsEver", "joinMinutes", "questionMinutes", "days", "chatLines", "entriesAhead", "signedWaiting"],
  list: ["parts", "versions", "offers", "takings", "partMinutes", "places", "perPerson", "partLetters", "files", "megabytes"],
  watch: ["letters", "words", "perPerson", "tipHours"],
  promise: ["whatLetters", "tellLetters", "sayLetters", "every", "beatSeconds", "lookMinutes", "daysAfter", "routineDays"],
  job: ["days", "smallDays", "visitMinutes", "recipeSteps"],
  app: ["codeSeconds", "codes", "windows", "commandsAtOnce", "saidBytes", "unreadBytes"],
  portal: ["browsers", "visitors", "codes", "codeSeconds", "homeCodeMinutes", "askSeconds"],
  relay: ["passes", "turnedAway", "packetBytes", "signInMinutes", "wrongCodes", "requests", "requestsSeconds"],
}

const record = (value: unknown): Record<string, unknown> | undefined => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined)

/** The limits as numbers, or an error that says what is wrong with the file. */
export function readLimits(from: unknown): PlatformLimits {
  const given = record(from) ?? {}
  const number = (name: string, value: unknown) => {
    if (!Number.isSafeInteger(value) || (value as number) < 1) throw new Error(`limits.json: "${name}" has to be a whole number above zero.`)
  }
  const extra = (name: string) => new Error(`limits.json: "${name}" is no limit. See "Platform limits" in the README for the names it holds.`)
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

  // Numbers that depend on each other. Each line says the relation and stops the build if it doesn't hold.
  const all = given as PlatformLimits
  const { people, lines, devices, room, chat, sharedJob, promise, portal, relay } = all
  const must = (holds: boolean, why: string) => { if (!holds) throw new Error(`limits.json: ${why}`) }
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
  must(promise.lookMinutes * 60 >= promise.beatSeconds, '"promise.lookMinutes" can\'t be shorter than "promise.beatSeconds": a look is counted by the beat.')
  must(chat.answersAnHour * chat.answerSecondsApart <= 3600, '"chat.answersAnHour" times "chat.answerSecondsApart" can\'t be more than an hour.')
  return all
}

/** people: in one room, and named in one record. devices: of one person in a shared job, at once. entries: in one
 *  shared job's record, after which nothing new is asked or added. lines: of one Mac at its meeting point. The
 *  groups: the README's table has a line for each. */
export const limits = readLimits(manifest)

/** A length of time from the file, in milliseconds. */
export const seconds = (n: number) => n * 1000, minutes = (n: number) => n * 60_000, hours = (n: number) => n * 3_600_000, days = (n: number) => n * 86_400_000
/** A number as a sentence shows it: "5,000". */
export const shown = (n: number) => n.toLocaleString("en-GB")
