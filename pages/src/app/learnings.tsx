import { useState, type FormEvent } from "react"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Problem, Switch } from "../look/button.tsx"
import { day } from "../look/words.ts"
import type { How, Learning, Like } from "../../../service/src/contract.ts"
import { LinesSkeleton } from "./page.tsx"

export const LEARNINGS = "/records/learnings"

function SwitchRow({ name, about, on, onChange }: { name: string; about: string; on: boolean; onChange: () => Promise<unknown> }) {
  const { why, run } = useAction()
  return (
    <li>
      <span>
        <span>{name}</span>
        <span className="note">{about}</span>
      </span>
      <Switch label={name} on={on} onChange={() => void run(onChange)} />
      <Problem why={why} />
    </li>
  )
}

function Line({ line }: { line: Learning }) {
  const { why, run } = useAction()
  return (
    <li>
      <span>
        <span>{line.words}</span>
        <span className="note">{line.from}</span>
      </span>
      <button type="button" className="link small" aria-label={`Remove “${line.words}”`} onClick={() => void run(() => send("learn", { remove: line.id }))}>
        Remove
      </button>
      <Problem why={why} />
    </li>
  )
}

function LikeRow({ like }: { like: Like }) {
  const [words, setWords] = useState<string>()
  const { busy, why, run } = useAction()
  function save(event: FormEvent) {
    event.preventDefault()
    if (words?.trim()) void run(async () => (await send("like", { id: like.id, words: words.trim() }), setWords(undefined)))
  }
  return (
    <li>
      {words === undefined ? (
        <>
          <span>
            <span>{like.words}</span>
            <span className="note">{like.from ? `From ${like.from}, ${day(like.at)}` : day(like.at)}</span>
          </span>
          <span className="row-links">
            <button type="button" className="link small" aria-label={`Change “${like.words}”`} onClick={() => setWords(like.words)}>
              Change
            </button>
            <button type="button" className="link small" aria-label={`Forget “${like.words}”`} onClick={() => void run(() => send("like", { id: like.id, words: null }))}>
              Forget
            </button>
          </span>
        </>
      ) : (
        <form className="inline" onSubmit={save} onKeyDown={(event) => event.key === "Escape" && setWords(undefined)}>
          <input className="field" aria-label="Change what it remembers" maxLength={500} autoFocus value={words} onChange={(event) => setWords(event.target.value)} />
          <Button submit look="go" busy={busy}>
            Save
          </Button>
        </form>
      )}
      <Problem why={why} />
    </li>
  )
}

function Likes() {
  const likes = useView("likes")
  const [words, setWords] = useState("")
  const { busy, why, run } = useAction()
  function add(event: FormEvent) {
    event.preventDefault()
    if (words.trim()) void run(async () => (await send("like", { words: words.trim() }), setWords("")))
  }
  return (
    <section className="panel gel" aria-labelledby="likes">
      <h2 id="likes">What you told Pact</h2>
      {!likes && (
        <div className="skeleton-shapes" aria-hidden="true">
          <LinesSkeleton rows={2} />
        </div>
      )}
      {likes?.length === 0 && <p className="note">Nothing yet. What you like stays on your Mac, where you can change or forget it.</p>}
      <ul className="lines">
        {likes?.map((like) => (
          <LikeRow key={like.id} like={like} />
        ))}
      </ul>
      <form className="inline" onSubmit={add}>
        <input className="field" aria-label="Something to remember" maxLength={500} placeholder="Something to remember" value={words} onChange={(event) => setWords(event.target.value)} />
        <Button submit busy={busy}>
          Add
        </Button>
      </form>
      <Problem why={why} />
    </section>
  )
}

