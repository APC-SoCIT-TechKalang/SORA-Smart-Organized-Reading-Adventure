begin;

create or replace function sora_v2.guard_physical_edition_registration()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare edition_format text;
begin
  select lower(btrim(format)) into edition_format
  from sora_v2.books
  where book_id = new.book_id
  for share;
  if edition_format in ('digital', 'e-book', 'ebook', 'audiobook', 'audio') then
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

commit;
