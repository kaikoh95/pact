import { useState, type FormEvent } from "react"
import type { Ai, Like, Settings as Chosen } from "../../../service/src/contract.ts"
import type { Kind } from "../../../engine/src/types.ts"
import { chooseFolder, inApp } from "../bridge.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Chip, Problem, Switch } from "../look/button.tsx"
import { Skeleton } from "../look/skeleton.tsx"
import { Face } from "../look/face.tsx"
import { Icon, type IconName } from "../look/icon.tsx"
import { ThemeButton } from "../look/theme.tsx"
import { day, percent, time } from "../look/words.ts"
import { Account } from "./account.tsx"
import { AT_THE_MAC, offered } from "./here.tsx"
import { Dialog } from "./dialog.tsx"
import { LinesSkeleton, Page, PanelSkeleton } from "./page.tsx"
import { NoticesSetting, useNotices } from "./notices.tsx"
import { VoiceSettings } from "./call.tsx"
import { Named } from "./passport.tsx"
import { Link } from "./router.tsx"
import { LEARNINGS } from "./learnings.tsx"
import { Versions } from "./version.tsx"

export const AVATARS: [Kind, string][] = [
  ["water", "Dew"],
  ["fire", "Ember"],
  ["grass", "Fern"],
]

/** Picking another avatar brings its name along, unless you have given yours one of your own. */
export function useAvatar() {
  const me = useView("me")
  const [picked, setPicked] = useState<Kind>()
  const { why, run } = useAction()
  const pick = (kind: Kind) => {
    if (!me || kind === me.avatar) return
    setPicked(kind)
    const own = !AVATARS.some(([, name]) => name === me.pact)
    const name = AVATARS.find(([one]) => one === kind)![1]
    void run(() => send("me", { avatar: kind, ...(own ? {} : { pact: name }) })).then(() => setPicked(undefined))
  }
  return { avatar: picked ?? me?.avatar, pick, why }
}

export const AI_STATE: Record<Ai["state"], [string, "good" | "warm" | "soft"]> = {
  "in use": ["In use", "good"],
  ready: ["Ready", "good"],
  "not asked": ["Found", "soft"],
  "signed out": ["Signed out", "warm"],
  "at its limit": ["At its limit", "warm"],
  off: ["Off", "soft"],
  "not here": ["Not here", "soft"],
}

function planned({ used, until }: NonNullable<Ai["plan"]>) {
  const on = until === undefined ? undefined : day(until)
  const again = on === "Today" ? `at ${time(until!)}` : on === "Tomorrow" ? "tomorrow" : on && `on ${on}`
  return `${percent(used)} of your plan used${again ? `, starts again ${again}` : ""}`
}

/** Using an AI for the first time uses the person's account, so it is asked about once. */
function AiRow({ ai }: { ai: Ai }) {
  const [asking, setAsking] = useState(false)
  const { busy, why, run } = useAction()
  const [state, tone] = AI_STATE[ai.state]
  const use = (use: boolean) => void run(async () => (await send("ai", { id: ai.id, use }), setAsking(false)))
  return (
    <li className="ai">
      <span>
        <span>
          <b>{ai.name}</b>
        </span>
        <span className="note">{ai.note ?? ai.about}</span>
        {ai.plan && <span className="note">{planned(ai.plan)}</span>}
      </span>
      <span className="ai-side">
        <Chip tone={tone}>{state}</Chip>
        {ai.state === "not here" && ai.get && (
          <a className="btn plain" href={ai.get} target="_blank" rel="noreferrer">
            Get {ai.name}
          </a>
        )}
        {(ai.state === "ready" || ai.state === "off" || ai.state === "not asked") && (
          <Button busy={busy} onClick={() => (ai.state === "not asked" && !ai.local ? setAsking(true) : use(true))}>
            Use it
          </Button>
        )}
        {ai.state === "in use" && (
          <Button look="quiet" busy={busy} onClick={() => use(false)}>
            Turn off
          </Button>
        )}
      </span>
      {ai.state === "in use" && ai.models && ai.models.length > 0 && (
        <label className="model">
          <span>Which one</span>
          <span className="select">
            <select className="field" aria-label={`${ai.name} model`} value={ai.model ?? ""} onChange={(event) => void run(() => send("ai", { id: ai.id, use: true, model: event.target.value || null }))}>
              <option value="">Its own choice</option>
              {ai.models.map((model) => (
                <option key={model}>{model}</option>
              ))}
            </select>
            <Icon name="chevron-down" size={18} />
          </span>
        </label>
      )}
      <Problem why={why} />
      {asking && (
        <Dialog title={`Use ${ai.name}?`} onClose={() => setAsking(false)}>
          <p>It uses your account with it, and what you ask may be sent to the company that makes it.</p>
          <Problem why={why} />
          <div className="buttons end">
            <Button onClick={() => setAsking(false)}>Not now</Button>
            <Button look="go" busy={busy} onClick={() => use(true)}>
              Use {ai.name}
            </Button>
          </div>
        </Dialog>
      )}
    </li>
  )
}

