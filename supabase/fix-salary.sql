create table if not exists public.salary_intervals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version bigint not null check (version > 0),
  state jsonb not null check (
    jsonb_typeof(state) = 'object'
    and state ?& array['month', 'round', 'recipients', 'payments']
    and jsonb_typeof(state->'recipients') = 'array'
    and jsonb_typeof(state->'payments') = 'array'
  )
);

alter table public.salary_intervals enable row level security;
grant select, insert, update on public.salary_intervals to authenticated;

drop policy if exists "Users can manage own salary intervals" on public.salary_intervals;
create policy "Users can manage own salary intervals"
on public.salary_intervals for all to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);
