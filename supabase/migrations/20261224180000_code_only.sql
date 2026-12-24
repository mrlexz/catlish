-- Only a session that began with a code from the member's own mailbox counts.
-- Supabase also offers passwords, and somebody could sign up with a colleague's
-- address and a password of their own before that colleague does.
create or replace function private.me() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or not coalesce(auth.jwt()->'amr', '[]') @> '[{"method":"otp"}]'
    or not exists (select 1 from auth.users u where u.id = me and private.is_allowed(u.email)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return me;
end $$;
