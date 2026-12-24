-- Catlish's shared database: progress per member, the company's words and the
-- leaderboard. The app never touches a table. It calls the functions below,
-- which only work for signed-in people on the list in private.allowed.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Who may use it: whole domains ('company.com') or single addresses, in lower case.
create table private.allowed (entry text primary key check (entry = lower(trim(entry)) and entry <> ''));

-- Who may edit the company's words.
create table private.admins (id uuid primary key references auth.users on delete cascade);

create table private.members (
  id       uuid primary key references auth.users on delete cascade,
  name     text not null check (name = trim(name) and char_length(name) between 1 and 30),
  on_board boolean not null default false
);

create sequence private.seq;

create table private.progress (
  member  uuid not null references auth.users on delete cascade,
  word    text not null check (char_length(word) between 1 and 60),
  box     int not null check (box between 0 and 100),
  due     timestamp,                 -- the learner's own clock; null once learned
  changed timestamptz not null,
  seq     bigint not null,
  primary key (member, word)
);
create index on private.progress (member, seq);

create table private.answers (
  member     uuid not null references auth.users on delete cascade,
  uid        text not null check (char_length(uid) = 32),
  word       text not null check (char_length(word) between 1 and 60),
  at         timestamp not null,     -- the learner's own clock
  remembered boolean not null,
  is_new     boolean not null,
  seq        bigint not null,
  primary key (member, uid)
);
create index on private.answers (member, seq);
create index on private.answers (member, at);

create table private.company_words (
  id   bigint generated always as identity,
  word text not null check (char_length(word) between 1 and 60),
  mean text not null check (char_length(mean) between 1 and 120),
  ex   text not null check (char_length(ex) <= 200),
  ipa  text not null check (char_length(ipa) <= 60),
  col  text not null check (char_length(col) <= 160)
);
create unique index on private.company_words (lower(word));

-- Nothing here is reachable except through the functions, and this stops
-- anything that is granted by mistake later on.
alter table private.allowed enable row level security;
alter table private.admins enable row level security;
alter table private.members enable row level security;
alter table private.progress enable row level security;
alter table private.answers enable row level security;
alter table private.company_words enable row level security;

create function private.is_allowed(email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.allowed
                 where entry in (lower(email), split_part(lower(email), '@', 2)))
$$;

-- The caller's id, or an error. Checked on every call, so taking somebody off
-- the list locks them out at once.
create function private.me() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from auth.users u where u.id = me and private.is_allowed(u.email)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return me;
end $$;

create function private.need_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.admins where id = private.me()) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
end $$;

create function public.save_member(p_name text, p_on_board boolean) returns void
language sql security definer set search_path = '' as $$
  insert into private.members values (private.me(), trim(p_name), p_on_board)
  on conflict (id) do update set name = excluded.name, on_board = excluded.on_board
$$;

