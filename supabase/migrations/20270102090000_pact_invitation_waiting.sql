begin;

-- Someone who was mailed an invitation finds it again in Pact, signed in with the address it went to. Beside it is kept
-- who it is for, as a keyed hash of the address, and its token, sealed with a key made from the same address. The key
-- that both come from is the function's and is never here, so nothing here names an address, can be tried against a
-- list of addresses, or opens an invitation. A link is for whoever holds it, so nothing is kept for one.
create table pact.invitation_for (
  code text primary key references pact.invitation (code) on delete cascade,
  whose text not null check (whose ~ '^[a-f0-9]{64}$'),
  token text not null check (length(token) between 24 and 400 and token ~ '^[A-Za-z0-9_-]+$')
);
create index invitation_for_whose on pact.invitation_for (whose);
alter table pact.invitation_for enable row level security;
revoke all on pact.invitation_for from public, anon, authenticated, service_role;

create function pact.invitation_keep(p_owner uuid, p_codes text[], p_whose text[], p_tokens text[]) returns void
language sql security definer set search_path = '' as $$
  insert into pact.invitation_for (code, whose, token)
    select i.code, one.whose, one.token from unnest(p_codes, p_whose, p_tokens) as one (code, whose, token)
    join pact.invitation i on i.code = one.code and i.owner = p_owner and i.bound is not null
    on conflict (code) do nothing
$$;

-- The newest hundred that still wait for an answer. One's own isn't among them.
create function pact.invitation_waiting(p_whose text, p_caller uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'token', token, 'card', card,
    'until', floor(extract(epoch from until) * 1000)::bigint) order by until desc), '[]'::jsonb)
  from (select i.code, f.token, i.card, i.until from pact.invitation_for f join pact.invitation i on i.code = f.code
    where f.whose = p_whose and i.state = 'open' and i.until > now() and i.owner <> p_caller
    order by i.until desc limit 100) as one
$$;

revoke all on function pact.invitation_keep(uuid, text[], text[], text[]), pact.invitation_waiting(text, uuid) from public, anon, authenticated, service_role;
grant execute on function pact.invitation_keep(uuid, text[], text[], text[]), pact.invitation_waiting(text, uuid) to service_role;
notify pgrst, 'reload schema';

commit;
