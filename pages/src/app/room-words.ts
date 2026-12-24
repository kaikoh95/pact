// What a room's page says and offers, worked out from its view alone. No browser, no service and no clock.
import type { Rule } from "../../../engine/src/types.ts"
import type { Trouble } from "../../../service/src/contract.ts"

/** Trouble is one line with one button. Two stories stop everything shared, so their proof comes before going on. */
export const troubleButton = (trouble: Trouble): "proof" | "goOn" | undefined => (trouble.proof ? "proof" : trouble.goOn ? "goOn" : undefined)

/** The rule of the room that goes on without a Mac: the same, unless its person was the leader. Then everyone's yes is
 *  needed, because two people could each name another leader and both rooms could get a yes. */
export const ruleWithout = (rule: Rule, away: string): Rule => (rule.by === "leader" && rule.leader === away ? { by: "all" } : rule)

/** A room with 12 Macs was tried, so that is what the page offers. */
export const ROOM_HOLDS = 12
/** Who is asked to begin with: everyone in the circle, as far as the room holds them beside oneself. */
export const askedAtFirst = (others: string[]) => others.slice(0, ROOM_HOLDS - 1)
/** Whether one more can be asked in, beside oneself and those already asked. */
export const roomFor = (asked: number) => asked + 1 < ROOM_HOLDS
export const ROOM_FULL = `A room holds ${ROOM_HOLDS} people.`

/** The line under a room's title: "Room · 5 people · everyone says yes · 1 h left". */
export const aboutRoom = (people: number, rule: string, left?: string) => ["Room", people === 1 ? "1 person" : `${people} people`, rule, ...(left ? [left] : [])].join(" · ")

/** After another main Mac was picked: which Mac its total doesn't count. */
export const missingMac = (name: string) => `${name} is missing from this month’s total.`

const and = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`)
/** Why someone who didn't start a circle is offered a new one with the same people. */
export const starterLost = (starter: string) => `If ${starter} lost their Mac, nobody can be let in or taken out here any more.`
/** Said before introductions go: who gets one, and what they learn from it. */
export const introduced = (names: string[]) =>
  `${and(names)} ${names.length === 1 ? "gets an invitation" : "each get an invitation"} over the line you already share. ${names.length === 1 ? "They learn" : "They all learn"} that you are the same person in both circles.`
