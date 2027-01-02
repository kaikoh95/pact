import { useEffect, useId, useRef, useState } from "react"
import { farId } from "../../../service/src/mac-id.ts"
import { YOUR_MAC } from "../../../service/src/reach.ts"
import { send, useNoMac, useView } from "../line.ts"
import { Live } from "../live/live.tsx"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Problem, Switch } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { keepLastTime, lastTime } from "../look/last-time.ts"
import { apart, machines, type Machine } from "../look/macs.ts"
import { useCounted } from "../look/resumes.ts"
import { afar, useMeAt, useStage } from "../look/there.ts"
import { Block, Line, Skeleton } from "../look/skeleton.tsx"
import { away, backFromMac, browserAccount, direct } from "../wire.ts"
import { sendTo } from "./on-mac.ts"
import { Dialog } from "./dialog.tsx"
import { useEveryMac } from "./every-mac.ts"
import { JoinMac } from "./join-mac.tsx"
import { Page, PageSkeleton } from "./page.tsx"
import { go, Link } from "./router.tsx"

// Set by another Mac's page as it sends the browser here to unlock this one.
const UNLOCK = "unlock"

/** mac: another Mac of the person, as this one knows it. */
export function Unlock({ name, mac, onClose, onOpen }: { name: string; mac?: string | undefined; onClose: () => void; onOpen: () => void }) {
  const field = useRef<HTMLInputElement>(null)
  const { busy, why, run } = useAction()
  const [dark, setDark] = useState(false)
  const give = () =>
    void run(async () => {
      const input = field.current!, password = input.value
      input.value = ""
      if (!password) return input.focus()
      await send("unlock", { password, ...(mac !== undefined && { job: farId(mac, YOUR_MAC) }) })
      onOpen()
    })
  // No form around it, so that nothing offers to keep what is typed.
  return (
    <Dialog title={`Unlock ${name}`} onClose={onClose}>
      {(away() || mac !== undefined) && typeof VideoDecoder !== "undefined" && (
        <div className="lock-picture">
          {dark ? <p className="note">No picture just now. The password works without it.</p> : <Live mac bare job={mac === undefined ? YOUR_MAC : farId(mac, YOUR_MAC)} control="you" line="" still={<Skeleton>{picture}</Skeleton>} no={(why) => setDark(why !== undefined)} />}
        </div>
      )}
      <label className="labelled">
        Your Mac’s password
        <input ref={field} className="field" type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} onKeyDown={(event) => event.key === "Enter" && give()} />
      </label>
      <p className="ask-kept">
        <Icon name="lock" size={16} />
        <span>{mac === undefined ? "It goes straight to your Mac’s lock screen. Pact doesn’t see or keep it." : `It goes over a sealed line to ${name}’s lock screen. Pact doesn’t keep it.`}</span>
      </p>
      <Problem why={why} />
      <div className="buttons end">
        <Button onClick={onClose}>Cancel</Button>
        <Button look="go" busy={busy} onClick={give}>
          Unlock
        </Button>
      </div>
    </Dialog>
  )
}

/** Never chosen, it is on while a promise is open. */
export function useDisplayOn(): { on: boolean; promises?: boolean } | undefined {
  const settings = useView("settings"), chosen = settings?.displayOn
  const promises = useView("promises")?.open.some((one) => !one.on && one.state !== "paused") ?? false
  return settings ? { on: chosen ?? promises, promises: chosen === undefined && promises } : undefined
}

export function useThisMac(): Machine | undefined {
  const view = useView("myMacs")
  return view ? machines(view).first.find((mac) => mac.self) : undefined
}

const Locked = () => (
  <span className="your-mac-locked" role="img" aria-label="Locked">
    <Icon name="triangle-alert" size={20} />
  </span>
)

const hopTo = (mac: Pick<Machine, "self" | "reach" | "meet">) => (mac.self || mac.reach === "away" || mac.meet === undefined ? undefined : direct(mac.meet))

