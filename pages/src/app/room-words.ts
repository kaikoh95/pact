import type { Rule } from "../../../engine/src/types.ts"
import type { Trouble } from "../../../service/src/contract.ts"

export const troubleButton = (trouble: Trouble): "proof" | "goOn" | undefined => (trouble.proof ? "proof" : trouble.goOn ? "goOn" : undefined)

export const ruleWithout = (rule: Rule, away: string): Rule => (rule.by === "leader" && rule.leader === away ? { by: "all" } : rule)

export type RoomRule = Exclude<Rule, { by: "own" }>
type In = { id: string; name: string; you?: true }
const BEFORE = "before a shared job pays, sends or deletes"
export function roomRuleLine(rule: RoomRule | undefined, people: In[]): string {
  if (!rule) return "No rule set yet: each shared job chooses."
  const leader = rule.by === "leader" ? people.find((one) => one.id === rule.leader) : undefined
  if (rule.by === "leader" && !leader) return `Rule: everyone says yes ${BEFORE}. Whoever decided is no longer here.`
  return `Rule: ${leader ? (leader.you ? "you say" : `${leader.name} says`) : rule.by === "most" ? "most say" : "everyone says"} yes ${BEFORE}.`
}
export const ruleIsTheirs = (starter: string, set: boolean) => `Only ${starter} can ${set ? "change it" : "set one"}.`
export const ruleAtFirst = (rule: RoomRule | undefined, ids: string[]): RoomRule => (!rule || (rule.by === "leader" && !ids.includes(rule.leader)) ? { by: "all" } : rule)
export const ruleToRead = (rule: { by: "all" | "most" } | { by: "leader"; leader: string }) =>
  `This room’s rule: ${rule.by === "leader" ? `${rule.leader} says` : rule.by === "most" ? "most say" : "everyone says"} yes ${BEFORE}.`

export const aboutRoom = (people: number, rule: string, left?: string) => ["Shared job", people === 1 ? "1 person" : `${people} people`, rule, ...(left ? [left] : [])].join(" · ")

export const bothMain = (both: { name: string; picked?: true }) => both.picked
  ? `${both.name} is your main Mac now. Pact asks before every payment here until you make this a second Mac with its link, above.`
  : `This Mac and ${both.name} both think they are your main Mac. Pact asks before every payment until you pick one.`
export const missingMac = (name: string) => `${name} is missing from this month’s total.`

const and = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`)
export const starterLost = (starter: string) => `If ${starter} lost their Mac, nobody can be let in or taken out here any more.`
export const introduced = (names: string[]) =>
  `${and(names)} ${names.length === 1 ? "gets an invitation" : "each get an invitation"} over the line you already share. ${names.length === 1 ? "They learn" : "They all learn"} that you are the same person in both rooms.`

export const bringing = (name: string) => `You know that both are ${name}. The others don’t learn it from Pact.`
export const askedFirst = (starter: string, you: string) => `${starter} is asked first: “${you} would like to bring someone in.”`
export const bringFrom = <C extends { id: string; people: { you?: true; practice?: true }[] }>(circles: C[], into: string) =>
  circles.filter((circle) => circle.id !== into && circle.people.some((person) => !person.you && !person.practice))

export const starterAsked = (starter: string, name: string) => `${starter} is asked. The invitation goes to ${name} by itself once they say yes.`
export const waitingToBring = (starter: string) => `Waiting for ${starter} to let you bring someone in.`
export const wouldBring = (name: string) => `${name} would like to bring someone in.`
