-- Apply once after the catalogue migrations.
-- Keeps the existing integer column while standardizing it to the three UI brackets.
begin;
update sora_v2.books
set age_rating = case
  when age_rating >= 16 then 16
  when age_rating >= 13 then 13
  else 0
end
where age_rating not in (0, 13, 16);
commit;