/** back: the way to the Mac this browser came from, only to unlock this one. */
function MachineCard({ mac, asked, back }: { mac: Machine; asked: boolean; back?: (() => void) | undefined }) {
  const [open, setOpen] = useState(asked)
  const [unlocking, setUnlocking] = useState(asked)
  const [opened, setOpened] = useState(false)
  const own = useDisplayOn()
  const display = mac.self ? (mac.reach === "away" ? undefined : own) : mac.display
  const { why, run } = useAction()
  const id = useId()
  const far = away()
  // A browser paired with the Mac goes to it straight. Anything else goes by the Mac that shows this page.
  const hop = hopTo(mac)
  const none = useNoMac()
  const reached = mac.self ? far && !none : !!hop || (mac.reach !== "away" && !apart(mac) && !none)
  const screen = mac.self ? "/screen" : `/screen/${mac.id}`
  const unlocked = opened && !mac.locked
  return (
    <Card as="li" className="job-row your-mac" data-open={open || undefined}>
      <button type="button" className="your-mac-head" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span className="still">
          <Icon name="monitor" size={28} />
        </span>
        <span className="row-words">
          <b>{mac.name}</b>
          {mac.reach === "away" && <span>{mac.self && !none ? "The Pact app isn’t connected" : "Offline"}</span>}
        </span>
        {mac.locked && <Locked />}
        <Icon name="chevron-down" size={18} />
      </button>
      <div id={id} className="your-mac-body" hidden={!open}>
        {mac.locked && (
          <div className="display-on">
            <span className="your-mac-now">
              <b>
                <Icon name="lock" size={16} />
                Locked now
              </b>
              <span className="note">Unlock it so Pact can keep running.</span>
            </span>
            {reached && (
              <Button look="go" onClick={() => (hop ? hop(`/?${UNLOCK}`) : setUnlocking(true))}>
                Unlock
              </Button>
            )}
          </div>
        )}
        {apart(mac) && mac.reach !== "away" && <JoinMac mac={mac} />}
        {reached && (
          <div className="display-on">
            <span className="note">See and use its whole screen from here.</span>
            {hop ? (
              <Button aria-label={`Open ${mac.name}’s whole screen`} onClick={() => hop("/screen")}>
                Open
              </Button>
            ) : (
              <Link className="btn plain" to={screen} aria-label={`Open ${mac.name}’s whole screen`}>
                Open
              </Link>
            )}
          </div>
        )}
        {mac.self && none && <p className="display-on note">{mac.name} is offline. Turn it on and open Pact there.</p>}
        {!mac.self && !reached && !(apart(mac) && mac.reach !== "away") && (
          <p className="display-on note">
            {mac.reach === "away" ? `${mac.name} is offline. Turn it on and open Pact there.` : `This browser isn’t paired with ${mac.name}. Pair it there, under Settings, Pairings, to unlock it and see its screen from here.`}
          </p>
        )}
        {display && (
          <div className="display-on">
            <span className="note">
              Keep the display on
              {display.promises && <span className="note">A promise is open, so {mac.name} doesn’t lock by itself while it’s plugged in.</span>}
            </span>
            <Switch label={`Keep the display of ${mac.name} on`} on={display.on} onChange={() => void run(() => sendTo(mac.self ? undefined : mac.id, "settings", { displayOn: !display.on }))} />
          </div>
        )}
        <Problem why={why} />
      </div>
      <p className="your-mac-unlocked note" role="status">
        {unlocked && (
          <>
            <Icon name="check" size={16} />
            Unlocked. Pact goes on.
          </>
        )}
      </p>
      {unlocking && mac.locked && <Unlock name={mac.name} mac={mac.self ? undefined : mac.id} onClose={() => (back?.(), setUnlocking(false))} onOpen={() => (back?.(), setUnlocking(false), setOpened(true))} />}
    </Card>
  )
}

function MachinesSkeleton() {
  return (
    <Skeleton>
      <div className="rows">
        {Array.from({ length: lastTime().machines }, (_, i) => (
          <div key={i} className="card job-row your-mac">
            <span className="your-mac-head">
              <Block className="still" />
              <span className="row-words">
                <Line w="9em" />
              </span>
            </span>
          </div>
        ))}
      </div>
    </Skeleton>
  )
}

/** Pairing with a code brings one Mac. Only signing in brings every Mac on the account. */
function SignInHere() {
  const account = useView("account"), { signIn } = browserAccount()
  const { busy, why, run } = useAction()
  if (!account || !signIn) return null
  return (
    <>
      <p className="machines-more note">
        <span>Sign in here to see every Mac on your account.</span>
        <Button busy={busy} onClick={() => void run(signIn)}>
          Sign in
        </Button>
      </p>
      <Problem why={why} />
    </>
  )
}