function HowRow({ how }: { how: How }) {
  const [words, setWords] = useState<string>()
  const { busy, why, run } = useAction()
  function save(event: FormEvent) {
    event.preventDefault()
    if (words?.trim()) void run(async () => (await send("how", { id: how.id, words: words.trim() }), setWords(undefined)))
  }
  return (
    <li>
      {words === undefined ? (
        <>
          <span>
            <span>{how.words}</span>
            <span className="note">{how.from ? `Pact noted this in ${how.from}, ${day(how.at)}` : `You added this, ${day(how.at)}`}</span>
          </span>
          <span className="row-links">
            <button type="button" className="link small" aria-label={`Change “${how.words}”`} onClick={() => setWords(how.words)}>
              Change
            </button>
            <button type="button" className="link small" aria-label={`Remove “${how.words}”`} onClick={() => void run(() => send("how", { id: how.id, words: null }))}>
              Remove
            </button>
          </span>
        </>
      ) : (
        <form className="inline" onSubmit={save} onKeyDown={(event) => event.key === "Escape" && setWords(undefined)}>
          <input className="field" aria-label="Change this note" maxLength={500} autoFocus value={words} onChange={(event) => setWords(event.target.value)} />
          <Button submit look="go" busy={busy}>
            Save
          </Button>
        </form>
      )}
      <Problem why={why} />
    </li>
  )
}

function Hows() {
  const hows = useView("hows")
  const [where, setWhere] = useState("")
  const [words, setWords] = useState("")
  const { busy, why, run } = useAction()
  const places = [...new Set(hows?.map((how) => how.where))]
  function add(event: FormEvent) {
    event.preventDefault()
    if (where.trim() && words.trim()) void run(async () => (await send("how", { where: where.trim(), words: words.trim() }), setWords("")))
  }
  return (
    <section className="panel gel hows" aria-labelledby="hows">
      <div className="row">
        <h2 id="hows">How things work</h2>
        {!!hows?.length && (
          <Act look="quiet" onPress={() => send("how", { clear: true })}>
            Clear all
          </Act>
        )}
      </div>
      {!hows && (
        <div className="skeleton-shapes" aria-hidden="true">
          <LinesSkeleton rows={2} />
        </div>
      )}
      {hows?.length === 0 && <p className="note">Nothing yet. When a job of yours ends, Pact notes what it found out about the site or app, so the next job there starts from it. The notes stay on your Mac and go only to your own AI.</p>}
      {places.map((place) => (
        <div key={place}>
          <h3>{place}</h3>
          <ul className="lines">
            {hows!
              .filter((how) => how.where === place)
              .map((how) => (
                <HowRow key={how.id} how={how} />
              ))}
          </ul>
        </div>
      ))}
      <form className="inline" onSubmit={add}>
        <input className="field" aria-label="Site or app" maxLength={253} placeholder="Site or app, such as shop.example" value={where} onChange={(event) => setWhere(event.target.value)} />
        <input className="field" aria-label="How it works there" maxLength={500} placeholder="How it works there" value={words} onChange={(event) => setWords(event.target.value)} />
        <Button submit busy={busy}>
          Add
        </Button>
      </form>
      <Problem why={why} />
    </section>
  )
}

export function Learnings() {
  const learnings = useView("learnings")
  const settings = useView("settings")
  const lines = learnings?.lines ?? []
  return (
    <div className="learnings">
      <Likes />
      <section className="panel gel" aria-labelledby="learned">
        <div className="row">
          <h2 id="learned">What Pact noticed</h2>
          {lines.length > 0 && (
            <Act look="quiet" onPress={() => send("learn", { clear: true })}>
              Clear all
            </Act>
          )}
        </div>
        <ul className="lines">
          {learnings && (
            <SwitchRow name="Learn from my jobs" about="Pact notices what you usually ask and pick, to suggest it next time, and notes how sites and apps work. It stays on your Mac and goes only to your own AI." on={learnings.on} onChange={() => send("learn", { on: !learnings.on })} />
          )}
          {settings && <SwitchRow name="Offer to save recipes" about="After a job that went well, Pact offers to keep its steps" on={settings.offerRecipes} onChange={() => send("settings", { offerRecipes: !settings.offerRecipes })} />}
        </ul>
        {(!learnings || !settings) && (
          <div className="skeleton-shapes" aria-hidden="true">
            <LinesSkeleton rows={2} />
          </div>
        )}
        {learnings && !learnings.on && <p className="note">Learning is off. Nothing is noticed or noted, and nothing about your habits goes with a suggestion.</p>}
        {learnings?.on && lines.length === 0 && <p className="note">Nothing yet. As you run jobs, what you usually ask for shows here, and you can remove any of it.</p>}
        <ul className="lines">
          {lines.map((line) => (
            <Line key={line.id} line={line} />
          ))}
        </ul>
      </section>
      <Hows />
    </div>
  )
}
