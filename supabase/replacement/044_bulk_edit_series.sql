-- Apply once in Supabase SQL Editor after the existing catalogue migrations.
-- Updates only explicitly supplied fields for existing volume records.
begin;

create or replace function sora_v2.admin_bulk_edit_catalog(p_book_ids integer[], p_changes jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  affected integer;
  allowed text[] := array['series_name','age_rating','book_description','book_genre','demographic','themes','publisher','imprint','book_type'];
begin
  if sora_v2.is_librarian() is not true then raise exception 'Librarian access required'; end if;
  if p_book_ids is null or cardinality(p_book_ids) < 1 or cardinality(p_book_ids) > 100
    or array_position(p_book_ids, null) is not null
    or (select count(distinct id) from unnest(p_book_ids) as id) <> cardinality(p_book_ids)
  then raise exception 'Select 1 to 100 distinct volumes'; end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb
    or exists (select 1 from jsonb_object_keys(p_changes) as key where key <> all(allowed))
  then raise exception 'Choose at least one supported field'; end if;
  if p_changes ? 'age_rating' and (jsonb_typeof(p_changes->'age_rating') <> 'number'
    or (p_changes->>'age_rating') !~ '^[0-9]+$'
    or (p_changes->>'age_rating')::numeric > 120)
  then raise exception 'Minimum age must be a whole number from 0 to 120'; end if;
  if exists (select 1 from jsonb_each(p_changes) as field where field.key <> 'age_rating'
    and (jsonb_typeof(field.value) <> 'string' or length(field.value #>> '{}') > 5000))
  then raise exception 'Text fields must be strings of 5000 characters or fewer'; end if;
  if p_changes ? 'book_type' and btrim(p_changes->>'book_type') = ''
  then raise exception 'Book type cannot be empty'; end if;
  if p_changes ? 'book_type' and btrim(p_changes->>'book_type') not in ('Manga','Light Novel','Adult Manga')
  then raise exception 'Choose a valid book type'; end if;
  if p_changes ? 'book_genre' and length(p_changes->>'book_genre') > 100
  then raise exception 'Genre must be 100 characters or fewer'; end if;

  update sora_v2.books b set
    series_name = case when p_changes ? 'series_name' then nullif(btrim(p_changes->>'series_name'),'') else b.series_name end,
    age_rating = case when p_changes ? 'age_rating' then (p_changes->>'age_rating')::integer else b.age_rating end,
    book_description = case when p_changes ? 'book_description' then nullif(btrim(p_changes->>'book_description'),'') else b.book_description end,
    book_genre = case when p_changes ? 'book_genre' then coalesce(nullif(btrim(p_changes->>'book_genre'),''),'General') else b.book_genre end,
    demographic = case when p_changes ? 'demographic' then nullif(btrim(p_changes->>'demographic'),'') else b.demographic end,
    themes = case when p_changes ? 'themes' then nullif(btrim(p_changes->>'themes'),'') else b.themes end,
    publisher = case when p_changes ? 'publisher' then nullif(btrim(p_changes->>'publisher'),'') else b.publisher end,
    imprint = case when p_changes ? 'imprint' then nullif(btrim(p_changes->>'imprint'),'') else b.imprint end,
    book_type = case when p_changes ? 'book_type' then btrim(p_changes->>'book_type') else b.book_type end
  where b.book_id = any(p_book_ids);
  get diagnostics affected = row_count;
  if affected <> cardinality(p_book_ids) then raise exception 'One or more selected volumes no longer exist'; end if;
  return affected;
end;
$$;

revoke all on function sora_v2.admin_bulk_edit_catalog(integer[],jsonb) from public, anon, authenticated;
grant execute on function sora_v2.admin_bulk_edit_catalog(integer[],jsonb) to authenticated;
commit;
