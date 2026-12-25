// The page that a mailed invitation to say a second yes opens. Only the address it was sent to can accept: the person
// signs in, or makes an account, with that address, and one press does the rest. No words are compared.
import { useEffect, useState } from "react"
import { readCode } from "../../../sealed/src/seal.ts"
import { signedIn } from "../../../sealed/src/keep.ts"
import { useAction } from "../look/action.ts"
import { Button, Loading, Problem } from "../look/button.tsx"
import { acceptSecond, config, finish, invited, mails, signOut, start, type Returned } from "./account.ts"
import { Alone, choose, takeBack } from "./shell.tsx"

const HOME = import.meta.env.BASE_URL
const TITLE = "You’re asked for a second yes"
const ABOUT = "Someone who uses Pact wants you to say yes as well before their Mac pays more than an amount they chose. Pact is an app that does things on a Mac and asks before it pays."

export function SecondInvite({ code, back }: { code: string; back?: Returned }) {
  // undefined: not known yet. null: signed out.
  const [account, setAccount] = useState<{ name: string } | null>()
  const [can, setCan] = useState<boolean>()
  const [at, setAt] = useState("") // what the sign-in is called, if the portal says
  const [end, setEnd] = useState<"other" | "over" | "away">()
  const { busy, why, run, say } = useAction()

  const accept = () =>
    void run(async () => {
      // Accepted, and then the Mac wasn't there to pair with: that part is tried again later, with the same link.
      const got = await acceptSecond(code).catch((error: Error) =>
        /away|offline|dropped/i.test(error.message) ? ("away" as const) : Promise.reject(/said no|used or is too old/.test(error.message) ? new Error("Their Mac didn’t let this browser in. Ask them to invite you again.") : error),
      )
      if (got === "signed out") return setAccount(null)
      if (got === "other" || got === "over" || got === "away") return setEnd(got)
      invited(null)
      choose(got.meet)
      location.assign(HOME) // their own page, from here on
    })

  useEffect(() => {
    let over = false
    void (async () => {
      const [mailed, project] = [await mails(), await config()]
      let who = await signedIn().catch(() => undefined)
      const came = takeBack(back)
      let fresh = false
      if (came && "code" in came) {
        const now = await finish(came).catch((error: Error) => void say(error.message))
        fresh = !!now
        who = now ?? who
      }
      if (over) return
      setAt(project?.name ?? "")
      setCan(mailed)
      setAccount(who ?? null)
      if (fresh && mailed) accept() // they pressed "Continue" to accept: back from signing in, it goes on by itself
    })()
    return () => void (over = true)
  }, [])

  if (!readCode(code)) {
    return (
      <Alone title="That isn’t an invitation from Pact">
        <p>Open the link in the email again, or ask whoever sent it to invite you again.</p>
      </Alone>
    )
  }
  if (can === undefined || account === undefined) return <Loading />
  if (!can) {
    return (
      <Alone title="Invitations by email aren’t available here">
        <p>Ask whoever sent it to invite you again.</p>
      </Alone>
    )
  }
  if (end === "over") {
    return (
      <Alone title="This invitation has ended">
        <p>It was used, taken back, or is more than 7 days old. Ask whoever sent it to invite you again.</p>
      </Alone>
    )
  }
  if (end === "other") {
    return (
      <Alone title="This invitation was sent to another address">
        <p>Sign in with that one.</p>
        <Problem why={why} />
        <Button look="go" busy={busy} onClick={() => void run(async () => (await signOut(), setEnd(undefined), setAccount(null)))}>
          Sign out
        </Button>
      </Alone>
    )
  }
  if (end === "away") {
    return (
      <Alone title="You accepted. Their Mac is away">
        <p>Nothing else is needed from you now. When their Mac is on and online, press Try again, or open the link in the email again. It works for 7 days.</p>
        <Problem why={why} />
        <Button look="go" busy={busy} onClick={accept}>
          Try again
        </Button>
      </Alone>
    )
  }
  return (
    <Alone title={TITLE}>
      <p>{ABOUT}</p>
      <p>{account ? `You’re signed in${account.name && ` as ${account.name}`}. Only the address the invitation was sent to can accept.` : `Sign in or create an account${at && ` on ${at}`} with the email address the invitation was sent to. Only that address can accept.`}</p>
      <Problem why={why} />
      {account ? (
        <Button look="go" busy={busy} onClick={accept}>
          Accept
        </Button>
      ) : (
        <Button look="go" busy={busy} onClick={() => void run(start)}>
          {at ? `Continue with ${at}` : "Sign in"}
        </Button>
      )}
      {account && (
        <Button look="quiet" onClick={() => void run(async () => (await signOut(), setAccount(null)))}>
          Sign out
        </Button>
      )}
    </Alone>
  )
}
