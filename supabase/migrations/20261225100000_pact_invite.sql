begin;

-- Pact's invitations by email. An owner's Mac asks the pact-invite Edge Function to
-- mail one. Nothing here holds an address: only hashes of the code, alone and joined
-- with the invited address, so that the address which accepts can be compared.
-- A row lasts at most seven days and goes when it is used, cancelled or over.
-- kind: what the invitation is for. Today only 'second', a second yes, which an owner
-- has one of at a time.
create schema pact_invite;
revoke all on schema pact_invite from public, anon, authenticated, service_role;

create table pact_invite.invite (
  code text primary key check (code ~ '^[a-f0-9]{64}$'),
  kind text not null check (kind in ('second')),
  bound text not null check (bound ~ '^[a-f0-9]{64}$'),
  owner uuid not null,
  until timestamptz not null,
  key text check (key ~ '^[A-Za-z0-9_-]{43}$'),
  name text check (length(name) <= 60)
);
create unique index one_second on pact_invite.invite (owner) where kind = 'second';
-- When each owner had a mail sent, for the limits. Kept for a day.
create table pact_invite.sent (
  owner uuid not null,
  at timestamptz not null default now()
);
create index sent_at on pact_invite.sent (at);
alter table pact_invite.invite enable row level security;
alter table pact_invite.sent enable row level security;
revoke all on pact_invite.invite, pact_invite.sent from public, anon, authenticated, service_role;

-- One mail to one address. The answer is 'ok' or which limit stood in the way: thirty
-- seconds between an owner's mails, five a day for an owner, fifty an hour for everyone
-- together. A refused call changes nothing. An owner's open second yes is replaced.
create function pact.invite_send(p_owner uuid, p_kind text, p_code text, p_bound text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('pact_invite'));
  delete from pact_invite.invite where until <= now();
  delete from pact_invite.sent where at <= now() - interval '24 hours';
  if exists (select 1 from pact_invite.sent where owner = p_owner and at > now() - interval '30 seconds') then
    return 'soon';
  end if;
  if (select count(*) from pact_invite.sent where owner = p_owner) >= 5 then
    return 'day';
  end if;
  if (select count(*) from pact_invite.sent where at > now() - interval '1 hour') >= 50 then
    return 'busy';
  end if;
  if p_kind = 'second' then
    delete from pact_invite.invite where owner = p_owner and kind = 'second';
  end if;
  insert into pact_invite.invite (code, kind, bound, owner, until)
    values (p_code, p_kind, p_bound, p_owner, now() + interval '7 days');
  insert into pact_invite.sent (owner) values (p_owner);
  return 'ok';
end
$$;

-- The invited person, signed in: 'ok' when the address they confirmed is the one the
-- invitation was sent to, and their browser's key is kept for the owner's Mac to see.
create function pact.invite_accept(p_code text, p_bound text, p_key text, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  sent_to text;
begin
  select bound into sent_to from pact_invite.invite where code = p_code and until > now() for update;
  if sent_to is null then
    return 'gone';
  end if;
  if sent_to <> p_bound then
    return 'other';
  end if;
  update pact_invite.invite set key = p_key, name = left(p_name, 60) where code = p_code;
  return 'ok';
end
$$;

-- The owner's Mac asks before it lets a browser in: null, or who accepted and until when.
create function pact.invite_state(p_owner uuid, p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', kind, 'key', key, 'name', name,
    'until', floor(extract(epoch from until) * 1000)::bigint)
  from pact_invite.invite where code = p_code and owner = p_owner and until > now()
$$;

-- Used, or taken back. Without a code: this owner's open second yes.
create function pact.invite_cancel(p_owner uuid, p_code text) returns void
language sql security definer set search_path = '' as $$
  delete from pact_invite.invite
  where owner = p_owner and (code = p_code or (p_code is null and kind = 'second'))
$$;

revoke all on function pact.invite_send(uuid, text, text, text),
  pact.invite_accept(text, text, text, text),
  pact.invite_state(uuid, text),
  pact.invite_cancel(uuid, text) from public, anon, authenticated, service_role;
grant execute on function pact.invite_send(uuid, text, text, text),
  pact.invite_accept(text, text, text, text),
  pact.invite_state(uuid, text),
  pact.invite_cancel(uuid, text) to service_role;
-- The functions are in Pact's own schema, which the API serves; only the service role may call them.
grant usage on schema pact to service_role;
notify pgrst, 'reload schema';

commit;
