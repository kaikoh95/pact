import { useRef, useState } from "react"
import { asks } from "../../../engine/src/asks.ts"
import type { Limits } from "../../../engine/src/types.ts"
import type { JobLine, On } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { away } from "../wire.ts"
import { NoticesOffer } from "./notices.tsx"
import { OPENS_ON_MAC } from "./settings.tsx"
import { Picture } from "./picture.tsx"
import { Act, Card, Chip } from "../look/button.tsx"
import { Line, Round, Row, Skeleton } from "../look/skeleton.tsx"
import { OwnFace } from "../look/face.tsx"
import { Group } from "../look/group.tsx"
import { Icon } from "../look/icon.tsx"
import { Question } from "../look/question.tsx"
import { onMac } from "../look/macs.ts"
import { STATES } from "../look/words.ts"
import { AskBox, NO_WISH, useTaskBox, type Wish } from "./ask-box.tsx"
import { useLetIn, useNews } from "./circle-news.tsx"
import { useLargeAvatar, useSaying } from "./home.tsx"
import { RoomRow, useCircles } from "./circles.tsx"
import { Ask, Wishes } from "./join.tsx"
import { useGroupAsks } from "./group-asks.ts"
import { Page } from "./page.tsx"
import { go, Link } from "./router.tsx"
import { YourMacRow } from "./your-mac.tsx"
import { PairPhoneRow } from "./browsers.tsx"

function Notices() {
  const me = useView("me")
  const ais = useView("ais")
  if (!me) return null
  const off = (["see", "click"] as const).filter((which) => !me.switches[which])
  return (
    <>
      {me.paused && (
        <Card className="notice">
          <p>Your passport is paused. Nothing runs until you resume it.</p>
          <Act look="go" onPress={() => send("pause", { on: false })}>
            Resume
          </Act>
        </Card>
      )}
      {off.map((which) => (
        <Card key={which} className="notice">
          <p>
            {which === "see" ? "See the screen is off, so Pact can’t tell where things are." : "Click and type is off, so Pact can’t do things for you."}
            {away() && ` ${OPENS_ON_MAC}`}
          </p>
          <Act look="go" onPress={() => send("switch", { which })}>
            Turn it on
          </Act>
        </Card>
      ))}
      {!me.mac.hands && (
        <Card className="notice">
          <p>The Pact app on {me.mac.name} isn’t connected. Open it so that Pact can work on the screen.</p>
        </Card>
      )}
      {me.mac.hands && !me.mac.awake && (
        <Card className="notice">
          <p>{me.mac.name} is asleep or locked. You can still run jobs: Pact will ask you to unlock it.</p>
        </Card>
      )}
      {ais && !ais.some((ai) => ai.state === "in use" || ai.state === "ready") && (
        <Card className="notice">
          <p>{ais.find((ai) => ai.note)?.note ?? "No AI is ready."}</p>
          <Link className="btn go" to="/settings/ai">
            Open AI settings
          </Link>
        </Card>
      )}
    </>
  )
}

export function OnMac({ on }: { on: On }) {
  return (
    <span className="on-mac" data-away={on.away || undefined}>
      <Icon name="laptop" size={14} />
      {onMac(on)}
    </span>
  )
}

function LetInRows() {
  const letIn = useLetIn()
  return letIn.map((one) => (
    <Card as="li" key={one.id} className="job-row">
      <span className="still">
        <Icon name="app-window" size={28} />
      </span>
      <div className="row-words">
        <h3>{one.name} let you into a job</h3>
        <span className="on-mac">
          <Icon name="laptop" size={14} />
          on {one.name}’s Mac
        </span>
      </div>
      <button type="button" className="btn plain" onClick={one.open} aria-label={`Open the job on ${one.name}’s Mac`}>
        Open
      </button>
    </Card>
  ))
}

export function JobRow({ job }: { job: JobLine }) {
  const title = job.title || "Untitled"
  return (
    <Card as="li" className="job-row">
      <span className="still">{job.picture && !job.promise?.asleep ? <Picture address={job.picture} loading="lazy" /> : <Icon name={job.promise ? "calendar" : "app-window"} size={28} />}</span>
      <div className="row-words">
        <h3>{title}</h3>
        <p>{job.line}</p>
        {job.on && <OnMac on={job.on} />}
      </div>
      {!job.promise?.asleep && job.state !== "working" && <Chip tone={job.state === "waiting" ? "soft" : "warm"}>{STATES[job.state]}</Chip>}
      <Link className="btn plain" to={job.promise?.asleep && !job.on ? `/promises/${job.id}` : `/job/${job.id}`} aria-label={`Open ${title}`}>
        Open
      </Link>
    </Card>
  )
}

