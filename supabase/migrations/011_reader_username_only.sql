-- Legacy public schema: match the reader app's username-only account form.
begin;
revoke update on public.profiles from authenticated;
revoke update (username, first_name, last_name, birthday, bio, favorite_book_id)
  on public.profiles from authenticated;
grant update (username) on public.profiles to authenticated;
commit;
