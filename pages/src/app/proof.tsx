import { useState } from "react"
import { send } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem, type ButtonLook } from "../look/button.tsx"

/** The signed record as a file: a job's, or a room's two entries that tell two stories. */
export function SaveProof({ look = "plain", ...of }: ({ job: string } | { room: string }) & { look?: ButtonLook }) {
  const { busy, why, run } = useAction()
  const [file, setFile] = useState<string>()
  return (
    <span className="act">
      <Button look={look} icon="download" busy={busy} onClick={() => void run(async () => setFile((await send("saveProof", of)).file))}>
        Save proof
      </Button>
      {file && (
        <span className="note" role="status">
          Saved to {file}
        </span>
      )}
      <Problem why={why} />
    </span>
  )
}
