-- REVIEW ONLY. Run in Supabase SQL Editor with an authorized administrator
-- after checking each physical edition. Do not run this file automatically.
-- Expected ISBNs and old values make each update conditional. A failed
-- precondition raises an error and rolls back all four changes.
begin;

do $$
declare changed integer;
begin
  update sora_v2.books set series_name = 'Boruto: Naruto Next Generations', volume_number = 3
  where book_id = 28 and isbn = '9781421598222' and book_type = 'Manga'
    and series_name is null and volume_number is null;
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'Boruto Volume 3 precondition failed'; end if;

  update sora_v2.books set author_id = 12
  where book_id = 13 and isbn = '9781612622774' and author_id = 13
    and series_name = 'Fairy Tail' and volume_number = 2;
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'Fairy Tail Volume 2 precondition failed'; end if;

  update sora_v2.books set volume_number = 1
  where book_id = 15 and isbn = '9781421587189' and series_name = 'Black Clover'
    and volume_number is null;
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'Black Clover Volume 1 precondition failed'; end if;

  update sora_v2.books set series_name = 'Black Clover', volume_number = 2
  where book_id = 16 and isbn = '9781421587196' and book_type = 'Manga'
    and series_name is null and volume_number is null and author_id = 14;
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'Black Clover Volume 2 precondition failed'; end if;
end $$;

-- Verify the four bibliographic rows before committing.
select book_id, isbn, series_name, volume_number, author_id
from sora_v2.books where book_id in (13, 15, 16, 28) order by book_id;

-- Change COMMIT to ROLLBACK to inspect without saving.
commit;

-- Separate rollback procedure, only if the above transaction committed and
-- no subsequent librarian edits have changed these fields:
-- begin;
-- update sora_v2.books set series_name = null, volume_number = null
--   where book_id = 28 and isbn = '9781421598222'
--     and series_name = 'Boruto: Naruto Next Generations' and volume_number = 3;
-- update sora_v2.books set author_id = 13
--   where book_id = 13 and isbn = '9781612622774' and author_id = 12;
-- update sora_v2.books set volume_number = null
--   where book_id = 15 and isbn = '9781421587189' and volume_number = 1;
-- update sora_v2.books set series_name = null, volume_number = null
--   where book_id = 16 and isbn = '9781421587196'
--     and series_name = 'Black Clover' and volume_number = 2;
-- commit;
