-- Apply after 045. Read-only grouping fix for restored editions with labelled production credits.
-- Creates/replaces functions and a view only. No tables, columns or book/copy/history updates.
begin;

create or replace function sora_v2.catalog_creator_identity(p_author text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select regexp_replace(btrim(case when p_author ~* '\s(&|and)\s' then lower(normalize(p_author,NFKC))
    else regexp_replace(lower(normalize(coalesce(p_author,''),NFKC)),
      '[^,;()]+\(\s*(translator|translation|letterer|lettering|editor|editing|colorist|colourist|cover artist)\s*\)', '', 'g')
    end, E',; \t\n\r'), '\s+', ' ', 'g');
$$;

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
), normalized as (
  select *, lower(trim(regexp_replace(normalize(coalesce(series,suffix[1],title), NFKC), '[^[:alnum:]]+', ' ', 'g'))) as normalized_series,
    lower(regexp_replace(trim(normalize(author,NFKC)), '\s+', ' ', 'g')) as normalized_author,
    sora_v2.catalog_creator_identity(author) as creator_identity,
    lower(trim(book_type)) as material_type from candidates
), keyed as (
  select n.*, jsonb_build_array(n.normalized_series,
    case when n.series is not null or exists (
      select 1 from normalized verified where verified.series is not null
        and verified.normalized_series=n.normalized_series and verified.material_type=n.material_type
        and (verified.creator_identity=n.creator_identity
          and n.creator_identity<>''
          or n.creator_identity=''
            and n.author ~* '\(\s*(translator|translation|letterer|lettering|editor|editing|colorist|colourist|cover artist)\s*\)')
    ) then 'verified' else 'inferred:' || n.normalized_author end,
    n.material_type)::text as series_key,
    coalesce(n.volume_number::numeric,n.suffix[2]::numeric) as volume_order from normalized n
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

create or replace function sora_v2.admin_catalogue_page(
  p_view text, p_query text default '', p_genre text default '', p_status text default '',
  p_condition text default '', p_shelf text default '', p_registered text default '',
  p_sort text default 'title', p_page integer default 1, p_size integer default 25,
  p_book integer default null
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  page_size integer := case when p_size in (25, 50, 100) then p_size else 25 end;
  page_offset bigint := (greatest(coalesce(p_page, 1), 1)::bigint - 1) * page_size;
  needle text := lower(trim(coalesce(p_query, '')));
begin
  if sora_v2.is_librarian() is not true then
    raise exception 'Librarian access required' using errcode = '42501';
  end if;
  if p_view is null or p_view not in ('catalog', 'inventory', 'attention') then
    raise exception 'Unknown catalog view';
  end if;

  return (
    with members as materialized (select * from sora_v2.admin_catalogue_members),
    registered as materialized (select distinct book_id from sora_v2.book_copies),
    books as materialized (
      select m.*, r.book_id is not null as has_copies,
        needle = '' or strpos(lower(concat_ws(' ', m.title, m.group_title, m.author, m.isbn,
          m.original_title, m.romanized_title, m.group_title || ' ' || m.volume_order,
          m.group_title || ' vol. ' || m.volume_order, m.group_title || ' volume ' || m.volume_order)), needle) > 0 as matches_text
      from members m left join registered r using (book_id)
      where (p_book is null or p_book = m.book_id)
        and (coalesce(p_genre, '') = '' or exists (
          select 1 from unnest(string_to_array(m.book_genre, ',')) tag where lower(trim(tag)) = lower(p_genre)))
        and (coalesce(p_registered, '') = '' or
          (p_registered = 'yes' and r.book_id is not null) or
          (p_registered = 'no' and r.book_id is null))
    ),
    matching_copies as materialized (
      select c.copy_id, c.book_id, c.barcode, c.copy_number, c.copy_status, c.shelf_location,
        case when p_view <> 'catalog' then c.condition_notes end as condition_notes
      from sora_v2.book_copies c join books b using (book_id)
      where (b.matches_text or strpos(lower(c.barcode), needle) > 0)
        and (coalesce(p_status, '') = '' or c.copy_status = p_status)
        and (coalesce(p_shelf, '') = '' or c.shelf_location = p_shelf or (p_shelf = 'unassigned' and c.shelf_location is null))
        and (coalesce(p_condition, '') = '' or
          (p_condition = 'noted' and nullif(trim(c.condition_notes), '') is not null) or
          (p_condition = 'blank' and nullif(trim(c.condition_notes), '') is null))
        and (p_view <> 'attention' or c.copy_status in ('Damaged', 'In Return Cart'))
    ),
    copy_matches as (select distinct book_id from matching_copies),
    matching_books as (
      select b.* from books b
      left join copy_matches c using (book_id)
      where (b.matches_text and coalesce(p_status, '') = '' and coalesce(p_shelf, '') = ''
        and coalesce(p_condition, '') = '')
        or c.book_id is not null
    ),
    group_matches as (
      select group_id from matching_books where p_view = 'catalog' group by group_id
    ),
    grouped as (
      select m.group_id,
        (array_agg(m.group_title order by m.volume_order nulls last, m.book_id))[1] as title,
        (array_agg(m.author order by (sora_v2.catalog_creator_identity(m.author)=''),
          m.volume_order nulls last, m.book_id))[1] as author,
        (array_agg(m.coverimage_url order by m.volume_order nulls last, m.book_id)
          filter (where nullif(trim(m.coverimage_url), '') is not null))[1] as cover,
        count(distinct coalesce(m.volume_order::text, 'unknown:' || m.book_id::text)) as volumes
      from members m join group_matches g using (group_id)
      group by m.group_id
    ),
    records as materialized (
      select g.group_id as id, g.title, g.author, 'group'::text as kind, to_jsonb(g) as payload
      from grouped g
      union all
      select c.copy_id::text, b.title, b.author, 'copy',
        to_jsonb(c) || jsonb_build_object('volume', b.volume_order)
      from matching_copies c join books b using (book_id)
      where p_view <> 'catalog'
      union all
      select b.book_id::text, b.title, b.author, 'unregistered',
        jsonb_build_object('book_id', b.book_id, 'group_id', b.group_id)
      from matching_books b
      where p_view = 'attention' and not b.has_copies
    ),
    page_rows as materialized (
      select * from records
      order by case when p_sort = 'author' then lower(author) end, lower(title), kind, id
      limit page_size offset page_offset
    ),
    status_counts as (
      select m.group_id, c.copy_status, count(*) as quantity
      from page_rows p join members m on p.kind = 'group' and m.group_id = p.id
      join sora_v2.book_copies c using (book_id)
      group by m.group_id, c.copy_status
    ),
    totals as (
      select group_id, sum(quantity) as copies, jsonb_object_agg(copy_status, quantity) as statuses
      from status_counts group by group_id
    )
    select jsonb_build_object(
      'count', (select count(*) from records),
      'rows', coalesce(jsonb_agg(p.payload || jsonb_build_object('id', p.id, 'kind', p.kind,
        'title', p.title, 'author', p.author, 'copies', coalesce(t.copies, 0),
        'statuses', coalesce(t.statuses, '{}'::jsonb))
        order by case when p_sort = 'author' then lower(p.author) end, lower(p.title), p.kind, p.id), '[]')
    ) from page_rows p left join totals t on t.group_id = p.id and p.kind = 'group'
  );
end;
$$;


notify pgrst, 'reload schema';
commit;
