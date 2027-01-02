import type { ReactNode } from "react"
import { Card } from "../look/button.tsx"
import { Face } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { useWide } from "../look/narrow.ts"
import { Line, Round, Skeleton } from "../look/skeleton.tsx"
import type { Kind } from "../../../engine/src/types.ts"

/** Pacts, Rooms and Invitations all stand in this, so that nothing moves from one tab to the next. */
export function CircleTab({ title, about, action, loading, none, side, notices, children }: { title: string; about: string; action: ReactNode; loading: boolean; none?: ReactNode; side?: ReactNode; notices?: ReactNode; children?: ReactNode }) {
  const wide = useWide()
  return (
    <section className="circle-tab" aria-labelledby="circle-tab">
      <div className="row">
        <h2 id="circle-tab">{title}</h2>
        {action}
      </div>
      <div className={wide ? "circles-beside" : "circle-tab-list"}>
        <div className="circle-tab-list">
          {!wide && <p className="note circle-about">{about}</p>}
          {notices}
          {loading ? <RowsSkeleton /> : none ? (
            <div className="empty">
              <Icon name="users" size={32} />
              <p>{none}</p>
            </div>
          ) : null}
          {!loading && children}
        </div>
        {wide && (side ?? (
          <aside className="panel gel circle-side" aria-label={`About ${title}`}>
            <h2>About {title}</h2>
            <p>{about}</p>
          </aside>
        ))}
      </div>
    </section>
  )
}

const RowsSkeleton = () => (
  <Skeleton>
    <div className="circle-rows">
      {[0, 1, 2].map((i) => (
        <div key={i} className="card circle-row">
          <Round size={44} />
          <span className="row-words">
            <Line w="9em" />
            <Line w="14em" />
          </span>
        </div>
      ))}
    </div>
  </Skeleton>
)

export function CircleRow({ faces, name, children, action }: { faces?: Kind[]; name: string; children: ReactNode; action?: ReactNode }) {
  return (
    <Card className="circle-row">
      <RowInside {...(faces && { faces })} name={name} mark={name}>
        {children}
      </RowInside>
      {action}
    </Card>
  )
}

export function RowInside({ faces, name, mark, children }: { faces?: Kind[]; name: ReactNode; mark: string; children: ReactNode }) {
  const some = (faces ?? []).slice(0, 3)
  return (
    <>
      <span className="circle-faces" data-many={some.length > 1 ? some.length : undefined} aria-hidden="true">
        {some.length ? some.map((kind, i) => <span key={i}><Face kind={kind} size={[44, 30, 26][some.length - 1]!} /></span>) : <span className="pact-initial">{[...mark][0]?.toLocaleUpperCase()}</span>}
      </span>
      <span className="row-words">
        <b>{name}</b>
        {children}
      </span>
    </>
  )
}
