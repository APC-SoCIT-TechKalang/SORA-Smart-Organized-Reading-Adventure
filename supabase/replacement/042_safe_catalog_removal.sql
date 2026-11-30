-- Additive catalog retirement. Apply through the reviewed database process
-- before deploying the Admin and Reader code that queries archived_at.
begin;

alter table sora_v2.books add column if not exists archived_at timestamptz;
alter table sora_v2.book_copies drop constraint if exists book_copies_copy_status_check;
alter table sora_v2.book_copies add constraint book_copies_copy_status_check
  check (copy_status in ('In-Shelf', 'With Reader', 'In Return Cart', 'On Hold', 'Damaged', 'Withdrawn'));

drop policy if exists "catalog books are visible" on sora_v2.books;
drop policy if exists "active catalog is public" on sora_v2.books;
drop policy if exists "staff can inspect archived books" on sora_v2.books;
create policy "active catalog is public" on sora_v2.books for select to anon
  using (archived_at is null);
create policy "staff can inspect archived books" on sora_v2.books for select to authenticated
  using (archived_at is null or (select sora_v2.is_librarian()));

create or replace function sora_v2.reject_archived_copy_registration()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from sora_v2.books where book_id=new.book_id for share;
  if exists(select 1 from sora_v2.books where book_id=new.book_id and archived_at is not null) then
    raise exception 'Restore this archived volume before registering a copy';
  end if;
  return new;
end; $$;
drop trigger if exists reject_archived_copy_registration on sora_v2.book_copies;
create trigger reject_archived_copy_registration before insert or update of book_id on sora_v2.book_copies
  for each row execute function sora_v2.reject_archived_copy_registration();

create or replace function sora_v2.reject_unavailable_reading_copy()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from sora_v2.book_copies where copy_id=new.copy_id for share;
  perform 1 from sora_v2.books b join sora_v2.book_copies c using(book_id)
    where c.copy_id=new.copy_id for share of b;
  if exists(select 1 from sora_v2.book_copies c join sora_v2.books b using(book_id)
    where c.copy_id=new.copy_id and (b.archived_at is not null or c.copy_status='Withdrawn')) then
    raise exception 'This book copy is unavailable for reading';
  end if;
  return new;
end; $$;
drop trigger if exists reject_unavailable_reading_copy on sora_v2.sessions;
create trigger reject_unavailable_reading_copy before insert or update of copy_id on sora_v2.sessions
  for each row execute function sora_v2.reject_unavailable_reading_copy();

create or replace view sora_v2.admin_catalogue_members
with (security_invoker = true) as
with candidates as (
  select b.book_id, b.title, b.coverimage_url, b.book_genre, b.isbn,
    b.original_title, b.romanized_title, b.book_type,
    trim(concat_ws(' ', a.author_firstname, a.author_lastname)) as author,
    coalesce(nullif(trim(b.series_name), ''),
      nullif(trim(substring(b.book_genre from '(?i)(?:^|,)\s*series:\s*([^,]+)')), '')) as series,
    regexp_match(b.title, '(?i)^(.+?)(?:[\s,]+(?:vol(?:ume)?\.?\s*|#)|\s+)([0-9]+)(?:\s*[:\-].*)?$') as suffix,
    regexp_match(b.title, '(?i)^(.+?)[\s,]+vol(?:ume)?\.?\s*([0-9]+)(?:\s*[:\-].*)?$') as explicit_volume,
    b.volume_number
  from sora_v2.books b join sora_v2.authors a using (author_id)
  where (select sora_v2.is_librarian()) and b.archived_at is null
), keyed as (
  select *, jsonb_build_array(
    lower(regexp_replace(trim(coalesce(series, suffix[1], title)), '\s+', ' ', 'g')),
    lower(regexp_replace(author, '\s+', ' ', 'g')), lower(trim(book_type))
  )::text as series_key,
  coalesce(volume_number::numeric, suffix[2]::numeric) as volume_order from candidates
), evidence as (
  select series_key, (array_agg(series order by book_id) filter (where series is not null))[1] as name,
    count(*) as member_count, count(distinct volume_order) as numbered_volumes
  from keyed group by series_key
)
select k.book_id, k.title, k.coverimage_url, k.book_genre, k.isbn, k.original_title, k.romanized_title,
  k.author, k.volume_order,
  case when identity.is_series then k.series_key else k.book_id::text end as group_id,
  case when identity.is_series and e.member_count > 1 then coalesce(e.name, trim(k.suffix[1]), k.title)
    else sora_v2.standard_catalog_title(k.title,
      coalesce(k.series, trim(k.explicit_volume[1])),
      coalesce(k.volume_number, k.explicit_volume[2]::integer), k.book_type)
  end::character varying as group_title
