-- Apply after 044_bulk_edit_series.sql and the inventory migrations.
-- One RPC keeps catalogue and copy edits in the same database transaction.
begin;

create or replace function sora_v2.admin_bulk_catalogue_inventory_preview(
  p_book_ids integer[], p_inventory_changes jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  total_copies integer;
  protected_copies integer;
  missing_shelves integer;
  eligible_copies integer;
  selected_volumes integer;
  shelf_options text[];
begin
  if sora_v2.is_librarian() is not true then raise exception 'Librarian access required'; end if;
  if p_book_ids is null or cardinality(p_book_ids) < 1 or cardinality(p_book_ids) > 100
    or array_position(p_book_ids, null) is not null
    or (select count(distinct id) from unnest(p_book_ids) as id) <> cardinality(p_book_ids)
  then raise exception 'Select 1 to 100 distinct volumes'; end if;
  if p_inventory_changes is null or jsonb_typeof(p_inventory_changes) <> 'object'
    or exists (select 1 from jsonb_object_keys(p_inventory_changes) as key
               where key not in ('shelf_location','copy_status','condition_notes'))
  then raise exception 'Choose supported inventory fields'; end if;

  select count(*) into selected_volumes from sora_v2.books where book_id = any(p_book_ids);
  if selected_volumes <> cardinality(p_book_ids) then raise exception 'One or more selected volumes no longer exist'; end if;
  select coalesce(array_agg(distinct shelf_location order by shelf_location), array[]::text[])
    into shelf_options from sora_v2.book_copies where shelf_location is not null;

  select count(*),
    count(*) filter (where c.copy_status in ('With Reader','Withdrawn') or exists (
      select 1 from sora_v2.sessions s where s.return_date is null and s.session_status <> 'CLOSED'
        and (s.copy_id = c.copy_id or exists (
          select 1 from sora_v2.session_activity_logs l where l.session_id = s.session_id
            and l.copy_id = c.copy_id and l.action = 'KIOSK_BOOK_SCANNED')))),
    count(*) filter (where c.shelf_location is null),
    count(*) filter (where c.copy_status not in ('With Reader','Withdrawn')
      and not exists (select 1 from sora_v2.sessions s where s.return_date is null
        and s.session_status <> 'CLOSED' and (s.copy_id = c.copy_id or exists (
          select 1 from sora_v2.session_activity_logs l where l.session_id = s.session_id
            and l.copy_id = c.copy_id and l.action = 'KIOSK_BOOK_SCANNED')))
      and (p_inventory_changes ? 'shelf_location' or c.shelf_location is not null))
    into total_copies, protected_copies, missing_shelves, eligible_copies
  from sora_v2.book_copies c where c.book_id = any(p_book_ids);

  return jsonb_build_object('volumes', selected_volumes, 'copies', total_copies,
    'protected', protected_copies,
    'unassigned', case when p_inventory_changes ? 'shelf_location' then 0 else missing_shelves end,
    'eligible', case when p_inventory_changes = '{}'::jsonb then 0 else eligible_copies end,
    'shelves', shelf_options);
end;
$$;

create or replace function sora_v2.admin_bulk_edit_catalog_inventory(
  p_book_ids integer[], p_catalogue_changes jsonb, p_inventory_changes jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  preview jsonb;
  copy_row sora_v2.book_copies%rowtype;
  updated_volumes integer := 0;
  updated_copies integer := 0;
  next_shelf text;
  next_status text;
  next_notes text;
begin
  if sora_v2.is_librarian() is not true then raise exception 'Librarian access required'; end if;
  if p_catalogue_changes is null or jsonb_typeof(p_catalogue_changes) <> 'object'
    or p_inventory_changes is null or jsonb_typeof(p_inventory_changes) <> 'object'
    or (p_catalogue_changes = '{}'::jsonb and p_inventory_changes = '{}'::jsonb)
  then raise exception 'Select at least one field to update'; end if;

  -- Serialize overlapping bulk operations, then check current records again.
  perform 1 from sora_v2.books where book_id = any(p_book_ids) order by book_id for update;
  perform 1 from sora_v2.book_copies where book_id = any(p_book_ids) order by copy_id for update;
  preview := sora_v2.admin_bulk_catalogue_inventory_preview(p_book_ids, p_inventory_changes);
  if p_inventory_changes <> '{}'::jsonb then
    if (preview->>'copies')::integer = 0 then raise exception 'Selected volumes have no physical copies to update'; end if;
    if (preview->>'copies')::integer > 5000 then raise exception 'Select at most 5000 physical copies'; end if;
    if (preview->>'protected')::integer > 0 then raise exception 'Active reader loans or withdrawn copies prevent this bulk update'; end if;
    if (preview->>'unassigned')::integer > 0 then raise exception 'Select a destination shelf for copies without a shelf'; end if;
    if p_inventory_changes ? 'shelf_location' and
      (jsonb_typeof(p_inventory_changes->'shelf_location') is distinct from 'string' or
       not exists (select 1 from jsonb_array_elements_text(preview->'shelves') as existing_shelf(value)
         where existing_shelf.value = p_inventory_changes->>'shelf_location'))
    then raise exception 'Choose an existing shelf'; end if;
    if p_inventory_changes ? 'copy_status' and
      (jsonb_typeof(p_inventory_changes->'copy_status') is distinct from 'string' or
       nullif(btrim(p_inventory_changes->>'copy_status'), '') is null)
    then raise exception 'Choose a supported inventory status'; end if;
    if p_inventory_changes ? 'condition_notes' and
      (jsonb_typeof(p_inventory_changes->'condition_notes') is distinct from 'string' or
       length(p_inventory_changes->>'condition_notes') > 5000)
    then raise exception 'Condition notes must be 5000 characters or fewer'; end if;
  end if;

  if p_catalogue_changes <> '{}'::jsonb then
    updated_volumes := sora_v2.admin_bulk_edit_catalog(p_book_ids, p_catalogue_changes);
  end if;
  if p_inventory_changes <> '{}'::jsonb then
    for copy_row in select * from sora_v2.book_copies
      where book_id = any(p_book_ids) order by copy_id for update loop
      next_shelf := case when p_inventory_changes ? 'shelf_location'
        then p_inventory_changes->>'shelf_location' else copy_row.shelf_location end;
      next_status := case when p_inventory_changes ? 'copy_status'
        then p_inventory_changes->>'copy_status' else copy_row.copy_status end;
      next_notes := case when p_inventory_changes ? 'condition_notes'
        then p_inventory_changes->>'condition_notes' else copy_row.condition_notes end;
      perform sora_v2.admin_update_copy_location(copy_row.copy_id, next_shelf, next_status, next_notes, 0);
      -- The existing copy RPC trims notes. Preserve their exact stored value when
      -- the administrator did not select condition notes for this operation.
      if not (p_inventory_changes ? 'condition_notes') then
        update sora_v2.book_copies set condition_notes = copy_row.condition_notes
          where copy_id = copy_row.copy_id and condition_notes is distinct from copy_row.condition_notes;
      end if;
      updated_copies := updated_copies + 1;
    end loop;
  end if;
  return jsonb_build_object('volumes', updated_volumes, 'copies', updated_copies);
end;
$$;

revoke all on function sora_v2.admin_bulk_catalogue_inventory_preview(integer[],jsonb),
  sora_v2.admin_bulk_edit_catalog_inventory(integer[],jsonb,jsonb) from public, anon, authenticated;
grant execute on function sora_v2.admin_bulk_catalogue_inventory_preview(integer[],jsonb),
  sora_v2.admin_bulk_edit_catalog_inventory(integer[],jsonb,jsonb) to authenticated;
commit;
