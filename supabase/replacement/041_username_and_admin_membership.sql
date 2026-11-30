-- Readers may edit only their username. Staff manage personal data and membership.
begin;

revoke update on sora_v2.users from authenticated;
revoke update (first_name, middle_name, last_name, birthdate, mobile_number)
  on sora_v2.users from authenticated;
grant update (username) on sora_v2.users to authenticated;

do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
    where conrelid = 'sora_v2.users'::regclass and conname = 'users_username_not_blank') then
    alter table sora_v2.users add constraint users_username_not_blank
      check (length(btrim(username)) > 0) not valid;
  end if;
end $$;

-- Replace the old signature so PostgREST exposes one unambiguous operation.
drop function if exists sora_v2.admin_update_reader_profile(uuid, text, text, date);
create or replace function sora_v2.admin_update_reader_profile(
  p_user_id uuid, p_first_name text, p_last_name text, p_birthdate date,
  p_membership_type text default null
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not sora_v2.is_librarian() then raise exception 'Librarian access required'; end if;
  if p_user_id is null or nullif(btrim(p_first_name), '') is null
     or nullif(btrim(p_last_name), '') is null or p_birthdate is null
     or p_birthdate > current_date or length(btrim(p_first_name)) > 255
     or length(btrim(p_last_name)) > 255 then
    raise exception 'Valid reader name and birthday required';
  end if;
  if p_membership_type is not null and p_membership_type not in
    ('Wanderer', 'Guild Member', 'Guild Adventurer') then
    raise exception 'Invalid membership type';
  end if;
  update sora_v2.users set first_name = btrim(p_first_name), last_name = btrim(p_last_name),
    birthdate = p_birthdate, membership_type = coalesce(p_membership_type, membership_type),
    updated_at = now()
  where id = p_user_id and user_role = 'Reader';
  if not found then raise exception 'Reader not found'; end if;
end;
$$;

revoke all on function sora_v2.admin_update_reader_profile(uuid, text, text, date, text) from public, anon, authenticated;
grant execute on function sora_v2.admin_update_reader_profile(uuid, text, text, date, text) to authenticated;

notify pgrst, 'reload schema';
commit;
