begin;

-- One invitation, in place of the three kinds in pact.invite. Whoever accepts one is a friend of whoever sent it,
-- and may besides be asked into a circle or to say a second yes: two flags here, whose details (which circle, above
-- what amount, who invites) are in a card that is sealed with the link's token. What is kept is the token's hash,
-- so nothing here opens the card. An invitation that was mailed is bound to its address by a hash of the token with
-- the address, as before. One that is a link or a code to scan is bound to nothing: whoever confirms it is named to
-- the inviting Mac, whose person is asked before anything is granted.
--
-- Nothing is granted here at all. Confirming writes down which account confirmed (tie) and lets that account's
-- browsers leave their public keys (device) for the inviting Mac, which alone decides what they open. An account is
-- a hash of its id. The address and name that confirmed are sealed to a key of the inviting Mac (who), and what the
-- Mac tells a browser is sealed to that browser's key (way). No address, no token and nothing that opens a job, a
-- circle or a second yes is readable here.
--
-- pact.invite and its functions stay as they are, for the function that is live until the new one is deployed. The
-- limits are counted in the same table, pact.invite_sent, under the same lock, so both count together.
create table pact.invitation (
  code text primary key check (code ~ '^[a-f0-9]{64}$'),
  owner uuid not null,
  bound text check (bound ~ '^[a-f0-9]{64}$'), -- null: a link, for whoever holds it
  circle boolean not null default false,
  second boolean not null default false,
  card text not null check (length(card) between 24 and 2048 and card ~ '^[A-Za-z0-9_-]+$'),
  seal text not null check (seal ~ '^[A-Za-z0-9_-]{43}$'), -- the inviting Mac's public key, which who is sealed to
  until timestamptz not null,
  state text not null default 'open' check (state in ('open', 'confirmed', 'declined')),
  them text check (them ~ '^[a-f0-9]{64}$'), -- the account that confirmed
  sig text check (length(sig) <= 128 and sig ~ '^[A-Za-z0-9_-]*$'),
  check ((state = 'confirmed') = (them is not null))
);
create index invitation_owner on pact.invitation (owner);

-- An account that confirmed an invitation of this owner's. It lasts until the owner's Mac ends it.
create table pact.tie (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null,
  them text not null check (them ~ '^[a-f0-9]{64}$'),
  who text check (length(who) <= 2048 and who ~ '^[A-Za-z0-9_-]+$'),
  at timestamptz not null default now(),
  unique (owner, them)
);
create index tie_them on pact.tie (them);

-- The public keys of one browser (or Mac) of that account, for one use. friend: to be let into a job for a visit.
-- second: to say a second yes. circle: only a key to seal a circle's real invitation to.
create table pact.device (
  tie uuid not null references pact.tie (id) on delete cascade,
  use text not null check (use in ('friend', 'second', 'circle')),
  key text not null check (key ~ '^[A-Za-z0-9_-]{43}$'),
  print text check (print ~ '^[A-Za-z0-9_-]{43}$'),
  sign text check (sign ~ '^[a-f0-9]{64}$'),
  name text not null default '' check (length(name) <= 60),
  way text check (length(way) <= 2048 and way ~ '^[A-Za-z0-9_-]+$'),
  sig text check (length(sig) <= 128 and sig ~ '^[A-Za-z0-9_-]*$'),
  seen timestamptz not null default now(),
  primary key (tie, key),
  check (use = 'circle' or (print is not null and sign is not null))
);

-- Someone who accepted before there were ties, known to the owner's Mac by the key their browser signs with. That
-- browser, signed in, claims it once with a signature of that key, and is tied to its account from then on.
create table pact.adopt (
  sign text not null check (sign ~ '^[a-f0-9]{64}$'),
  owner uuid not null,
  use text not null check (use in ('friend', 'second')),
  seal text not null check (seal ~ '^[A-Za-z0-9_-]{43}$'),
  at timestamptz not null default now(),
  primary key (owner, sign)
);
create index adopt_sign on pact.adopt (sign);