const promise = (limits: Limits) => `I’ll ask before I ${asks(limits, Date.now()).filter((one) => one.what === "pay" || one.what === "send").map((one) => one.will).join(" or ")}`

export function Now() {
  const now = useView("allNow")
  const limits = useView("limits")
  const letIn = useLetIn().length > 0
  const me = useView("me")
  const circles = useCircles()
  const group = useGroupAsks()
  const [wish, setWish] = useState(NO_WISH)
  const change = (part: Partial<Wish>) => setWish((was) => ({ ...was, ...part }))
  const held = useRef<string>(undefined)
  const task = useTaskBox()
  const askBox = <AskBox task={task} wish={wish} change={change} held={held} />
  const largeAvatar = useLargeAvatar()
  const mood = useSaying()?.mood
  const told = useNews("/", () => {}).list.length > 0
  const joins = circles?.flatMap((circle) => [...(circle.asks ?? []).map((ask) => <Ask key={ask.id} circle={circle} ask={ask} />), ...(circle.wishes?.length ? [<Wishes key={circle.id} circle={circle} />] : [])]) ?? []
  const rooms = circles?.flatMap((circle) => circle.rooms.filter((room) => room.state !== "over").map((room) => ({ room, circle: circle.name }))) ?? []

  if ((!now || (now.jobs.length === 0 && now.asks.length === 0)) && !joins.length && !rooms.length && !letIn) {
    return (
      <div className="page hero">
        {!now && (
          <span className="hidden" role="status">
            Loading
          </span>
        )}
        {!told && (
          <span ref={largeAvatar} aria-hidden={me ? undefined : true}>
            {me ? <OwnFace kind={me.avatar} mood={mood} size={168} /> : <Round size={168} />}
          </span>
        )}
        <h1 tabIndex={-1}>What can I do for you?</h1>
        <p>{limits ? promise(limits) : "\u00a0"}</p>
        <div className="hero-notes">
          <NoticesOffer />
          <Notices />
        </div>
        {askBox}
        <YourMacRow />
        <PairPhoneRow />
      </div>
    )
  }

  const asked = new Set(now?.asks.map((ask) => ask.job))
  const going = now?.jobs.filter((job) => !asked.has(job.id)) ?? []
  const working = going.filter((job) => !job.promise?.asleep), promised = going.filter((job) => job.promise?.asleep)
  return (
    <Page title="Now">
      <NoticesOffer />
      <Notices />
      {askBox}
      {joins}
      {rooms.length > 0 && (
        <section aria-labelledby="rooms">
          <h2 id="rooms">Shared jobs</h2>
          <ul className="rows">
            {rooms.map(({ room, circle }) => (
              <RoomRow key={room.id} room={room} circle={circle} />
            ))}
          </ul>
        </section>
      )}
      {now && now.asks.length + group.length > 0 && (
        <section aria-labelledby="needs">
          <h2 id="needs">
            Needs you <span className="count">{now.asks.length + group.length}</span>
          </h2>
          <div className="asks">
            {group.map(({ room, step }) => (
              <Group key={`${room.id} ${step.step}`} step={step} room={room} open={() => go(`/room/${room.id}`)} />
            ))}
            {now.asks.map((ask) => (
              <Question key={ask.id} question={ask} open={() => go(`/job/${ask.job}`)} />
            ))}
          </div>
        </section>
      )}
      {(working.length > 0 || letIn) && (
        <section aria-labelledby="working">
          <h2 id="working">Working</h2>
          <ul className="rows">
            {working.map((job) => (
              <JobRow key={job.id} job={job} />
            ))}
            <LetInRows />
          </ul>
        </section>
      )}
      {promised.length > 0 && (
        <section aria-labelledby="promised">
          <h2 id="promised">Promises</h2>
          <ul className="rows">
            {promised.map((job) => (
              <JobRow key={job.id} job={job} />
            ))}
          </ul>
        </section>
      )}
      {!now && (
        <Skeleton>
          <section>
            <h2>
              <Line w="5em" />
            </h2>
            <ul className="rows">
              {[0, 1].map((i) => (
                <li key={i} className="card history-row">
                  <Row />
                </li>
              ))}
            </ul>
          </section>
        </Skeleton>
      )}
      <YourMacRow />
      <PairPhoneRow />
    </Page>
  )
}
