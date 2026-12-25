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