alter table pact.invitation enable row level security;
alter table pact.tie enable row level security;
alter table pact.device enable row level security;
alter table pact.adopt enable row level security;
revoke all on pact.invitation, pact.tie, pact.device, pact.adopt from public, anon, authenticated, service_role;

-- One call, one to ten invitations with the same roles. A link counts as a mail does. 'ok', or which limit stood in
-- the way: thirty seconds after an owner's last send, twenty a day for an owner, fifty an hour for everyone together.
-- A refused call changes nothing.
create function pact.invitation_send(p_owner uuid, p_codes text[], p_bounds text[], p_cards text[], p_circle boolean, p_second boolean, p_seal text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  many int := coalesce(cardinality(p_codes), 0);
begin
  if many < 1 or many > 10 or many <> coalesce(cardinality(p_bounds), 0) or many <> coalesce(cardinality(p_cards), 0) then
    raise exception 'One to ten invitations in a call' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('pact_invite'));
  delete from pact.invitation where until <= now();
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
  insert into pact.invitation (code, owner, bound, circle, second, card, seal, until)
    select code, p_owner, bound, coalesce(p_circle, false), coalesce(p_second, false), card, p_seal, now() + interval '7 days'
    from unnest(p_codes, p_bounds, p_cards) as one (code, bound, card);
  insert into pact.invite_sent (owner) select p_owner from generate_series(1, many);
  return 'ok';
end
$$;

-- What whoever holds the link is shown, signed in. fits: their address is the invited one, or it is a link. mine: they
-- are the account that confirmed it. Confirmed by another account, it is gone for everybody else.
create function pact.invitation_see(p_code text, p_bound text, p_them text, p_caller uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  found_ pact.invitation;
begin
  select * into found_ from pact.invitation where code = p_code and until > now();
  if found_.code is null or (found_.state = 'confirmed' and found_.them <> p_them) then
    return jsonb_build_object('state', 'gone');
  end if;
  return jsonb_build_object('state', found_.state, 'card', found_.card, 'circle', found_.circle, 'second', found_.second,
    'link', found_.bound is null, 'fits', found_.bound is null or found_.bound = p_bound, 'self', found_.owner = p_caller,
    'owner', found_.owner, 'seal', found_.seal,
    'tie', (select id from pact.tie where owner = found_.owner and them = p_them and found_.state = 'confirmed'));
end
$$;

-- Confirm. Only now is anything written about who it is: the tie, with who they are sealed for the inviting Mac.
-- 'gone', 'self' (one's own invitation), 'other' (sent to another address), or 'ok' with the tie. Confirmed, it
-- waits a week more for the inviting Mac to come and see it.
create function pact.invitation_confirm(p_code text, p_bound text, p_them text, p_caller uuid, p_who text, p_sig text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_ pact.invitation;
  tie_ uuid;
begin
  select * into found_ from pact.invitation where code = p_code and until > now() for update;
  if found_.code is null or found_.state = 'declined' or (found_.state = 'confirmed' and found_.them <> p_them) then
    return jsonb_build_object('state', 'gone');
  end if;
  if found_.owner = p_caller then
    return jsonb_build_object('state', 'self');
  end if;
  if found_.bound is not null and found_.bound <> p_bound then
    return jsonb_build_object('state', 'other');
  end if;
  insert into pact.tie (owner, them, who) values (found_.owner, p_them, p_who)
    on conflict (owner, them) do update set who = excluded.who
    returning id into tie_;
  if found_.state = 'open' then
    update pact.invitation set state = 'confirmed', them = p_them, sig = p_sig, until = greatest(until, now() + interval '7 days')
      where code = p_code;
  end if;
  return jsonb_build_object('state', 'ok', 'tie', tie_);
end
$$;

-- Decline. The friend, the circle and the second yes of this invitation are over. Nothing is written about who it was.
create function pact.invitation_decline(p_code text, p_bound text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  found_ pact.invitation;
begin
  select * into found_ from pact.invitation where code = p_code and until > now() for update;
  if found_.code is null or found_.state = 'confirmed' then
    return 'gone';
  end if;
  if found_.bound is not null and found_.bound <> p_bound then
    return 'other';
  end if;
  update pact.invitation set state = 'declined' where code = p_code;
  return 'ok';
end
$$;

-- The inviting Mac looks: its open invitations and what became of them, and the accounts tied to it with the keys
-- their browsers left.
create function pact.invitation_look(p_owner uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'invitations', coalesce((select jsonb_agg(jsonb_build_object('code', code, 'state', state, 'circle', circle, 'second', second,
        'link', bound is null, 'them', them, 'sig', sig, 'until', floor(extract(epoch from until) * 1000)::bigint))
      from pact.invitation where owner = p_owner and until > now()), '[]'::jsonb),
    'ties', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'them', t.them, 'who', t.who,
        'devices', coalesce((select jsonb_agg(jsonb_build_object('use', d.use, 'key', d.key, 'print', d.print, 'sign', d.sign,
            'name', d.name, 'way', d.way is not null, 'sig', d.sig, 'seen', floor(extract(epoch from d.seen) * 1000)::bigint) order by d.seen desc)
          from pact.device d where d.tie = t.id), '[]'::jsonb)))
      from pact.tie t where t.owner = p_owner), '[]'::jsonb))
