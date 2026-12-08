-- OG Player Props: member accounts. Paste this whole file into Supabase > SQL Editor > New query, then press Run. Safe to run more than once.

-- One row per member. Stripe will fill in the plan fields later through a webhook.
create table if not exists public.members (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default now(),
  trial_ends_at timestamptz,                 -- optional app-side trial, if you ever want one without a card
  status text not null default 'none',       -- none | trialing | active | past_due | canceled (mirrors Stripe)
  plan text,                                 -- weekly | monthly
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  current_period_end timestamptz
);

-- Members can read only their own row and can't change it. Only the server (Stripe webhook) writes plan fields.
alter table public.members enable row level security;
drop policy if exists "members read own row" on public.members;
create policy "members read own row" on public.members for select using (auth.uid() = id);

-- Create a member row automatically when someone signs up.
create or replace function public.handle_new_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.members (id, email) values (new.id, new.email) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_member();

-- Lets a signed-in member delete their own account from inside the app (Apple requires this).
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
