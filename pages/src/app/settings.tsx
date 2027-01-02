import { useId, useState } from "react"
import type { Ai, Settings as Chosen } from "../../../service/src/contract.ts"
import type { Kind } from "../../../engine/src/types.ts"
import { chooseFolder, inApp } from "../bridge.ts"
import { send, useView } from "../line.ts"
import { away } from "../wire.ts"
import { useViewOf } from "../look/there.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Chip, Problem, Switch } from "../look/button.tsx"
import { Skeleton } from "../look/skeleton.tsx"
import { OwnFace } from "../look/face.tsx"
import { Icon, type IconName } from "../look/icon.tsx"
import { ThemeButton } from "../look/theme.tsx"
import { day, percent, time } from "../look/words.ts"
import { Account } from "./account.tsx"
import { Dialog } from "./dialog.tsx"
import { Floating } from "./floating.tsx"
import { LinesSkeleton, Page, PanelSkeleton } from "./page.tsx"
import { NoticesSetting, useNotices } from "./notices.tsx"
import { useAllNotes } from "./notes.tsx"
import { VoiceSettings } from "./call.tsx"
import { sendTo } from "./on-mac.ts"
import { Named } from "./passport.tsx"
import { go, Link } from "./router.tsx"
import { MacUpdate, PastUpdates, Versions } from "./version.tsx"

export const AVATARS: [Kind, string][] = [
  ["water", "Dew"],
  ["fire", "Ember"],
  ["grass", "Fern"],
]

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