$$;

-- Taken back, or done with: the row goes. An invitation of the old kinds with that code goes as well.
create function pact.invitation_cancel(p_owner uuid, p_code text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from pact.invitation where owner = p_owner and code = p_code;
  delete from pact.invite where owner = p_owner and code = p_code;
end
$$;

-- The owner's Mac ends a tie: the account's keys go with it.
create function pact.tie_end(p_owner uuid, p_them text) returns void
language sql security definer set search_path = '' as $$
  delete from pact.tie where owner = p_owner and them = p_them
$$;

-- The owner's Mac leaves what it sealed to one of the account's keys, or takes it away.
create function pact.device_way(p_owner uuid, p_them text, p_key text, p_way text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update pact.device d set way = p_way from pact.tie t
    where d.tie = t.id and t.owner = p_owner and t.them = p_them and d.key = p_key;
  return found;
end
$$;

-- A signed-in browser asks what its account is tied to, and what was sealed to the keys it left.
create function pact.tie_mine(p_them text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tie', t.id, 'owner', t.owner,
    'devices', coalesce((select jsonb_agg(jsonb_build_object('use', d.use, 'key', d.key, 'way', d.way))
      from pact.device d where d.tie = t.id), '[]'::jsonb))), '[]'::jsonb)
  from pact.tie t where t.them = p_them
$$;

