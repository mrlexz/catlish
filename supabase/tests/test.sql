-- psql -v ON_ERROR_STOP=1 -f stub.sql -f ../migrations/*.sql -f test.sql
insert into private.allowed values ('company.test'), ('friend@else.test');
select set_config('request.jwt.claims', '{"amr":[{"method":"otp","timestamp":1}]}', false);
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'An@company.test'),
  ('00000000-0000-0000-0000-00000000000b', 'binh@company.test'),
  ('00000000-0000-0000-0000-00000000000c', 'stranger@evil.test'),
  ('00000000-0000-0000-0000-00000000000d', 'friend@else.test'),
  ('00000000-0000-0000-0000-00000000000e', 'x@notcompany.test');
insert into private.admins values ('00000000-0000-0000-0000-00000000000a');

create schema t;
create function t.as_user(who text) returns void language sql as
  $$ select set_config('request.jwt.claim.sub', case when who = '' then '' else '00000000-0000-0000-0000-00000000000' || who end, false) $$;
create function t.fails(sql text, want text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if sqlerrm not like '%' || want || '%' then raise exception 'wrong error for %: %', sql, sqlerrm; end if;
    return;
  end;
  raise exception 'should have failed: %', sql;
end $$;
create function t.answers(day date, count int, word text default 'w') returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('uid', md5(random()::text), 'word', word || i, 'at', day + time '10:00', 'remembered', true, 'is_new', true))
  from generate_series(1, count) i $$;
grant usage on schema t to authenticated, anon;

-- Nobody gets in without signing in, or from outside the list
set role anon;
select t.fails('select public.sync(0, ''[]'', ''[]'')', 'permission denied');
set role authenticated;
select t.fails('select * from private.answers', 'permission denied');
select t.fails('select private.is_allowed(''a@company.test'')', 'permission denied');
do $$ declare who text; begin
  foreach who in array array['', 'c', 'e'] loop
    perform t.as_user(who);
    perform t.fails('select public.sync(0, ''[]'', ''[]'')', 'not_allowed');
    perform t.fails('select public.leaderboard(current_date)', 'not_allowed');
    perform t.fails('select public.company_words()', 'not_allowed');
    perform t.fails('select public.save_member(''x'', true)', 'not_allowed');
  end loop;
end $$;

-- Two computers of one member; the later progress wins, whichever comes first
select t.as_user('a');
do $$ declare r jsonb; c bigint; begin
  r := public.sync(0, '[{"word":"tidy","box":2,"due":"2026-12-30 00:00:00","changed":"2026-12-24T03:00:00.500Z"}]',
    '[{"uid":"0123456789abcdef0123456789abcdef","word":"tidy","at":"2026-12-24 10:00:00","remembered":true,"is_new":false}]');
  assert r->'progress'->0->>'changed' = '2026-12-24T03:00:00.500Z' and r->'progress'->0->>'due' = '2026-12-30 00:00:00', r::text;
  assert not (r->>'more')::boolean and jsonb_array_length(r->'answers') = 1 and (r->>'admin')::boolean, r::text;
  c := (r->>'cursor')::bigint;
  -- An older version and an answer sent twice change nothing
  r := public.sync(c, '[{"word":"tidy","box":1,"due":null,"changed":"2026-12-24T02:00:00.000Z"}]',
    '[{"uid":"0123456789abcdef0123456789abcdef","word":"tidy","at":"2026-12-24 10:00:00","remembered":true,"is_new":false}]');
  assert r->'progress' = '[]' and r->'answers' = '[]' and (r->>'cursor')::bigint = c, r::text;
  r := public.sync(c, '[{"word":"tidy","box":0,"due":null,"changed":"2999-01-01T00:00:00.000Z"}]', '[]');
  assert (r->'progress'->0->>'box')::int = 0 and r->'progress'->0->>'changed' < '2999', r::text;
end $$;

-- Long histories come in pages, without gaps
do $$ declare r jsonb; c bigint := 0; seen int := 0; begin
  for i in 1..5 loop perform public.sync(0, '[]', t.answers('2026-01-01', 900)); end loop;
  loop
    r := public.sync(c, '[]', '[]');
    seen := seen + jsonb_array_length(r->'answers') + jsonb_array_length(r->'progress'); c := (r->>'cursor')::bigint;
    exit when not (r->>'more')::boolean;
  end loop;
  assert seen = 4502, seen::text;
end $$;

-- Members never see each other's progress
select t.as_user('b');
do $$ begin assert public.sync(0, '[]', '[]')->'answers' = '[]'; assert not (public.sync(0, '[]', '[]')->>'admin')::boolean; end $$;

-- Company words: everyone reads, admins write
select t.fails('select public.add_company_words(''[]'')', 'not_admin');
select t.fails('select public.remove_company_words(null)', 'not_admin');
select t.as_user('a');
select public.add_company_words('[{"w":"onboarding","mean":"hội nhập","ex":"","ipa":"","col":""},{"w":"OKR","mean":"mục tiêu","ex":"","ipa":"","col":""}]');
select public.add_company_words('[{"w":"okr","mean":"mục tiêu và kết quả","ex":"","ipa":"","col":""}]');
select t.as_user('d');
do $$ declare w jsonb := public.company_words(); begin
  assert jsonb_array_length(w) = 2 and w->1->>'w' = 'OKR' and w->1->>'mean' = 'mục tiêu và kết quả', w::text; end $$;
select t.as_user('a');
select public.remove_company_words('Onboarding');
do $$ begin assert jsonb_array_length(public.company_words()) = 1; end $$;

-- Leaderboard: only those who joined, streaks end after a missed day
do $$ declare b jsonb; today date := current_date; begin
  assert public.leaderboard(today) = '[]';
  perform public.save_member(' An ', true);
  perform public.sync(0, '[]', t.answers(today, 3) || t.answers(today - 1, 1) || t.answers(today - 2, 1) || t.answers(today - 4, 1));
  perform t.as_user('b'); perform public.save_member('Bình', true);
  perform public.sync(0, '[{"word":"a","box":1,"due":null,"changed":"2026-12-24T02:00:00Z"},{"word":"b","box":0,"due":null,"changed":"2026-12-24T02:00:00Z"}]',
    t.answers(today, 5) || t.answers(today, 5));
  perform t.as_user('d'); perform public.save_member('Hidden', false);
  perform public.sync(0, '[]', t.answers(today, 50));
  b := public.leaderboard(today);
  assert jsonb_array_length(b) = 2 and b->0->>'name' = 'Bình' and (b->0->>'week')::int = 5 and (b->0->>'known')::int = 1, b::text;
  assert (b->0->>'streak')::int = 1 and (b->1->>'streak')::int = 3 and b->1->>'name' = 'An', b::text;
  assert not (b->0->>'me')::boolean;
end $$;
select t.fails('select public.save_member(''  '', true)', 'violates check');
reset role;
do $$ begin
  assert private.before_user_created('{"user":{"email":"new@company.test"}}') = '{}';
  assert private.before_user_created('{"user":{"email":"new@evil.test"}}')->'error'->>'http_code' = '403';
end $$;

-- Admins manage the list
select t.as_user('b');
select t.fails('select public.people()', 'not_admin');
select t.fails('select public.add_people(''{x@y.test}'')', 'not_admin');
select t.fails('select public.remove_person(''friend@else.test'')', 'not_admin');
select t.fails('select public.set_admin(''binh@company.test'', true)', 'not_admin');
select t.as_user('');
select t.fails('select public.people()', 'not_allowed');
do $$ declare p jsonb; begin
  update auth.users set last_sign_in_at = now() where email in ('An@company.test', 'binh@company.test', 'friend@else.test');
  perform t.as_user('a');
  p := public.people();
  assert jsonb_array_length(p) = 4 and p->0->>'entry' = 'an@company.test' and (p->0->>'me')::boolean and p->0->>'name' = 'An', p::text;
  assert p::text not like '%evil%' and p::text not like '%notcompany%', p::text;
  perform public.add_people('{" New@Mail.test ",new@mail.test,friend@else.test}');
  p := public.people();
  assert jsonb_array_length(p) = 5 and p::text like '%"entry": "new@mail.test"%', p::text;
  assert private.before_user_created('{"user":{"email":"NEW@mail.test"}}') = '{}';
  perform t.fails('select public.add_people(''{mail.test}'')', 'bad_email');
  perform t.fails('select public.add_people(''{ok@mail.test,"a b@c.d"}'')', 'bad_email');
  perform t.fails('select public.set_admin(''new@mail.test'', true)', 'not_joined');
  perform t.fails('select public.set_admin(''stranger@evil.test'', true)', 'not_joined');
  perform t.fails('select public.set_admin(''an@company.test'', false)', 'is_self');
  -- The domain lets the caller in, and binh too
  perform t.fails('select public.remove_person(''company.test'')', 'is_self');
  perform t.fails('select public.remove_person(''binh@company.test'')', 'by_domain');
  perform public.set_admin('friend@else.test', true);
  perform t.as_user('d');
  perform public.save_member('Friend', true);
  assert jsonb_array_length(public.leaderboard(current_date)) = 3;
  perform public.add_people('{an@company.test}');
  perform public.remove_person('company.test');
  perform t.as_user('b'); perform t.fails('select public.company_words()', 'not_allowed');
  perform t.as_user('a');
  assert jsonb_array_length(public.leaderboard(current_date)) = 2, 'removed people leave the board';
  perform public.remove_person('Friend@else.test');
  perform t.as_user('d'); perform t.fails('select public.people()', 'not_allowed');
  perform t.as_user('a'); perform public.add_people('{friend@else.test}');
  perform t.as_user('d'); perform t.fails('select public.people()', 'not_admin');
  assert jsonb_array_length(public.sync(0, '[]', '[]')->'answers') = 50, 'what they learned is still there';
end $$;
do $$ begin
  assert not has_function_privilege('anon', 'public.people()', 'execute') and not has_function_privilege('anon', 'public.add_people(text[])', 'execute')
    and not has_function_privilege('anon', 'public.remove_person(text)', 'execute') and not has_function_privilege('anon', 'public.set_admin(text,boolean)', 'execute')
    and not has_function_privilege('anon', 'public.leaderboard(date)', 'execute');
end $$;

-- A password never counts, not even with the right address
select t.as_user('a');
do $$ declare claims text; begin
  assert public.company_words() is not null;
  foreach claims in array array['', '{}', '{"amr":null}', '{"amr":[]}', '{"amr":[{"method":"password","timestamp":1}]}', '{"amr":["otp"]}'] loop
    perform set_config('request.jwt.claims', claims, true);
    perform t.fails('select public.company_words()', 'not_allowed');
    perform t.fails('select public.people()', 'not_allowed');
    perform t.fails('select public.sync(0, ''[]'', ''[]'')', 'not_allowed');
  end loop;
end $$;
\echo all good
