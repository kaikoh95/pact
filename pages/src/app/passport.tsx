import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react"
import type { RevokedMac, Stamp, Views } from "../../../service/src/contract.ts"
import { send, useNoMac, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Chip, Problem } from "../look/button.tsx"
import { Line, Pill, Round, Skeleton } from "../look/skeleton.tsx"
import { OwnFace } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { Dialog } from "./dialog.tsx"
import { PairButton } from "./browsers.tsx"
import { sendTo } from "./on-mac.ts"
import { Page } from "./page.tsx"
import { Link } from "./router.tsx"
import { TabList } from "./tabs.tsx"
import { allPaused, outNote, revoking, stampNote, stampsOf } from "./stamps.ts"
import { away } from "../wire.ts"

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

function Print({ print, of }: { print: string; of: string }) {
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
        <span className="hidden">{shown ? `Passport number of ${of} ` : `Passport number of ${of}, not shown`}</span>
        <span aria-hidden={!shown || undefined}>{shown ? print : print.replace(/\S/g, "•")}</span>
        <button type="button" className="link" aria-label={`Show the passport number of ${of}`} aria-pressed={shown} onClick={() => setShown(!shown)}>
          <Icon name={shown ? "eye-off" : "eye"} size={18} />
        </button>
        <button type="button" className="link" aria-label={`Copy the passport number of ${of}`} onClick={copy}>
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

const CHECK = (name: string) => [`It’s acting for ${name}`, "What it’s allowed to do", "Nothing was changed"]
const PRIVATE = ["What’s on your screen", "The most you’d pay", "Your passwords"]

type There = { id: string; name: string }

function Pausing({ mac, many, pause, onClose }: { mac?: There | undefined; many?: boolean; pause: () => Promise<unknown>; onClose: () => void }) {
  const { busy, why, run } = useAction()
  return (
    <Dialog title={mac ? `Pause Pact on ${mac.name}?` : many ? "Pause all your Macs?" : "Pause your passport?"} onClose={onClose}>
      <p>
        Everything your Pact is doing{mac ? ` on ${mac.name}` : many ? " on all your Macs" : ""} stops at once, and nothing new starts until you resume it.
        {many && " A Mac that is off pauses when it’s back."}
      </p>
      <Problem why={why} />
      <div className="buttons end">
        <Button autoFocus onClick={onClose}>
          Cancel
        </Button>
        <Button busy={busy} onClick={() => void run(async () => (await pause(), onClose()))}>
          {mac ? "Pause" : many ? "Pause all Macs" : "Pause passport"}
        </Button>
      </div>
    </Dialog>
  )
}

/** mac: another Mac of the person. */
export function PauseButton({ paused, mac }: { paused: boolean; mac: There }) {
  const [pausing, setPausing] = useState(false)
  return (
    <>
      <Act look={paused ? "go" : "plain"} icon={paused ? "play" : "pause"} onPress={() => (paused ? sendTo(mac.id, "pause", { on: false }) : setPausing(true))}>
        {paused ? `Resume ${mac.name}` : `Pause ${mac.name}`}
      </Act>
      {pausing && <Pausing mac={mac} pause={() => sendTo(mac.id, "pause", { on: true })} onClose={() => setPausing(false)} />}
    </>
  )
}

type Seen = { view: Views["stamps"]; older?: true }

function useStamps(me: Views["me"] | null | undefined): Seen | undefined {
  const stamps = useView("stamps")
  if (stamps) return { view: stamps }
  return me && stamps === null ? { view: stampsOf(me), older: true } : undefined
}

function PauseAll({ seen: { view, older } }: { seen: Seen }) {
  const [pausing, setPausing] = useState(false)
  const many = view.active.length > 1, paused = allPaused(view.active)
  const say = (on: boolean) => (older ? send("pause", { on }) : send("stamp", { do: on ? "pause" : "resume" }))
  return (
    <>
      <Act look={paused ? "go" : "plain"} icon={paused ? "play" : "pause"} onPress={() => (paused ? say(false) : setPausing(true))}>
        {paused ? "Resume" : "Pause"} {many ? "all Macs" : "passport"}
      </Act>
      {pausing && <Pausing many={many} pause={() => say(true)} onClose={() => setPausing(false)} />}
    </>
  )
}

function Revoking({ stamp, alone, onClose }: { stamp: Stamp; alone: boolean; onClose: () => void }) {
  const { busy, why, run } = useAction()
  return (
    <Dialog title={`Revoke ${stamp.name}?`} onClose={onClose}>
      <ul className="reset-does">
        {revoking(stamp, alone).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <Problem why={why} />
      <div className="buttons end">
        <Button autoFocus onClick={onClose}>
          Cancel
        </Button>
        <Button look="danger" busy={busy} onClick={() => void run(async () => (await send("stamp", { mac: stamp.id, do: "revoke" }), onClose()))}>
          Revoke
        </Button>
      </div>
    </Dialog>
  )
}

/** alone: it is the person's only Mac. */
export function RevokeButton({ stamp, alone }: { stamp: Stamp; alone: boolean }) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <Button look="danger" aria-label={`Revoke ${stamp.name}`} onClick={() => setAsking(true)}>
        Revoke
      </Button>
      {asking && <Revoking stamp={stamp} alone={alone} onClose={() => setAsking(false)} />}
    </>
  )
}

