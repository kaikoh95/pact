import { useId, useState, type FormEvent } from "react"
import type { Browser, Machine } from "../../../service/src/contract.ts"
import { send, useNoMac, useView } from "../line.ts"
import { useViewOf } from "../look/there.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Problem, Switch } from "../look/button.tsx"
import { Block, Line, Pill, Round, Skeleton } from "../look/skeleton.tsx"
import { Icon, type IconName } from "../look/icon.tsx"
import { apart, UPDATE_STEPS, type OtherMac } from "../look/macs.ts"
import { Rows, useShown } from "../look/rows.tsx"
import { day, percent, size } from "../look/words.ts"
import { Browsers, PairButton, Remove } from "./browsers.tsx"
import { AmongMacs } from "./macs.tsx"
import { JoinMac } from "./join-mac.tsx"
import { Dialog } from "./dialog.tsx"
import { Page } from "./page.tsx"
import { Ask } from "./pair.tsx"
import { useDisplayOn } from "./your-mac.tsx"
import { sendTo } from "./on-mac.ts"
import { PauseButton, RevokeButton } from "./passport.tsx"
import { Ais, ScreenSwitches } from "./settings.tsx"
import { Link } from "./router.tsx"
import { away } from "../wire.ts"
import { Tabs } from "./tabs.tsx"
import { UPDATE, updateOf, useOtherMacs, useVersionNews } from "./version.tsx"

type Kept = Machine["kept"][number]

const KINDS: Record<Kept["what"], [IconName, string, string]> = {
  recordings: ["play", "Recordings", "Video with sound of each job"],
  history: ["list", "History and chats", "What was done and said"],
  files: ["download", "Files", "Saved or made by a job"],
  recipes: ["layers", "Recipes", "Steps that worked"],
  ai: ["laptop", "Downloaded AI", "An AI that runs on this Mac"],
}

