import { useRef, useState, type FormEvent } from "react"
import { limits } from "../../../engine/src/limits.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Problem, Switch } from "../look/button.tsx"
import { Rows } from "../look/rows.tsx"
import { day } from "../look/words.ts"
import type { Learning, Like } from "../../../service/src/contract.ts"
import { Dialog } from "./dialog.tsx"
import { Markdown } from "./markdown.tsx"
import { LinesSkeleton } from "./page.tsx"
import { OnMac } from "./now.tsx"
import { Link } from "./router.tsx"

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
    <>
      <span>
        <span>{line.words}</span>
        <span className="note">{line.from}</span>
        {line.on && <OnMac on={line.on} />}
      </span>
      <button type="button" className="link small" aria-label={`Remove “${line.words}”`} onClick={() => void run(() => send("learn", { remove: line.id }))}>
        Remove
      </button>
      <Problem why={why} />
    </>
  )
}

function LikeRow({ like, onOpen }: { like: Like; onOpen: () => void }) {
  return (
    <>
      <button type="button" className="like-row" onClick={onOpen}>
        <b>{like.title || like.words}</b>
        {like.title && like.words && <span className="note">{like.words}</span>}
        <span className="note">{[like.where && `For ${like.where}`, day(like.at)].filter(Boolean).join(" · ")}</span>
        {like.on && <OnMac on={like.on} />}
      </button>
      {(like.noted || like.from) && (
        <span className="note">
          {like.noted ? "Noted by Pact" : "From"}
          {like.from && like.job && (
            <>
              {like.noted && " in"}{" "}
              <Link className="link" to={`/job/${like.job}`}>
                {like.from}
              </Link>
            </>
          )}
        </span>
      )}
    </>
  )
}

function LikeWindow({ id, onClose }: { id: string | undefined; onClose: () => void }) {
  const kept = useView(id === undefined ? undefined : `like/${id}`)
  const [editing, setEditing] = useState(id === undefined)
  const [title, setTitle] = useState<string>()
  const [words, setWords] = useState<string>()
  const [where, setWhere] = useState<string>()
  const { busy, why, run } = useAction()
  const name = title ?? kept?.title ?? ""
  const text = words ?? kept?.words ?? ""
  const place = where ?? kept?.where ?? ""
  function save(event: FormEvent) {
    event.preventDefault()
    if (!text.trim()) return
    void run(async () => (await send("like", { ...(id !== undefined && { id }), words: text, title: name.trim() || null, where: place.trim() || null }), onClose()))
  }
  const forget = id !== undefined && (
    <Button look="danger" onClick={() => void run(async () => (await send("like", { id, words: null }), onClose()))}>
      Forget
    </Button>
  )
  return (
    <Dialog title={kept?.title ?? (id === undefined ? "A longer note" : "What you told Pact")} onClose={onClose}>
      {id !== undefined && kept === null ? (
        <p className="note">Pact no longer remembers this.</p>
      ) : id !== undefined && !kept ? (
        <div className="skeleton-shapes" aria-hidden="true">
          <LinesSkeleton rows={3} />
        </div>
      ) : !editing ? (
        <>
          <p className="note">{[kept!.noted ? `Noted by Pact${kept!.from ? ` in ${kept!.from}` : ""}` : kept!.from && `From ${kept!.from}`, kept!.where && `For ${kept!.where}`, day(kept!.at)].filter(Boolean).join(" · ")}</p>
          <div className="like-text" role="region" aria-label="The note" tabIndex={0}>
            <Markdown text={kept!.words} theirs />
          </div>
          <Problem why={why} />
          <div className="buttons end">
            {forget}
            <Button onClick={onClose}>Close</Button>
            <Button look="go" autoFocus onClick={() => setEditing(true)}>
              Edit
            </Button>
          </div>
        </>
      ) : (
        <form onSubmit={save}>
          <label>
            <span className="note">Title. Leave it empty to use the first line.</span>
            <input className="field" maxLength={255} value={name} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <textarea className="field like-text" aria-label="What Pact should know" rows={10} autoFocus value={text} onChange={(event) => setWords(event.target.value)} />
          <label>
            <span className="note">Only for one site or app. Leave it empty to use it everywhere.</span>
            <input className="field" maxLength={253} placeholder="Such as shop.example or Mail" value={place} onChange={(event) => setWhere(event.target.value)} />
          </label>
          <Problem why={why} />
          <div className="buttons end">
            {forget}
            <Button onClick={onClose}>Cancel</Button>
            <Button submit look="go" busy={busy}>
              Save
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  )
}

const ROOM = 4096

function Likes() {
  const likes = useView("likes")
  const [words, setWords] = useState("")
  const [open, setOpen] = useState<{ id: string | undefined }>()
  const file = useRef<HTMLInputElement>(null)
  const { busy, why, run } = useAction()
  function add(event: FormEvent) {
    event.preventDefault()
    if (words.trim()) void run(async () => (await send("like", { words: words.trim() }), setWords("")))
  }
  async function upload(chosen: File | undefined) {
    if (!chosen) return
    const text = await chosen.text()
    if (text.includes("\0") || !text.trim()) throw new Error("Pact can keep only a file of plain text, such as .md or .txt.")
    if (new Blob([JSON.stringify(text)]).size > limits.app.saidBytes - ROOM) throw new Error(`That file is too large to send to your Mac in one go. About ${Math.floor(limits.app.saidBytes / 1024)} KB of text fits.`)
    await send("like", { title: chosen.name.slice(0, 255), words: text })
  }
  return (
    <section className="panel gel likes" aria-labelledby="likes">
      <h2 id="likes">What you told Pact</h2>
      {!likes && (
        <div className="skeleton-shapes" aria-hidden="true">
          <LinesSkeleton rows={2} />
        </div>
      )}
      {likes?.length === 0 && <p className="note">Nothing yet. What you like and how you want things done stays on your Macs, where you can change or forget it. Pact adds what it finds out about a site or app while it works for you.</p>}
      {!!likes?.length && (
        <Rows box items={likes} total={likes.length} more={() => {}} label="What you told Pact" className="lines" tall={108}>
          {(like) => <LikeRow like={like} onOpen={() => setOpen({ id: like.id })} />}
        </Rows>
      )}
      <form className="inline" onSubmit={add}>
        <input className="field" aria-label="Something to remember" maxLength={500} placeholder="Something to remember" value={words} onChange={(event) => setWords(event.target.value)} />
        <Button submit busy={busy}>
          Add
        </Button>
      </form>
      <div className="buttons">
        <Button icon="plus" onClick={() => setOpen({ id: undefined })}>
          Add a longer note
        </Button>
        <Button icon="plus" onClick={() => file.current?.click()}>
          Upload a file
        </Button>
        <input ref={file} type="file" hidden accept=".md,.txt,.markdown,text/*" onChange={(event) => { const chosen = event.target.files?.[0]; event.target.value = ""; void run(() => upload(chosen)) }} />
      </div>
      <Problem why={why} />
      {open && <LikeWindow key={open.id ?? "new"} id={open.id} onClose={() => setOpen(undefined)} />}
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
            <SwitchRow name="Learn from my jobs" about="Pact notices what you usually ask and pick, to suggest it next time, and notes how sites and apps work. It stays on your Macs and goes only to your own AI." on={learnings.on} onChange={() => send("learn", { on: !learnings.on })} />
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
        {lines.length > 0 && (
          <Rows box items={lines} total={lines.length} more={() => {}} label="What Pact noticed" className="lines" tall={64}>
            {(line) => <Line line={line} />}
          </Rows>
        )}
      </section>
    </div>
  )
}
