-- Additive migration. Does not archive any existing books.
begin;
alter table sora_v2.books add column if not exists archived_at timestamptz;
create index if not exists books_active_catalog on sora_v2.books(book_id) where archived_at is null;

create or replace function sora_v2.public_catalog_availability(book_ids integer[])
returns table(book_id integer, available_count bigint)
language sql stable security definer set search_path = '' as $$
  select b.book_id, count(c.copy_id) filter (where c.copy_status='In-Shelf' and b.archived_at is null)
  from sora_v2.books b left join sora_v2.book_copies c on c.book_id=b.book_id
  where b.book_id=any(book_ids) group by b.book_id;
$$;

create or replace function sora_v2.admin_set_book_archived(p_book_ids integer[], p_archived boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare affected integer;
begin
  if sora_v2.is_librarian() is not true then raise exception 'Librarian access required'; end if;
  if p_archived is null or p_book_ids is null or cardinality(p_book_ids) not between 1 and 10000
    or array_position(p_book_ids,null) is not null
    or (select count(distinct x) from unnest(p_book_ids) x) <> cardinality(p_book_ids)
  then raise exception 'Select 1 to 10000 distinct books'; end if;
  perform book_id from sora_v2.books where book_id=any(p_book_ids) order by book_id for update;
  if (select count(*) from sora_v2.books where book_id=any(p_book_ids)) <> cardinality(p_book_ids)
  then raise exception 'One or more books no longer exist'; end if;
  if p_archived and exists(select 1 from sora_v2.book_copies where book_id=any(p_book_ids) and copy_status='With Reader')
  then raise exception 'Return all books held by readers before archiving. No books were archived.'; end if;
  if p_archived and exists(select 1 from sora_v2.sessions s join sora_v2.book_copies c using(copy_id)
    where c.book_id=any(p_book_ids) and s.session_status<>'CLOSED')
  then raise exception 'Resolve active reading sessions before archiving. No books were archived.'; end if;
  update sora_v2.books set archived_at=case when p_archived then coalesce(archived_at,now()) else null end
    where book_id=any(p_book_ids);
  get diagnostics affected=row_count;
  return affected;
end $$;
revoke all on function sora_v2.admin_set_book_archived(integer[],boolean) from public,anon,authenticated;
grant execute on function sora_v2.admin_set_book_archived(integer[],boolean) to authenticated;

create or replace function sora_v2.guard_archived_book_checkout()
returns trigger language plpgsql security definer set search_path = '' as $$
declare archived timestamptz;
begin
  if new.copy_status='With Reader' then
    select archived_at into archived from sora_v2.books where book_id=new.book_id for update;
    if archived is not null then raise exception 'This book is archived and cannot be borrowed'; end if;
  end if;
  return new;
end $$;
drop trigger if exists guard_archived_book_checkout on sora_v2.book_copies;
create trigger guard_archived_book_checkout before insert or update of copy_status on sora_v2.book_copies
  for each row execute function sora_v2.guard_archived_book_checkout();
notify pgrst,'reload schema';
commit;
