import { useEffect, useId, useState, type FormEvent } from "react"
import type { Views } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Chip, Problem } from "../look/button.tsx"
import { Line, Pill, Round, Skeleton } from "../look/skeleton.tsx"
import { OwnFace } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { Dialog } from "./dialog.tsx"
import { sendTo } from "./on-mac.ts"
import { Page } from "./page.tsx"
import { Link } from "./router.tsx"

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

function Print({ print }: { print: string }) {
  const [shown, setShown] = useState(false)
  const [copied, setCopied] = useState(false)
  const { why, run } = useAction()
  useEffect(() => {
    if (!copied) return
    const over = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(over)
  }, [copied])
  const copy = () =>
    void run(async () => {
      await navigator.clipboard.writeText(print).catch(() => Promise.reject(new Error("The number couldn’t be copied. Try again.")))
      setCopied(true)
    })
  return (
    <>
      <p className="print">
        <span className="hidden">{shown ? "Passport number " : "Passport number, not shown"}</span>
        <span aria-hidden={!shown || undefined}>{shown ? print : print.replace(/\S/g, "•")}</span>
        <button type="button" className="link" aria-label="Show the passport number" aria-pressed={shown} onClick={() => setShown(!shown)}>
          <Icon name={shown ? "eye-off" : "eye"} size={18} />
        </button>
        <button type="button" className="link" aria-label="Copy the passport number" onClick={copy}>
          <Icon name={copied ? "check" : "copy"} size={18} />
        </button>
        <span className="print-copied" role="status">
          {copied ? "Copied" : ""}
        </span>
      </p>
      <Problem why={why} />
    </>
  )
}

function Reset({ onClose }: { onClose: () => void }) {
  const { busy, why, run } = useAction()
  return (
    <Dialog title="Reset your passport?" onClose={onClose}>
      <ul className="reset-does">
        <li>Your Pact gets a new key, so your passport gets a new number. The old one never comes back.</li>
        <li>Nothing may be going on: stop your jobs first, or let them finish.</li>
        <li>Your history stays, and what was signed with the old passport can still be checked.</li>
        <li>Your Circle, rooms, recipes and paired browsers stay as they are.</li>
      </ul>
      <Problem why={why} />
      <div className="buttons end">
        <Button autoFocus onClick={onClose}>
          Cancel
        </Button>
        <Button look="danger" busy={busy} onClick={() => void run(async () => (await send("resetPassport", {}), onClose()))}>
          Reset passport
        </Button>
      </div>
    </Dialog>
  )
}

const CHECK = (name: string) => [`It’s acting for ${name}`, "What it’s allowed to do", "Nothing was changed"]
const PRIVATE = ["What’s on your screen", "The most you’d pay", "Your passwords"]

type There = { id: string; name: string }

function Pausing({ mac, onClose }: { mac?: There | undefined; onClose: () => void }) {
  const { busy, why, run } = useAction()
  return (
    <Dialog title={mac ? `Pause Pact on ${mac.name}?` : "Pause your passport?"} onClose={onClose}>
      <p>Everything your Pact is doing{mac && ` on ${mac.name}`} stops at once, and nothing new starts until you resume it.</p>
      <Problem why={why} />
      <div className="buttons end">
        <Button autoFocus onClick={onClose}>
          Cancel
        </Button>
        <Button busy={busy} onClick={() => void run(async () => (await sendTo(mac?.id, "pause", { on: true }), onClose()))}>
          {mac ? "Pause" : "Pause passport"}
        </Button>
      </div>
    </Dialog>
  )
}

/** mac: another Mac of the person. None: this one. */
export function PauseButton({ paused, mac }: { paused: boolean; mac?: There }) {
  const [pausing, setPausing] = useState(false)
  return (
    <>
      <Act look={paused ? "go" : "plain"} icon={paused ? "play" : "pause"} onPress={() => (paused ? sendTo(mac?.id, "pause", { on: false }) : setPausing(true))}>
        {mac ? (paused ? `Resume ${mac.name}` : `Pause ${mac.name}`) : paused ? "Resume passport" : "Pause passport"}
      </Act>
      {pausing && <Pausing mac={mac} onClose={() => setPausing(false)} />}
    </>
  )
}

function PassportSkeleton() {
  const list = (
    <section>
      <h2>
        <Line w="8em" />
      </h2>
      <ul className="facts">
        {[0, 1, 2].map((i) => (
          <li key={i}>
            <Round size={38} />
            <Line w="55%" />
          </li>
        ))}
      </ul>
    </section>
  )
  return (
    <div className="passport">
      <div className="passport-side">
        <section className="panel gel passport-card">
          <Round size={168} />
          <h2>
            <Line w="5em" />
          </h2>
          <Line w="10em" />
          <Line w="11em" />
          <Pill tall={30} w="5em" />
          <Line w="17em" />
          <Line w="9em" />
        </section>
        <Pill />
        <Line />
        <Pill />
        <Line />
      </div>
      <div className="passport-lists">
        {list}
        {list}
      </div>
    </div>
  )
}

function PassportCard({ me, rename }: { me: Views["me"]; rename?: boolean }) {
  const id = useId()
  return (
    <section className="panel gel passport-card" data-small={!rename || undefined} aria-labelledby={id}>
      <OwnFace kind={me.avatar} size={rename ? 168 : 96} label={me.pact} />
      <h2 id={id}>{me.name}</h2>
      <p>Answers for this Pact</p>
      <Print print={me.print} />
      <Chip tone={me.paused ? "warm" : "good"}>
        {!me.paused && <Icon name="check" size={14} />}
        {me.paused ? "Paused" : "Valid"}
      </Chip>
      <p className="note">Made on this Mac. The key never leaves it.</p>
      {rename && <Named value={me.name} label="Your name" button="Change your name" most={100} onSave={(name) => send("me", { name })} />}
    </section>
  )
}

export const PASSPORT = "/settings/passport"

export function PassportTab({ onClose }: { onClose: () => void }) {
  const me = useView("me")
  return (
    <>
      {me ? (
        <>
          <PassportCard me={me} />
          <PauseButton paused={me.paused} />
        </>
      ) : (
        <span className="hidden" role="status">
          Loading
        </span>
      )}
      <Link className="link passport-more" to={PASSPORT} onClick={onClose}>
        Open Passport
      </Link>
    </>
  )
}

export function Passport() {
  const me = useView("me")
  const [resetting, setResetting] = useState(false)
  return (
    <Page title="Passport" back={{ to: "/settings", words: "Settings" }}>
      {!me && (
        <Skeleton>
          <PassportSkeleton />
        </Skeleton>
      )}
      {me && (
        <div className="passport">
          <div className="passport-side">
            <PassportCard me={me} rename />
            <PauseButton paused={me.paused} />
            <p className="note">Pausing stops everything at once, until you resume it.</p>
            <Button look="danger" icon="triangle-alert" onClick={() => setResetting(true)}>
              Reset passport
            </Button>
            <p className="note">Resetting gives your Pact a new key and number. It can’t be undone.</p>
            {resetting && <Reset onClose={() => setResetting(false)} />}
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
