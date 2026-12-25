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
    assert not has_schema_privilege(role, 'pact_invite', 'usage');
    assert not has_table_privilege(role, 'pact_invite.invite', 'select,insert,update,delete');
    assert not has_table_privilege(role, 'pact_invite.sent', 'select,insert,update,delete');
    assert not has_function_privilege(role, 'public.pact_invite_send(uuid,text,text,text)', 'execute');
    assert not has_function_privilege(role, 'public.pact_invite_accept(text,text,text,text)', 'execute');
    assert not has_function_privilege(role, 'public.pact_invite_state(uuid,text)', 'execute');
    assert not has_function_privilege(role, 'public.pact_invite_cancel(uuid,text)', 'execute');
  end loop;
  assert not has_table_privilege('service_role', 'pact_invite.invite', 'select');

  set local role service_role;
  assert public.pact_invite_send(a, 'second', code, bound) = 'ok';
  assert public.pact_invite_send(a, 'second', code, bound) = 'soon';
  assert public.pact_invite_state(a, code) ->> 'key' is null;
  begin
    perform public.pact_invite_send(gen_random_uuid(), 'circle', repeat('e', 64), bound);
    assert false;
  exception when check_violation then null;
  end;
  assert public.pact_invite_accept(code, repeat('c', 64), browser, 'Sam') = 'other';
  assert public.pact_invite_accept(repeat('d', 64), bound, browser, 'Sam') = 'gone';
  assert public.pact_invite_accept(code, bound, browser, 'Sam') = 'ok';
  assert public.pact_invite_state(a, code) ->> 'key' = browser;
  assert public.pact_invite_state(gen_random_uuid(), code) is null;
  perform public.pact_invite_cancel(a, code);
  assert public.pact_invite_state(a, code) is null;
end
$$;
rollback;
