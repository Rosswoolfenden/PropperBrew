-- People who sign up with Google or Apple: their name comes from the provider, as `full_name` or
-- `name` depending on the provider. Otherwise as before.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, username, display_name, account_type)
  values (
    new.id,
    lower(regexp_replace(split_part(coalesce(new.email, 'brewer'), '@', 1), '[^a-zA-Z0-9_]', '', 'g'))
      || '_' || substr(replace(new.id::text, '-', ''), 1, 6),
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
      split_part(coalesce(new.email, ''), '@', 1)
    ),
    case when new.raw_user_meta_data ->> 'account_type' = 'business'
      then 'business'::public.account_type
      else 'consumer'::public.account_type
    end
  );
  return new;
end;
$$;
