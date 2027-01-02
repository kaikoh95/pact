-- Checks for a fresh install. Synthetic test writes are rolled back. An exception fails the CLI command.
do $test$
declare
  list regclass := 'pact.interest'::regclass;
  hours regclass := 'pact.interest_hour'::regclass;
  register regprocedure := 'pact.register_interest(text)'::regprocedure;
begin
  if not (select bool_and(relrowsecurity) from pg_class where oid in (list, hours)) then
    raise exception 'Both tables must use row-level security';
  end if;

  if has_table_privilege('anon', list, 'select,insert,update,delete')
     or has_table_privilege('authenticated', list, 'select,insert,update,delete')
     or has_table_privilege('anon', hours, 'select,insert,update,delete')
     or has_table_privilege('authenticated', hours, 'select,insert,update,delete') then
    raise exception 'No table may be reachable through the Data API';
  end if;

  if not has_schema_privilege('anon', 'pact', 'usage')
     or not has_function_privilege('anon', register, 'execute') then
    raise exception 'The landing page needs permission to add an address';
  end if;

  if not exists (select 1 from pg_proc, unnest(proconfig) as setting
                  where oid = register and prosecdef and setting like 'search_path=%') then
    raise exception 'The function must keep its fixed search path';
  end if;
end
$test$;

begin;
set local role anon;
select pact.register_interest(' Mum@Example.com ');
select pact.register_interest('mum@example.com');
do $test$
begin
  begin
    perform pact.register_interest('not an address');
    raise exception 'A malformed address was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform 1 from pact.interest;
    raise exception 'The list was readable with the publishable key';
  exception when insufficient_privilege then null;
  end;
end
$test$;

reset role;
do $test$
begin
  if (select count(*) from pact.interest) <> 1
     or not exists (select 1 from pact.interest where email = 'mum@example.com') then
    raise exception 'An address must be kept once, in lower case';
  end if;
end
$test$;

-- At the limit a known address is refused like a new one, and nothing is added.
update pact.interest_hour set calls = 100;
set local role anon;
do $test$
begin
  begin
    perform pact.register_interest('mum@example.com');
    raise exception 'The hourly limit was not applied to a known address';
  exception when configuration_limit_exceeded then null;
  end;
  begin
    perform pact.register_interest('dad@example.com');
    raise exception 'The hourly limit was not applied to a new address';
  exception when configuration_limit_exceeded then null;
  end;
end
$test$;
reset role;
do $test$
begin
  if (select count(*) from pact.interest) <> 1 then
    raise exception 'A refused call must add nothing';
  end if;
end
$test$;
rollback;

-- Invitations by email: only the Edge Function's role reaches them, through four functions. Nothing is kept of an address.
begin;
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  code text := repeat('a', 64);
  bound text := repeat('b', 64);
  browser text := repeat('k', 43);
  role text;
begin
  foreach role in array array['anon', 'authenticated'] loop
    assert not has_table_privilege(role, 'pact.invite', 'select,insert,update,delete');
    assert not has_table_privilege(role, 'pact.invite_sent', 'select,insert,update,delete');
    assert not has_function_privilege(role, 'pact.invite_send(uuid,text,text,text)', 'execute');
    assert not has_function_privilege(role, 'pact.invite_accept(text,text,text,text)', 'execute');
    assert not has_function_privilege(role, 'pact.invite_state(uuid,text)', 'execute');
    assert not has_function_privilege(role, 'pact.invite_cancel(uuid,text)', 'execute');
  end loop;
  assert not has_table_privilege('service_role', 'pact.invite', 'select');
  assert not exists (select 1 from pg_namespace where nspname = 'pact_invite');

  set local role service_role;
  assert pact.invite_send(a, 'second', code, bound) = 'ok';
  assert pact.invite_send(a, 'second', code, bound) = 'soon';
  assert pact.invite_state(a, code) ->> 'key' is null;
  begin
    perform pact.invite_send(gen_random_uuid(), 'other', repeat('e', 64), bound);
    assert false;
  exception when check_violation then null;
  end;
  assert pact.invite_accept(code, repeat('c', 64), browser, 'Sam') = 'other';
  assert pact.invite_accept(repeat('d', 64), bound, browser, 'Sam') = 'gone';
  assert pact.invite_accept(code, bound, browser, 'Sam') = 'ok';
  assert pact.invite_state(a, code) ->> 'key' = browser;
  assert pact.invite_state(gen_random_uuid(), code) is null;
  perform pact.invite_cancel(a, code);
  assert pact.invite_state(a, code) is null;
