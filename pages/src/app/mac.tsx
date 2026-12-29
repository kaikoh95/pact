import { useState, type FormEvent } from "react"
import type { Browser, Machine } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Card, Problem, Switch } from "../look/button.tsx"
import { Block, Line, Pill, Round, Skeleton } from "../look/skeleton.tsx"
import { Icon, type IconName } from "../look/icon.tsx"
import { pactNote, type OtherMac } from "../look/macs.ts"
import { Rows, useShown } from "../look/rows.tsx"
import { day, percent, size } from "../look/words.ts"
import { Browsers, PairButton, Paired } from "./browsers.tsx"
import { Quit } from "./closing.tsx"
import { YourMacs } from "./macs.tsx"
import { Dialog } from "./dialog.tsx"
import { Page } from "./page.tsx"
import { Ask } from "./pair.tsx"
import { useDisplayOn } from "./your-mac.tsx"
import { Link } from "./router.tsx"
import { Tabs } from "./tabs.tsx"
import { direct } from "../wire.ts"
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

function CleanUp({ kept, onClose, onDone }: { kept: Kept; onClose: () => void; onDone: (words: string) => void }) {
  const [ticked, setTicked] = useState<string[]>([])
  const { busy, why, run } = useAction()
  const bytes = kept.items.filter((item) => ticked.includes(item.id)).reduce((sum, item) => sum + item.bytes, 0)
  function tidy(event: FormEvent) {
    event.preventDefault()
    if (!ticked.length) return
    void run(async () => {
      const gone = await send("tidy", { what: kept.what, ids: ticked })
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

type MachineRow = { id: string; browser?: Browser; mac?: OtherMac }

function AnotherMac({ browser, mac }: { browser?: Browser | undefined; mac?: OtherMac | undefined }) {
  const note = mac && pactNote(mac)
  const update = mac?.pact?.to !== undefined && (
    <Link className="btn go" to={updateOf(mac.id)} aria-label={`Update ${mac.name}`}>
      Update
    </Link>
  )
  const hop = mac && mac.reach !== "away" && mac.meet !== undefined ? direct(mac.meet) : undefined
  const act = update || (hop && (
    <Button aria-label={`Switch to ${mac!.name}`} onClick={() => hop("/")}>
      Switch
    </Button>
  ))
  if (browser) return <Paired browser={browser} more={note} act={act || undefined} />
  if (!mac) return null
  return (
    <Card className={act ? "kept" : "kept browser"}>
      <Icon name="laptop" size={22} />
      <span>
        <b>{mac.name}</b>
        <span className="note">{mac.main ? "Your main Mac" : "Another Mac of yours"}</span>
        {mac.reach !== "away" && <span className="note">{mac.reach === "asleep" ? "Asleep" : "Here now"}</span>}
        {note && <span className="note">{note}</span>}
        {!mac.pact && mac.reach === "away" && <span className="note">Can’t reach {mac.name} right now</span>}
      </span>
      {act}
    </Card>
  )
}

function ThisMac({ name, state }: { name: string; state: string | undefined }) {
  const machine = useView("machine")
  const settings = useView("settings")
  const display = useDisplayOn()
  const version = useVersionNews()
  const me = useView("me")
  const pact = me?.mac.version
  const { why, run } = useAction()
  const [open, setOpen] = useState(false)
  const [cleaning, setCleaning] = useState<Kept["what"] | null>(null)
  const [done, setDone] = useState("")
  const kept = machine?.kept.find((kept) => kept.what === cleaning)
  const { memory, storage } = machine ?? {}
  return (
    <Card className="machine">
      <button type="button" className="machine-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="laptop" size={22} />
        <span>
          <b>{name}</b>
          <span className="note">
            This Mac{state ? `. ${state}` : ""}
            {pact ? ` · Pact ${pact}` : ""}
            {version.to ? " · Update ready" : ""}
          </span>
        </span>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={20} />
      </button>
      {open && (
        <div className="machine-more">
          {version.to && (
            <section aria-labelledby="newer">
              <div className="row">
                <h2 id="newer">{version.news === "newer" ? `A newer Pact is out: ${version.newer}` : `This Mac has an older Pact: ${version.mac}`}</h2>
                <Link className="btn go" to={UPDATE}>
                  Update
                </Link>
              </div>
            </section>
          )}
          {!machine && (
            <Skeleton>
              <MacSkeleton />
            </Skeleton>
          )}
          {machine && memory && storage && (
            <>
              <div className="tiles">
                <Tile id="cpu" name="Processor" big={percent(machine.cpu.all)} all={machine.cpu.all} pact={machine.cpu.pact} rows={[["This Mac", percent(machine.cpu.all)], ["Pact’s share", percent(machine.cpu.pact)]]} />
                {machine.gpu ? (
                  <Tile id="gpu" name="Graphics" big={percent(machine.gpu.all)} all={machine.gpu.all} pact={machine.gpu.pact} rows={[["This Mac", percent(machine.gpu.all)], ["Pact’s share", percent(machine.gpu.pact)]]} />
                ) : (
                  <section className="panel gel tile" aria-labelledby="gpu">
                    <h2 id="gpu">Graphics</h2>
                    <p className="note">This Mac doesn’t say.</p>
                  </section>
                )}
                <Tile id="memory" name="Memory" big={size(memory.all, 1024)} all={memory.all / memory.total} pact={memory.pact / memory.total} rows={[[`Of ${size(memory.total, 1024)}`, size(memory.all, 1024)], ["Pact’s share", size(memory.pact, 1024)]]} />
                <Tile id="storage" name="Storage" big={`${size(storage.free)} free`} all={storage.all / storage.total} pact={storage.pact / storage.total} rows={[[`Used of ${size(storage.total)}`, size(storage.all)], ["Pact’s share", size(storage.pact)]]} />
              </div>
              {settings && (
                <section aria-labelledby="display-on">
                  <div className="row">
                    <h2 id="display-on">Keep the display on</h2>
                    <Switch label="Keep the display on" on={display.on} onChange={() => void run(() => send("settings", { displayOn: !display.on }))} />
                  </div>
                  <p className="note">{display.promises ? "A promise is open, so your Mac doesn’t lock by itself while it’s plugged in." : "The display doesn’t go to sleep while Pact is open."} Closing the lid still wins.</p>
                  <Problem why={why} />
                </section>
              )}
              {me?.login !== undefined && (
                <section aria-labelledby="at-login">
                  <div className="row">
                    <h2 id="at-login">Open Pact when you log in</h2>
                    <Switch label="Open Pact when you log in" on={me.login} onChange={() => void run(() => send("login", { on: !me.login }))} />
                  </div>
                  <p className="note">So your phone can reach this Mac after a restart.</p>
                </section>
              )}
              <section aria-labelledby="keeps">
                <div className="row">
                  <h2 id="keeps">What Pact keeps here</h2>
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
            </>
          )}
          <Quit mac={name} />
        </div>
      )}
      {kept && <CleanUp kept={kept} onClose={() => setCleaning(null)} onDone={setDone} />}
    </Card>
  )
}

function Machines() {
  const me = useView("me")
  const machine = useView("machine")
  const macs = useView("macs")
  const browsers = useView("browsers")
  const [many, more] = useShown()
  const name = machine?.name || me?.mac.name || "This Mac"
  const state = me && (!me.mac.awake ? "Asleep or locked" : me.mac.hands ? "On and awake" : "On. The Pact app isn’t open")
  const others = useOtherMacs()
  const paired = (browsers?.list ?? []).filter((one) => one.mac)
  const list: MachineRow[] = [
    { id: "this" },
    ...paired.map((browser) => ({ id: browser.id, browser, mac: others.find((one) => one.id === browser.id) })),
    ...others.filter((mac) => !paired.some((one) => one.id === mac.id)).map((mac) => ({ id: mac.id, mac })),
  ]
  return (
    <>
      <section aria-labelledby="machines">
        <div className="row">
          <h2 id="machines">Machines</h2>
          <div className="buttons">
            {macs?.role === "main" && <PairButton mac />}
          </div>
        </div>
        {(browsers?.asks ?? []).map((ask) => (
          <Ask key={ask.id} ask={ask} />
        ))}
        <Rows scroll items={list.slice(0, many)} total={list.length} more={more} label="Machines" className="rows" tall={84}>
          {(row) => (row.browser || row.mac ? <AnotherMac browser={row.browser} mac={row.mac} /> : <ThisMac name={name} state={state || undefined} />)}
        </Rows>
      </section>
      <YourMacs />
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