-- A signed-in browser leaves its public keys for one use under a tie of its account. Six of a use at most: the one
-- that was seen longest ago makes room. Left again, it counts as seen now. 'ok', or 'gone': no such tie of theirs.
create function pact.device_put(p_them text, p_tie uuid, p_use text, p_key text, p_print text, p_sign text, p_name text, p_sig text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from pact.tie where id = p_tie and them = p_them for update;
  if not found then
    return 'gone';
  end if;
  insert into pact.device (tie, use, key, print, sign, name, sig) values (p_tie, p_use, p_key, p_print, p_sign, left(coalesce(p_name, ''), 60), p_sig)
    on conflict (tie, key) do update set seen = now(), name = excluded.name
      where pact.device.use = excluded.use and pact.device.print is not distinct from excluded.print and pact.device.sign is not distinct from excluded.sign;
  delete from pact.device where tie = p_tie and use = p_use and key in (
    select key from pact.device where tie = p_tie and use = p_use order by seen desc, key offset 6);
  return 'ok';
end
$$;

-- A browser that signs out takes its keys along.
create function pact.device_forget(p_them text, p_keys text[]) returns void
language sql security definer set search_path = '' as $$
  delete from pact.device d using pact.tie t where d.tie = t.id and t.them = p_them and d.key = any (p_keys)
$$;

-- The owner's Mac names the keys of browsers it knew before there were ties. At most a hundred, whole each time.
create function pact.adopt_put(p_owner uuid, p_friends text[], p_seconds text[], p_seal text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(cardinality(p_friends), 0) + coalesce(cardinality(p_seconds), 0) > 100 then
    raise exception 'A hundred at most' using errcode = '22023';
  end if;
  delete from pact.adopt where owner = p_owner;
  insert into pact.adopt (sign, owner, use, seal)
    select sign, p_owner, 'friend', p_seal from unnest(coalesce(p_friends, '{}')) as one (sign)
    union all select sign, p_owner, 'second', p_seal from unnest(coalesce(p_seconds, '{}')) as one (sign)
    on conflict do nothing;
end
$$;

-- Whose Macs wait for the browser with that signing key, and the key each wants who sealed to.
create function pact.adopt_see(p_sign text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('owner', owner, 'use', use, 'seal', seal)), '[]'::jsonb) from pact.adopt where sign = p_sign
$$;

-- That browser, which proved that it holds the key, is tied to the account it is signed in to. Its keys are left
-- as they were, so that the owner's Mac finds the browser it knew. Once: the row goes.
create function pact.adopt_claim(p_sign text, p_owner uuid, p_them text, p_who text, p_key text, p_print text, p_name text, p_sig text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_ pact.adopt;
  tie_ uuid;
begin
  delete from pact.adopt where sign = p_sign and owner = p_owner returning * into found_;
  if found_.sign is null then
    return jsonb_build_object('state', 'gone');
  end if;
  insert into pact.tie (owner, them, who) values (p_owner, p_them, p_who)
    on conflict (owner, them) do update set who = excluded.who
    returning id into tie_;
  insert into pact.device (tie, use, key, print, sign, name, sig) values (tie_, found_.use, p_key, p_print, p_sign, left(coalesce(p_name, ''), 60), p_sig)
    on conflict (tie, key) do update set seen = now();
  return jsonb_build_object('state', 'ok', 'tie', tie_, 'use', found_.use);
end
$$;

revoke all on function pact.invitation_send(uuid, text[], text[], text[], boolean, boolean, text),
  pact.invitation_see(text, text, text, uuid),
  pact.invitation_confirm(text, text, text, uuid, text, text),
  pact.invitation_decline(text, text),
  pact.invitation_look(uuid),
  pact.invitation_cancel(uuid, text),
  pact.tie_end(uuid, text),
  pact.device_way(uuid, text, text, text),
  pact.tie_mine(text),
  pact.device_put(text, uuid, text, text, text, text, text, text),
  pact.device_forget(text, text[]),
  pact.adopt_put(uuid, text[], text[], text),
  pact.adopt_see(text),
  pact.adopt_claim(text, uuid, text, text, text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function pact.invitation_send(uuid, text[], text[], text[], boolean, boolean, text),
  pact.invitation_see(text, text, text, uuid),
  pact.invitation_confirm(text, text, text, uuid, text, text),
  pact.invitation_decline(text, text),
  pact.invitation_look(uuid),
  pact.invitation_cancel(uuid, text),
  pact.tie_end(uuid, text),
  pact.device_way(uuid, text, text, text),
  pact.tie_mine(text),
  pact.device_put(text, uuid, text, text, text, text, text, text),
  pact.device_forget(text, text[]),
  pact.adopt_put(uuid, text[], text[], text),
  pact.adopt_see(text),
  pact.adopt_claim(text, uuid, text, text, text, text, text, text) to service_role;
notify pgrst, 'reload schema';

commit;