end
$$;
rollback;

-- A circle's invitations by email: several in one call and several open, each mail counted, within the limits. What
-- the inviting Mac seals goes to the invited address alone, for the key it accepted with.
begin;
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  b uuid := '00000000-0000-4000-8000-00000000000b';
  c uuid := '00000000-0000-4000-8000-00000000000c';
  d uuid := '00000000-0000-4000-8000-00000000000d';
  code text := repeat('1', 64);
  bound text := repeat('b', 64);
  browser text := repeat('k', 43);
  other text := repeat('m', 43);
  sealed text := repeat('s', 200);
  role text;
begin
  foreach role in array array['anon', 'authenticated'] loop
    assert not has_function_privilege(role, 'pact.invite_send_many(uuid,text,text[],text[])', 'execute');
    assert not has_function_privilege(role, 'pact.invite_waiting(uuid)', 'execute');
    assert not has_function_privilege(role, 'pact.invite_offer(uuid,text,text,text)', 'execute');
    assert not has_function_privilege(role, 'pact.invite_take(text,text)', 'execute');
  end loop;
  assert (select bool_and(relrowsecurity) from pg_class where oid in ('pact.invite'::regclass, 'pact.invite_sent'::regclass));
  assert not has_table_privilege('service_role', 'pact.invite', 'select,insert,update,delete');
  assert not has_table_privilege('service_role', 'pact.invite_sent', 'select,insert,update,delete');

  -- Three in one call: three open, three counted, and thirty seconds before the next send of any kind.
  set local role service_role;
  assert pact.invite_send_many(a, 'circle', array[code, repeat('2', 64), repeat('3', 64)], array[bound, bound, bound]) = 'ok';
  assert pact.invite_send_many(a, 'circle', array[repeat('4', 64)], array[bound]) = 'soon';
  assert pact.invite_send(a, 'second', repeat('5', 64), bound) = 'soon';
  reset role;
  assert (select count(*) from pact.invite where owner = a and kind = 'circle') = 3;
  assert (select count(*) from pact.invite_sent where owner = a) = 3;
  assert (select count(*) from pact.invite where owner = a and until > now() + interval '6 days 23 hours') = 3;

  -- After the wait more go, beside the open ones. A second yes stays one, and replaces only a second yes.
  update pact.invite_sent set at = at - interval '31 seconds';
  set local role service_role;
  assert pact.invite_send_many(a, 'circle', array[repeat('4', 64)], array[bound]) = 'ok';
  reset role;
  update pact.invite_sent set at = at - interval '31 seconds';
  set local role service_role;
  assert pact.invite_send(a, 'second', repeat('5', 64), bound) = 'ok';
  reset role;
  update pact.invite_sent set at = at - interval '31 seconds';
  set local role service_role;
  assert pact.invite_send(a, 'second', repeat('6', 64), bound) = 'ok';
  reset role;
  assert (select count(*) from pact.invite where owner = a and kind = 'circle') = 4;
  assert (select count(*) from pact.invite where owner = a and kind = 'second') = 1;
  assert (select count(*) from pact.invite_sent where owner = a) = 6;

  -- A call is one to ten of one kind, a hash with each, and one second yes.
  set local role service_role;
  begin
    perform pact.invite_send_many(b, 'circle', (select array_agg(md5(n::text) || md5(n::text)) from generate_series(1, 11) n),
      (select array_agg(repeat('b', 64)) from generate_series(1, 11)));
    assert false;
  exception when invalid_parameter_value then null;
  end;
  begin
    perform pact.invite_send_many(b, 'circle', array[repeat('7', 64), repeat('8', 64)], array[bound]);
    assert false;
  exception when invalid_parameter_value then null;
  end;
  begin
    perform pact.invite_send_many(b, 'circle', array[]::text[], array[]::text[]);
    assert false;
  exception when invalid_parameter_value then null;
  end;
  begin
    perform pact.invite_send_many(b, 'second', array[repeat('7', 64), repeat('8', 64)], array[bound, bound]);
    assert false;
  exception when invalid_parameter_value then null;
  end;
  reset role;
  assert not exists (select 1 from pact.invite_sent where owner = b);

  -- Twenty mails a day for an owner, across kinds: a call that would pass it is refused whole.
  insert into pact.invite_sent (owner, at) select b, now() - interval '2 hours' from generate_series(1, 18);
  set local role service_role;
  assert pact.invite_send_many(b, 'circle', array[repeat('7', 64), repeat('8', 64), repeat('9', 64)], array[bound, bound, bound]) = 'day';
  reset role;
  assert not exists (select 1 from pact.invite where owner = b);
  assert (select count(*) from pact.invite_sent where owner = b) = 18;
  set local role service_role;
  assert pact.invite_send_many(b, 'circle', array[repeat('7', 64), repeat('8', 64)], array[bound, bound]) = 'ok';
  reset role;
  update pact.invite_sent set at = at - interval '31 seconds' where owner = b;
  set local role service_role;
  assert pact.invite_send(b, 'second', repeat('9', 64), bound) = 'day';
  reset role;

  -- Fifty an hour for everyone together, each mail counted.
  delete from pact.invite_sent;
  insert into pact.invite_sent (owner, at) select gen_random_uuid(), now() - interval '10 minutes' from generate_series(1, 48);
  set local role service_role;
  assert pact.invite_send_many(c, 'circle', array[repeat('c', 64), repeat('d', 64), repeat('e', 64)], array[bound, bound, bound]) = 'busy';
  assert pact.invite_send_many(c, 'circle', array[repeat('c', 64), repeat('d', 64)], array[bound, bound]) = 'ok';
  assert pact.invite_send_many(d, 'circle', array[repeat('e', 64)], array[bound]) = 'busy';

  -- Accepted with a key, it waits for the inviting Mac, which leaves what it sealed for exactly that key.
  assert pact.invite_waiting(a) = '[]'::jsonb;
  assert pact.invite_take(code, bound) = jsonb_build_object('state', 'ok', 'key', null, 'offer', null);
  assert pact.invite_accept(code, repeat('c', 64), browser, 'Sam') = 'other';
  assert pact.invite_accept(code, bound, browser, 'Sam') = 'ok';
  assert pact.invite_waiting(a) = jsonb_build_array(jsonb_build_object('code', code, 'key', browser, 'name', 'Sam'));
  assert pact.invite_waiting(b) = '[]'::jsonb;
  assert not pact.invite_offer(b, code, browser, sealed);
  assert not pact.invite_offer(a, code, other, sealed);
  assert not pact.invite_offer(a, repeat('6', 64), browser, sealed); -- a second yes has nothing sealed
  begin
    perform pact.invite_offer(a, code, browser, '<not sealed>');
    assert false;
  exception when check_violation then null;
  end;
  assert pact.invite_offer(a, code, browser, sealed);
  assert pact.invite_waiting(a) = '[]'::jsonb;
  assert pact.invite_take(code, bound) = jsonb_build_object('state', 'ok', 'key', browser, 'offer', sealed);
  assert pact.invite_take(code, repeat('c', 64)) = jsonb_build_object('state', 'other');
  assert pact.invite_take(repeat('f', 64), bound) = jsonb_build_object('state', 'gone');
  assert pact.invite_take(repeat('6', 64), bound) = jsonb_build_object('state', 'gone'); -- nor is a second yes taken

  -- Accepted again: with the same key what was sealed stays, with another it goes and the Mac is asked anew.
  assert pact.invite_accept(code, bound, browser, 'Sam') = 'ok';
  assert pact.invite_take(code, bound) ->> 'offer' = sealed;
  assert pact.invite_accept(code, bound, other, 'Sam') = 'ok';
  assert pact.invite_take(code, bound) = jsonb_build_object('state', 'ok', 'key', other, 'offer', null);
  assert pact.invite_waiting(a) -> 0 ->> 'key' = other;
  -- What the Mac left is over, unused: as before anybody accepted, and the mail's button works again.
  assert pact.invite_offer(a, code, other, sealed);
  assert pact.invite_offer(a, code, other, null);
  assert pact.invite_take(code, bound) = jsonb_build_object('state', 'ok', 'key', null, 'offer', null);
  assert pact.invite_accept(code, bound, browser, 'Sam') = 'ok';
  -- Taken back, nothing is left of it.
  perform pact.invite_cancel(a, code);
  assert pact.invite_take(code, bound) = jsonb_build_object('state', 'gone');
  assert pact.invite_accept(code, bound, browser, 'Sam') = 'gone';
  reset role;
  assert (select count(*) from pact.invite where owner = a and kind = 'circle') = 3;
