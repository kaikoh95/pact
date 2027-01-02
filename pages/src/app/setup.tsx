import { useEffect, useRef, useState, type ReactNode } from "react"
import type { Me } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { away } from "../wire.ts"
import { inApp } from "../bridge.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Problem, Switch } from "../look/button.tsx"
import { Row, Skeleton } from "../look/skeleton.tsx"
import { Face, OwnFace } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { ThemeButton } from "../look/theme.tsx"
import { AccountOffer } from "./account.tsx"
import { useTitle } from "./page.tsx"
import { Shortcut } from "./floating.tsx"
import { go } from "./router.tsx"
import { AVATARS, OPENS_ON_MAC, SWITCHES, useAvatar } from "./settings.tsx"

const STEPS = ["avatar", "ai", "switches", ...(inApp ? (["floating"] as const) : [])]

function Step({ step, title, back, go, waiting, note, children }: { step: Me["setUp"]; title: string; back?: Me["setUp"]; go: () => unknown; waiting?: boolean; note?: ReactNode; children: ReactNode }) {
  const { busy, why, run } = useAction()
  const at = (STEPS as string[]).indexOf(step)
  useTitle(title)
  return (
    <main className="setup">
      <div className="setup-top">
        {back ? (
          <button type="button" className="link" onClick={() => void run(() => send("me", { setUp: back }))}>
            <Icon name="chevron-left" size={16} />
            Back
          </button>
        ) : (
          <span />
        )}
        <ThemeButton />
      </div>
      <div className="dots" role="img" aria-label={`Step ${at + 1} of ${STEPS.length}`}>
        {STEPS.map((one, i) => (
          <span key={one} data-on={i === at || undefined} />
        ))}
      </div>
      <h1>{title}</h1>
      <div className="setup-body">{children}</div>
      {note}
      <Problem why={why} />
      <Button look={waiting ? "plain" : "go"} busy={busy} aria-disabled={waiting} onClick={() => void (waiting || run(go))}>
        Continue
      </Button>
    </main>
  )
}

function Avatar() {
  const { avatar, pick, why } = useAvatar()
  return (
    <Step step="avatar" title="Pick your avatar" go={() => send("me", { setUp: "ai" })} note={
        <>
          <p className="note">You can rename it any time.</p>
          <AccountOffer />
        </>
      }>
      <fieldset className="choices">
        <legend className="hidden">Avatar</legend>
        {[AVATARS[1]!, AVATARS[0]!, AVATARS[2]!].map(([kind, name]) => (
          <label key={kind} className="choice card">
            <input type="radio" name="avatar" checked={avatar === kind} onChange={() => pick(kind)} />
            <OwnFace kind={kind} size={96} />
            <b>{name}</b>
            <Icon name="check" size={24} />
          </label>
        ))}
      </fieldset>
      <Problem why={why} />
    </Step>
  )
}

