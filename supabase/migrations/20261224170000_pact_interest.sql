-- Install once in your Supabase project. No changes to other apps.
-- The landing page's email list. The page adds an address with the publishable key
-- through pact.register_interest. Nothing here can be read through the Data API.
begin;
create schema pact;
revoke all on schema pact from public, anon, authenticated;
grant usage on schema pact to anon, authenticated;

create table pact.interest (
  email text primary key check (
    email = lower(email) and length(email) <= 254 and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$'
  ),
  created_at timestamptz not null default now()
);
alter table pact.interest enable row level security;
revoke all on pact.interest from public, anon, authenticated;

-- How many addresses were offered in the current hour. Nothing about who offered them.
create table pact.interest_hour (
  hour timestamptz primary key,
  calls integer not null
);
alter table pact.interest_hour enable row level security;
revoke all on pact.interest_hour from public, anon, authenticated;

-- Answers the same for a new address and a known one, so nobody can test who is
-- on the list. The limit counts calls, not new rows, for the same reason: at most
-- 100 an hour from everyone together. A refused call changes nothing.
create function pact.register_interest(p_email text) returns void
language plpgsql security definer set search_path = ''
as $fn$
declare
  address text := lower(btrim(p_email));
  this_hour timestamptz := date_trunc('hour', now());
  used integer;
begin
  if address is null or length(address) > 254
     or address !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then
    raise exception 'That email does not look right' using errcode = '22023';
  end if;
  delete from pact.interest_hour where hour < this_hour;
  insert into pact.interest_hour as counted (hour, calls) values (this_hour, 1)
  on conflict (hour) do update set calls = counted.calls + 1
  returning calls into used;
  if used > 100 then
    raise exception 'Too many for now. Try again later' using errcode = '53400';
  end if;
  insert into pact.interest (email) values (address) on conflict do nothing;
end
$fn$;
revoke all on function pact.register_interest(text) from public, anon, authenticated;
grant execute on function pact.register_interest(text) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
