begin;

alter table sora_v2.books add column if not exists alternative_titles text[] not null default '{}';

create or replace function sora_v2.normalize_alternative_titles(p_names text)
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(name order by position), '{}'::text[])
  from (
    select distinct on (lower(name)) name, position
    from (
      select btrim(regexp_replace(normalize(value, NFKC), '\s+', ' ', 'g')) as name, position
      from regexp_split_to_table(left(coalesce(p_names,''),4000), '[;\r\n]+') with ordinality as aliases(value,position)
    ) cleaned
    where char_length(name) between 1 and 160
    order by lower(name), position
  ) unique_names where position <= 24;
$$;

create or replace function sora_v2.admin_create_book(
  p_title text,
  p_author_firstname text,
  p_author_lastname text,
  p_book_type text,
  p_age_rating integer,
  p_genre text default 'General',
  p_isbn text default null
)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_author_id integer;
  new_book_id integer;
begin
  if not sora_v2.is_librarian() then raise exception 'Librarian access required'; end if;
  if nullif(btrim(p_title), '') is null
    or nullif(btrim(p_author_firstname), '') is null
    or p_book_type not in ('Manga', 'Light Novel', 'Adult Manga')
    or p_age_rating is null or p_age_rating < 0 then
    raise exception 'Invalid book details';
  end if;
  select a.author_id into v_author_id from sora_v2.authors a
  where a.author_firstname = btrim(p_author_firstname)
    and a.author_lastname = btrim(coalesce(p_author_lastname,''))
  order by a.author_id limit 1;
  if v_author_id is null then
    insert into sora_v2.authors(author_firstname, author_lastname)
    values (btrim(p_author_firstname), btrim(coalesce(p_author_lastname,'')))
    returning author_id into v_author_id;
  end if;
  insert into sora_v2.books(author_id, title, book_type, age_rating,
    book_genre, isbn)
  values (v_author_id, btrim(p_title), p_book_type, p_age_rating,
    left(coalesce(nullif(btrim(p_genre), ''), 'General'), 100),
    nullif(left(btrim(p_isbn), 50), ''))
  returning book_id into new_book_id;
  return new_book_id;
end;
$$;