end
$$;
rollback;

-- A plain invitation, which makes someone a friend: the same rows, hashes and limits. Several are open beside a second
-- yes and a circle's, the key that accepted is what the inviting Mac is told, and nothing is ever sealed or taken for it.
begin;
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  b uuid := '00000000-0000-4000-8000-00000000000b';
  code text := repeat('1', 64);
  bound text := repeat('b', 64);
  browser text := repeat('k', 43);
begin
  assert (select bool_and(relrowsecurity) from pg_class where oid in ('pact.invite'::regclass, 'pact.invite_sent'::regclass));
  assert not has_table_privilege('service_role', 'pact.invite', 'select,insert,update,delete');
  assert not has_table_privilege('authenticated', 'pact.invite', 'select,insert,update,delete');
  assert not has_table_privilege('anon', 'pact.invite', 'select,insert,update,delete');

  -- One to ten in a call, each counted, and thirty seconds before the next send of any kind.
  set local role service_role;
  assert pact.invite_send_many(a, 'friend', array[code, repeat('2', 64)], array[bound, bound]) = 'ok';
  assert pact.invite_send_many(a, 'friend', array[repeat('3', 64)], array[bound]) = 'soon';
  assert pact.invite_send_many(a, 'circle', array[repeat('3', 64)], array[bound]) = 'soon';
  begin
    perform pact.invite_send_many(b, 'friend', (select array_agg(md5(n::text) || md5(n::text)) from generate_series(1, 11) n),
      (select array_agg(repeat('b', 64)) from generate_series(1, 11)));
    assert false;
  exception when invalid_parameter_value then null;
  end;
  begin
    perform pact.invite_send_many(b, 'stranger', array[repeat('7', 64)], array[bound]);
    assert false;
  exception when check_violation then null;
  end;
  reset role;
  assert (select count(*) from pact.invite where owner = a and kind = 'friend') = 2;
  assert (select count(*) from pact.invite_sent where owner = a) = 2;
  assert not exists (select 1 from pact.invite_sent where owner = b);

  -- They stay open beside a second yes, which replaces only a second yes.
  update pact.invite_sent set at = at - interval '31 seconds';
  set local role service_role;
  assert pact.invite_send(a, 'second', repeat('5', 64), bound) = 'ok';
  reset role;
  assert (select count(*) from pact.invite where owner = a and kind = 'friend') = 2;

  -- Twenty mails a day for an owner across kinds, and fifty an hour for everyone together.
  insert into pact.invite_sent (owner, at) select b, now() - interval '2 hours' from generate_series(1, 19);
  set local role service_role;
  assert pact.invite_send_many(b, 'friend', array[repeat('7', 64), repeat('8', 64)], array[bound, bound]) = 'day';
  assert pact.invite_send_many(b, 'friend', array[repeat('7', 64)], array[bound]) = 'ok';
  reset role;
  delete from pact.invite_sent;
  insert into pact.invite_sent (owner, at) select gen_random_uuid(), now() - interval '10 minutes' from generate_series(1, 49);
  set local role service_role;
  assert pact.invite_send_many(b, 'friend', array[repeat('8', 64), repeat('9', 64)], array[bound, bound]) = 'busy';

  -- Only the invited address accepts, and its browser's key is what the inviting Mac asks for. Nobody else's Mac is told.
  assert pact.invite_accept(code, repeat('c', 64), browser, 'Sam') = 'other';
  assert pact.invite_state(a, code) ->> 'key' is null;
  assert pact.invite_accept(code, bound, browser, 'Sam') = 'ok';
  assert pact.invite_state(a, code) ->> 'key' = browser;
  assert pact.invite_state(a, code) ->> 'kind' = 'friend';
  assert pact.invite_state(b, code) is null;
  -- Nothing is sealed for a friend, and nothing waits for the Mac to seal.
  assert pact.invite_waiting(a) = '[]'::jsonb;
  assert not pact.invite_offer(a, code, browser, repeat('s', 200));
  assert pact.invite_take(code, bound) = jsonb_build_object('state', 'gone');
  -- Used or taken back, nothing is left of it.
  perform pact.invite_cancel(a, code);
  assert pact.invite_state(a, code) is null;
  assert pact.invite_accept(code, bound, browser, 'Sam') = 'gone';
  reset role;
  assert (select count(*) from pact.invite where owner = a and kind = 'friend') = 1;