export function Machines() {
  const me = useView("me")
  const view = useEveryMac()
  const [asked] = useState(() => new URLSearchParams(location.search).has(UNLOCK))
  useEffect(() => {
    if (asked && !backFromMac()) go("/", true)
  }, [])
  const count = view?.macs.length
  useEffect(() => {
    if (count) keepLastTime({ machines: count })
  }, [count])
  if (me && me.you !== "mine") return null
  // At a Mac that is the only one there is nothing here to do that Settings doesn't have.
  if (!away() && (view?.macs.length ?? 0) < 2) return null
  const { first, more, lockedMore } = view ? machines(view) : { first: [], more: 0, lockedMore: false }
  return (
    <section className="machines" aria-labelledby="your-machines">
      <h2 id="your-machines">Your Machines</h2>
      {!view ? (
        <MachinesSkeleton />
      ) : (
        <ul className="rows">
          {first.map((mac) => (
            <MachineCard key={mac.id} mac={mac} asked={asked && mac.self === true} back={asked ? backFromMac() : undefined} />
          ))}
        </ul>
      )}
      {more > 0 && (
        <Link className="btn plain view-more" to="/settings/mac">
          View more ({more})
          {lockedMore && <Locked />}
        </Link>
      )}
      <SignInHere />
    </section>
  )
}

const BACK = { to: "/", words: "Now" }

function JobNow({ at }: { at: string }) {
  const stage = useStage(at)
  const said = useCounted(stage?.line ?? "", stage?.resumes)
  if (!stage) return null
  return (
    <p className="note your-mac-job" role="status">
      {stage.control === "you" && stage.resumes === undefined ? "Pact’s job is paused while you use your Mac" : `Pact’s job: ${said}`}
    </p>
  )
}

// The picture itself stops as the page is left. A Mac with an older Pact knows no End, and goes on by itself after the quiet.
const end = (at: string) => send("back", { job: at }).catch(() => {}).then(() => (backFromMac() ?? (() => go("/")))())

const picture = <Block shape="16 / 10" round={20} />

export function YourMac({ mac }: { mac?: string | undefined }) {
  const at = mac === undefined ? YOUR_MAC : farId(mac, YOUR_MAC)
  const me = useMeAt(at)
  const gone = useView("myMacs")?.macs.every((one) => one.id !== mac || one.reach === "away")
  // Left by any way, the browser is again at the Mac it came from.
  useEffect(() => () => backFromMac()?.(), [])
  const [why, setWhy] = useState<string>()
  if (!afar(at)) {
    return (
      <Page title="Your Mac" back={BACK}>
        <p className="note">You are at your Mac, so there is no picture of its screen here.</p>
      </Page>
    )
  }
  if (mac !== undefined && gone) {
    return (
      <Page title="Your Mac" back={BACK}>
        <p className="note">Pact can’t reach that Mac right now. Check that it is on and Pact is open there.</p>
      </Page>
    )
  }
  if (!me) {
    return (
      <PageSkeleton back sub>
        <div className="seen live">
          <div className="live-screen">{picture}</div>
        </div>
      </PageSkeleton>
    )
  }
  const name = me.mac.name
  return (
    <Page title="Your Mac" sub={`${name}’s whole screen. You use it yourself here, so Pact writes nothing down.`} back={BACK} side={<Act look="danger" className="your-mac-end" icon="x" onPress={() => end(at)}>End</Act>}>
      {!me.mac.hands ? (
        <p className="note">The Pact app on {name} isn’t connected. Open it there to see its screen.</p>
      ) : typeof VideoDecoder === "undefined" ? (
        <p className="note">This browser can’t show the live picture. Try a newer one.</p>
      ) : (
        <>
          {!me.mac.awake && (
            <p className="note" role="status">
              {name} is asleep or locked. To unlock it, press Private field and type your Mac’s password. Pact doesn’t see or keep it.
            </p>
          )}
          <JobNow at={at} />
          <Live mac job={at} control="you" line="" still={why ? null : <Skeleton>{picture}</Skeleton>} no={setWhy} />
          <Problem why={why} />
        </>
      )}
    </Page>
  )
}
