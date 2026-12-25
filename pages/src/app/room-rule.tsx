// A room's own rule (in code, a circle's): the line on its page, the form that sets it, and the choice that every form
// with a rule in it shares.
import { useState, type FormEvent, type ReactNode } from "react"
import type { Rule } from "../../../engine/src/types.ts"
import type { Circle } from "../../../service/src/contract.ts"
import { send } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"
import { cut } from "../look/people.tsx"
import { Dialog } from "./dialog.tsx"
import { Pick } from "./room.tsx"
import { roomRuleLine, ruleAtFirst, ruleIsTheirs } from "./room-words.ts"

const CHOICES = [["all", "Everyone says yes"], ["most", "Most say yes"], ["leader", "One person decides"]] as const

/** Who says yes: everyone, most, or one person. may: who can be that person. With only oneself there is nobody to pick. */
export function WhoSaysYes({ by, onBy, leader, onLeader, may, legend = "Who says yes", children }: {
  by: Rule["by"]; onBy: (by: "all" | "most" | "leader") => void; leader?: string; onLeader?: (id: string) => void; may?: { id: string; name: string; you?: true }[]; legend?: string; children?: ReactNode
}) {
  return (
    <>
      <fieldset>
        <legend>{legend}</legend>
        {CHOICES.map(([value, label]) => (
          <label key={value} className="tick">
            <input type="radio" name="rule" checked={by === value} onChange={() => onBy(value)} />
            <span>{value === "leader" && !may ? "I decide" : label}</span>
          </label>
        ))}
        {children}
      </fieldset>
      {by === "leader" && may && leader !== undefined && onLeader && (
        <Pick label="Who decides" value={leader} onPick={onLeader} options={may.map((person) => [person.id, person.you ? "You" : cut(person.name)])} />
      )}
    </>
  )
}

/** Near the top of a room's page: its rule in one line, and who can change it. */
export function RoomRule({ circle }: { circle: Circle }) {
  const [changing, setChanging] = useState(false)
  const me = circle.people.find((person) => person.you)
  const starter = circle.people.find((person) => person.id === circle.starter)
  const starts = !!me && circle.starter === me.id
  return (
    <div className="room-rule">
      <span>{roomRuleLine(circle.rule, circle.people.map((person) => ({ ...person, name: cut(person.name) })))}</span>{" "}
      {starts ? (
        <button type="button" className="link" onClick={() => setChanging(true)}>
          {circle.rule ? "Change" : "Set a rule"}
        </button>
      ) : (
        <span className="note">{ruleIsTheirs(cut(starter?.name ?? "whoever looks after it"), !!circle.rule)}</span>
      )}
      {changing && <ChangeRule circle={circle} onClose={() => setChanging(false)} />}
    </div>
  )
}

function ChangeRule({ circle, onClose }: { circle: Circle; onClose: () => void }) {
  const first = ruleAtFirst(circle.rule, circle.people.map((person) => person.id))
  const [by, setBy] = useState<"all" | "most" | "leader">(first.by)
  const [leader, setLeader] = useState(first.by === "leader" ? first.leader : circle.starter)
  const { busy, why, run } = useAction()
  function save(event: FormEvent) {
    event.preventDefault()
    void run(async () => (await send("circle", { id: circle.id, rule: by === "leader" ? { by, leader } : { by } }), onClose()))
  }
  return (
    <Dialog title={`The rule of ${cut(circle.name)}`} onClose={onClose}>
      <form onSubmit={save}>
        <WhoSaysYes by={by} onBy={setBy} leader={leader} onLeader={setLeader} may={circle.people} />
        <p className="note">It holds for every shared job and promise in this room from now on, until you change it or the room is gone. Everyone in the room sees it. A shared job that is open keeps the rule it started with.</p>
        <Problem why={why} />
        <div className="buttons end">
          <Button onClick={onClose}>Cancel</Button>
          <Button submit look="go" busy={busy}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
