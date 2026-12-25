begin;

-- A circle's invitation by email, beside the second yes. The mail's link carries a token that opens nothing: what is
-- kept is its hash, and its hash with the invited address. Whoever accepts, signed in with that address, gives a public
-- key made in their browser. The inviting Mac then seals a real invitation of the circle to that key, and the sealed
-- words wait here for the browser that holds the key. Nothing here can open them, and no address is stored.
-- An owner has one open second yes, and as many open circle invitations as the limits let through.
alter table pact.invite drop constraint invite_kind_check;
alter table pact.invite add constraint invite_kind_check check (kind in ('second', 'circle'));
alter table pact.invite add column offer text check (length(offer) between 48 and 1024 and offer ~ '^[A-Za-z0-9_-]+$');
revoke all on pact.invite, pact.invite_sent from public, anon, authenticated, service_role;

-- One call, one or several mails of one kind. Each mail counts. The answer is 'ok' or which limit stood in the way:
-- thirty seconds after an owner's last send, twenty mails a day for an owner across kinds, fifty an hour for everyone
-- together. A refused call changes nothing. An owner's open second yes is replaced.
create function pact.invite_send_many(p_owner uuid, p_kind text, p_codes text[], p_bounds text[]) returns text
language plpgsql security definer set search_path = '' as $$
declare
  many int := coalesce(cardinality(p_codes), 0);
begin
  if many < 1 or many > 10 or many <> coalesce(cardinality(p_bounds), 0) or (p_kind = 'second' and many <> 1) then
    raise exception 'One to ten invitations in a call, and one second yes' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('pact_invite'));
  delete from pact.invite where until <= now();
  delete from pact.invite_sent where at <= now() - interval '24 hours';
  if exists (select 1 from pact.invite_sent where owner = p_owner and at > now() - interval '30 seconds') then
    return 'soon';
  end if;
  if (select count(*) from pact.invite_sent where owner = p_owner) + many > 20 then
    return 'day';
  end if;
  if (select count(*) from pact.invite_sent where at > now() - interval '1 hour') + many > 50 then
    return 'busy';
  end if;
  if p_kind = 'second' then
    delete from pact.invite where owner = p_owner and kind = 'second';
  end if;
  insert into pact.invite (code, kind, bound, owner, until)
    select code, p_kind, bound, p_owner, now() + interval '7 days' from unnest(p_codes, p_bounds) as one (code, bound);
  insert into pact.invite_sent (owner) select p_owner from generate_series(1, many);
  return 'ok';
end
$$;

-- The function that is live calls this for one mail. It follows the same limits.
create or replace function pact.invite_send(p_owner uuid, p_kind text, p_code text, p_bound text) returns text
language sql security definer set search_path = '' as $$
  select pact.invite_send_many(p_owner, p_kind, array[p_code], array[p_bound])
$$;

-- Accepted again with another key, what was sealed to the key before is of no use and goes.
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
  update pact.invite set offer = case when key = p_key then offer end, key = p_key, name = left(p_name, 60) where code = p_code;
  return 'ok';
end
$$;

-- The inviting Mac asks which of its circle invitations were accepted and have nothing sealed for them yet.
create function pact.invite_waiting(p_owner uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'key', key, 'name', name)), '[]'::jsonb)
  from pact.invite where owner = p_owner and kind = 'circle' and key is not null and offer is null and until > now()
$$;

-- The inviting Mac leaves the sealed invitation for exactly the key it sealed to. Without one: what it had left is
-- over, and the invitation is as it was before anybody accepted, so that the mail's button works again.
create function pact.invite_offer(p_owner uuid, p_code text, p_key text, p_offer text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_offer is null then
    update pact.invite set key = null, name = null, offer = null
      where code = p_code and owner = p_owner and kind = 'circle' and key = p_key;
  else
    update pact.invite set offer = p_offer
      where code = p_code and owner = p_owner and kind = 'circle' and key = p_key and until > now();
  end if;
  return found;
end
$$;

-- The invited person, signed in, asks for what was sealed for them: 'gone', 'other' as when accepting, or 'ok' with
-- the sealed words once the inviting Mac has left them.
create function pact.invite_take(p_code text, p_bound text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  found_ pact.invite;
begin
  select * into found_ from pact.invite where code = p_code and kind = 'circle' and until > now();
  if found_.code is null then
    return jsonb_build_object('state', 'gone');
  end if;
  if found_.bound <> p_bound then
    return jsonb_build_object('state', 'other');
  end if;
  return jsonb_build_object('state', 'ok', 'key', found_.key, 'offer', found_.offer);
end
$$;

revoke all on function pact.invite_send_many(uuid, text, text[], text[]),
  pact.invite_send(uuid, text, text, text),
  pact.invite_accept(text, text, text, text),
  pact.invite_waiting(uuid),
  pact.invite_offer(uuid, text, text, text),
  pact.invite_take(text, text) from public, anon, authenticated, service_role;
grant execute on function pact.invite_send_many(uuid, text, text[], text[]),
  pact.invite_send(uuid, text, text, text),
  pact.invite_accept(text, text, text, text),
  pact.invite_waiting(uuid),
  pact.invite_offer(uuid, text, text, text),
  pact.invite_take(text, text) to service_role;
notify pgrst, 'reload schema';

commit;
