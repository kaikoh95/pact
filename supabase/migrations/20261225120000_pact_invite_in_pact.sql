begin;

-- Everything of Pact's lives in the one schema pact. The invitations' two tables move there
-- from pact_invite, which goes. Nothing about who may reach them changes: row level security
-- stays on, nobody has a privilege on them, and only the four functions, which the service
-- role alone may call, touch them.
alter table pact_invite.invite set schema pact;
alter table pact_invite.sent rename to invite_sent;
alter table pact_invite.invite_sent set schema pact;
alter index pact.one_second rename to invite_one_second;
alter index pact.sent_at rename to invite_sent_at;
drop schema pact_invite;
revoke all on pact.invite, pact.invite_sent from public, anon, authenticated, service_role;

create or replace function pact.invite_send(p_owner uuid, p_kind text, p_code text, p_bound text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('pact_invite'));
  delete from pact.invite where until <= now();
  delete from pact.invite_sent where at <= now() - interval '24 hours';
  if exists (select 1 from pact.invite_sent where owner = p_owner and at > now() - interval '30 seconds') then
    return 'soon';
  end if;
  if (select count(*) from pact.invite_sent where owner = p_owner) >= 5 then
    return 'day';
  end if;
  if (select count(*) from pact.invite_sent where at > now() - interval '1 hour') >= 50 then
    return 'busy';
  end if;
  if p_kind = 'second' then
    delete from pact.invite where owner = p_owner and kind = 'second';
  end if;
  insert into pact.invite (code, kind, bound, owner, until)
    values (p_code, p_kind, p_bound, p_owner, now() + interval '7 days');
  insert into pact.invite_sent (owner) values (p_owner);
  return 'ok';
end
$$;

create or replace function pact.invite_accept(p_code text, p_bound text, p_key text, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  sent_to text;
begin
  select bound into sent_to from pact.invite where code = p_code and until > now() for update;
  if sent_to is null then
    return 'gone';
  end if;
  if sent_to <> p_bound then
    return 'other';
  end if;
  update pact.invite set key = p_key, name = left(p_name, 60) where code = p_code;
  return 'ok';
end
$$;

create or replace function pact.invite_state(p_owner uuid, p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', kind, 'key', key, 'name', name,
    'until', floor(extract(epoch from until) * 1000)::bigint)
  from pact.invite where code = p_code and owner = p_owner and until > now()
$$;

create or replace function pact.invite_cancel(p_owner uuid, p_code text) returns void
language sql security definer set search_path = '' as $$
  delete from pact.invite
  where owner = p_owner and (code = p_code or (p_code is null and kind = 'second'))
$$;
notify pgrst, 'reload schema';

commit;