end
$$;
rollback;

-- One invitation with roles, tied to an account. Nothing is written about who it is before they confirm. A mailed
-- one is confirmed by its address alone, a link by whoever holds it, once. The keys a browser leaves are its
-- account's, under a tie of that account, and only the owner of the tie is told them.
begin;
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  b uuid := '00000000-0000-4000-8000-00000000000b';
  c uuid := '00000000-0000-4000-8000-00000000000c';
  mailed text := repeat('1', 64);
  link text := repeat('2', 64);
  bound text := repeat('b', 64);
  sam text := repeat('5', 64);
  alex text := repeat('6', 64);
  card text := repeat('c', 80);
  seal text := repeat('m', 43);
  who text := repeat('w', 120);
  sig text := repeat('s', 86);
  phone text := repeat('k', 43);
  laptop text := repeat('l', 43);
  tie_ uuid;
  got jsonb;
begin
  assert (select bool_and(relrowsecurity) from pg_class where oid in ('pact.invitation'::regclass, 'pact.tie'::regclass, 'pact.device'::regclass, 'pact.adopt'::regclass));
  assert not exists (select 1 from unnest(array['pact.invitation', 'pact.tie', 'pact.device', 'pact.adopt']) as one (name), unnest(array['anon', 'authenticated', 'service_role']) as who_ (role)
    where has_table_privilege(who_.role, one.name, 'select,insert,update,delete'));
  assert not has_function_privilege('anon', 'pact.invitation_look(uuid)', 'execute');
  assert not has_function_privilege('authenticated', 'pact.invitation_confirm(text, text, text, uuid, text, text)', 'execute');
  assert not has_function_privilege('authenticated', 'pact.device_put(text, uuid, text, text, text, text, text, text)', 'execute');
  assert not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'pact' and (p.proname like 'invitation\_%' or p.proname like 'tie\_%' or p.proname like 'device\_%' or p.proname like 'adopt\_%')
      and not (p.prosecdef and exists (select 1 from unnest(p.proconfig) as setting where setting like 'search_path=%')));

  -- One to ten in a call, a link among them, each counted with the mails of the old kinds, and thirty seconds before the next.
  set local role service_role;
  assert pact.invitation_send(a, array[mailed, link], array[bound, null], array[card, card], true, true, seal) = 'ok';
  assert pact.invitation_send(a, array[repeat('3', 64)], array[null]::text[], array[card], false, false, seal) = 'soon';
  assert pact.invite_send_many(a, 'friend', array[repeat('3', 64)], array[bound]) = 'soon';
  begin
    perform pact.invitation_send(b, (select array_agg(md5(n::text) || md5(n::text)) from generate_series(1, 11) n),
      (select array_agg(null::text) from generate_series(1, 11)), (select array_agg(repeat('c', 80)) from generate_series(1, 11)), false, false, repeat('m', 43));
    assert false;
  exception when invalid_parameter_value then null;
  end;
  begin
    perform pact.invitation_send(b, array[repeat('7', 64)], array[bound], array[]::text[], false, false, seal);
    assert false;
  exception when invalid_parameter_value then null;
  end;
  begin
    perform pact.invitation_send(b, array[repeat('7', 64)], array[bound], array['<not sealed>' || repeat('c', 40)], false, false, seal);
    assert false;
  exception when check_violation then null;
  end;
  reset role;
  assert (select count(*) from pact.invitation where owner = a and circle and second and state = 'open') = 2;
  assert (select count(*) from pact.invite_sent where owner = a) = 2;
  assert not exists (select 1 from pact.invite_sent where owner = b);
  assert not exists (select 1 from pact.tie);

  -- Twenty a day for an owner, a link counted too, and fifty an hour for everyone together.
  insert into pact.invite_sent (owner, at) select b, now() - interval '2 hours' from generate_series(1, 19);
  set local role service_role;
  assert pact.invitation_send(b, array[repeat('7', 64), repeat('8', 64)], array[null, null]::text[], array[card, card], false, false, seal) = 'day';
  assert pact.invitation_send(b, array[repeat('7', 64)], array[null]::text[], array[card], false, false, seal) = 'ok';
  reset role;
  delete from pact.invite_sent where owner = b;
  insert into pact.invite_sent (owner, at) select gen_random_uuid(), now() - interval '10 minutes' from generate_series(1, 48);
  set local role service_role;
  assert pact.invitation_send(c, array[repeat('8', 64)], array[null]::text[], array[card], false, false, seal) = 'busy';

  -- Seeing writes nothing. Whoever holds the link is told whether it fits them, and never who confirmed.
  got := pact.invitation_see(mailed, bound, sam, b);
  assert got ->> 'state' = 'open' and (got ->> 'fits')::boolean and not (got ->> 'self')::boolean and not (got ->> 'link')::boolean and got ->> 'card' = card and got ->> 'tie' is null;
  assert not (pact.invitation_see(mailed, repeat('d', 64), alex, c) ->> 'fits')::boolean;
  assert (pact.invitation_see(mailed, bound, sam, a) ->> 'self')::boolean;
  assert (pact.invitation_see(link, repeat('d', 64), alex, c) ->> 'fits')::boolean and (pact.invitation_see(link, bound, alex, c) ->> 'link')::boolean;
  assert pact.invitation_see(repeat('f', 64), bound, sam, b) = jsonb_build_object('state', 'gone');
  reset role;
  assert not exists (select 1 from pact.tie) and not exists (select 1 from pact.invitation where state <> 'open');

  -- A mailed one: only its address confirms, never its own sender. Confirmed, the account is tied to the owner.
  set local role service_role;
  assert pact.invitation_confirm(mailed, repeat('d', 64), alex, c, who, sig) = jsonb_build_object('state', 'other');
  assert pact.invitation_confirm(mailed, bound, sam, a, who, sig) = jsonb_build_object('state', 'self');
  reset role;
  assert not exists (select 1 from pact.tie);
  set local role service_role;
  got := pact.invitation_confirm(mailed, bound, sam, b, who, sig);
  assert got ->> 'state' = 'ok';
  tie_ := (got ->> 'tie')::uuid;
  assert pact.invitation_confirm(mailed, bound, sam, b, who, sig) = got; -- again, the same
  assert pact.invitation_see(mailed, bound, sam, b) ->> 'tie' = tie_::text;
  assert pact.invitation_decline(mailed, bound) = 'gone'; -- confirmed is confirmed
  -- A link: whoever holds it confirms, once. For anybody else it is gone from then on.
  assert pact.invitation_confirm(link, repeat('d', 64), alex, c, who, sig) ->> 'state' = 'ok';
  assert pact.invitation_confirm(link, bound, sam, b, who, sig) = jsonb_build_object('state', 'gone');
  assert pact.invitation_see(link, bound, sam, b) = jsonb_build_object('state', 'gone');
  reset role;
  assert (select count(*) from pact.tie where owner = a) = 2;
  assert (select until > now() + interval '6 days 23 hours' from pact.invitation where code = mailed);

  -- Two browsers of one account leave their keys under its tie. Another account can't leave any there.
  set local role service_role;
  assert pact.device_put(sam, tie_, 'friend', phone, repeat('p', 43), repeat('a', 64), 'Phone', sig) = 'ok';
  assert pact.device_put(sam, tie_, 'friend', laptop, repeat('q', 43), repeat('b', 64), 'Laptop', sig) = 'ok';
  assert pact.device_put(sam, tie_, 'second', repeat('n', 43), repeat('r', 43), repeat('c', 64), 'Laptop', sig) = 'ok';
  assert pact.device_put(sam, tie_, 'circle', repeat('o', 43), null, null, 'Laptop', sig) = 'ok';
  assert pact.device_put(alex, tie_, 'friend', repeat('x', 43), repeat('y', 43), repeat('d', 64), 'Theirs', sig) = 'gone';
  begin
    perform pact.device_put(sam, tie_, 'friend', repeat('z', 43), null, null, 'No keys', sig);
    assert false;
  exception when check_violation then null;
  end;
  -- Left again, it is the same row, and a key keeps the use it was left for.
  assert pact.device_put(sam, tie_, 'friend', phone, repeat('p', 43), repeat('a', 64), 'Phone', sig) = 'ok';
  assert pact.device_put(sam, tie_, 'second', phone, repeat('p', 43), repeat('a', 64), 'Phone', sig) = 'ok';
  reset role;
  assert (select count(*) from pact.device where tie = tie_) = 4;
  assert (select use from pact.device where tie = tie_ and key = phone) = 'friend';

  -- The owner's Mac is told its invitations and its ties with their keys. Nobody else's Mac is.
  set local role service_role;
  got := pact.invitation_look(a);
  assert jsonb_array_length(got -> 'invitations') = 2 and jsonb_array_length(got -> 'ties') = 2;
  assert (select count(*) from jsonb_array_elements(got -> 'invitations') as one where one ->> 'state' = 'confirmed' and one ->> 'them' in (sam, alex)) = 2;
  assert (select jsonb_array_length(one -> 'devices') from jsonb_array_elements(got -> 'ties') as one where one ->> 'them' = sam) = 4;
  assert pact.invitation_look(c) = jsonb_build_object('invitations', '[]'::jsonb, 'ties', '[]'::jsonb);
  -- It leaves what it sealed for one key, which only that account's browsers are handed. Nobody else's Mac can.
  assert not pact.device_way(c, sam, phone, repeat('s', 200));
  assert not pact.device_way(a, alex, phone, repeat('s', 200));
  assert pact.device_way(a, sam, phone, repeat('s', 200));
  assert (select one ->> 'way' from jsonb_array_elements(pact.tie_mine(sam) -> 0 -> 'devices') as one where one ->> 'key' = phone) = repeat('s', 200);
  assert jsonb_array_length(pact.tie_mine(sam)) = 1 and jsonb_array_length(pact.tie_mine(repeat('9', 64))) = 0;
  assert pact.device_way(a, sam, phone, null);

  -- Six of a use at most: the one seen longest ago makes room.
  reset role;
  update pact.device set seen = now() - interval '1 day' where tie = tie_ and key = phone;
  set local role service_role;
  for n in 1..5 loop
    assert pact.device_put(sam, tie_, 'friend', repeat(n::text, 43), repeat(n::text, 43), repeat(n::text, 64), 'More', sig) = 'ok';
  end loop;
  reset role;
  assert (select count(*) from pact.device where tie = tie_ and use = 'friend') = 6;
  assert not exists (select 1 from pact.device where tie = tie_ and key = phone);

  -- A browser that signs out takes its keys along, and only its own account's.
  set local role service_role;
  perform pact.device_forget(alex, array[laptop]);
  perform pact.device_forget(sam, array[repeat('o', 43)]);
  reset role;
  assert exists (select 1 from pact.device where tie = tie_ and key = laptop);
  assert not exists (select 1 from pact.device where tie = tie_ and use = 'circle');

  -- Done with, the invitation goes and the tie stays. Ended, the tie takes its keys along. Only its owner ends it.
  set local role service_role;
  perform pact.invitation_cancel(c, mailed);
  reset role;
  assert exists (select 1 from pact.invitation where code = mailed);
  set local role service_role;
  perform pact.invitation_cancel(a, mailed);
  perform pact.tie_end(c, sam);
  reset role;
  assert not exists (select 1 from pact.invitation where code = mailed) and exists (select 1 from pact.tie where id = tie_);
  set local role service_role;
  perform pact.tie_end(a, sam);
  reset role;
  assert not exists (select 1 from pact.tie where id = tie_) and not exists (select 1 from pact.device where tie = tie_);