function Ai() {
  const ais = useView("ais")
  const [picked, setPicked] = useState<string>()
  const here = ais?.filter((ai) => ai.state !== "not here") ?? []
  const usable = here.filter((ai) => ai.state !== "signed out")
  const chosen = usable.find((ai) => ai.id === picked) ?? usable.find((ai) => ai.state === "in use") ?? usable[0]
  const none = ais && here.length === 0
  return (
    <Step
      step="ai"
      title={!ais || chosen ? "Your AI is ready" : none ? "Get an AI" : "Sign in to your AI"}
      back="avatar"
      waiting={!chosen}
      go={async () => {
        await send("ai", { id: chosen!.id, use: true })
        await send("me", { setUp: "switches" })
      }}
      note={
        chosen &&
        (chosen.local ? (
          <p className="note">It runs on your Mac, so nothing leaves it.</p>
        ) : (
          <p className="note">
            Uses the plan you already have.
            <br />
            What you ask is sent to the company that makes it.
          </p>
        ))
      }
    >
      {!ais && (
        <Skeleton>
          <div className="choices">
            {[0, 1].map((i) => (
              <div key={i} className="choice card">
                <Row />
              </div>
            ))}
          </div>
        </Skeleton>
      )}
      {here.length > 0 && (
        <fieldset className="choices">
          <legend className="hidden">AI</legend>
          {here.map((ai) => (
            <label key={ai.id} className="choice card">
              <input type="radio" name="ai" disabled={ai.state === "signed out"} checked={chosen?.id === ai.id} onChange={() => setPicked(ai.id)} />
              <span>
                <b>{ai.name}</b>
                <span className="note">{ai.note ?? ai.about}</span>
              </span>
              <Icon name="check" size={24} />
            </label>
          ))}
        </fieldset>
      )}
      {none &&
        ais.map((ai) => (
          <div key={ai.id} className="choice card">
            <span>
              <b>{ai.name}</b>
              <span className="note">{ai.about}</span>
            </span>
            {ai.get && (
              <a className="btn plain" href={ai.get} target="_blank" rel="noreferrer">
                Get {ai.name}
              </a>
            )}
          </div>
        ))}
      {ais && (!chosen || here.some((ai) => ai.state === "signed out")) && (
        <Act look="quiet" onPress={() => send("look", {})}>
          Look again
        </Act>
      )}
    </Step>
  )
}

const finish = async () => {
  await send("me", { setUp: "done" })
  go("/", true)
}

function Floats({ me }: { me: Me }) {
  const settings = useView("settings")
  return (
    <Step step="floating" title={`Call up ${me.pact} anywhere`} back="switches" go={finish} note={<p className="note">You can skip this, or change it later in Settings.</p>}>
      <Face kind={me.avatar} mood="working" size={150} />
      <p className="note">{me.pact} floats over your other apps. Drag it where you want it, tap it to ask for something, or press a shortcut of your own.</p>
      {settings && <Shortcut card keys={settings.floatingKeys} />}
    </Step>
  )
}

function Switches({ me }: { me: Me }) {
  const { why, run } = useAction()
  // A guard of its own: the last switch may still be answering when the view says it is on.
  const carry = useAction()
  const both = me.switches.see && me.switches.click
  // Who comes back to this step finds them on already, and stays.
  const had = useRef(both)
  const next = () => (inApp ? send("me", { setUp: "floating" }) : finish())
  useEffect(() => {
    if (both && !had.current) void carry.run(next)
  }, [both])
  return (
    <Step
      step="switches"
      title="Configure Pact’s switches"
      back="ai"
      waiting={!both}
      go={next}
      note={
        !me.mac.hands ? (
          <>
            <p className="note">Open the Pact app on {me.mac.name} to turn these on.</p>
            <button type="button" className="link" onClick={() => void run(finish)}>
              Do this later
            </button>
          </>
        ) : (
          away() && <p className="note">{OPENS_ON_MAC}</p>
        )
      }
    >
      {me.login !== undefined && (
        <div className="choice card">
          <span>
            <b>Open Pact when you log in</b>
            <span className="note">If you like. So your phone can reach this Mac after a restart</span>
          </span>
          <Switch label="Open Pact when you log in" on={me.login} onChange={() => void run(() => send("login", { on: !me.login }))} />
        </div>
      )}
      <p className="note">While a job runs, Pact sees your whole screen and uses the pointer and keyboard. Touch your Mac and it pauses.</p>
      {SWITCHES.map(([which, name, about]) => (
        <div key={which} className="choice card">
          <span>
            <b>{name}</b>
            <span className="note">{about}</span>
          </span>
          <Switch label={name} on={me.switches[which]} onChange={() => void run(() => send("switch", { which }))} />
        </div>
      ))}
      <Face kind={me.avatar} mood="working" size={150} />
      <Problem why={why ?? carry.why} />
    </Step>
  )
}

export function SetUp({ me }: { me: Me }) {
  if (me.setUp === "avatar") return <Avatar />
  if (me.setUp === "ai") return <Ai />
  if (me.setUp === "floating") return <Floats me={me} />
  return <Switches me={me} />
}
