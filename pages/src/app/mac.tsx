import { useState, type FormEvent } from "react"
import type { Machine } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Card, Problem } from "../look/button.tsx"
import { Block, Line, Pill, Round, Skeleton } from "../look/skeleton.tsx"
import { Icon, type IconName } from "../look/icon.tsx"
import { day, percent, size } from "../look/words.ts"
import { Device, Pairing } from "./browsers.tsx"
import { Quit } from "./closing.tsx"
import { YourMacs } from "./macs.tsx"
import { Dialog } from "./dialog.tsx"
import { Page } from "./page.tsx"
import { Ask } from "./pair.tsx"
import { Tabs } from "./tabs.tsx"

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

export function Mac({ picked }: { picked?: string | undefined }) {
  const me = useView("me")
  const browsers = useView("browsers")
  const device = browsers?.list.find((one) => one.id === picked)
  const machine = useView("machine")
  const [cleaning, setCleaning] = useState<Kept["what"] | null>(null)
  const [done, setDone] = useState("")
  const kept = machine?.kept.find((kept) => kept.what === cleaning)
  const { memory, storage } = machine ?? {}
  const name = machine?.name || me?.mac.name || "This Mac"
  return (
    <Page title="Devices" sub={me && `${name}: ${!me.mac.awake ? "asleep or locked" : me.mac.hands ? "on and awake" : "on, the Pact app isn’t open"}`} back={{ to: "/settings", words: "Settings" }}>
      <div className="tabs-row">
        <Tabs label="Devices" at={device?.id ?? "mac"} tabs={[{ id: "mac", to: "/settings/mac", name }, ...(browsers?.list ?? []).map((one) => ({ id: one.id, to: `/settings/mac/${one.id}`, name: one.name }))]} />
        <Pairing />
      </div>
      {(browsers?.asks ?? []).map((ask) => (
        <Ask key={ask.id} ask={ask} />
      ))}
      {device ? (
        <Device key={device.id} browser={device} />
      ) : (
        <>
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
          <YourMacs />
          <Quit mac={name} />
        </>
      )}
      {kept && <CleanUp kept={kept} onClose={() => setCleaning(null)} onDone={setDone} />}
    </Page>
  )
}