end
$$;
rollback;

-- Declined, an invitation is over for everything it asked, and nothing is written about who declined. Someone who
-- accepted under an older Pact is tied to their account once, by the browser the owner's Mac knew.
begin;
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  b uuid := '00000000-0000-4000-8000-00000000000b';
  open_ text := repeat('1', 64);
  bound text := repeat('b', 64);
  sam text := repeat('5', 64);
  card text := repeat('c', 80);
  seal text := repeat('m', 43);
  who text := repeat('w', 120);
  sig text := repeat('s', 86);
  old text := repeat('a', 64);
  got jsonb;
begin
  set local role service_role;
  assert pact.invitation_send(a, array[open_], array[bound], array[card], false, true, seal) = 'ok';
  assert pact.invitation_decline(open_, repeat('d', 64)) = 'other';
  assert pact.invitation_decline(open_, bound) = 'ok';
  assert pact.invitation_decline(open_, bound) = 'ok';
  assert pact.invitation_see(open_, bound, sam, b) ->> 'state' = 'declined';
  assert pact.invitation_confirm(open_, bound, sam, b, who, sig) = jsonb_build_object('state', 'gone');
  assert pact.invitation_look(a) -> 'invitations' -> 0 ->> 'state' = 'declined';
  assert pact.invitation_look(a) -> 'invitations' -> 0 ->> 'them' is null;
  reset role;
  assert not exists (select 1 from pact.tie);
  -- Over after seven days: nothing of it is seen or confirmed.
  update pact.invitation set state = 'open', until = now() - interval '1 second' where code = open_;
  set local role service_role;
  assert pact.invitation_see(open_, bound, sam, b) = jsonb_build_object('state', 'gone');
  assert pact.invitation_confirm(open_, bound, sam, b, who, sig) = jsonb_build_object('state', 'gone');

  -- An older friend: the owner's Mac names the key their browser signs with, whole each time, a hundred at most.
  perform pact.adopt_put(a, array[old, repeat('b', 64)], array[repeat('c', 64)], seal);
  perform pact.adopt_put(a, array[old], array[repeat('c', 64)], seal);
  begin
    perform pact.adopt_put(a, (select array_agg(md5(n::text) || md5(n::text)) from generate_series(1, 101) n), null, seal);
    assert false;
  exception when invalid_parameter_value then null;
  end;
  assert pact.adopt_see(old) = jsonb_build_array(jsonb_build_object('owner', a, 'use', 'friend', 'seal', seal));
  assert pact.adopt_see(repeat('b', 64)) = '[]'::jsonb;
  -- Claimed once: the account is tied, with the keys the Mac knew, and the row is gone.
  got := pact.adopt_claim(old, a, sam, who, repeat('k', 43), repeat('p', 43), 'Phone', sig);
  assert got ->> 'state' = 'ok' and got ->> 'use' = 'friend';
  assert pact.adopt_claim(old, a, sam, who, repeat('k', 43), repeat('p', 43), 'Phone', sig) = jsonb_build_object('state', 'gone');
  assert pact.adopt_claim(repeat('c', 64), b, sam, who, repeat('k', 43), repeat('p', 43), 'Phone', sig) = jsonb_build_object('state', 'gone'); -- not that owner's
  got := pact.invitation_look(a);
  assert got -> 'ties' -> 0 ->> 'them' = sam and got -> 'ties' -> 0 -> 'devices' -> 0 ->> 'sign' = old and got -> 'ties' -> 0 -> 'devices' -> 0 ->> 'use' = 'friend';
  reset role;
  assert (select count(*) from pact.adopt where owner = a) = 1;
