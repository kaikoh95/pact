// What a room's page says and offers, worked out from its view alone. No browser, no service and no clock.
import type { Rule } from "../../../engine/src/types.ts"
import type { Trouble } from "../../../service/src/contract.ts"

/** Trouble is one line with one button. Two stories stop everything shared, so their proof comes before going on. */
export const troubleButton = (trouble: Trouble): "proof" | "goOn" | undefined => (trouble.proof ? "proof" : trouble.goOn ? "goOn" : undefined)

/** The rule of the room that goes on without a Mac: the same, unless its person was the leader. Then everyone's yes is
 *  needed, because two people could each name another leader and both rooms could get a yes. */
export const ruleWithout = (rule: Rule, away: string): Rule => (rule.by === "leader" && rule.leader === away ? { by: "all" } : rule)

/** A room's own rule (in code, a circle's): what its page says of it, and what its forms offer. */
export type RoomRule = Exclude<Rule, { by: "own" }>
type In = { id: string; name: string; you?: true }
const BEFORE = "before a shared job pays, sends or deletes"
/** One plain line near the top of a room's page. A room from before rooms had a rule has none until one is set. A
 *  leader who is no longer in the room decides nothing, so then it is everyone, as the Macs count it. */
export function roomRuleLine(rule: RoomRule | undefined, people: In[]): string {
  if (!rule) return "No rule set yet: each shared job chooses."
  const leader = rule.by === "leader" ? people.find((one) => one.id === rule.leader) : undefined
  if (rule.by === "leader" && !leader) return `Rule: everyone says yes ${BEFORE}. Whoever decided is no longer here.`
  return `Rule: ${leader ? (leader.you ? "you say" : `${leader.name} says`) : rule.by === "most" ? "most say" : "everyone says"} yes ${BEFORE}.`
}
/** Who may change it: only whoever looks after the room, as with its name and its people. Said to everyone else. */
export const ruleIsTheirs = (starter: string, set: boolean) => `Only ${starter} can ${set ? "change it" : "set one"}.`
/** What a form starts with: the room's rule as it counts among these people, and everyone's yes where there is none. */
export const ruleAtFirst = (rule: RoomRule | undefined, ids: string[]): RoomRule => (!rule || (rule.by === "leader" && !ids.includes(rule.leader)) ? { by: "all" } : rule)
/** Said to someone who was let in, before they come in. leader: that person's name. */
export const ruleToRead = (rule: { by: "all" | "most" } | { by: "leader"; leader: string }) =>
  `This room’s rule: ${rule.by === "leader" ? `${rule.leader} says` : rule.by === "most" ? "most say" : "everyone says"} yes ${BEFORE}.`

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
