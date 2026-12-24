import { useState, type FormEvent } from "react"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Chip, Loading, Problem } from "../look/button.tsx"
import { Face } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { Page } from "./page.tsx"

/** A name shown with a way to change it. */
export function Named({ value, label, button, most, onSave }: { value: string; label: string; button: string; most: number; onSave: (value: string) => Promise<unknown> }) {
  const [editing, setEditing] = useState<string>()
  const { busy, why, run } = useAction()
  if (editing === undefined) {
    return (
      <button type="button" className="link small" onClick={() => setEditing(value)}>
        <Icon name="pencil" size={14} />
        {button}
      </button>
    )
  }
  function save(event: FormEvent) {
    event.preventDefault()
    if (!editing?.trim()) return
    void run(async () => (await onSave(editing.trim()), setEditing(undefined)))
  }
  return (
    <form className="inline" onSubmit={save} onKeyDown={(event) => event.key === "Escape" && setEditing(undefined)}>
      <input className="field" aria-label={label} autoFocus maxLength={most} value={editing} onChange={(event) => setEditing(event.target.value)} />
      <Button submit look="go" busy={busy}>
        Save
      </Button>
      <Problem why={why} />
    </form>
  )
}

const CHECK = (name: string) => [`It’s acting for ${name}`, "What it’s allowed to do", "Nothing was changed"]
const PRIVATE = ["What’s on your screen", "The most you’d pay", "Your passwords"]

export function Passport() {
  const me = useView("me")
  return (
    <Page wide title="Passport">
      {!me && <Loading />}
      {me && (
        <div className="passport">
          <div className="passport-side">
            <section className="panel gel passport-card" aria-labelledby="bearer">
              <Face kind={me.avatar} size={168} label={me.pact} />
              <h2 id="bearer">{me.name}</h2>
              <p>Answers for this Pact</p>
              <p className="print">
                <span className="hidden">Passport number </span>
                {me.print}
              </p>
              <Chip tone={me.paused ? "warm" : "good"}>
                {!me.paused && <Icon name="check" size={14} />}
                {me.paused ? "Paused" : "Valid"}
              </Chip>
              <p className="note">Made on this Mac. The key never leaves it.</p>
              <Named value={me.name} label="Your name" button="Change your name" most={100} onSave={(name) => send("me", { name })} />
            </section>
            <Act look={me.paused ? "go" : "plain"} icon={me.paused ? "play" : "pause"} onPress={() => send("pause", { on: !me.paused })}>
              {me.paused ? "Resume passport" : "Pause passport"}
            </Act>
            <p className="note">Pausing stops everything at once, until you resume it.</p>
          </div>
          <div className="passport-lists">
            <section aria-labelledby="check">
              <h2 id="check">Others can check</h2>
              <ul className="facts">
                {CHECK(me.name).map((fact) => (
                  <li key={fact}>
                    <span className="outcome">
                      <Icon name="check" />
                    </span>
                    {fact}
                  </li>
                ))}
              </ul>
            </section>
            <section aria-labelledby="unseen">
              <h2 id="unseen">Others can’t see</h2>
              <ul className="facts">
                {PRIVATE.map((fact) => (
                  <li key={fact}>
                    <span className="outcome" data-state="stopped">
                      <Icon name="lock" />
                    </span>
                    {fact}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}
    </Page>
  )
}
