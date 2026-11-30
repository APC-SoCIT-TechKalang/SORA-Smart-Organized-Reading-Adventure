begin;

-- Fail rather than queue behind long-running inventory operations.
set local lock_timeout = '5s';

create or replace function sora_v2.is_nonphysical_edition_format(p_format text)
returns boolean language sql immutable set search_path = '' as $$
  select regexp_replace(lower(coalesce(p_format, '')), '[^a-z0-9]', '', 'g')
    ~ '^(digital|ebook|electronic(resource|book)?|epub[23]?|pdf|kindle|nook|kobo|mobi|azw3?|audiobook|audio|audible|mp3)(edition|format|file|ebook|audiobook)?$';
$$;

revoke all on function sora_v2.is_nonphysical_edition_format(text) from public, anon, authenticated;

create or replace function sora_v2.guard_physical_edition_registration()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare edition_format text;
begin
  if tg_op = 'UPDATE' then
    if new.book_id is not distinct from old.book_id then return new; end if;
  end if;
  select format into edition_format
  from sora_v2.books
  where book_id = new.book_id
  for share;
  if sora_v2.is_nonphysical_edition_format(edition_format) then
    raise exception 'This ISBN identifies a digital edition. Scan the ISBN printed on the physical book.';
  end if;
  return new;
end;
$$;

revoke all on function sora_v2.guard_physical_edition_registration() from public, anon, authenticated;

drop trigger if exists guard_physical_edition_registration on sora_v2.book_copies;
create trigger guard_physical_edition_registration
before insert or update of book_id on sora_v2.book_copies
for each row execute function sora_v2.guard_physical_edition_registration();

-- Preserve the existing RPC signatures, authorization and inventory behavior.
create or replace function sora_v2.admin_create_located_book(
  p_title text, p_author_firstname text, p_author_lastname text,
  p_book_type text, p_age_rating integer, p_genre text, p_isbn text,
  p_shelf_location text, p_barcode text,
  p_condition_notes text default null, p_cover_image_url text default null,
  p_metadata jsonb default '{}'::jsonb, p_needs_review boolean default false,
  p_acquisition_date date default current_date
) returns integer language plpgsql security definer set search_path = '' as $$
declare book integer; isbn_value text := upper(regexp_replace(coalesce(p_isbn,''),'[^0-9X]','','g')); new_copy integer;
  existing_format text;
begin
  if not sora_v2.is_librarian() then raise exception 'Librarian access required'; end if;
  if sora_v2.is_nonphysical_edition_format(p_metadata->>'format') then
    raise exception 'This ISBN identifies a digital edition. Scan the ISBN printed on the physical book.';
  end if;
  if not sora_v2.valid_isbn(isbn_value) then raise exception 'Enter a valid ISBN-10 or ISBN-13 checksum'; end if;
  if nullif(btrim(p_barcode),'') is null then raise exception 'Scan a unique physical-copy barcode'; end if;
  if p_shelf_location is null or p_shelf_location not in ('Shelf A1','Shelf A2','Shelf A3','Shelf A4','Shelf A5') then raise exception 'Select one of the five Main Reading Hall shelves'; end if;

  perform pg_advisory_xact_lock(hashtextextended(isbn_value,0));
  select book_id, format into book, existing_format from sora_v2.books where isbn = isbn_value for update;
  if sora_v2.is_nonphysical_edition_format(existing_format) then
    raise exception 'This ISBN identifies a digital edition. Scan the ISBN printed on the physical book.';
  end if;
  if book is null then
    book := sora_v2.admin_create_book(p_title,p_author_firstname,p_author_lastname,p_book_type,p_age_rating,p_genre,isbn_value);
  end if;

  update sora_v2.books set
    title=coalesce(nullif(btrim(p_title),''),title),
    original_title=coalesce(nullif(btrim(p_metadata->>'original_title'),''),original_title),
    romanized_title=coalesce(nullif(btrim(p_metadata->>'romanized_title'),''),romanized_title),
    contributors=coalesce(nullif(btrim(p_metadata->>'contributors'),''),contributors),
    series_name=coalesce(nullif(btrim(p_metadata->>'series_name'),''),series_name),
    volume_number=case when coalesce(p_metadata->>'volume_number','') ~ '^[0-9]+$' then (p_metadata->>'volume_number')::integer else volume_number end,
    publisher=coalesce(nullif(btrim(p_metadata->>'publisher'),''),publisher),
    imprint=coalesce(nullif(btrim(p_metadata->>'imprint'),''),imprint),
    publication_date=case when coalesce(p_metadata->>'publication_date','') ~ '^[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?$' then
      (case when length(p_metadata->>'publication_date')=4 then (p_metadata->>'publication_date')||'-01-01' when length(p_metadata->>'publication_date')=7 then (p_metadata->>'publication_date')||'-01' else p_metadata->>'publication_date' end)::date else publication_date end,
    format=coalesce(nullif(btrim(p_metadata->>'format'),''),format),
    book_type=coalesce(nullif(btrim(p_book_type),''),book_type),
    demographic=coalesce(nullif(btrim(p_metadata->>'demographic'),''),demographic),
    themes=coalesce(nullif(btrim(p_metadata->>'themes'),''),themes),
    age_rating=coalesce(p_age_rating,age_rating),
    book_genre=coalesce(nullif(btrim(p_genre),''),book_genre),
    book_description=coalesce(nullif(btrim(p_metadata->>'description'),''),book_description),
    coverimage_url=case when p_cover_image_url is null then coverimage_url else nullif(btrim(p_cover_image_url),'') end,
    metadata_sources=coalesce(p_metadata->'metadata_sources',metadata_sources),
    field_sources=coalesce(p_metadata->'field_sources',field_sources),
    needs_review=coalesce(p_needs_review,false)
  where book_id=book;

  select sora_v2.admin_add_located_copy(book,p_shelf_location,p_barcode,p_condition_notes) into new_copy;
  update sora_v2.book_copies set acquisition_date=coalesce(p_acquisition_date,current_date) where copy_id=new_copy;
  return book;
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
      if sora_v2.is_nonphysical_edition_format(entry->'metadata'->>'format') then
        raise exception 'This ISBN identifies a digital edition. Scan the ISBN printed on the physical book.';
      end if;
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

commit;