function Look() {
  const me = useView("me")
  const { avatar, pick, why } = useAvatar()
  return (
    <section className="panel gel" aria-labelledby="look">
      <div className="row">
        <h2 id="look">Look</h2>
        <div className="row">
          <span aria-hidden="true">Theme</span>
          <ThemeButton />
        </div>
      </div>
      <fieldset className="avatars">
        <legend className="hidden">Avatar</legend>
        {AVATARS.map(([kind, name]) => (
          <label key={kind}>
            <input type="radio" name="avatar" checked={avatar === kind} onChange={() => pick(kind)} />
            <span className="avatar-face">
              <Face kind={kind} size={96} />
            </span>
            <span>{name}</span>
          </label>
        ))}
      </fieldset>
      <Problem why={why} />
      {me && <Named value={me.pact} label="Your Pact’s name" button="Rename your Pact" most={60} onSave={(pact) => send("me", { pact })} />}
    </section>
  )
}

type Choice = "stillness" | "largerText" | "readAloud" | "record"

/** Each switch answers for itself, so that pressing the next one is never ignored. */
function SwitchRow({ name, about, on, onChange }: { name: string; about?: string | undefined; on: boolean; onChange: () => Promise<unknown> }) {
  const { why, run } = useAction()
  return (
    <li>
      <span>
        <span>{name}</span>
        {about && <span className="note">{about}</span>}
      </span>
      <Switch label={name} on={on} onChange={() => void run(onChange)} />
      <Problem why={why} />
    </li>
  )
}

function Choices({ id, title, rows, settings }: { id: string; title: string; rows: [Choice, string, string?][]; settings: Chosen }) {
  return (
    <section className="panel gel" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <ul className="lines">
        {rows.map(([key, name, about]) => (
          <SwitchRow key={key} name={name} about={about} on={settings[key]} onChange={() => send("settings", { [key]: !settings[key] })} />
        ))}
      </ul>
    </section>
  )
}

export const SWITCHES = [
  ["see", "See the screen", "So it knows where things are"],
  ["click", "Click and type", "So it can do them for you"],
] as const