from keyed k join evidence e using (series_key)
cross join lateral (
  select k.series is not null or (k.author <> '' and k.volume_order is not null
    and (e.name is not null or e.numbered_volumes > 1)) as is_series
) identity;

create or replace function sora_v2.admin_catalogue_summary()
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if sora_v2.is_librarian() is not true then raise exception 'Librarian access required' using errcode='42501'; end if;
  return (select jsonb_build_object(
    'titles',(select count(distinct group_id) from sora_v2.admin_catalogue_members),
    'volumes',(select count(*) from sora_v2.books where archived_at is null),
    'unregistered',(select count(*) from sora_v2.books b where b.archived_at is null and not exists
      (select 1 from sora_v2.book_copies c where c.book_id=b.book_id)),
    'copies',count(*) filter (where b.archived_at is null and c.copy_status<>'Withdrawn'),
    'returns',count(*) filter (where b.archived_at is null and c.copy_status='In Return Cart'),
    'damaged',count(*) filter (where b.archived_at is null and c.copy_status='Damaged'),
    'genres',(select coalesce(jsonb_agg(genre order by genre),'[]'::jsonb) from (
      select distinct trim(tag) as genre from sora_v2.books b,
      lateral unnest(string_to_array(b.book_genre,',')) tag
      where b.archived_at is null and trim(tag)<>'' and trim(tag)!~* '^(series|franchise):') g),
    'shelves',(select coalesce(to_jsonb(array_agg(distinct shelf_location order by shelf_location)
      filter (where shelf_location is not null)),'[]'::jsonb) from sora_v2.book_copies c2
      join sora_v2.books b2 using(book_id) where b2.archived_at is null and c2.copy_status<>'Withdrawn')
  ) from sora_v2.book_copies c join sora_v2.books b using(book_id));
end; $$;

create or replace function sora_v2.admin_archived_books_page(p_query text default '', p_page integer default 1, p_size integer default 25)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare page_size integer := case when p_size in (25,50,100) then p_size else 25 end;
begin
  if sora_v2.is_librarian() is not true then raise exception 'Librarian access required' using errcode='42501'; end if;
  return (with matches as materialized (
    select b.book_id, b.title, b.isbn, b.volume_number, b.coverimage_url,
      trim(concat_ws(' ',a.author_firstname,a.author_lastname)) as author,
      (select count(*) from sora_v2.book_copies c where c.book_id=b.book_id) as copies
    from sora_v2.books b join sora_v2.authors a using (author_id)
    where b.archived_at is not null and
      (coalesce(trim(p_query),'')='' or concat_ws(' ',b.title,b.series_name,b.isbn,a.author_firstname,a.author_lastname) ilike '%' || trim(p_query) || '%')
  ), paged as (
    select * from matches order by lower(title),book_id limit page_size
      offset (greatest(coalesce(p_page,1),1)::bigint-1)*page_size
  ) select jsonb_build_object('count',(select count(*) from matches),
      'rows',coalesce(jsonb_agg(to_jsonb(paged) || jsonb_build_object('kind','archived','id',book_id::text)
        order by lower(title),book_id),'[]'::jsonb)) from paged);
end; $$;

create or replace function sora_v2.public_catalog_availability(book_ids integer[])
returns table(book_id integer, available_count bigint) language sql stable security definer set search_path = '' as $$
  select b.book_id, count(c.copy_id) filter (where c.copy_status='In-Shelf')
  from sora_v2.books b left join sora_v2.book_copies c using(book_id)
  where b.archived_at is null and b.book_id=any(book_ids)
  group by b.book_id;
$$;

-- Keep titles in a reader's own history without exposing archived books in the catalog.
create or replace function sora_v2.reader_book_activity()
returns jsonb language sql stable security definer set search_path = '' as $$
  with scans as (
    select s.session_id,l.copy_id,s.borrow_date,s.return_date,l.created_at as started_at
    from sora_v2.sessions s join sora_v2.session_activity_logs l on l.session_id=s.session_id
    where s.user_id=sora_v2.current_user_id() and l.action='KIOSK_BOOK_SCANNED' and l.copy_id is not null
    union all
    select s.session_id,s.copy_id,s.borrow_date,s.return_date,s.borrow_date
    from sora_v2.sessions s where s.user_id=sora_v2.current_user_id()
      and not exists(select 1 from sora_v2.session_activity_logs l
        where l.session_id=s.session_id and l.action='KIOSK_BOOK_SCANNED')
  ), activity as (
    select scans.*, c.book_id, b.title as book_title,
      coalesce((select l.created_at from sora_v2.session_activity_logs l
        where l.session_id=scans.session_id and l.copy_id=scans.copy_id
          and l.action='KIOSK_BOOK_RETURNED' order by l.log_id desc limit 1), scans.return_date) as finished_at
    from scans join sora_v2.book_copies c on c.copy_id=scans.copy_id
      join sora_v2.books b on b.book_id=c.book_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'session_id',session_id,'copy_id',copy_id,'book_id',book_id,'book_title',book_title,
    'started_at',started_at,'returned_at',finished_at,
    'total_reading_minutes',case when finished_at is null then null else
      greatest(0,floor(extract(epoch from finished_at-started_at)/60)::integer) end
  ) order by started_at), '[]'::jsonb) from activity;