const AI_STATE: Record<Ai["state"], [string, "good" | "warm" | "soft"]> = {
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

function AiRow({ ai, mac }: { ai: Ai; mac: string | undefined }) {
  const [asking, setAsking] = useState(false)
  const { busy, why, run } = useAction()
  const [state, tone] = AI_STATE[ai.state]
  const use = (use: boolean) => void run(async () => (await sendTo(mac, "ai", { id: ai.id, use }), setAsking(false)))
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
            <select className="field" aria-label={`${ai.name} model`} value={ai.model ?? ""} onChange={(event) => void run(() => sendTo(mac, "ai", { id: ai.id, use: true, model: event.target.value || null }))}>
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
              <OwnFace kind={kind} size={96} />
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

export function SwitchRow({ name, about, on, onChange }: { name: string; about?: string | undefined; on: boolean; onChange: () => Promise<unknown> }) {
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

export const OPENS_ON_MAC = "This opens the settings on your Mac."

export const SWITCHES = [
  ["see", "See the screen", "So it knows where things are"],
  ["click", "Click and type", "So it can do them for you"],
] as const

/** mac: another Mac of the person. None: this one. */
export function ScreenSwitches({ mac }: { mac?: { id: string; name: string } }) {
  const switches = useViewOf(mac?.id, "me")?.switches
  const opens = mac ? ` This opens the settings on ${mac.name}.` : away() ? ` ${OPENS_ON_MAC}` : ""
  return SWITCHES.map(([which, name, about]) => switches && (
    <SwitchRow key={which} name={name} about={switches[which] ? about : `Off. Turn it on in the Mac’s settings.${opens}`} on={switches[which]} onChange={() => sendTo(mac?.id, "switch", { which })} />
  ))
}

function Screen() {
  const me = useView("me")
  if (!me) return null
  return (
    <section className="panel gel" aria-labelledby="screen">
      <h2 id="screen">Screen</h2>
      <ul className="lines">
        <ScreenSwitches />
        {me.login !== undefined && <SwitchRow name="Open Pact when you log in" about="So your phone can reach this Mac after a restart" on={me.login} onChange={() => send("login", { on: !me.login })} />}
      </ul>
    </section>
  )
}

function Data() {
  const [saved, setSaved] = useState<string>()
  const [address, setAddress] = useState<string>()
  const [opened, setOpened] = useState(false)
  const me = useView("me")
  const mac = me?.mac.name ?? "this Mac"
  async function open() {
    const door = await send("door", {})
    if (door.address) setAddress(door.address)
    else setOpened(true)
  }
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
        <Act onPress={open}>Open in a browser</Act>
      </div>
      {saved && (
        <p className="note full" role="status">
          {saved}
        </p>
      )}
      {opened && (
        <p className="note full" role="status">
          Opened in a browser on {mac}.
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

const SECTIONS = ["ai", "look", "easier", "jobs", "notices", "voice", "screen", "floating", "account", "data"] as const
type Section = (typeof SECTIONS)[number]
export const isSection = (name: string | undefined): name is Section | undefined => name === undefined || (SECTIONS.some((one) => one === name) && (name !== "floating" || inApp))
const BACK = { to: "/settings", words: "Settings" }

export function Ais({ mac }: { mac?: string }) {
  const id = useId()
  const ais = useViewOf(mac, "ais")
  return (
    <section className={mac === undefined ? "panel gel" : undefined} aria-labelledby={id}>
      <div className="row">
        <h2 id={id}>AI</h2>
        <Act look="quiet" onPress={() => sendTo(mac, "look", {})}>
          Look again
        </Act>
      </div>
      {ais === undefined && (
        <Skeleton>
          <LinesSkeleton rows={3} />
        </Skeleton>
      )}
      <ul className="lines">
        {ais?.map((ai) => (
          <AiRow key={ai.id} ai={ai} mac={mac} />
        ))}
      </ul>
    </section>
  )
}

function One({ section }: { section: Section }) {
  const settings = useView("settings"), me = useView("me")
  const titles: Record<Section, string> = { ai: "AI", look: "Look", easier: "Easier to use", jobs: "Jobs", notices: "Notices", voice: "Voice", screen: "Screen", floating: "Floating Pact", account: "Account", data: "Your data" }
  const waits = section === "easier" || section === "jobs" || section === "screen" || section === "floating"
  return (
    <Page title={titles[section]} back={BACK}>
      {waits && !settings && (
        <Skeleton>
          <PanelSkeleton rows={3} />
        </Skeleton>
      )}
      <div className="setting-one" data-section={section}>
        {section === "ai" && <Ais />}
        {section === "look" && <Look />}
        {section === "easier" && settings && <Choices id="easier" title="Easier to use" settings={settings} rows={[["stillness", "Reduce motion"], ["largerText", "Larger text"], ["readAloud", "Read steps aloud"]]} />}
        {section === "jobs" && settings && <Choices id="jobs" title="Jobs" settings={settings} rows={[["record", "Record jobs", "Video with sound, kept on your Mac"]]} />}
        {section === "notices" && <NoticesSetting />}
        {section === "voice" && <VoiceSettings />}
        {section === "screen" && <Screen />}
        {section === "floating" && settings && <Floating settings={settings} mac={me?.mac.name ?? "your Mac"} />}
        {section === "account" && <Account />}
        {section === "data" && <Data />}
      </div>
    </Page>
  )
}

type CardLine = { to: string; icon: IconName; name: string; about: string }

/** update: the update question is open, for this Mac or for the Mac of theirs with that id. */
export function Settings({ section, update }: { section?: Section | undefined; update?: true | string }) {
  const notices = useNotices()
  const voices = useView("voices")
  const account = useView("account")
  const wrong = useAllNotes().filter((note) => note.stops)
  if (section) return <One section={section} />
  const cards: (CardLine | false | null | undefined)[] = [
    { to: "/settings/mac", icon: "laptop", name: "Pairings", about: "Your machines and browsers" },
    account && { to: "/settings/account", icon: "user", name: "Account", about: "Signing in, so your browsers reach this Mac" },
    { to: "/settings/passport", icon: "id-card", name: "Passport", about: "Pause all your Macs at once, or revoke one" },
    { to: "/settings/limits", icon: "sliders-horizontal", name: "Limits", about: "What Pact may spend and send without asking" },
    { to: "/settings/ai", icon: "bot", name: "AI", about: "Which AI does the work" },
    { to: "/settings/look", icon: "sun", name: "Look", about: "Theme, avatar and your Pact’s name" },
    { to: "/settings/easier", icon: "eye", name: "Easier to use", about: "Less motion, larger text, steps read aloud" },
    { to: "/settings/jobs", icon: "list", name: "Jobs", about: "Recording what Pact does" },
    notices && { to: "/settings/notices", icon: "message-circle", name: "Notices", about: "When Pact or a room needs you" },
    voices && { to: "/settings/voice", icon: "mic", name: "Voice", about: "Talking with your Pact on a call" },
    { to: "/settings/screen", icon: "monitor", name: "Screen", about: "What Pact may see and do on your Mac" },
    inApp && { to: "/settings/floating", icon: "keyboard", name: "Floating Pact", about: "Pact over your other apps, and its shortcut" },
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
                    <span className="note" data-wrong={wrong.some((note) => note.to === card.to) || undefined}>{wrong.filter((note) => note.to === card.to).map((note) => note.words).join(". ") || card.about}</span>
                  </span>
                  <Icon name="chevron-right" />
                </Link>
              </li>
            ),
        )}
      </ul>
      <Versions open={update === true} />
      <PastUpdates />
      {typeof update === "string" && <MacUpdate id={update} onClose={() => go("/settings", true)} />}
    </Page>
  )
}