create or replace function sora_v2.admin_register_books(p_entries jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  entry jsonb;
  results jsonb := '[]'::jsonb;
  row_number integer := 0;
  isbn_value text;
  book integer;
  copy integer;
  next_number integer;
  barcode_value text;
  author_parts text[];
  title_value text;
  shelf_value text;
  age_value integer;
begin
  if not sora_v2.is_librarian() then raise exception 'Librarian access required'; end if;
  if coalesce(jsonb_typeof(p_entries),'null') <> 'array' then
    raise exception 'Enter a list of physical copies';
  end if;
  if jsonb_array_length(p_entries) not between 1 and 100 then
    raise exception 'Enter between 1 and 100 physical copies';
  end if;

  for entry in select value from jsonb_array_elements(p_entries) loop
    row_number := row_number + 1;
    begin
      if jsonb_typeof(entry) <> 'object' then raise exception 'Book details are required'; end if;
      isbn_value := upper(regexp_replace(coalesce(entry->>'isbn',''),'[ -]','','g'));
      if coalesce(entry->>'isbn','') !~ '^[0-9Xx -]+$' or not sora_v2.valid_isbn(isbn_value) then
        raise exception 'Enter a valid ISBN-10 or ISBN-13';
      end if;
      shelf_value := nullif(btrim(entry->>'shelf_location'),'');
      if shelf_value is null or shelf_value not in ('Shelf A1','Shelf A2','Shelf A3','Shelf A4','Shelf A5') then
        raise exception 'Select a Main Reading Hall shelf';
      end if;

      perform pg_advisory_xact_lock(hashtextextended(isbn_value,0));
      select b.book_id into book from sora_v2.books b where b.isbn = isbn_value for update;
      if book is null then
        title_value := nullif(btrim(entry->>'title'),'');
        author_parts := regexp_split_to_array(btrim(coalesce(entry->>'author','')), '\s+');
        if title_value is null then raise exception 'Title is required'; end if;
        if nullif(author_parts[1], '') is null then raise exception 'Enter the credited author name'; end if;
        if nullif(btrim(entry->>'genre'),'') is null then raise exception 'Genre is required'; end if;
        if coalesce(entry->>'age_rating','') !~ '^[0-9]+$' then raise exception 'Age rating is required'; end if;
        age_value := (entry->>'age_rating')::integer;
        if coalesce(entry->>'book_type','') not in ('Manga','Light Novel','Adult Manga') then
          raise exception 'Choose Manga, Light Novel, or Adult Manga';
        end if;
        barcode_value := isbn_value;
        book := sora_v2.admin_create_located_book(
          title_value, author_parts[1], coalesce(array_to_string(author_parts[2:array_length(author_parts,1)],' '),''),
          entry->>'book_type', age_value, entry->>'genre', isbn_value, shelf_value,
          barcode_value, nullif(btrim(entry->>'condition_notes'),''),
          nullif(btrim(entry->>'cover_image_url'),''), coalesce(entry->'metadata','{}'::jsonb),
          coalesce((entry->>'needs_review')::boolean,false),
          coalesce((entry->>'acquisition_date')::date,current_date)
        );
        update sora_v2.books set alternative_titles = sora_v2.normalize_alternative_titles(entry->'metadata'->>'alternative_titles') where book_id = book;
        next_number := 1;
        select c.copy_id into copy from sora_v2.book_copies c where c.barcode = barcode_value;
      else
        select coalesce(max(c.copy_number),0)+1 into next_number
        from sora_v2.book_copies c where c.book_id = book;
        barcode_value := isbn_value || '-' || (next_number - 1);
        copy := sora_v2.admin_add_located_copy(
          book, shelf_value, barcode_value, nullif(btrim(entry->>'condition_notes'),'')
        );
        update sora_v2.book_copies set acquisition_date = coalesce((entry->>'acquisition_date')::date,current_date)
        where copy_id = copy;
      end if;
      results := results || jsonb_build_array(jsonb_build_object(
        'book_id',book,'copy_id',copy,'copy_number',next_number,
        'barcode',barcode_value,'title',(select b.title from sora_v2.books b where b.book_id = book)
      ));
    exception when others then
      raise exception 'Row %: %', row_number, sqlerrm;
    end;
  end loop;
  return results;
end;
$$;

create or replace function sora_v2.admin_update_catalog_entry(p_book_id integer, p_metadata jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_author_id integer; v_isbn text := upper(regexp_replace(coalesce(p_metadata->>'isbn',''),'[^0-9X]','','g'));
begin
  if not sora_v2.is_librarian() then raise exception 'Librarian access required'; end if;
  if nullif(btrim(p_metadata->>'title'),'') is null then raise exception 'Title is required'; end if;
  if nullif(btrim(p_metadata->>'author_firstname'),'') is null then raise exception 'Author name is required'; end if;
  if coalesce(p_metadata->>'age_rating','') !~ '^[0-9]+$' then raise exception 'Minimum age must be a whole number'; end if;
  if v_isbn <> '' and not sora_v2.valid_isbn(v_isbn) then raise exception 'Enter a valid ISBN-10 or ISBN-13 checksum'; end if;
  select author_id into v_author_id from sora_v2.authors where lower(author_firstname)=lower(btrim(p_metadata->>'author_firstname')) and lower(author_lastname)=lower(btrim(coalesce(p_metadata->>'author_lastname',''))) order by author_id limit 1;
  if v_author_id is null then insert into sora_v2.authors(author_firstname,author_lastname) values (btrim(p_metadata->>'author_firstname'),btrim(coalesce(p_metadata->>'author_lastname',''))) returning author_id into v_author_id; end if;
  update sora_v2.books set alternative_titles=case when p_metadata ? 'alternative_titles' then sora_v2.normalize_alternative_titles(p_metadata->>'alternative_titles') else alternative_titles end, contributors=case when p_metadata ? 'contributors' then nullif(btrim(p_metadata->>'contributors'),'') else contributors end, author_id=v_author_id, series_name=case when p_metadata ? 'series_name' then nullif(btrim(p_metadata->>'series_name'),'') else series_name end, title=btrim(p_metadata->>'title'), original_title=nullif(btrim(p_metadata->>'original_title'),''), romanized_title=nullif(btrim(p_metadata->>'romanized_title'),''), isbn=nullif(v_isbn,''), volume_number=case when coalesce(p_metadata->>'volume_number','') ~ '^[0-9]+$' then (p_metadata->>'volume_number')::integer else null end, publisher=nullif(btrim(p_metadata->>'publisher'),''), publication_date=nullif(p_metadata->>'publication_date','')::date, imprint=nullif(btrim(p_metadata->>'imprint'),''), book_type=coalesce(nullif(btrim(p_metadata->>'book_type'),''),book_type), age_rating=(p_metadata->>'age_rating')::integer, book_genre=coalesce(nullif(btrim(p_metadata->>'genre'),''),'General'), demographic=nullif(btrim(p_metadata->>'demographic'),''), themes=nullif(btrim(p_metadata->>'themes'),''), book_description=nullif(btrim(p_metadata->>'description'),''), coverimage_url=nullif(btrim(p_metadata->>'cover_image_url'),'') where book_id=p_book_id;
  if not found then raise exception 'Book not found'; end if;
end;
$$;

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
          m.original_title, m.romanized_title, array_to_string(edition.alternative_titles, ' '), m.group_title || ' ' || m.volume_order,
          m.group_title || ' vol. ' || m.volume_order, m.group_title || ' volume ' || m.volume_order)), needle) > 0 as matches_text
      from members m join sora_v2.books edition using (book_id) left join registered r using (book_id)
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