$$;

create or replace function sora_v2.admin_remove_catalog_item(p_action text, p_book_id integer default null, p_copy_id integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare target_book sora_v2.books%rowtype; target_copy sora_v2.book_copies%rowtype;
begin
  if sora_v2.is_librarian() is not true then raise exception 'Librarian access required' using errcode='42501'; end if;
  if p_action not in ('archive','restore','delete_book','withdraw_copy','delete_copy') then raise exception 'Invalid catalog action'; end if;
  if p_action in ('archive','restore','delete_book') then
    select * into target_book from sora_v2.books where book_id=p_book_id for update;
    if not found then raise exception 'Book no longer exists'; end if;
    if p_action='archive' then
      if target_book.archived_at is not null then raise exception 'Book is already archived'; end if;
      if exists(select 1 from sora_v2.sessions s join sora_v2.book_copies c using(copy_id)
        where c.book_id=p_book_id and s.session_status<>'CLOSED') or
        exists(select 1 from sora_v2.book_copies where book_id=p_book_id and copy_status='With Reader') then
        raise exception 'Return active reading copies before archiving this volume'; end if;
      update sora_v2.books set archived_at=now() where book_id=p_book_id;
    elsif p_action='restore' then
      if target_book.archived_at is null then raise exception 'Book is already active'; end if;
      update sora_v2.books set archived_at=null where book_id=p_book_id;
    else
      if target_book.archived_at is null then raise exception 'Archive the volume before permanent deletion'; end if;
      if exists(select 1 from sora_v2.book_copies where book_id=p_book_id) then raise exception 'Remove or withdraw copies before deleting a catalog record'; end if;
      if exists(select 1 from sora_v2.session_activity_logs where book_id=p_book_id) then raise exception 'Historical activity prevents permanent deletion'; end if;
      delete from sora_v2.books where book_id=p_book_id;
    end if;
    return jsonb_build_object('book_id',p_book_id,'action',p_action);
  end if;
  select * into target_copy from sora_v2.book_copies where copy_id=p_copy_id for update;
  if not found then raise exception 'Physical copy no longer exists'; end if;
  if p_book_id is not null and target_copy.book_id<>p_book_id then raise exception 'Copy does not belong to this volume'; end if;
  if target_copy.copy_status='With Reader' or
     exists(select 1 from sora_v2.sessions where copy_id=p_copy_id and session_status<>'CLOSED') then
    raise exception 'Return this copy before removing it'; end if;
  if p_action='withdraw_copy' then
    if target_copy.copy_status='Withdrawn' then raise exception 'Copy is already withdrawn'; end if;
    update sora_v2.book_copies set copy_status='Withdrawn' where copy_id=p_copy_id;
  else
    if target_copy.copy_status<>'Withdrawn' then raise exception 'Withdraw the copy before permanent deletion'; end if;
    if exists(select 1 from sora_v2.sessions where copy_id=p_copy_id) or
       exists(select 1 from sora_v2.session_activity_logs where copy_id=p_copy_id) then
      raise exception 'Historical activity prevents permanent deletion'; end if;
    delete from sora_v2.book_copies where copy_id=p_copy_id;
  end if;
  return jsonb_build_object('book_id',target_copy.book_id,'copy_id',p_copy_id,'action',p_action);
exception when foreign_key_violation then
  raise exception 'Related historical records prevent permanent deletion';
end; $$;

revoke all on function sora_v2.admin_archived_books_page(text,integer,integer),
  sora_v2.admin_remove_catalog_item(text,integer,integer) from public,anon,authenticated;
grant execute on function sora_v2.admin_archived_books_page(text,integer,integer),
  sora_v2.admin_remove_catalog_item(text,integer,integer) to authenticated;
create index if not exists books_archived_page_idx on sora_v2.books (lower(title),book_id) where archived_at is not null;
create index if not exists books_active_catalog_idx on sora_v2.books (book_id) where archived_at is null;
notify pgrst, 'reload schema';
commit;
