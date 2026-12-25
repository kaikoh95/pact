// Someone else in a job: the owner lets a friend in for a while, sees who is there, and ends it. Watching and control
// are separate ticks, and both are off until the owner sets them.
import { useEffect, useState } from "react"
import type { Friend } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Problem } from "../look/button.tsx"
import { time } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { Ask, Code, CopyLink } from "./pair.tsx"

/** One line for each friend who is in: what they are doing, with End beside it. */
export function FriendLines({ list }: { list: Friend[] }) {
  return (
    <>
      {list.map((one) => (
        <Card key={one.id} className="notice friend-line">
          <p role="status">
            {one.name} {one.control ? "is in control" : "is watching"}
            <span className="note"> until {time(one.until)}</span>
          </p>
          <div className="buttons">
            {one.control ? (
              <Act icon="hand" onPress={() => send("take", { job: one.job })}>
                Take over
              </Act>
            ) : (
              one.may === "control" && (
                <Act icon="hand" onPress={() => send("give", { job: one.job, to: one.id })}>
                  {one.wait ? "Give control back" : "Give control"}
                </Act>
              )
            )}
            <Act look="danger" onPress={() => send("browser", { id: one.id, end: true })}>
              End
            </Act>
          </div>
          <label className="tick">
            <input type="checkbox" checked={one.keep} onChange={(event) => void send("keepShowing", { job: one.job, to: one.id, on: event.target.checked }).catch(() => {})} /> Keep showing
            <span className="note"> while you are in control</span>
          </label>
          {/* Off until they turn it on, and for this visit only. */}
          <label className="tick">
            <input type="checkbox" checked={one.whole} onChange={(event) => void send("showScreen", { job: one.job, to: one.id, on: event.target.checked }).catch(() => {})} /> Show them my whole screen
            <span className="note"> for this visit</span>
          </label>
          {one.whole && <p role="status">{one.name} sees your whole screen now, not only this window. They can’t use it.</p>}
        </Card>
      ))}
    </>
  )
}

function Invite({ job, onClose }: { job: string; onClose: () => void }) {
  const browsers = useView("browsers")
  // Friends who accepted an invitation are picked here, with no link to pass on. What they may do is still chosen below.
  const friends = (useView("known")?.list ?? []).filter((one) => one.job === undefined)
  const [picked, setPicked] = useState("")
  const friend = friends.find((one) => one.id === picked && one.reach)
  const [name, setName] = useState("")
  const [watch, setWatch] = useState(false)
  const [control, setControl] = useState(false)
  const [keep, setKeep] = useState(false)
  const [minutes, setMinutes] = useState(15)
  const [code, setCode] = useState<{ code: string; until: number }>()
  const [outcome, setOutcome] = useState<string>()
  const [now, setNow] = useState(Date.now)
  const { busy, why, run } = useAction()
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [])
  const called = name.trim()
  const ask = browsers?.asks?.[0]
  const left = code ? Math.max(0, code.until - now) : 0
  const letIn = () =>
    void run(async () => {
      await send("letFriendIn", { friend: friend!.id, job, may: control ? "control" : "watch", minutes, ...(keep && { keep: true as const }) })
      setOutcome(`${friend!.name} can come in now. They open Pact in their browser, signed in.`)
    })
  const make = () =>
    void run(async () => {
      setOutcome(undefined)
      setCode(await send("code", { what: "friend", job, may: control ? "control" : "watch", minutes, ...(called && { name: called }), ...(keep && { keep: true as const }) }))
      setNow(Date.now())
    })
  return (
    <Dialog title="Let someone in" onClose={onClose}>
      {outcome ? (
        <p role="status">{outcome}</p>
      ) : code && ask ? (
        <Ask ask={{ ...ask, name: called || ask.name }} answered={(yes) => setOutcome(yes ? `${called || ask.name} is in.` : "Nobody was let in.")} />
      ) : code && left ? (
        <>
          <p>
            {called || "Your friend"} points their phone’s camera at this code, or opens the link. They then read you three words.
          </p>
          <Code text={code.code} label="Code for your friend to scan" />
          <p className="note centre">Works once, for {Math.ceil(left / 1000)} more seconds.</p>
          <CopyLink key={code.code} link={code.code} />
        </>
      ) : code ? (
        <p role="status">That code has run out.</p>
      ) : (
        <>
          <p>They see only the window this job is working in, nothing that lies over it, and nothing while you are in control. Everything they do is in the record under their name.</p>
          {friends.length > 0 && (
            <label className="labelled">
              <span>From your friends</span>
              <select className="field" value={friend ? picked : ""} onChange={(event) => setPicked(event.target.value)}>
                <option value="">Someone else, with a code</option>
                {friends.map((one) => (
                  <option key={one.id} value={one.id} disabled={!one.reach}>
                    {one.name}
                    {one.reach ? "" : " (needs a code)"}
                  </option>
                ))}
              </select>
            </label>
          )}
          {friend ? (
            <p className="note">No code is needed: {friend.name} accepted your invitation. They are in only for this visit, with what you tick here.</p>
          ) : (
            <label className="labelled">
              <span>Their name</span>
              <input className="field" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
            </label>
          )}
          <label className="tick">
            <input type="checkbox" checked={watch} onChange={(event) => (setWatch(event.target.checked), event.target.checked || setControl(false))} /> They may watch
          </label>
          <label className="tick">
            <input type="checkbox" checked={control} onChange={(event) => (setControl(event.target.checked), event.target.checked && setWatch(true))} /> They may take control
          </label>
          <label className="tick">
            <input type="checkbox" checked={keep} onChange={(event) => setKeep(event.target.checked)} /> Keep showing while you are in control
          </label>
          <label className="labelled">
            <span>For how long</span>
            <select className="field" value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
              {[5, 15, 30, 60].map((n) => (
                <option key={n} value={n}>
                  {n} minutes
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <Problem why={why} />
      <div className="buttons end">
        {!outcome && (!code || !left) && !ask && (
          <Button look="go" busy={busy} aria-disabled={!watch || undefined} onClick={() => watch && (friend ? letIn() : make())}>
            {friend ? "Let in" : "Show a code"}
          </Button>
        )}
        <Button onClick={onClose}>{outcome === undefined ? "Cancel" : "Done"}</Button>
      </div>
    </Dialog>
  )
}

/** In a job that is going: who is in, and the way to let someone in. Only where there is a portal. */
export function Friends({ job }: { job: string }) {
  const friends = useView("friends")
  const browsers = useView("browsers")
  const [inviting, setInviting] = useState(false)
  return (
    <>
      <FriendLines list={(friends?.list ?? []).filter((one) => one.job === job)} />
      {browsers && (
        <p>
          <Button icon="users" onClick={() => setInviting(true)}>
            Let someone in
          </Button>
        </p>
      )}
      {inviting && <Invite job={job} onClose={() => setInviting(false)} />}
    </>
  )
}

/** On every page of the owner's: who is in a job other than the one this page is about, with End beside it. */
export function FriendStrip({ path }: { path: string }) {
  const friends = useView("friends")
  const [, first, id] = path.split("/")
  return <FriendLines list={(friends?.list ?? []).filter((one) => !(first === "job" && one.job === id))} />
}
