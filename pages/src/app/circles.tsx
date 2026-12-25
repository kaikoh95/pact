// Circles: the people someone does things with. The list, one circle, and what can be done with it.
import { limits } from "../../../engine/src/limits.ts"
import { useEffect, useState, type FormEvent } from "react"
import type { Circle, Person, RoomLine } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Chip, Problem, Switch } from "../look/button.tsx"
import { Line, Pill, Round, Skeleton } from "../look/skeleton.tsx"
import { Face } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { useWide } from "../look/narrow.ts"
import { Menu } from "../look/menu.tsx"
import { Rows, useShown } from "../look/rows.tsx"
import { cut, Name, Someone, marks } from "../look/people.tsx"
import { day, time } from "../look/words.ts"
import { ChatSkeleton, CircleChat, Unseen, unseenIn } from "./circle-chat.tsx"
import { Dialog } from "./dialog.tsx"
import { InviteWindow } from "./invite-window.tsx"
import { Pacts } from "./known.tsx"
import { Ask, AvatarPick, Bring, Join, NewCircle, NewWithThese, takeJoin, Waiting, Wishes } from "./join.tsx"
import { bringFrom, starterLost, waitingToBring } from "./room-words.ts"
import { Page, PageSkeleton } from "./page.tsx"
import { AVATARS } from "./settings.tsx"
import { OpenRoom } from "./room.tsx"
import { TipsSent } from "./room-eyes.tsx"
import { RoomPromises } from "./room-promises.tsx"
import { RoomRule } from "./room-rule.tsx"
import { go, Link } from "./router.tsx"
import { TryRoom } from "./practice.tsx"
import { Tabs } from "./tabs.tsx"

// What a room says to someone who was removed from it. A room kept by Pact 0.1.12 says it in that version's words.
const REMOVED = "You are no longer in this room."
const WAS_REMOVED = "You are no longer in this circle."
const isOut = (note: string | undefined) => note === REMOVED || note === WAS_REMOVED
const count = (n: number) => (n === 1 ? "1 person" : `${n} people`)
const open = (circle: Circle) => circle.rooms.filter((room) => room.state !== "over")

/** The circles, the same at the Mac and in a browser paired with it. */
export function useCircles() {
  return useView("circles")
}

function Ways({ onNew, onJoin }: { onNew: () => void; onJoin: () => void }) {
  return (
    <div className="buttons">
      <Button look="go" onClick={onNew}>
        New room
      </Button>
      <Button onClick={onJoin}>I have an invitation</Button>
    </div>
  )
}

/** The panel beside a circle: its name with a button, then two more parts. */
function SideSkeleton() {
  return (
    <aside className="panel gel circle-side">
      {[0, 1, 2].map((i) => (
        <div key={i}>
          <h2>
            <Line w="6em" />
          </h2>
          {i > 0 && <Line />}
          <Pill w="10em" />
        </div>
      ))}
    </aside>
  )
}

function CirclesSkeleton({ wide }: { wide: boolean }) {
  return (
    <div className={wide ? "circles-beside" : undefined}>
      <div className="circles-list">
        <div className="circles">
          {[0, 1, 2].map((i) => (
            <div key={i} className="card circle-card">
              <span className="cluster">
                <Round size={44} />
                <Round size={44} />
              </span>
              <Line w="7em" />
              <Line w="4em" />
            </div>
          ))}
        </div>
      </div>
      {wide && <SideSkeleton />}
    </div>
  )
}

