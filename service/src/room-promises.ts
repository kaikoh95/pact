// A room's promises, as its other members see them. A promise that somebody started in a room is carried by their own
// Mac: its looks, its job and its record are theirs. What the others get is how it stands, said by that Mac over the
// circle's sealed lines whenever it changes and to each Mac that comes: what it is about, by when, the last look, the
// next one, and whether it was kept or broken. They can read it and nothing more. It is kept here as last said, by
// member, so that the card is there while the carrying Mac is off, and it goes when its member or the circle does.
import type { Id } from "../../engine/src/types.ts"
import type { Between } from "./between.ts"
import type { RoomPromise, RoomPromises } from "./contract.ts"
import type { From, Mesh } from "./mesh.ts"
import type { Private } from "./private.ts"

/** What one member's Mac last said of their promises in a circle. at: by its own clock, so that an older word never
 *  replaces a newer one. */
export type RoomPromisesKept = { circle: Id; member: Id; at: number; list: RoomPromise[] }
declare module "./private.ts" {
  interface Kinds { roomPromises: RoomPromisesKept }
}

type Circle = { me: Id; mesh: Mesh | undefined; members: Id[] }
const AHEAD = 5 * 60_000 // a word from further in the future than this is another Mac's wrong clock, or a lie

export type RoomPromisesOpen = ReturnType<typeof openRoomPromises>

export function openRoomPromises(o: {
  /** of: a circle this Mac is in, or it throws. gone: this Mac is out of it, or it is no longer here. */
  circles: { list(): { id: Id }[]; of(circle: Id): Circle; gone(circle: Id): boolean; onChange(listen: (circle: Id) => void): () => void }
  /** This person's own promises in that room, as the others may see them. */
  mine(circle: Id): RoomPromise[]
  private: Private
  now(): number
  changed?(circle: Id): void
}) {
  const store = o.private
  const listened = new WeakSet<object>()
  const said = new Map<Id, string>() // by circle: what this Mac last told everyone, so that nothing is said twice
  let closed = false

  const circleOf = (circle: Id): Circle | undefined => { try { return o.circles.of(circle) } catch { return } }
  const key = (circle: Id, member: Id) => `${circle} ${member}`
  const kept = (circle: Id) => store.list("roomPromises").filter(one => one.circle === circle)
  const word = (circle: Id): Between => ({ promises: { circle, at: o.now(), list: o.mine(circle) } })

  function heard(circle: Id, from: From, m: Between) {
    if (closed || !("promises" in m || "know" in m)) return
    const c = circleOf(circle)
    // whoever is out, or has left, is heard no more
    if (!c?.mesh || !c.members.includes(from.member)) return
    // the first words on every line: a Mac that has just come is told how this person's promises stand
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
    // whoever left takes their card along, and a circle that is gone takes them all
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
    /** Something of this person's promises in that room changed: everyone in it is told, once for each change. */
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
    /** What another Mac of a circle said. Open so that a test can say what no honest Mac would. */
    heard,
    close() {
      closed = true
      stop()
    },
  }
}