end
$$;
rollback;

-- What waits for an address is found by that address alone, until it is answered or taken back. Never a link, never one's own.
begin;
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  b uuid := '00000000-0000-4000-8000-00000000000b';
  mailed text := repeat('1', 64);
  link text := repeat('2', 64);
  other text := repeat('3', 64);
  sam text := repeat('5', 64);
  card text := repeat('c', 80);
  token text := repeat('t', 150);
begin
  assert (select relrowsecurity from pg_class where oid = 'pact.invitation_for'::regclass);
  assert not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) as who_ (role)
    where has_table_privilege(role, 'pact.invitation_for', 'select') or has_table_privilege(role, 'pact.invitation_for', 'insert'));
  assert not has_function_privilege('authenticated', 'pact.invitation_waiting(text, uuid)', 'execute');
  assert not has_function_privilege('anon', 'pact.invitation_keep(uuid, text[], text[], text[])', 'execute');
  set local role service_role;
  assert pact.invitation_send(a, array[mailed, link, other], array[repeat('b', 64), null, repeat('e', 64)], array[card, card, card], false, false, repeat('m', 43)) = 'ok';
  perform pact.invitation_keep(b, array[mailed], array[sam], array[token]);
  assert pact.invitation_waiting(sam, b) = '[]'::jsonb; -- only its own sender keeps one
  perform pact.invitation_keep(a, array[mailed, link, other], array[sam, sam, repeat('6', 64)], array[token, token, token]);
  assert jsonb_array_length(pact.invitation_waiting(sam, b)) = 1;
  assert pact.invitation_waiting(sam, b) -> 0 ->> 'code' = mailed and pact.invitation_waiting(sam, b) -> 0 ->> 'token' = token;
  assert pact.invitation_waiting(sam, a) = '[]'::jsonb;
  assert pact.invitation_decline(mailed, repeat('b', 64)) = 'ok';
  assert pact.invitation_waiting(sam, b) = '[]'::jsonb;
  perform pact.invitation_cancel(a, mailed);
  reset role;
  assert not exists (select 1 from pact.invitation_for where code = mailed);
end
$$;
rollback;
