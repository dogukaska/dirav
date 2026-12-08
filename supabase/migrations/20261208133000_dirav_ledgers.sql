begin;

create table if not exists public.dirav_ledgers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  ledger jsonb not null,
  constraint dirav_ledger_shape check (
    jsonb_typeof(ledger) = 'object'
    and ledger @> '{"version":1}'::jsonb
    and coalesce(jsonb_typeof(ledger->'watched') = 'array', false)
    and coalesce(jsonb_typeof(ledger->'transactions') = 'array', false)
    and (not ledger ? 'deleted' or jsonb_typeof(ledger->'deleted') = 'array')
    and octet_length(ledger::text) <= 26214400
  )
);

alter table public.dirav_ledgers enable row level security;
revoke all on table public.dirav_ledgers from public, anon, authenticated;
grant select, insert, update on table public.dirav_ledgers to authenticated;

drop policy if exists "Dirav owners only" on public.dirav_ledgers;
create policy "Dirav owners only" on public.dirav_ledgers
  as restrictive for all to public
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "Dirav authenticated read" on public.dirav_ledgers;
create policy "Dirav authenticated read" on public.dirav_ledgers
  for select to authenticated using (true);

drop policy if exists "Dirav authenticated insert" on public.dirav_ledgers;
create policy "Dirav authenticated insert" on public.dirav_ledgers
  for insert to authenticated with check (true);

drop policy if exists "Dirav authenticated update" on public.dirav_ledgers;
create policy "Dirav authenticated update" on public.dirav_ledgers
  for update to authenticated using (true) with check (true);

notify pgrst, 'reload schema';

commit;
