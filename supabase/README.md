# A standalone database for Pact

Pact keeps its landing page's email list in its own `pact` schema. You can install the schema using just this repository and a new Supabase project. Pact itself needs no database: without one, the landing page is built without its email form.

The page adds an address by calling `pact.register_interest` with the project's publishable key. The function stores the address in lower case with the time, answers the same whether or not it was already there, and refuses a malformed address. It takes at most 100 calls an hour from everyone together. No table can be read or written through the Data API.

## Invitations

Pact has one invitation. It always adds someone to the inviter's Circle, and it can also add them to a room or ask them to say a second yes. It goes as a mail, a link or a code to scan, and all three open one page of the portal, where the invited person signs in, sees who invites them and as what, and presses Confirm or Decline. That needs sign-in (the portal's `SUPABASE_URL`, `SUPABASE_KEY` and `PASSPORT_CLIENT`) and three things from here:

- the migrations `pact_one_invite`, after the four `pact_invite` ones before it, and `pact_invitation_waiting`. In the schema `pact` it keeps:
  - an invitation, for at most seven days: a hash of its token, the inviting account's id, for a mailed one a hash of the token with the invited address, whether it adds to a room or asks for a second yes, and a card (the inviter's name, the room's name, the amount) sealed with the token, which is in the link alone;
  - a tie, once someone confirmed: the inviting account's id, a hash of the confirming account's id, and that account's address and name sealed to a key of the inviting Mac;
  - the public keys that each browser of the confirming account left under the tie, and what the inviting Mac sealed to each of them;
  - for people who accepted under Pact 0.1.10 to 0.1.12, the public signing key of the browser they accepted with, until that browser ties itself to its account.

  - for a mailed invitation, so that Pact can list it for the person it went to: a keyed hash of the address, and the token sealed with a key made from that address. Both come from the function's own secret, `PACT_INVITE_SIGNING`, which the database never holds. Without that secret none of this is kept, and an invitation opens from its mail alone. The function gives the token only to a caller signed in with that address.

  No address and no token is stored in the clear. Only the function's role reaches any of it, and only through the migration's functions.
- the Edge Function [pact-invite](functions/pact-invite), which sends the mail through [Resend](https://resend.com). It sends for a signed-in, confirmed account only, its own fixed words only, with a link to the portal named in its own settings. One call makes one to ten invitations. After a send an account waits 30 seconds, it makes twenty a day, and everyone together fifty an hour. A link counts as a mail does.
- the function's settings, as secrets of your project. Their values are yours and belong in no file here.

What an invitation is worth, by who holds what:

- Nothing is written about the invited person, and nothing is theirs, before they press Confirm. A mailed invitation is confirmed only by the account of the address it was mailed to. A link or a code is confirmed by whoever holds it, once, and then the inviting Mac asks its person “Let them in?” with the account's confirmed address, before anything else happens.
- Confirmed, each browser signed in with that account makes its own keys, one set for being in the Circle and another for a second yes, and leaves the public halves with the function, which reads the account from the caller's own sign-in. The inviting Mac asks the function for them, puts them on its own list, and seals the way to itself to each key. So a second phone or laptop needs no new invitation: it signs in, and the Mac learns its keys the next time it asks. No token of the invited person ever reaches the inviting Mac.
- Being in a Circle opens nothing by itself: the Mac lets those keys in only for a visit to one job, which its person starts. The keys for a second yes are let in only for that, and only while the Mac's limits name that person.
- A room is joined as before. The inviting Mac makes the room's own invitation, seals it to a key of the confirming browser, and that browser hands it to Pact on its person's own Mac, where the three words are compared and the room's starter says yes. The three words stay because of the next point.
- The function and the sign-in server vouch for which account a key belongs to, as the sign-in server already does for a person's own Macs. A function that lied could put its own key in the place of someone in the Circle. It would then be asked into a job that the Mac's person opens to them, or asked for the second yes. It could not start anything, read a room, or join one, which the three words and the starter's yes prevent. Someone who can only write to the database can do less: set `PACT_INVITE_SIGNING` and `INVITE_KEY` below, and the Mac takes no confirmation and no key that the function didn't sign.

Invitations that Pact 0.1.10 to 0.1.12 mailed are over once this function is deployed: their links open a page that says to ask again, and a Mac that still runs such a version is told “couldn’t send”. People who had accepted keep what they had. Their browser ties itself to their account the next time it is opened signed in, after the Mac of whoever invited them runs this version.

Apply the migration first, then deploy the function, then the portal, then update the Macs. The migration adds tables and functions and changes nothing that the function before it uses.

| Secret | What it is |
| --- | --- |
| `RESEND_API_KEY` | Your Resend key, for a domain you have verified there. |
| `PACT_INVITE_FROM` | The sender, such as `Pact <pact@example.com>`. |
| `PACT_PORTAL` | Your portal's origin, the same as `PORTAL` in `relay/.env`. The mail's link goes there and nowhere else. |
| `PACT_INVITE_SIGNING` | Optional. 32 random bytes in base64url, the seed of the key the function signs with. Its public half goes in `relay/.env` as `INVITE_KEY`. Set both or neither. |

```sh
supabase secrets set RESEND_API_KEY=... PACT_INVITE_FROM=... PACT_PORTAL=https://pact.example.com
supabase functions deploy pact-invite
```

Then put the function's address, `https://YOUR_PROJECT_REF.supabase.co/functions/v1/pact-invite`, in `relay/.env` as `INVITE_URL` and deploy the portal. Without `INVITE_URL` nothing calls the function and nobody is invited this way: a room still has its own link and code, and someone is still let into a job with a code.

## Check an installation locally

Install Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started). From the repository root, run:

```sh
supabase start
docker exec -i supabase_db_pact-standalone psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres < supabase/tests/installation.sql
supabase stop
```

The local configuration uses PostgreSQL 17 on port 57452 and no seeds. The checks verify privileges, the fixed search path, the single lower-case row and the limit, and that an invitation is reached by the function's role alone, accepted only for the address it was sent to and sent within its limits. These commands require no linked project.

## Install on your own hosted project

1. Create a Supabase project. From a fresh checkout, run the following commands with the project's reference.

```sh
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push --linked --dry-run
```

2. Check the project and proposed migrations. They should match the SQL files in [migrations](migrations/) in order. For a fresh project, apply them once.

```sh
supabase db push --linked
```

3. Add `pact` to the Data API's exposed schemas and preserve existing entries.
4. Put the project URL and publishable key in `relay/.env` as `SUPABASE_URL` and `SUPABASE_KEY`, then [deploy the landing site](../site/README.md#deploy).

Keep [config.toml](config.toml) for local development. Hosted settings belong to your own project. Keep secrets out of Git.

## Upgrades

Add changes in new files with `supabase migration new <name>`, which gives each a 14-digit UTC version. Test against a fresh local database before reviewing a linked dry run.

If your project contains other applications, compare the actual schema with the project's [migration history](https://supabase.com/docs/guides/deployment/database-migrations) before proceeding. Use the existing deployment process for shared projects. Do not replay the initial migration against an installed schema.
