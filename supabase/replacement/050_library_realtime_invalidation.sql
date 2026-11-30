-- Optional deployment prerequisite. Apply only after explicit approval.
-- Public invalidation carries a revision only, never reader or inventory data.
begin;
create table if not exists sora_v2.library_data_revision (
  id boolean primary key default true check (id),
  revision bigint not null default 0
);
insert into sora_v2.library_data_revision(id) values(true) on conflict do nothing;
alter table sora_v2.library_data_revision enable row level security;
drop policy if exists "Read library revision" on sora_v2.library_data_revision;
create policy "Read library revision" on sora_v2.library_data_revision for select to anon, authenticated using(true);
grant select on sora_v2.library_data_revision to anon, authenticated;
revoke insert, update, delete on sora_v2.library_data_revision from anon, authenticated;
create or replace function sora_v2.invalidate_library_data()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update sora_v2.library_data_revision set revision=revision+1 where id=true;
  return null;
end;
$$;
revoke all on function sora_v2.invalidate_library_data() from public, anon, authenticated;
do $$
declare target text;
begin
  foreach target in array array['books','book_copies','sessions','seats','users','quests','user_quests'] loop
    execute format('drop trigger if exists library_data_changed on sora_v2.%I', target);
    execute format('create trigger library_data_changed after insert or update or delete on sora_v2.%I for each statement execute function sora_v2.invalidate_library_data()', target);
  end loop;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='sora_v2' and tablename='library_data_revision') then
    alter publication supabase_realtime add table sora_v2.library_data_revision;
  end if;
end;
$$;
commit;
