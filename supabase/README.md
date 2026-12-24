# A standalone database for Pact

Pact keeps its landing page's email list in its own `pact` schema. You can install the schema using just this repository and a new Supabase project. Pact itself needs no database: without one, the landing page is built without its email form.

The page adds an address by calling `pact.register_interest` with the project's publishable key. The function stores the address in lower case with the time, answers the same whether or not it was already there, and refuses a malformed address. It takes at most 100 calls an hour from everyone together. No table can be read or written through the Data API.

## Check an installation locally

Install Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started). From the repository root, run the same checks as the [database workflow](../.github/workflows/supabase.yml).

```sh
supabase start
docker exec -i supabase_db_pact-standalone psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres < supabase/tests/installation.sql
supabase stop
```

The local configuration uses PostgreSQL 17 on port 57452 and no seeds. The checks verify privileges, the fixed search path, the single lower-case row and the limit. These commands require no linked project. The public workflow runs on a fresh GitHub-hosted runner for changes under `supabase/` and can also be started manually. It does not deploy.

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
