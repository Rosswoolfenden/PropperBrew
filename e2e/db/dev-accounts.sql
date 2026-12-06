-- For trying things out locally (not the e2e tests): an account with a shelf and a few weeks of
-- brews. Sign in as admin@admin.com with the password "admin". The password is set directly, so
-- it's shorter than the 8 characters sign-up asks for. Loaded by migrate.sh when DEV_ACCOUNTS is
-- true (compose.yaml's default); the e2e tests turn it off.

insert into auth.users
  (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data,
   raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
values ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000000ad', 'authenticated', 'authenticated',
        'admin@admin.com', extensions.crypt('admin', extensions.gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}', '{"full_name":"Admin"}', now() - interval '60 days', now(), '', '', '', '')
on conflict (id) do nothing;

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values ('00000000-0000-4000-8000-0000000000ad', '00000000-0000-4000-8000-0000000000ad',
        '{"sub":"00000000-0000-4000-8000-0000000000ad","email":"admin@admin.com","email_verified":true}', 'email', now(), now(), now())
on conflict do nothing;

update public.profiles set username = 'admin', display_name = 'Admin', bio = 'Testing every brew so you don''t have to.',
  default_grinder = 'Baratza Encore', default_brew_method = 'v60'
where id = '00000000-0000-4000-8000-0000000000ad';

-- The shelf: one at its peak, one still resting, one past it (and finished).
insert into public.shelf_entries (id, user_id, coffee_bean_id, roast_date, opened_date, finished_at, created_at) values
  ('00000000-0000-4000-8000-0000000ad001', '00000000-0000-4000-8000-0000000000ad', '00000000-0000-4000-8000-000000000201',
   current_date - 9, current_date - 4, null, now() - interval '8 days'),
  ('00000000-0000-4000-8000-0000000ad002', '00000000-0000-4000-8000-0000000000ad', '00000000-0000-4000-8000-000000000211',
   current_date - 3, null, null, now() - interval '2 days'),
  ('00000000-0000-4000-8000-0000000ad003', '00000000-0000-4000-8000-0000000000ad', '00000000-0000-4000-8000-000000000202',
   current_date - 34, current_date - 26, now() - interval '5 days', now() - interval '30 days')
on conflict (id) do nothing;

-- Brews, newest first: dialling in the El Diviso, the Kiambu before it ran out.
insert into public.brews (id, user_id, coffee_bean_id, shelf_entry_id, brew_method, coffee_dose_dg, water_weight_g,
  water_temp_c, grinder_model, grind_setting, total_brew_time_seconds, rating, notes, brewed_at) values
  ('00000000-0000-4000-8000-0000000ad101', '00000000-0000-4000-8000-0000000000ad', '00000000-0000-4000-8000-000000000201',
   '00000000-0000-4000-8000-0000000ad001', 'v60', 150, 250, 94, 'Baratza Encore', '17', 170, 5,
   'Nailed it. Rhubarb up front, hibiscus as it cools. Gentle pours, flat bed.', now() - interval '3 hours'),
  ('00000000-0000-4000-8000-0000000ad102', '00000000-0000-4000-8000-0000000000ad', '00000000-0000-4000-8000-000000000201',
   '00000000-0000-4000-8000-0000000ad001', 'v60', 150, 250, 94, 'Baratza Encore', '15', 205, 3,
   'Drew down slowly and tasted a bit dry. Go coarser.', now() - interval '1 day'),
  ('00000000-0000-4000-8000-0000000ad103', '00000000-0000-4000-8000-0000000000ad', '00000000-0000-4000-8000-000000000201',
   '00000000-0000-4000-8000-0000000ad001', 'aeropress', 170, 220, 88, 'Baratza Encore', '12', 135, 4,
   'Inverted, two-minute steep. Syrupy and sweet, less floral than the V60.', now() - interval '2 days'),
  ('00000000-0000-4000-8000-0000000ad104', '00000000-0000-4000-8000-0000000000ad', '00000000-0000-4000-8000-000000000201',
   '00000000-0000-4000-8000-0000000ad001', 'chemex', 300, 500, 95, 'Baratza Encore', '22', 270, 4,
   'Weekend batch for two. Clean and bright.', now() - interval '4 days'),
  ('00000000-0000-4000-8000-0000000ad105', '00000000-0000-4000-8000-0000000000ad', '00000000-0000-4000-8000-000000000202',
   '00000000-0000-4000-8000-0000000ad003', 'french_press', 300, 500, 96, 'Baratza Encore', '30', 240, 3,
   'Last of the bag. Still blackcurrant, but fading.', now() - interval '6 days'),
  ('00000000-0000-4000-8000-0000000ad106', '00000000-0000-4000-8000-0000000000ad', '00000000-0000-4000-8000-000000000202',
   '00000000-0000-4000-8000-0000000ad003', 'v60', 150, 250, 95, 'Baratza Encore', '16', 180, 5,
   'Tomato-y in the best way, then blackcurrant and a long finish.', now() - interval '12 days')
on conflict (id) do nothing;