/** all and pact: from 0 to 1. */
function Tile({ id, name, big, all, pact, rows }: { id: string; name: string; big: string; all: number; pact: number; rows: [string, string][] }) {
  return (
    <section className="panel gel tile" aria-labelledby={id}>
      <h2 id={id}>{name}</h2>
      <p className="big">{big}</p>
      <span className="meter" aria-hidden="true">
        <span style={{ width: percent(Math.min(1, all)) }} />
        <span style={{ width: percent(Math.min(1, pact)) }} />
      </span>
      <dl>
        {rows.map(([label, value], i) => (
          <div key={label}>
            <dt data-pact={i === 1 || undefined}>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function CleanUp({ kept, tidy: clean, onClose, onDone }: { kept: Kept; tidy: (ids: string[]) => Promise<{ bytes: number }>; onClose: () => void; onDone: (words: string) => void }) {
  const [ticked, setTicked] = useState<string[]>([])
  const { busy, why, run } = useAction()
  const bytes = kept.items.filter((item) => ticked.includes(item.id)).reduce((sum, item) => sum + item.bytes, 0)
  function tidy(event: FormEvent) {
    event.preventDefault()
    if (!ticked.length) return
    void run(async () => {
      const gone = await clean(ticked)
      onDone(`${size(gone.bytes)} moved to the Trash.`)
      onClose()
    })
  }
  return (
    <Dialog title={`Clean up ${KINDS[kept.what][1].toLowerCase().replace("downloaded ai", "downloaded AI")}`} onClose={onClose}>
      <form onSubmit={tidy}>
        {kept.items.length === 0 && <p className="note">Nothing here.</p>}
        <ul className="lines scroll">
          {kept.items.map((item) => (
            <li key={item.id}>
              <label className="tick">
                <input type="checkbox" checked={ticked.includes(item.id)} onChange={(event) => setTicked(event.target.checked ? [...ticked, item.id] : ticked.filter((id) => id !== item.id))} />
                <span>
                  {item.name}
                  <span className="note">
                    {day(item.at)}, {size(item.bytes)}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <p className="note">{ticked.length ? `${size(bytes)} chosen. It comes back when you empty the Trash.` : "Tick what you no longer need."}</p>
        <Problem why={why} />
        <div className="buttons end">
          <Button onClick={onClose}>Cancel</Button>
          <Button submit look="go" busy={busy} aria-disabled={!ticked.length}>
            Move to Trash
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function MacSkeleton() {
  return (
    <>
      <div className="tiles">
        {[0, 1, 2, 3].map((i) => (
          <section key={i} className="panel gel tile">
            <h2>
              <Line w="6em" />
            </h2>
            <p className="big">
              <Line w="3em" />
            </p>
            <Block tall={10} round={5} />
            <dl>
              {[0, 1].map((row) => (
                <div key={row}>
                  <Line w="45%" />
                  <Line w="20%" />
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <section>
        <div className="row">
          <h2>
            <Line w="10em" />
          </h2>
          <Line w="5em" />
        </div>
        <ul className="rows">
          {[0, 1, 2, 3, 4].map((i) => (
            <Card as="li" key={i} className="kept">
              <Round size={22} />
              <span>
                <Line w="35%" />
                <Line w="70%" />
              </span>
              <Line w="3em" />
              <Pill className="btn" w="6.5em" />
            </Card>
          ))}
        </ul>
        <p className="note centre">
          <Line w="min(100%, 34em)" />
        </p>
      </section>
    </>
  )
}

type MachineRow = { id: string; browser?: Browser; mac: OtherMac & { self?: true } }

const REACH = { away: "Offline", asleep: "Asleep or locked", here: "On and awake" } as const
const KEEPS = "Keeps your limits and this month’s total for all your Macs"

/** One card for every Mac of the person, the one that shows the page and the others alike. */
function MacCard({ mac, browser, state, joined }: { mac: OtherMac & { self?: true }; browser?: Browser | undefined; state: string; joined: boolean }) {
  const { self, name } = mac
  const id = useId()
  const listed = useView("account")?.macs?.find((one) => one.meet === mac.meet)
  const macs = useView("macs")
  const version = useVersionNews()
  const me = useView("me")
  const ownDisplay = useDisplayOn()
  const { why, run } = useAction()
  const [chosen, setOpen] = useState<boolean>()
  const [cleaning, setCleaning] = useState<Kept["what"] | null>(null)
  const [removing, setRemoving] = useState(false)
  const [done, setDone] = useState("")
  const joins = !self && apart(mac) && mac.reach !== "away"
  const to = self ? version.to : mac.pact?.to
  const step = self ? undefined : mac.pact?.at
  const at = self ? undefined : mac.id
  // It opens by itself while its person has something to see or do there.
  const open = chosen ?? (self ? !!(macs?.joining || macs?.missing || macs?.both || (macs?.role === "other" && !macs.here)) : to !== undefined || (joins && !!(listed?.older || listed?.off)))
  const reached = mac.reach !== "away" && (self || !!mac.display)
  const machine = useViewOf(at, open && reached ? "machine" : undefined)
  const there = useViewOf(at, open && reached && !self ? "me" : undefined)
  const display = self ? ownDisplay : mac.display, login = self ? me?.login : mac.login
  const kept = machine?.kept.find((kept) => kept.what === cleaning)
  const { memory, storage } = machine ?? {}
  const pact = self ? me?.mac.version : mac.pact?.version
  const main = joined && mac.main
  const stamps = useView("stamps"), stamp = self || !stamps?.may ? undefined : stamps.active.find((one) => one.id === mac.id)
  return (
    <Card className="machine">
      <button type="button" className="machine-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="laptop" size={22} />
        <span>
          <b>{name}</b>
          <span className="note">{[main && "Main Mac", state, pact ? `Pact ${pact}` : joins && listed?.older && "Older Pact", to && (step ? UPDATE_STEPS[step](to) : "Update ready")].filter(Boolean).join(" · ")}</span>
          {main && <span className="note">{KEEPS}</span>}
        </span>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={20} />
      </button>
      {open && (
        <div className="machine-more">
          {to && (
            <div className="display-on">
              <span className="note">A newer Pact is out: {to}</span>
              <Link className="btn go" to={self ? UPDATE : updateOf(mac.id)} aria-label={`Update ${name}`}>
                Update
              </Link>
            </div>
          )}
          {joins && <JoinMac mac={mac} />}
          {self && <AmongMacs />}
          {mac.reach === "away" && <p className="display-on note">{name} is offline. Turn it on and open Pact there.</p>}
          {joined && !main && reached && !apart(mac) && (
            <div className="display-on">
              <span className="note">Make it the main Mac, and it keeps your limits for all.</span>
              <Button aria-label={`Make ${name} the main Mac`} onClick={() => void run(() => sendTo(at, "mac", { main: true }))}>
                Make main
              </Button>
            </div>
          )}
          {reached && machine === undefined && (
            <Skeleton>
              <MacSkeleton />
            </Skeleton>
          )}
          {machine && memory && storage && (
              <div className="tiles">
                <Tile id={`cpu-${id}`} name="Processor" big={percent(machine.cpu.all)} all={machine.cpu.all} pact={machine.cpu.pact} rows={[["Whole Mac", percent(machine.cpu.all)], ["Pact’s share", percent(machine.cpu.pact)]]} />
                {machine.gpu ? (
                  <Tile id={`gpu-${id}`} name="Graphics" big={percent(machine.gpu.all)} all={machine.gpu.all} pact={machine.gpu.pact} rows={[["Whole Mac", percent(machine.gpu.all)], ["Pact’s share", percent(machine.gpu.pact)]]} />
                ) : (
                  <section className="panel gel tile" aria-labelledby={`gpu-${id}`}>
                    <h2 id={`gpu-${id}`}>Graphics</h2>
                    <p className="note">It doesn’t say.</p>
                  </section>
                )}
                <Tile id={`memory-${id}`} name="Memory" big={size(memory.all, 1024)} all={memory.all / memory.total} pact={memory.pact / memory.total} rows={[[`Of ${size(memory.total, 1024)}`, size(memory.all, 1024)], ["Pact’s share", size(memory.pact, 1024)]]} />
                <Tile id={`storage-${id}`} name="Storage" big={`${size(storage.free)} free`} all={storage.all / storage.total} pact={storage.pact / storage.total} rows={[[`Used of ${size(storage.total)}`, size(storage.all)], ["Pact’s share", size(storage.pact)]]} />
              </div>
          )}
          {reached && display && (
            <section aria-labelledby={`display-${id}`}>
              <div className="row">
                <h2 id={`display-${id}`}>Keep the display on</h2>
                <Switch label={`Keep the display of ${name} on`} on={display.on} onChange={() => void run(() => sendTo(at, "settings", { displayOn: !display.on }))} />
              </div>
              <p className="note">{display.promises ? `A promise is open, so ${name} doesn’t lock by itself while it’s plugged in.` : "The display doesn’t go to sleep while Pact is open."} Closing the lid still wins.</p>
            </section>
          )}
          {reached && login !== undefined && (
            <section aria-labelledby={`login-${id}`}>
              <div className="row">
                <h2 id={`login-${id}`}>Open Pact when you log in</h2>
                <Switch label={`Open Pact when you log in to ${name}`} on={login} onChange={() => void run(() => sendTo(at, "login", { on: !login }))} />
              </div>
              <p className="note">So your phone can reach {name} after a restart.</p>
            </section>
          )}
          {at !== undefined && there && (
            <>
              <Ais mac={at} />
              <section aria-labelledby={`screen-${id}`}>
                <h2 id={`screen-${id}`}>Screen</h2>
                <ul className="lines">
                  <ScreenSwitches mac={{ id: at, name }} />
                </ul>
              </section>
            </>
          )}
          {machine && (
              <section aria-labelledby={`keeps-${id}`}>
                <div className="row">
                  <h2 id={`keeps-${id}`}>What Pact keeps there</h2>
                  <p className="note">{size(machine.kept.reduce((sum, kept) => sum + kept.bytes, 0))} in all</p>
                </div>
                <p role="status" className={done ? "done" : "hidden"}>
                  {done}
                </p>
                <ul className="rows">
                  {machine.kept.map((kept) => {
                    const [icon, title, about] = KINDS[kept.what]
                    return (
                      <Card as="li" key={kept.what} className="kept">
                        <Icon name={icon} size={22} />
                        <span>
                          <b>{title}</b>
                          <span className="note">{about}</span>
                        </span>
                        <b>{size(kept.bytes)}</b>
                        <Button onClick={() => (setDone(""), setCleaning(kept.what))}>Clean up</Button>
                      </Card>
                    )
                  })}
                </ul>
                <p className="note centre">Cleaning up moves things to the Mac’s Trash first. The space comes back when you empty it.</p>
              </section>
          )}
          <Problem why={why} />
          <div className="buttons">
            {at !== undefined && there && (
              <>
                <PauseButton paused={there.paused} mac={{ id: at, name }} />
                <Act onPress={async () => (await sendTo(at, "saveCopy", {}), setDone(`Saved on ${name} in Documents › Pact copies`))}>Save a copy</Act>
              </>
            )}
            {self && macs?.role === "other" && (
              <Button look="danger" onClick={() => void run(() => send("mac", { leave: true }))}>
                Use {name} by itself
              </Button>
            )}
            {stamp && <RevokeButton stamp={stamp} alone={false} />}
            {browser && !stamps && (
              <Button look="danger" aria-label={`Remove ${name}`} onClick={() => setRemoving(true)}>
                Remove
              </Button>
            )}
          </div>
        </div>
      )}
      {kept && <CleanUp kept={kept} tidy={(ids) => sendTo(at, "tidy", { what: kept.what, ids })} onClose={() => setCleaning(null)} onDone={setDone} />}
      {removing && browser && <Remove browser={browser} onClose={() => setRemoving(false)} />}
    </Card>
  )
}

function Machines() {
  const none = useNoMac()
  const me = useView("me")
  const machine = useView("machine")
  const macs = useView("macs")
  const browsers = useView("browsers")
  const [many, more] = useShown()
  const name = machine?.name || me?.mac.name || "This Mac"
  const state = me && (!me.mac.awake ? "Asleep or locked" : me.mac.hands ? "On and awake" : "On. The Pact app isn’t open")
  const others = useOtherMacs()
  const paired = (browsers?.list ?? []).filter((one) => one.mac)
  const joined = others.some((mac) => !apart(mac))
  const list: MachineRow[] = [
    { id: "this", mac: { id: "this", self: true, name, reach: none ? "away" : "here", ...(macs?.role === "main" && { main: true as const }) } },
    ...paired.map((browser) => ({ id: browser.id, browser, mac: others.find((one) => one.id === browser.id) ?? { id: browser.id, name: browser.name, reach: "away" as const } })),
    ...others.filter((mac) => !paired.some((one) => one.id === mac.id)).map((mac) => ({ id: mac.id, mac })),
  ]
  return (
    <>
      <section aria-labelledby="machines">
        <div className="row">
          <h2 id="machines">Machines</h2>
          <div className="buttons">
            {macs?.role === "main" && <PairButton label="Add a Mac" />}
          </div>
        </div>
        {(browsers?.asks ?? []).map((ask) => (
          <Ask key={ask.id} ask={ask} />
        ))}
        <Rows scroll items={list.slice(0, many)} total={list.length} more={more} label="Machines" className="rows" tall={84}>
          {({ mac, browser }) => <MacCard mac={mac} browser={browser} joined={joined} state={mac.self && !none ? [!away() && "This Mac", state].filter(Boolean).join(" · ") : REACH[mac.reach]} />}
        </Rows>
      </section>
    </>
  )
}

export function Pairings({ tab }: { tab: "machines" | "browsers" }) {
  return (
    <Page title="Pairings" back={{ to: "/settings", words: "Settings" }}>
      <Tabs
        label="Pairings"
        at={tab}
        tabs={[
          { id: "machines", to: "/settings/mac", name: "Machines" },
          { id: "browsers", to: "/settings/mac/browsers", name: "Browsers" },
        ]}
      />
      {tab === "machines" ? <Machines /> : <Browsers />}
    </Page>
  )
}
