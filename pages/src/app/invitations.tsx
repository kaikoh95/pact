import { useView } from "../line.ts"
import type { Asked } from "../../../service/src/contract.ts"
import { Button } from "../look/button.tsx"
import { Rows } from "../look/rows.tsx"
import { written } from "../../../engine/src/money.ts"
import { cut, day } from "../look/words.ts"
import { CircleRow, CircleTab } from "./circle-tab.tsx"
import { Waiting } from "./join.tsx"
import { Link } from "./router.tsx"

export const asksOf = ({ rooms, second }: Pick<Asked, "rooms" | "second">) =>
  ["Adds you to their Circle", ...(rooms ? [`and to ${rooms}`] : []), ...(second ? [`and asks you to be their second yes above ${written(second, second.currency)}`] : [])].join(" ")

export function Invitations({ onLink }: { onLink: () => void }) {
  const asked = useView("asked")
  const joining = useView("joining")
  const list = asked?.list ?? []
  const none = !list.length && !joining?.length
  return (
    <CircleTab
      title="Invitations"
      about="Invitations other people sent to you. Nothing opens until you say yes."
      action={<Button look="go" onClick={onLink}>I have a link</Button>}
      loading={asked === undefined || joining === undefined}
      none={none && <>No invitations waiting. {asked?.can ? "One that is emailed to you shows here." : <><Link to="/settings/mac">Sign in</Link> to see those emailed to you here.</>}</>}
      notices={<Waiting />}
    >
      {list.length > 0 && (
        <Rows items={list} total={list.length} more={() => {}} label="Invitations to you" className="circle-rows" tall={96}>
          {(one) => (
            <CircleRow
              {...(one.avatar && { faces: [one.avatar] })}
              name={cut(one.name)}
              action={
                <a className="btn go" href={one.link} target="_blank" rel="noreferrer" aria-label={`Open the invitation from ${cut(one.name)}`}>
                  Open
                </a>
              }
            >
              <span>{asksOf(one)}</span>
              <span className="note">Open until {day(one.until)}</span>
            </CircleRow>
          )}
        </Rows>
      )}
    </CircleTab>
  )
}