function Screen({ settings }: { settings: Chosen }) {
  const me = useView("me")
  if (!me) return null
  return (
    <section className="panel gel" aria-labelledby="screen">
      <h2 id="screen">Screen</h2>
      <ul className="lines">
        {/* The Mac keeps these switches itself, so pressing one opens the right page there. */}
        {SWITCHES.map(([which, name, about]) => (
          offered("switch") ? (
            <SwitchRow key={which} name={name} about={me.switches[which] ? about : "Off. Turn it on in the Mac’s settings."} on={me.switches[which]} onChange={() => send("switch", { which })} />
          ) : (
            <li key={which}>
              <span>
                <span>{name}</span>
                <span className="note">{AT_THE_MAC}</span>
              </span>
              <b>{me.switches[which] ? "On" : "Off"}</b>
            </li>
          )
        ))}
        {/* Pact asks before it looks. This is their "Always", and where they take it back. */}
        <SwitchRow name="Pact may look at the whole screen" about="Without asking you first" on={settings.wholeScreen === true} onChange={() => send("settings", { wholeScreen: !settings.wholeScreen })} />
      </ul>
    </section>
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
      <h2 id="likes">What Pact remembers</h2>
      {/* The AI panel beside it says "Loading" for both. */}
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

function Data() {
  const [saved, setSaved] = useState<string>()
  const [address, setAddress] = useState<string>()
  const me = useView("me")
  const mac = me?.mac.name ?? "this Mac"
  /** In the app's own window the person says where. Anywhere else nobody is asked, and it goes to the Mac's Documents. */
  async function save() {
    const into = inApp ? await chooseFolder() : undefined
    if (inApp && !into) return
    const { file } = await send("saveCopy", into ? { into } : {})
    setSaved(into ? `Saved to ${file}` : `Saved on ${mac} in Documents › Pact copies`)
  }
  return (
    <Card as="section" className="data" aria-labelledby="data">
      <div>
        <h2 id="data">Your data</h2>
        <p className="note">Kept on {mac}</p>
      </div>
      <p className="note">
        A copy is a folder with every job (what was asked and done, its proof, picture and films), your recipes, and your settings, limits and what Pact remembers. Your keys, sign-ins and passwords are not in it.
        {!inApp && ` It is saved on ${mac}, in Documents › Pact copies.`}
      </p>
      <div className="buttons">
        <Act onPress={save}>Save a copy</Act>
        {offered("door") && <Act onPress={async () => setAddress((await send("door", {})).address)}>Open in a browser</Act>}
      </div>
      {saved && (
        <p className="note full" role="status">
          {saved}
        </p>
      )}
      {address && (
        <p className="full" role="status">
          This way in works once, for two minutes.{" "}
          <a className="link" href={address} target="_blank" rel="noreferrer">
            Open Pact
          </a>
        </p>
      )}
    </Card>
  )
}

/** The parts of Settings that are a page of their own here. Passport, Limits and the Mac have pages of theirs. */
const SECTIONS = ["ai", "look", "easier", "jobs", "notices", "voice", "screen", "remembers", "account", "data"] as const
type Section = (typeof SECTIONS)[number]
export const isSection = (name: string | undefined): name is Section | undefined => name === undefined || SECTIONS.some((one) => one === name)
const BACK = { to: "/settings", words: "Settings" }

function Ais() {
  const ais = useView("ais")
  return (
    <section className="panel gel" aria-labelledby="ai">
      <div className="row">
        <h2 id="ai">AI</h2>
        <Act look="quiet" onPress={() => send("look", {})}>
          Look again
        </Act>
      </div>
      {!ais && (
        <Skeleton>
          <LinesSkeleton rows={3} />
        </Skeleton>
      )}
      <ul className="lines">
        {ais?.map((ai) => (
          <AiRow key={ai.id} ai={ai} />
        ))}
      </ul>
    </section>
  )
}

/** One part of Settings on a page of its own. Those that are switches wait for what is chosen. */
function One({ section }: { section: Section }) {
  const settings = useView("settings")
  const titles: Record<Section, string> = { ai: "AI", look: "Look", easier: "Easier to use", jobs: "Jobs", notices: "Notices", voice: "Voice", screen: "Screen", remembers: "What Pact remembers", account: "Account", data: "Your data" }
  const waits = section === "easier" || section === "jobs" || section === "screen"
  return (
    <Page title={titles[section]} back={BACK}>
      {waits && !settings && (
        <Skeleton>
          <PanelSkeleton rows={3} />
        </Skeleton>
      )}
      {/* the page is named above: a part's own heading would say it a second time */}
      <div className="setting-one" data-section={section}>
        {section === "ai" && <Ais />}
        {section === "look" && <Look />}
        {section === "easier" && settings && <Choices id="easier" title="Easier to use" settings={settings} rows={[["stillness", "Reduce motion"], ["largerText", "Larger text"], ["readAloud", "Read steps aloud"]]} />}
        {section === "jobs" && settings && <Choices id="jobs" title="Jobs" settings={settings} rows={[["record", "Record jobs", "Video with sound, kept on your Mac"]]} />}
        {section === "notices" && <NoticesSetting />}
        {section === "voice" && <VoiceSettings />}
        {section === "screen" && settings && <Screen settings={settings} />}
        {section === "remembers" && <Likes />}
        {section === "account" && <Account />}
        {section === "data" && <Data />}
      </div>
    </Page>
  )
}

type CardLine = { to: string; icon: IconName; name: string; about: string }

/** Settings: one card for each part, and each part on a page of its own. Passport is first: pausing it stops everything. */
export function Settings({ section, update }: { section?: Section | undefined; update?: boolean }) {
  const me = useView("me")
  const notices = useNotices()
  const voices = useView("voices")
  const account = useView("account")
  if (section) return <One section={section} />
  const cards: (CardLine | false | null | undefined)[] = [
    { to: "/settings/passport", icon: "id-card", name: "Passport", about: "Pause everything at once, your name and your key" },
    { to: "/settings/limits", icon: "sliders-horizontal", name: "Limits", about: "What Pact may spend and send without asking" },
    { to: "/settings/ai", icon: "bot", name: "AI", about: "Which AI does the work" },
    { to: "/settings/look", icon: "sun", name: "Look", about: "Theme, avatar and your Pact’s name" },
    { to: "/settings/easier", icon: "eye", name: "Easier to use", about: "Less motion, larger text, steps read aloud" },
    { to: "/settings/jobs", icon: "list", name: "Jobs", about: "Recording what Pact does" },
    // these three are only where there is something to set
    notices && { to: "/settings/notices", icon: "message-circle", name: "Notices", about: "When Pact or a room needs you" },
    voices && { to: "/settings/voice", icon: "mic", name: "Voice", about: "Talking with your Pact on a call" },
    { to: "/settings/screen", icon: "monitor", name: "Screen", about: "What Pact may see and do on your Mac" },
    { to: "/settings/remembers", icon: "book-open", name: "What Pact remembers", about: "What you like, kept on your Mac" },
    // lives under Records; this is the one way there from Settings
    { to: LEARNINGS, icon: "sparkles", name: "Learnings", about: "What Pact has noticed about how you ask, and offering recipes" },
    { to: "/settings/mac", icon: "laptop", name: me?.mac.name ?? "This Mac", about: "How it’s doing, and what Pact keeps there" },
    account && { to: "/settings/account", icon: "user", name: "Account", about: "Signing in, so your browsers reach this Mac" },
    { to: "/settings/data", icon: "download", name: "Your data", about: "Save a copy of everything" },
  ]
  return (
    <Page title="Settings">
      <ul className="setting-cards">
        {cards.map(
          (card) =>
            card && (
              <li key={card.to}>
                <Link className="card this-mac" to={card.to}>
                  <Icon name={card.icon} size={26} />
                  <span>
                    <b>{card.name}</b>
                    <span className="note">{card.about}</span>
                  </span>
                  <Icon name="chevron-right" />
                </Link>
              </li>
            ),
        )}
      </ul>
      <Versions open={update} />
    </Page>
  )
}
