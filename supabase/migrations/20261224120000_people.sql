-- Admins look after the list of people from inside the app.

-- Everybody on the list, and those let in by a whole domain. An entry without
-- an @ is such a domain. Never shows how anybody is doing.
create function public.people() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return (
    with everyone as (
      select a.entry, true as listed from private.allowed a
      union
      select lower(u.email), false from auth.users u
      where private.is_allowed(u.email) and lower(u.email) not in (select entry from private.allowed)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
        'entry', e.entry, 'listed', e.listed, 'name', m.name,
        'joined', u.last_sign_in_at is not null,
        'admin', ad.id is not null, 'me', coalesce(u.id = auth.uid(), false))
      order by u.id = auth.uid() desc nulls last, ad.id is null, e.entry), '[]')
    from everyone e
    left join auth.users u on lower(u.email) = e.entry
    left join private.members m on m.id = u.id
    left join private.admins ad on ad.id = u.id
  );
end $$;

create function public.add_people(p_emails text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  if exists (select 1 from unnest(p_emails) e where e is null or char_length(e) > 120 or trim(e) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'bad_email';
  end if;
  insert into private.allowed select distinct lower(trim(e)) from unnest(p_emails) e on conflict do nothing;
  if (select count(*) from private.allowed) > 1000 then
    raise exception 'too_much';
  end if;
end $$;

-- Locks somebody out at once. What they learned stays, in case they come back.
create function public.remove_person(p_entry text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('admins', 0)); -- so that two admins cannot remove each other
  perform private.need_admin();
  delete from private.allowed where entry = lower(p_entry);
  if not private.is_allowed((select email from auth.users where id = auth.uid())) then
    raise exception 'is_self';
  end if;
  if position('@' in p_entry) > 0 and private.is_allowed(p_entry) then
    raise exception 'by_domain';
  end if;
  delete from private.admins a using auth.users u where u.id = a.id and not private.is_allowed(u.email);
end $$;

create function public.set_admin(p_email text, p_admin boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare who uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('admins', 0));
  perform private.need_admin();
  select id into who from auth.users where lower(email) = lower(p_email) and last_sign_in_at is not null and private.is_allowed(email);
  if who is null then raise exception 'not_joined'; end if;
  if p_admin then
    insert into private.admins values (who) on conflict do nothing;
  elsif who = auth.uid() then
    raise exception 'is_self'; -- there is always somebody left to manage the list
  else
    delete from private.admins where id = who;
  end if;
end $$;

revoke execute on function public.people, public.add_people, public.remove_person, public.set_admin from public, anon;
grant execute on function public.people, public.add_people, public.remove_person, public.set_admin to authenticated;

-- The leaderboard, now without people who were taken off the list
create or replace function public.leaderboard(p_today date) returns jsonb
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
      join auth.users u on u.id = m.id
      where m.on_board and private.is_allowed(u.email)
    )
    select coalesce(jsonb_agg(to_jsonb(rows) order by week desc, streak desc, known desc, name), '[]') from rows
  );
end $$;