function StampCard({ name, note, print, mark, children }: { name: string; note: string; print?: string | undefined; mark: "Active" | "Paused" | "Revoked"; children?: ReactNode }) {
  return (
    <li className="panel gel stamp">
      <div className="stamp-top">
        <Icon name="laptop" size={26} />
        <div>
          <b>{name}</b>
          <p className="note">{note}</p>
          {print && <Print print={print} of={name} />}
        </div>
        <span className="stamp-mark" data-mark={mark}>
          {mark}
        </span>
      </div>
      {children && <div className="buttons">{children}</div>}
    </li>
  )
}

function ActiveStamp({ stamp, view }: { stamp: Stamp; view: Views["stamps"] }) {
  const none = useNoMac() !== undefined, alone = view.active.length < 2
  const { id, name, paused } = stamp
  return (
    <StampCard name={name} note={stampNote(stamp, { here: !away(), none })} print={stamp.print} mark={paused ? "Paused" : "Active"}>
      {!alone && (
        <Act look={paused ? "go" : "plain"} aria-label={`${paused ? "Resume" : "Pause"} ${name}`} onPress={() => send("stamp", { mac: id, do: paused ? "resume" : "pause" })}>
          {paused ? "Resume" : "Pause"}
        </Act>
      )}
      {(view.may || stamp.self) && <RevokeButton stamp={stamp} alone={alone} />}
    </StampCard>
  )
}

function RevokedStamp({ mac, view }: { mac: RevokedMac; view: Views["stamps"] }) {
  const leads = view.active.some((one) => one.self && one.main)
  return (
    <StampCard name={mac.name} note={outNote(mac, leads)} print={mac.print} mark="Revoked">
      {mac.code ? (
        leads && <PairButton label="Stamp again" />
      ) : view.may && !mac.back ? (
        <Act aria-label={`Stamp ${mac.name} again`} onPress={() => send("stamp", { mac: mac.meet, do: "again" })}>
          Stamp again
        </Act>
      ) : undefined}
    </StampCard>
  )
}

function Stamps({ seen: { view, older } }: { seen: Seen }) {
  const id = useId()
  const [at, setAt] = useState<"active" | "revoked">("active")
  const { active, revoked } = view
  const shown = revoked.length ? at : "active"
  const list = (
    <ul className="stamps">
      {shown === "active" ? active.map((stamp) => (older ? <StampCard key={stamp.id} name={stamp.name} note={stampNote(stamp, { here: !away(), none: false })} print={stamp.print} mark={stamp.paused ? "Paused" : "Active"} /> : <ActiveStamp key={stamp.id} stamp={stamp} view={view} />)) : revoked.map((mac) => <RevokedStamp key={mac.meet} mac={mac} view={view} />)}
    </ul>
  )
  return (
    <section aria-labelledby={`${id}title`} className="stamps-part">
      <h2 id={`${id}title`}>{active.length + revoked.length > 1 ? "Stamps" : "Stamp"}</h2>
      {revoked.length ? (
        <>
          <TabList id={id} label="Stamps" at={shown} tabs={[["active", "Active", active.length], ["revoked", "Revoked", revoked.length]]} onPick={setAt} />
          <div role="tabpanel" id={`${id}panel`} aria-labelledby={`${id}${shown}`}>
            {list}
          </div>
        </>
      ) : (
        list
      )}
    </section>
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
          <Pill tall={30} w="5em" />
          <Line w="12em" />
          <Line w="9em" />
        </section>
        <Pill />
      </div>
      <div className="passport-lists">
        <section className="stamps-part">
          <h2>
            <Line w="4em" />
          </h2>
          <ul className="stamps">
            <li className="panel gel stamp">
              <div className="stamp-top">
                <Round size={26} />
                <div>
                  <Line w="9em" />
                  <Line w="6em" />
                  <Line w="11em" />
                </div>
              </div>
              <div className="buttons">
                <Pill w="6em" />
              </div>
            </li>
          </ul>
        </section>
        {list}
        {list}
      </div>
    </div>
  )
}

function PassportCard({ me, paused, rename }: { me: Views["me"]; paused: boolean; rename?: boolean }) {
  const id = useId()
  return (
    <section className="panel gel passport-card" data-small={!rename || undefined} aria-labelledby={id}>
      <OwnFace kind={me.avatar} size={rename ? 168 : 96} label={me.pact} />
      <h2 id={id}>{me.name}</h2>
      <p>Answers for this Pact</p>
      <Chip tone={paused ? "warm" : "good"}>
        {!paused && <Icon name="check" size={14} />}
        {paused ? "Paused" : "Valid"}
      </Chip>
      <p className="note">Each Mac has its own stamp.</p>
      {rename && <Named value={me.name} label="Your name" button="Change your name" most={100} onSave={(name) => send("me", { name })} />}
    </section>
  )
}

export const PASSPORT = "/settings/passport"

export function PassportTab({ onClose }: { onClose: () => void }) {
  const me = useView("me"), seen = useStamps(me)
  return (
    <>
      {me && seen ? (
        <>
          <PassportCard me={me} paused={allPaused(seen.view.active)} />
          <PauseAll seen={seen} />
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
  const me = useView("me"), seen = useStamps(me)
  return (
    <Page title="Passport" back={{ to: "/settings", words: "Settings" }}>
      {!(me && seen) && (
        <Skeleton>
          <PassportSkeleton />
        </Skeleton>
      )}
      {me && seen && (
        <div className="passport">
          <div className="passport-side">
            <PassportCard me={me} paused={allPaused(seen.view.active)} rename />
            <PauseAll seen={seen} />
          </div>
          <div className="passport-lists">
            <Stamps seen={seen} />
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