/** Two parts: the Pacts of everyone added, and the rooms. Where Pact was given no portal there are no Pacts to list, so only the rooms. */
export function Circles({ tab }: { tab: "pacts" | "rooms" }) {
  const circles = useView("circles")
  const known = useView("known")
  const invites = useView("invites")
  // An invitation that was accepted by email comes here already filled in.
  const [accepted] = useState(takeJoin)
  const [dialog, setDialog] = useState<"new" | "join" | undefined>(accepted ? "join" : undefined)
  // which is asked on the rooms' part, where what comes of it is shown
  useEffect(() => {
    if (accepted && tab !== "rooms") go("/rooms", true)
  }, []) // once, as the page opens
  const at = known === null ? "rooms" : tab
  const joining = useView("joining")
  const ways = <Ways onNew={() => setDialog("new")} onJoin={() => setDialog("join")} />
  const none = circles?.length === 0 && !joining?.length
  // On a wide window the chosen circle's panel lies beside the list: the first one, until another is pressed.
  const wide = useWide()
  const [picked, setPicked] = useState<string>()
  const [inviting, setInviting] = useState(false)
  const [many, more] = useShown()
  const chosen = wide ? circles?.find((circle) => circle.id === picked) ?? circles?.[0] : undefined
  const asks = circles?.flatMap((circle) => (inviting && circle.id === chosen?.id ? [] : (circle.asks ?? []).map((ask) => <Ask key={ask.id} circle={circle} ask={ask} />)))
  return (
    <Page wide title="Circles">
      {known !== null && (
        <Tabs
          label="Circles"
          at={at}
          tabs={[
            // someone who confirmed waits for a yes there
            { id: "pacts", to: "/circles", name: "Pacts", mark: <Unseen count={(invites?.list ?? []).filter((invite) => invite.state === "asks").length} label="waiting for your yes" /> },
            { id: "rooms", to: "/rooms", name: "Rooms", mark: <Unseen count={unseenIn(circles).lines} /> },
          ]}
        />
      )}
      {at === "pacts" ? <Pacts /> : rooms()}
      {dialog === "new" && <NewCircle onClose={() => setDialog(undefined)} />}
      {dialog === "join" && <Join code={accepted} onClose={() => setDialog(undefined)} />}
    </Page>
  )

  function rooms() {
    return (
    <>
      <div className="row">
        <h2 id="rooms-list">Rooms</h2>
        {circles ? (
          !none && ways
        ) : (
          <div className="skeleton-shapes" aria-hidden="true">
            <div className="buttons">
              <Pill w="7.5em" />
              <Pill w="11.5em" />
            </div>
          </div>
        )}
      </div>
      {!circles && (
        <Skeleton>
          <CirclesSkeleton wide={wide} />
        </Skeleton>
      )}
      {asks}
      {circles?.map((circle) => <Wishes key={circle.id} circle={circle} />)}
      <Waiting />
      {none && (
        <div className="empty">
          <Icon name="users" size={32} />
          <p>A room is a group of people from your Circle. Start a job together there, and each one’s Pact works on their own Mac.</p>
          {ways}
          <TryRoom />
        </div>
      )}
      {circles && circles.length > 0 && (
        <div className={chosen ? "circles-beside" : undefined}>
        <div className="circles-list">
        <Rows scroll items={circles.slice(0, many)} total={circles.length} more={more} label="Your rooms" className="circles" tall={150}>
          {(circle) => (
              <Link className="card circle-card" to={`/circles/${circle.id}`} aria-current={chosen?.id === circle.id ? "true" : undefined} onClick={(event) => { if (wide && !event.metaKey && !event.ctrlKey) { event.preventDefault(); setPicked(circle.id); setInviting(false) } }}>
                <span className="cluster" aria-hidden="true">
                  {circle.people.slice(0, 5).map((person) => (
                    <Face key={person.id} kind={person.avatar} size={44} />
                  ))}
                </span>
                <b>
                  {circle.name}
                  {circle.chat && <Unseen count={circle.chat.unseen} quiet={circle.chat.mute} />}
                </b>
                <span className="note">
                  {count(circle.people.length)}
                  {open(circle).length > 0 && " · Job open"}
                  {circle.people.some((person) => person.practice) && " · Practice"}
                  {isOut(circle.note) && " · You’re out"}
                </span>
              </Link>
          )}
        </Rows>
        </div>
        {chosen && (isOut(chosen.note) ? (
          <aside className="panel gel circle-side" aria-label={cut(chosen.name)}>
            <h2>{cut(chosen.name)}</h2>
            <p>{REMOVED}</p>
            <Link to={`/circles/${chosen.id}`}>People and shared jobs</Link>
          </aside>
        ) : <CircleSide key={chosen.id} circle={chosen} beside inviting={setInviting} />)}
        </div>
      )}
    </>
    )
  }
}

type Asked = "room" | { remove: Person } | { starter: Person } | { join: string }

export function RoomRow({ room, circle }: { room: RoomLine; circle?: string }) {
  return (
    <li>
      <Link className="card history-row" to={`/room/${room.id}`}>
        <span className="row-words">
          <b>{room.title}</b>
          <span>{circle ? `${circle} · ` : ""}{room.people === 1 ? "1 person in it" : `${room.people} people in it`}</span>
        </span>
        <Chip tone={room.state === "over" ? "soft" : "warm"}>{room.state === "asked" ? "You’re asked" : room.state === "in" ? "Open" : "Over"}</Chip>
      </Link>
    </li>
  )
}