-- Store what changed on one computer and hand back what changed elsewhere.
-- Of two versions of a word's progress the later one wins; answers only add up.
create function public.sync(p_since bigint, p_progress jsonb, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me    uuid := private.me();
  upto  bigint;
  total bigint;
begin
  if jsonb_array_length(p_progress) > 1000 or jsonb_array_length(p_answers) > 1000 then
    raise exception 'too_much';
  end if;
  -- One computer of a member at a time, so that seq grows in the order of commits
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));

  insert into private.progress as p (member, word, box, due, changed, seq)
  select me, r.word, r.box, r.due, least(r.changed, now()), nextval('private.seq')
  from jsonb_to_recordset(p_progress) as r(word text, box int, due timestamp, changed timestamptz)
  on conflict (member, word) do update
    set box = excluded.box, due = excluded.due, changed = excluded.changed, seq = excluded.seq
    where excluded.changed > p.changed;

  insert into private.answers (member, uid, word, at, remembered, is_new, seq)
  select me, r.uid, r.word, r.at, r.remembered, r.is_new, nextval('private.seq')
  from jsonb_to_recordset(p_answers) as r(uid text, word text, at timestamp, remembered boolean, is_new boolean)
  on conflict (member, uid) do nothing;

  select max(seq), count(*) into upto, total from (
    select seq from (
      select seq from private.progress where member = me and seq > p_since
      union all
      select seq from private.answers where member = me and seq > p_since
    ) s order by seq limit 2000
  ) page;

  return jsonb_build_object(
    'cursor', coalesce(upto, p_since),
    'more', total = 2000,
    'progress', (select coalesce(jsonb_agg(jsonb_build_object('word', word, 'box', box,
        'due', to_char(due, 'YYYY-MM-DD HH24:MI:SS'),
        'changed', to_char(changed at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) order by seq), '[]')
      from private.progress where member = me and seq > p_since and seq <= upto),
    'answers', (select coalesce(jsonb_agg(jsonb_build_object('uid', uid, 'word', word,
        'at', to_char(at, 'YYYY-MM-DD HH24:MI:SS'), 'remembered', remembered, 'is_new', is_new) order by seq), '[]')
      from private.answers where member = me and seq > p_since and seq <= upto),
    'member', (select jsonb_build_object('name', name, 'on_board', on_board) from private.members where id = me),
    'admin', exists (select 1 from private.admins where id = me)
  );
end $$;

create function public.company_words() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.me();
  return (select coalesce(jsonb_agg(jsonb_build_object('w', word, 'mean', mean, 'ex', ex, 'ipa', ipa, 'col', col) order by id), '[]')
          from private.company_words);
end $$;

create function public.add_company_words(p_words jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  insert into private.company_words (word, mean, ex, ipa, col)
  select r.w, r.mean, r.ex, r.ipa, r.col
  from jsonb_to_recordset(p_words) as r(w text, mean text, ex text, ipa text, col text)
  on conflict (lower(word)) do update
    set mean = excluded.mean, ex = excluded.ex, ipa = excluded.ipa, col = excluded.col;
  if (select count(*) from private.company_words) > 2000 then
    raise exception 'too_much';
  end if;
end $$;

-- One word, or all of them for null.
create function public.remove_company_words(p_word text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  delete from private.company_words where p_word is null or lower(word) = lower(p_word);
end $$;

-- Only people who chose to be on it. Nobody's single words or answers are shown.
create function public.leaderboard(p_today date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := private.me();
  -- The caller's date may be a time zone away, but no more
  today date := greatest(least(p_today, current_date + 1), current_date - 1);
begin
  return (
    with days as (
      select member, at::date as day, row_number() over (partition by member order by at::date desc) as n
      from private.answers where at < today + 1 group by member, at::date
    ), streaks as (
      -- Days in a row share the same day + n
      select member, count(*) as streak from days d
      where day + n::int = (select max(day) + 1 from days l where l.member = d.member)
        and (select max(day) from days l where l.member = d.member) >= today - 1
      group by member
    ), rows as (
      select m.name, m.id = me as me,
        (select count(distinct a.word) from private.answers a
         where a.member = m.id and a.remembered and a.at >= date_trunc('week', today::timestamp) and a.at < today + 1) as week,
        (select count(*) from private.progress p where p.member = m.id and p.box > 0) as known,
        coalesce(s.streak, 0) as streak
      from private.members m left join streaks s on s.member = m.id
      where m.on_board
    )
    select coalesce(jsonb_agg(to_jsonb(rows) order by week desc, streak desc, known desc, name), '[]') from rows
  );
end $$;

-- Optional but advised: switch it on under Authentication, Hooks, "Before User
-- Created". It keeps strangers from having sign-in mails sent in your name.
create function private.before_user_created(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.is_allowed(event->'user'->>'email') then return '{}'; end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'not_allowed'));
end $$;

revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function public.save_member, public.sync, public.company_words, public.add_company_words,
  public.remove_company_words, public.leaderboard from public, anon;
grant execute on function public.save_member, public.sync, public.company_words, public.add_company_words,
  public.remove_company_words, public.leaderboard to authenticated;
grant usage on schema private to supabase_auth_admin;
grant execute on function private.before_user_created to supabase_auth_admin;
