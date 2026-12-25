import type { Id } from "../../engine/src/types.ts"
import type { Between } from "./between.ts"
import type { RoomPromise, RoomPromises } from "./contract.ts"
import type { From, Mesh } from "./mesh.ts"
import type { Private } from "./private.ts"

export type RoomPromisesKept = { circle: Id; member: Id; at: number; list: RoomPromise[] }
declare module "./private.ts" {
  interface Kinds { roomPromises: RoomPromisesKept }
}

type Circle = { me: Id; mesh: Mesh | undefined; members: Id[] }
const AHEAD = 5 * 60_000 // a word from further in the future than this is another Mac's wrong clock, or a lie

export type RoomPromisesOpen = ReturnType<typeof openRoomPromises>

export function openRoomPromises(o: {
  circles: { list(): { id: Id }[]; of(circle: Id): Circle; gone(circle: Id): boolean; onChange(listen: (circle: Id) => void): () => void }
  mine(circle: Id): RoomPromise[]
  private: Private
  now(): number
  changed?(circle: Id): void
}) {
  const store = o.private
  const listened = new WeakSet<object>()
  const said = new Map<Id, string>()
  let closed = false

  const circleOf = (circle: Id): Circle | undefined => { try { return o.circles.of(circle) } catch { return } }
  const key = (circle: Id, member: Id) => `${circle} ${member}`
  const kept = (circle: Id) => store.list("roomPromises").filter(one => one.circle === circle)
  const word = (circle: Id): Between => ({ promises: { circle, at: o.now(), list: o.mine(circle) } })

  function heard(circle: Id, from: From, m: Between) {
    if (closed || !("promises" in m || "know" in m)) return
    const c = circleOf(circle)
    if (!c?.mesh || !c.members.includes(from.member)) return
    if ("know" in m) {
      const mine = o.mine(circle)
      if (mine.length || said.get(circle)) c.mesh.pour(from, [word(circle)])
      return
    }
    const { at, list } = m.promises
    if (m.promises.circle !== circle || at > o.now() + AHEAD) return
    const id = key(circle, from.member), before = store.get("roomPromises", id)
    if (before && before.at >= at) return
    if (list.length) store.put("roomPromises", id, { circle, member: from.member, at, list })
    else if (before) store.remove("roomPromises", id)
    else return
    o.changed?.(circle)
  }

  function look(circle: Id) {
    if (closed) return
    const c = o.circles.gone(circle) ? undefined : circleOf(circle)
    if (o.circles.gone(circle)) said.delete(circle)
    let dropped = false
    for (const one of kept(circle)) {
      if (c ? c.members.includes(one.member) : !o.circles.gone(circle)) continue
      store.remove("roomPromises", key(one.circle, one.member))
      dropped = true
    }
    if (dropped) o.changed?.(circle)
    if (!c?.mesh || listened.has(c.mesh)) return
    listened.add(c.mesh)
    c.mesh.on((from, m) => heard(circle, from, m))
  }

  const stop = o.circles.onChange(look)
  for (const { id } of o.circles.list()) look(id)
  for (const one of store.list("roomPromises")) if (o.circles.gone(one.circle)) store.remove("roomPromises", key(one.circle, one.member))

  return {
    tell(circle: Id) {
      if (closed) return
      o.changed?.(circle)
      const c = circleOf(circle)
      if (!c?.mesh) return
      const list = JSON.stringify(o.mine(circle))
      if ((said.get(circle) ?? "[]") === list) return
      said.set(circle, list)
      c.mesh.send("all", word(circle))
    },
    view(circle: Id): RoomPromises | null {
      const c = circleOf(circle)
      if (!c) return null
      return {
        mine: o.mine(circle),
        theirs: kept(circle).filter(one => c.members.includes(one.member)).sort((a, b) => (a.member < b.member ? -1 : 1)).map(({ member, at, list }) => ({ member, at, list })),
      }
    },
    heard,
    close() {
      closed = true
      stop()
    },
  }
}
