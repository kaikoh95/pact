import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react"
import { limits } from "../../../engine/src/limits.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Chip, Problem, Switch } from "../look/button.tsx"
import { Fold } from "../look/fold.tsx"
import { Icon } from "../look/icon.tsx"
import { Rows } from "../look/rows.tsx"
import { day } from "../look/words.ts"
import type { Learning, Like, Pressed, RecipeLine, Views } from "../../../service/src/contract.ts"
import { Dialog } from "./dialog.tsx"
import { grouped, holding, many, tasksOf, type Group } from "./knowledge.ts"
import { KnowledgeMap } from "./knowledge-map.tsx"
import { Markdown } from "./markdown.tsx"
import { LinesSkeleton } from "./page.tsx"
import { OnMac } from "./now.tsx"
import { Link } from "./router.tsx"
import { TabList } from "./tabs.tsx"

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
        <span className="note">{[day(like.at), like.helped ? `Helped ${like.helped === 1 ? "once" : `${like.helped} times`}` : ""].filter(Boolean).join(" · ")}</span>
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

function BringBack({ like }: { like: Like }) {
  return (
    <>
      <span>
        <span>{like.title || like.words}</span>
        <span className="note">{[like.aside === "replaced" ? "Pact found out something newer" : "It went along with jobs and never helped", like.where].filter(Boolean).join(" · ")}</span>
        {like.on && <OnMac on={like.on} />}
      </span>
      <Act look="quiet" onPress={() => send("like", { id: like.id, keep: true })}>
        Use again
      </Act>
    </>
  )
}

function ButtonLine({ button }: { button: Pressed }) {
  const { why, run } = useAction()
  return (
    <>
      <span>
        <span>“{button.name}” {button.did === "opens" ? "only opens the next step" : "does it at once"}</span>
        <span className="note">Seen {day(button.at)}</span>
        {button.on && <OnMac on={button.on} />}
      </span>
      <button type="button" className="link small" aria-label={`Forget what “${button.name}” does at ${button.where}`} onClick={() => void run(() => send("learn", { remove: button.id }))}>
        Forget
      </button>
      <Problem why={why} />
    </>
  )
}

const LinkLine = ({ to, name, about, on }: { to: string; name: string; about: string; on: RecipeLine["on"] }) => (
  <Link className="like-row" to={to}>
    <b>{name}</b>
    <span className="note">{about}</span>
    {on && <OnMac on={on} />}
  </Link>
)

function Part<T extends { id: string }>({ name, items, children }: { name: string; items: T[]; children: (item: T) => ReactNode }) {
  if (!items.length) return null
  return (
    <section className="known-part" aria-label={name}>
      <h3>{name}</h3>
      <Rows items={items} total={items.length} more={() => {}} label={name} className="lines" tall={72}>
        {children}
      </Rows>
    </section>
  )
}

function GroupInside({ group, onOpen }: { group: Group; onOpen: (id: string) => void }) {
  const note = (like: Like) => <LikeRow like={like} onOpen={() => onOpen(like.id)} />
  const tasks = tasksOf(group)
  return (
    <div className="known-inside">
      {tasks.length > 0 && <p className="labels">{tasks.slice(0, 6).map((task) => <Chip key={task}>{task}</Chip>)}</p>}
      <Part name="You told Pact" items={group.notes.filter((like) => !like.noted)}>{note}</Part>
      <Part name="Pact found out" items={group.notes.filter((like) => like.noted)}>{note}</Part>
      <Part name="What buttons do" items={group.buttons}>{(button) => <ButtonLine button={button} />}</Part>
      <Part name="Recipes" items={group.recipes}>{(one) => <LinkLine to={`/records/recipes/${one.id}`} name={one.name} about={one.about} on={one.on} />}</Part>
      <Part name="Promises" items={group.promises}>{(one) => <LinkLine to={`/promises/${one.id}`} name={one.title} about={one.sentence} on={one.on} />}</Part>
      <Part name="What you usually do" items={group.noticed}>{(line) => <Line line={line} />}</Part>
    </div>
  )
}

const VIEWS = [["list", "List"], ["map", "Map"]] as const

