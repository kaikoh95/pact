# Deploy your own portal

For what the portal does, see [The portal](portal.md).

The portal is one Cloudflare Worker at one address: the landing site ([`site/`](../site/README.md)) at `/`, the pages your
browsers see at `/portal`, and the meeting point between your Mac and those browsers. It
passes sealed packets that it can't open, and it stores no account. Your deployment's settings go in `relay/.env`,
which is never committed. None of them is a secret.

```sh
pnpm install && pnpm --dir site install
cp relay/.env.example relay/.env     # then fill it in
pnpm deploy:portal                   # builds the landing site and the portal's pages, and deploys. Add --dry-run to only see what would be
pnpm build && mac/build.sh && mac/install.sh   # the app, built for the PORTAL in relay/.env
```

| Setting | What it is |
| --- | --- |
| `PORTAL` | Your portal's own address, such as `https://pact.example.com`. The Worker is deployed to that host, and the landing site names it as its own. |
| `SUPABASE_URL` | The [Supabase](https://supabase.com) project that people sign in with. The landing site's email form uses it too. |
| `SUPABASE_KEY` | That project's publishable key. |
| `PASSPORT_CLIENT` | The id of the OAuth client you registered in that project for your portal, with `PORTAL` followed by `/` as its only callback. A sign-in that comes back there is sent on to `/portal/`. |
| `SIGN_IN_NAME` | What the pages call the sign-in, as in “Continue with example.com”. Empty: they say “Sign in”. |
| `SIGN_IN_ACCOUNT` | Optional. The page where people manage that account, opened by “Manage account” in Settings. Empty: there is no such link. |
| `INVITE_URL` | Optional. The address of the `pact-invite` function in that project, which mails an invitation to say a second yes: `https://<project>.supabase.co/functions/v1/pact-invite`. See [Invitations by email](../supabase/README.md#invitations). Empty: that invitation is a link you pass on yourself. |

Only `PORTAL` is needed. Sign-in goes through the project's own sign-in page (its OAuth 2.1 server), so the project
needs that turned on and the client registered. Leave the sign-in settings empty and the portal offers pairing with a
code only, which needs no account anywhere.

With `INVITE_URL` set and the Mac signed in, “A second yes” asks for an email address instead of a name, and only that
address can accept. The function, its table and its mail are in [supabase](../supabase/README.md#invitations).
Its mail provider's key, the sender and the portal's origin are secrets of your own project, never in this repository.

The app uses the portal it was built for. `PACT_PORTAL` names another one for a single start. Built without a
`relay/.env`, it has no portal.
