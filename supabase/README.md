# A standalone database for Pact

Pact keeps its landing page's email list in its own `pact` schema. You can install the schema using just this repository and a new Supabase project. Pact itself needs no database: without one, the landing page is built without its email form.

The page adds an address by calling `pact.register_interest` with the project's publishable key. The function stores the address in lower case with the time, answers the same whether or not it was already there, and refuses a malformed address. It takes at most 100 calls an hour from everyone together. No table can be read or written through the Data API.

## Invitations by email

“A second yes” and a circle can invite someone by email instead of by a link that you pass on, and Passport can invite someone to Pact, which makes them a friend. That needs sign-in (the portal's `SUPABASE_URL`, `SUPABASE_KEY` and `PASSPORT_CLIENT`) and three things from here:

- the migrations `pact_invite`, `pact_invite_in_pact`, `pact_invite_circle` and `pact_invite_friend`, which keep, in the schema `pact`, an open invitation for at most seven days: a hash of its code, a hash of the code with the invited address, the inviting account's id, and after it is accepted the accepting browser's public key and account name. No address is stored. Only the function's role reaches it.
- the Edge Function [pact-invite](functions/pact-invite), which sends the mail through [Resend](https://resend.com) and lets only the invited address accept. It sends for a signed-in, confirmed account only, its own fixed words only, with a link to the portal named in its own settings. One call sends one second yes, or a circle's invitation or a plain one to at most ten addresses. After a send an account waits 30 seconds, it sends twenty mails a day, and everyone together fifty an hour.
- the function's settings, as secrets of your project. Their values are yours and belong in no file here.

A circle's mail carries a token that opens nothing. Whoever accepts, signed in with the invited address, gives a public key made in their browser. The inviting Mac then makes a real invitation, seals it to that key and leaves the sealed words in the invitation's row for that browser to fetch. Neither the function nor the database can open them, and the invited person is still let in on the inviting Mac, after the three words.

A plain invitation's mail carries a code as a second yes's does. Whoever accepts, signed in with the invited address, gives the key of their browser, and the inviting Mac takes that browser's keys from it alone. The Mac keeps them in its list of friends, and nothing of that list is here. Whoever accepts a circle's invitation is a friend as well: a code for that goes in the same sealed words, made for the key they accepted with. A friend is let in nowhere by this: the Mac puts their browser on its list of who may come only for a visit to one job, which its person starts.

Apply the migrations before you deploy the function, and deploy the function and the portal before the Macs that mail a circle's invitation or a plain one. Each step works with what was there before it: an older function answers a plain invitation with “couldn’t send”, and a second yes and a circle's go on as they were.

| Secret | What it is |
| --- | --- |
| `RESEND_API_KEY` | Your Resend key, for a domain you have verified there. |
| `PACT_INVITE_FROM` | The sender, such as `Pact <pact@example.com>`. |
| `PACT_PORTAL` | Your portal's origin, the same as `PORTAL` in `relay/.env`. The mail's link goes there and nowhere else. |

```sh
supabase secrets set RESEND_API_KEY=... PACT_INVITE_FROM=... PACT_PORTAL=https://pact.example.com
supabase functions deploy pact-invite
```

Then put the function's address, `https://YOUR_PROJECT_REF.supabase.co/functions/v1/pact-invite`, in `relay/.env` as `INVITE_URL` and deploy the portal. Without `INVITE_URL` nothing calls the function, and the invitation is a link as before.

## Check an installation locally

Install Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started). From the repository root, run the same checks as the [database workflow](../.github/workflows/supabase.yml).

```sh
supabase start
docker exec -i supabase_db_pact-standalone psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres < supabase/tests/installation.sql
supabase stop
```

The local configuration uses PostgreSQL 17 on port 57452 and no seeds. The checks verify privileges, the fixed search path, the single lower-case row and the limit, and that an invitation is reached by the function's role alone, accepted only for the address it was sent to and sent within its limits. These commands require no linked project. The public workflow runs on a fresh GitHub-hosted runner for changes under `supabase/` and can also be started manually. It does not deploy.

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