function Knows({ learnings }: { learnings: Views["learnings"] | undefined }) {
  const likes = useView("likes"), recipes = useView("recipes"), promises = useView("promises"), me = useView("me")
  const [view, setView] = useState<"list" | "map">("list")
  const [search, setSearch] = useState("")
  const [words, setWords] = useState("")
  const [open, setOpen] = useState<{ id: string | undefined }>()
  const [at, setAt] = useState<string>()
  const file = useRef<HTMLInputElement>(null)
  const { busy, why, run } = useAction()
  const ready = likes && recipes && promises && learnings
  const known = useMemo(() => grouped({ likes: likes ?? [], recipes: recipes ?? [], promises: promises?.open ?? [], buttons: learnings?.buttons ?? [], noticed: learnings?.lines ?? [] }), [likes, recipes, promises, learnings])
  const groups = [{ ...known.everywhere, id: "everywhere", name: "Everywhere" }, ...known.places].flatMap((group) => holding(group, search) ?? []).filter((group) => many(group) > 0)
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
  const nothing = (name: string): Group => ({ id: name, name, notes: [], recipes: [], promises: [], buttons: [], noticed: [] })
  const picked = at === "hub you" ? { ...known.everywhere, name: "You", recipes: [], promises: [] }
    : at === "hub recipes" ? { ...nothing("Recipes"), recipes: recipes ?? [] }
    : at === "hub promises" ? { ...nothing("Promises"), promises: promises?.open ?? [] }
    : known.places.find((group) => group.id === at)
  const openNote = (id: string) => (setAt(undefined), setOpen({ id }))
  return (
    <section className="panel gel likes" aria-labelledby="likes">
      <div className="row">
        <h2 id="likes">What Pact knows</h2>
        <TabList id="known-" label="How to show it" at={view} tabs={VIEWS} onPick={setView} />
      </div>
      <div id="known-panel" role="tabpanel" aria-labelledby={`known-${view}`} className="known-panel">
        {!ready ? (
          <div className="skeleton-shapes" aria-hidden="true">
            <LinesSkeleton rows={4} />
          </div>
        ) : view === "map" ? (
          <>
            <KnowledgeMap
              places={known.places} kind={me?.avatar ?? "fire"} at={at} onPick={setAt}
              counts={{ rules: 0, you: known.everywhere.notes.length + known.everywhere.noticed.length, recipes: recipes.length, promises: promises.open.length }}
            />
            <p className="note">{known.places.length ? "Tap a site, an app or a part to see what Pact knows about it. A dashed line joins places used for the same kind of task." : "Sites and apps appear here as Pact works with them."}</p>
          </>
        ) : (
          <>
            {(groups.length > 0 || search) && (
              <label className="search gel">
                <Icon name="search" size={18} />
                <input type="search" aria-label="Search what Pact knows" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} />
              </label>
            )}
            {groups.length > 0 ? (
              <Rows box items={groups} total={groups.length} more={() => {}} label="What Pact knows, by site and app" className="folds" tall={49}>
                {(group) => (
                  <Fold key={search ? "found" : "all"} start={!!search && groups.length <= 3} name={<b className="address">{group.name}</b>} end={many(group)}>
                    <GroupInside group={group} onOpen={openNote} />
                  </Fold>
                )}
              </Rows>
            ) : (
              <p className="note">{search ? "Nothing with those words." : "Nothing yet. What you like and how you want things done stays on your Macs, where you can change or forget it. Pact adds what it finds out about a site or app while it works for you."}</p>
            )}
            {known.aside.length > 0 && !search && (
              <Fold name="Set aside" end={known.aside.length}>
                <p className="note">Pact’s own notes that it no longer uses. What you wrote is never set aside.</p>
                <Part name="Notes set aside" items={known.aside}>{(like) => <BringBack like={like} />}</Part>
              </Fold>
            )}
          </>
        )}
      </div>
      {view === "list" && (
      <>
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
      </>
      )}
      <Problem why={why} />
      {at === "hub rules" ? (
        <Dialog title="Pact’s own rules" onClose={() => setAt(undefined)}>
          <p>They come before anything Pact learned: paying, deleting and giving access are always decided by them and your limits.</p>
          <Link className="link" to="/settings/limits">See your limits</Link>
          <div className="buttons end">
            <Button onClick={() => setAt(undefined)}>Close</Button>
          </div>
        </Dialog>
      ) : picked && (
        <Dialog title={picked.name} onClose={() => setAt(undefined)}>
          {many(picked) ? <GroupInside group={picked} onOpen={openNote} /> : <p className="note">Nothing yet.</p>}
          <div className="buttons end">
            <Button onClick={() => setAt(undefined)}>Close</Button>
          </div>
        </Dialog>
      )}
      {open && <LikeWindow key={open.id ?? "new"} id={open.id} onClose={() => setOpen(undefined)} />}
    </section>
  )
}

export function Learnings() {
  const learnings = useView("learnings")
  const settings = useView("settings")
  const some = !!learnings && (learnings.lines.length > 0 || !!learnings.buttons?.length)
  return (
    <div className="learnings">
      <Knows learnings={learnings ?? undefined} />
      <section className="panel gel likes" aria-labelledby="learned">
        <div className="row">
          <h2 id="learned">How Pact learns</h2>
          {some && (
            <Act look="quiet" onPress={() => send("learn", { clear: true })}>
              Forget habits and buttons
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
      </section>
    </div>
  )
}