export function CirclePage({ id }: { id: string }) {
  const circle = useView(`circle/${id}`)
  const [dialog, setDialog] = useState<Asked>()
  const [inviting, setInviting] = useState(false)
  const close = () => setDialog(undefined)
  const back = { to: "/rooms", words: "Rooms" }
  if (circle === undefined) {
    return (
      <PageSkeleton wide back sub>
        <div className="circle-columns">
          <div className="job-main">
            <ChatSkeleton />
            <section>
              <h2>
                <Line w="4em" />
              </h2>
              <ul className="someones">
                {[0, 1, 2].map((i) => (
                  <li key={i} className="someone">
                    <Round size={72} />
                    <Line w="3.5em" />
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <SideSkeleton />
        </div>
      </PageSkeleton>
    )
  }
  if (!circle) {
    return (
      <Page title="Room" back={back}>
        <p>That room isn’t here any more.</p>
      </Page>
    )
  }
  const me = circle.people.find((person) => person.you)!
  const starts = circle.starter === me.id
  const out = isOut(circle.note)
  const mark = marks(circle.people)
  const rooms = [...open(circle), ...circle.rooms.filter((room) => room.state === "over").slice(-3).reverse()]
  return (
    <Page
      wide
      title={circle.name}
      back={back}
      sub={count(circle.people.length)}
      side={
        !out && circle.people.length > 1 && (
          <Button look="go" onClick={() => setDialog("room")}>
            Start a job together
          </Button>
        )
      }
    >
      {circle.note && (
        <Card className="notice">
          <p>{out ? REMOVED : circle.note}</p>
          {out && (
            <Act onPress={async () => (await send("circle", { id, leave: true }), go("/rooms"))}>Take it off your list</Act>
          )}
        </Card>
      )}
      {!out && <RoomRule circle={circle} />}
      {circle.brought && !out && (
        <Card className="notice">
          <p>
            {cut(circle.brought.by)} sent you an invitation to {cut(circle.brought.circle)}.
          </p>
          <Button look="go" onClick={() => setDialog({ join: circle.brought!.code })}>
            Join {cut(circle.brought.circle)}
          </Button>
        </Card>
      )}
      {!inviting && circle.asks?.map((ask) => (
        <Ask key={ask.id} circle={circle} ask={ask} />
      ))}
      <Wishes circle={circle} />
      {!out && circle.people.length < 2 && <p className="note">Add somebody to start a job together.</p>}
      <div className={out ? "circle-columns alone-column" : "circle-columns"}>
        <div className="job-main">
          {!out && <CircleChat circle={circle} />}
          {!out && <RoomPromises circle={circle} />}
          {!out && <TipsSent circle={circle} />}
          {rooms.length > 0 && (
            <section aria-labelledby="rooms">
              <h2 id="rooms">Shared jobs</h2>
              <ul className="history-list">
                {rooms.map((room) => (
                  <RoomRow key={room.id} room={room} />
                ))}
              </ul>
            </section>
          )}
          <section aria-labelledby="people">
            <h2 id="people">People</h2>
            <ul className="someones" aria-label="People">
              {circle.people.map((person, i) => (
                <Someone key={person.id} name={person.you ? "You" : person.name} avatar={person.avatar} mark={mark[i]!} doing={person.id === circle.starter ? (person.here ? "Looks after it" : "Looks after it, not here") : person.here ? undefined : "Not here"} faded={!person.here}>
                  {starts && !person.you && (
                    <Menu
                      className="person-more"
                      label={`More about ${cut(person.name)}`}
                      button={<Icon name="ellipsis" size={18} />}
                      items={[
                        { id: "starter", label: `Let ${cut(person.name)} look after it`, icon: "user" },
                        { id: "remove", label: "Remove", icon: "trash-2" },
                      ]}
                      onPick={(picked) => setDialog(picked === "remove" ? { remove: person } : { starter: person })}
                    />
                  )}
                </Someone>
              ))}
            </ul>
          </section>
        </div>
        {!out && <CircleSide circle={circle} inviting={setInviting} />}
      </div>
      {dialog === "room" && <OpenRoom circle={circle} onClose={close} />}
      {typeof dialog === "object" && "join" in dialog && <Join code={dialog.join} onClose={close} />}
      {typeof dialog === "object" && "remove" in dialog && (
        <Sure title={`Remove ${cut(dialog.remove.name)}?`} go={`Remove ${cut(dialog.remove.name)}`} danger onClose={close} onGo={() => send("circle", { id, remove: dialog.remove.id })}>
          They can’t see or send anything in this room afterwards. They stay in your Circle. What they already have stays with them.
        </Sure>
      )}
      {typeof dialog === "object" && "starter" in dialog && (
        <Sure title={`Let ${cut(dialog.starter.name)} look after it?`} go="Hand it over" onClose={close} onGo={() => send("circle", { id, starter: dialog.starter.id })}>
          Only they can then add, rename and remove people.
        </Sure>
      )}
    </Page>
  )
}

/** What can be done with one circle: on its own page, and beside the list of circles on a wide window. */
function CircleSide({ circle, beside, inviting }: { circle: Circle; beside?: boolean; inviting?: (on: boolean) => void }) {
  const id = circle.id
  const elsewhere = bringFrom(useView("circles") ?? [], id).length > 0 // somebody could be brought from another circle
  const [dialog, setDialogOnly] = useState<"room" | "invite" | "rename" | "me" | "leave" | "again" | "bring">()
  // A room is added to from the one window. Its own code is in there too, and its three words are compared there.
  const setDialog = (next: typeof dialog) => (setDialogOnly(next), inviting?.(next === "invite"))
  const close = () => setDialog(undefined)
  const me = circle.people.find((person) => person.you)!
  const starts = circle.starter === me.id
  const starter = circle.people.find((person) => person.id === circle.starter)
  return (
    <>
      <aside className="panel gel circle-side" aria-label={beside ? cut(circle.name) : "This room"}>
        {beside && (
          <div>
            <h2>{cut(circle.name)}</h2>
            <Link to={`/circles/${id}`}>People and shared jobs</Link>
            {circle.people.length > 1 && (
              <Button look="go" onClick={() => setDialog("room")}>
                Start a job together
              </Button>
            )}
          </div>
        )}
        <div>
          <h2>You here</h2>
          <p>
            <Name>{`${me.name}, with ${me.pact === `${me.name}'s Pact` ? Object.fromEntries(AVATARS)[me.avatar] : me.pact}`}</Name>
          </p>
          <p className="note">{circle.shows === "words" ? "They see your Pact’s own words." : "They see a plain line about what your Pact does."}</p>
          <Button look="quiet" onClick={() => setDialog("me")}>
            Change
          </Button>
        </div>
        <div>
          {starts ? (
            <>
              <Button onClick={() => setDialog("invite")}>Add someone to this room</Button>
              {circle.invites.map((invite) => (
                <p key={invite.id} className="row small">
                  <span>
                    An invitation is out until {day(invite.until).toLowerCase()} {time(invite.until)}
                  </span>
                  <Act look="quiet" onPress={() => send("circle", { id, uninvite: invite.id })}>
                    Take back
                  </Act>
                </p>
              ))}
              {circle.mailed?.map((one) => (
                <p key={one.id} className="row small">
                  <span>
                    <span className="address">{one.to}</span> confirmed. Their place is kept until their Mac joins.
                  </span>
                  <Act look="quiet" aria-label={`Take back the place of ${one.to}`} onPress={() => send("circle", { id, unmail: one.id })}>
                    Take back
                  </Act>
                </p>
              ))}
            </>
          ) : (
            <p className="note">Only {cut(starter?.name ?? "whoever started it")} can add people.</p>
          )}
        </div>
        {elsewhere && (
          <div>
            <Button onClick={() => setDialog("bring")}>Bring someone from another room</Button>
            {circle.wished && <p className="note" role="status">{waitingToBring(cut(starter?.name ?? "whoever started it"))}</p>}
          </div>
        )}
        {!starts && circle.people.length > 1 && (
          <div>
            <Button onClick={() => setDialog("again")}>New room with these people</Button>
            <p className="note">{starterLost(cut(starter?.name ?? "whoever started it"))}</p>
          </div>
        )}
        <div className="buttons">
          {starts && (
            <Button look="quiet" onClick={() => setDialog("rename")}>
              Rename
            </Button>
          )}
          <Button look="danger" onClick={() => setDialog("leave")}>
            Leave
          </Button>
        </div>
      </aside>
      {dialog === "room" && <OpenRoom circle={circle} onClose={close} />}
      {dialog === "invite" && <InviteWindow from={{ circle: id }} onClose={close} />}
      {dialog === "again" && <NewWithThese circle={circle} onClose={close} />}
      {dialog === "bring" && <Bring circle={circle} onClose={close} />}
      {dialog === "rename" && <Rename circle={circle} onClose={close} />}
      {dialog === "me" && <Me circle={circle} me={me} onClose={close} />}
      {dialog === "leave" && <Leave circle={circle} me={me} onClose={close} />}
    </>
  )
}

function Sure({ title, go: label, danger, onGo, onClose, children }: { title: string; go: string; danger?: boolean; onGo: () => Promise<unknown>; onClose: () => void; children: React.ReactNode }) {
  const { busy, why, run } = useAction()
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{children}</p>
      <Problem why={why} />
      <div className="buttons end">
        <Button onClick={onClose}>Cancel</Button>
        <Button look={danger ? "danger" : "go"} busy={busy} onClick={() => void run(async () => (await onGo(), onClose()))}>
          {label}
        </Button>
      </div>
    </Dialog>
  )
}

function Rename({ circle, onClose }: { circle: Circle; onClose: () => void }) {
  const [name, setName] = useState(circle.name)
  const { busy, why, run, say } = useAction()
  function save(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return say("Type a name first.")
    void run(async () => (await send("circle", { id: circle.id, name: name.trim() }), onClose()))
  }
  return (
    <Dialog title="Rename the room" onClose={onClose}>
      <form onSubmit={save}>
        <label className="labelled">
          Its name
          <input className="field" value={name} maxLength={limits.room.nameLetters} onChange={(event) => setName(event.target.value)} />
        </label>
        <Problem why={why} />
        <div className="buttons end">
          <Button onClick={onClose}>Cancel</Button>
          <Button submit look="go" busy={busy}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

/** What the others of this circle see of you. It is this circle's alone. */
function Me({ circle, me, onClose }: { circle: Circle; me: Person; onClose: () => void }) {
  const [name, setName] = useState(me.name)
  const [avatar, setAvatar] = useState(me.avatar)
  const [shows, setShows] = useState(circle.shows)
  const { busy, why, run, say } = useAction()
  function save(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return say("Type a name first.")
    const card = name.trim() !== me.name || avatar !== me.avatar
    void run(async () => {
      if (card || shows !== circle.shows) await send("circle", { id: circle.id, ...card && { me: { name: name.trim(), avatar } }, ...shows !== circle.shows && { shows } })
      onClose()
    })
  }
  return (
    <Dialog title={`You in ${cut(circle.name)}`} onClose={onClose}>
      <form onSubmit={save}>
        <label className="labelled">
          Your name in it
          <input className="field" value={name} maxLength={limits.room.nameLetters} onChange={(event) => setName(event.target.value)} />
        </label>
        <AvatarPick picked={avatar} onPick={setAvatar} />
        <div className="row">
          <span>Show my Pact’s own words</span>
          <Switch label="Show my Pact’s own words" on={shows === "words"} onChange={(on) => setShows(on ? "words" : "plain")} />
        </div>
        <p className="note">Off, they see one of ten plain lines, such as Reading or Waiting. Its own words can hold a name or a price.</p>
        <Problem why={why} />
        <div className="buttons end">
          <Button onClick={onClose}>Cancel</Button>
          <Button submit look="go" busy={busy}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function Leave({ circle, me, onClose }: { circle: Circle; me: Person; onClose: () => void }) {
  const others = circle.people.filter((person) => !person.you)
  const hands = circle.starter === me.id && others.length > 0
  const [to, setTo] = useState(others[0]?.id ?? "")
  const { busy, why, run } = useAction()
  const leave = (handTo?: string) =>
    void run(async () => {
      if (handTo) await send("circle", { id: circle.id, starter: handTo })
      await send("circle", { id: circle.id, leave: true })
      go("/rooms")
    })
  return (
    <Dialog title={`Leave ${cut(circle.name)}?`} onClose={onClose}>
      {hands ? (
        <>
          <p>Leaving without somebody to look after it ends it for everyone.</p>
          <label className="labelled">
            Who looks after it
            <span className="select">
              <select className="field" value={to} onChange={(event) => setTo(event.target.value)}>
                {others.map((person) => (
                  <option key={person.id} value={person.id}>
                    {cut(person.name)}
                  </option>
                ))}
              </select>
              <Icon name="chevron-down" size={16} />
            </span>
          </label>
        </>
      ) : (
        <p>{circle.starter === me.id ? "Nobody else is in it, so it ends." : "You see and send nothing in it afterwards. What others already have stays with them."}</p>
      )}
      <Problem why={why} />
      <div className="buttons end">
        <Button onClick={onClose}>Cancel</Button>
        {hands ? (
          <>
            <Button look="danger" busy={busy} onClick={() => leave()}>
              End it for everyone
            </Button>
            <Button look="go" busy={busy} onClick={() => leave(to)}>
              Hand it over and leave
            </Button>
          </>
        ) : (
          <Button look="danger" busy={busy} onClick={() => leave()}>
            Leave {cut(circle.name)}
          </Button>
        )}
      </div>
    </Dialog>
  )
}
