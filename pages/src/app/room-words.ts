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
export const ROOM_FULL = `A shared job holds ${ROOM_HOLDS} people.`

/** The line under a room's title: "Room · 5 people · everyone says yes · 1 h left". */
export const aboutRoom = (people: number, rule: string, left?: string) => ["Shared job", people === 1 ? "1 person" : `${people} people`, rule, ...(left ? [left] : [])].join(" · ")

/** After another main Mac was picked: which Mac its total doesn't count. */
/** Two Macs that both think they are the main one, on each of them, until the person has picked on either. */
export const bothMain = (both: { name: string; picked?: true }) => both.picked
  ? `${both.name} is your main Mac now. Pact asks before every payment here until you make this a second Mac with its link, above.`
  : `This Mac and ${both.name} both think they are your main Mac. Pact asks before every payment until you pick one.`
export const missingMac = (name: string) => `${name} is missing from this month’s total.`

const and = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`)
/** Why someone who didn't start a circle is offered a new one with the same people. */
export const starterLost = (starter: string) => `If ${starter} lost their Mac, nobody can be let in or taken out here any more.`
/** Said before introductions go: who gets one, and what they learn from it. */
export const introduced = (names: string[]) =>
  `${and(names)} ${names.length === 1 ? "gets an invitation" : "each get an invitation"} over the line you already share. ${names.length === 1 ? "They learn" : "They all learn"} that you are the same person in both rooms.`

/** Said before one person is brought in from another circle: only the one who brings them knows that both are the same. */
export const bringing = (name: string) => `You know that both are ${name}. The others don’t learn it from Pact.`
/** Where the one who brings somebody didn't start the circle. */
export const askedFirst = (starter: string, you: string) => `${starter} is asked first: “${you} would like to bring someone in.”`
/** The circles somebody can be brought from: every other one of theirs that has anyone but themselves. Across circles
 *  nobody can be matched, so its people are listed as they are. Practice people are never brought anywhere. */
export const bringFrom = <C extends { id: string; people: { you?: true; practice?: true }[] }>(circles: C[], into: string) =>
  circles.filter((circle) => circle.id !== into && circle.people.some((person) => !person.you && !person.practice))

/** After someone who didn't start the circle asked to bring a person in. */
export const starterAsked = (starter: string, name: string) => `${starter} is asked. The invitation goes to ${name} by itself once they say yes.`
/** On the asker's own panel, while that waits. */
export const waitingToBring = (starter: string) => `Waiting for ${starter} to let you bring someone in.`
/** What the starter reads. Who would be brought isn't said: only the one who brings them knows. */
export const wouldBring = (name: string) => `${name} would like to bring someone in.`
