// Signing this Mac in to the person's kaikoh.io account, the same in Pact's window and in a paired browser. Signed in,
// any browser they sign in on at the portal reaches this Mac without a code.
import { useState } from "react"
import { send, useView } from "../line.ts"
import { away } from "../wire.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Problem } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"

/** On the Mac the default browser opens by itself. A browser elsewhere goes there itself, and comes back to the portal. */
async function signIn() {
  const { link } = await send("account", { in: true })
  if (away() && link) location.assign(link)
}

/** What is true of the sign-in just now, in a line. */
function state(account: { asked?: true; why?: string }) {
  if (account.asked) return "Finish signing in in your browser, then press “Link this Mac” there."
  return account.why ?? "Use Pact from any browser you sign in on, without pairing."
}

/** The other way in, begun at the portal: a signed-in page there shows a code under "Add a Mac". Typed here, this
 *  Mac's sign-in is finished on that page, for the same account. */
function Code() {
  const [code, setCode] = useState("")
  const { busy, why, run } = useAction()
  return (
    <>
      <form
        className="inline account-code"
        onSubmit={(event) => {
          event.preventDefault()
          if (code.trim()) void run(async () => (await send("account", { code: code.trim() }), setCode("")))
        }}
      >
        <input className="field" aria-label="Code from the portal" placeholder="Code from the portal" maxLength={12} autoCapitalize="characters" autoComplete="off" spellCheck={false} value={code} onChange={(event) => setCode(event.target.value)} />
        <Button submit busy={busy}>
          Link
        </Button>
      </form>
      <Problem why={why} />
    </>
  )
}

export function Account() {
  const account = useView("account")
  if (!account) return null // there is no signing in here
  return (
    <Card as="section" className="data" aria-labelledby="account">
      <div className="account-who">
        <Icon name="user" size={26} />
        <div>
          <h2 id="account">{account.name ?? "Account"}</h2>
          <p className="note" role="status">
            {account.name ? `Signed in${account.with ? ` with ${account.with}` : ""}. Browsers you sign in on reach this Mac.` : state(account)}
          </p>
        </div>
      </div>
      <div className="buttons">
        {account.name ? (
          <Act onPress={() => send("account", { out: true })}>Sign out</Act>
        ) : (
          <Act look={account.asked ? "plain" : "go"} onPress={signIn}>
            {account.asked ? "Open sign-in again" : "Sign in"}
          </Act>
        )}
      </div>
      {account.name ? <p className="note full">Signing out removes the browsers that came in by signing in.</p> : <Code />}
    </Card>
  )
}

/** At first run: offered, and never in the way. */
export function AccountOffer() {
  const account = useView("account")
  if (!account) return null
  if (account.name) return <p className="note" role="status">Signed in as {account.name}.</p>
  return (
    <>
      <p className="note account-offer">
        <span role="status">{account.asked ? state(account) : account.why ?? `${account.with ? `Have a ${account.with} account? ` : ""}Sign in to use Pact from your phone without pairing.`}</span>
        <Act look="quiet" onPress={signIn}>
          {account.asked ? "Open sign-in again" : "Sign in"}
        </Act>
      </p>
      <Code />
    </>
  )
}
