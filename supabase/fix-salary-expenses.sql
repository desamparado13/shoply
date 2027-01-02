-- Run after fix-salary.sql. Configure a private per-account PIN as described in README.md.
begin;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists shoply_private;
revoke all on schema shoply_private from public, anon, authenticated;

create table if not exists shoply_private.expense_access (
  user_id uuid primary key references auth.users on delete cascade,
  pin_hash text not null,
  failures integer not null default 0,
  retry_at timestamptz
);

-- An entry with no name is a receipt for all items since the last receipt.
create table if not exists shoply_private.expense_events (
  user_id uuid not null references auth.users on delete cascade,
  seq bigint not null,
  name text check (name is null or length(btrim(name)) between 1 and 120),
  amount bigint not null check (amount >= 0 and (name is null or amount > 0)),
  month text not null,
  round integer not null check (round > 0),
  created_at timestamptz not null default now(),
  primary key (user_id, seq)
);
-- A dated opening balance can take the first turn without any salary payments.
-- Only private imports can set these fields. A receipt ends the priority.
alter table shoply_private.expense_events
  add column if not exists expense_date date,
  add column if not exists starts_turn boolean not null default false;
alter table shoply_private.expense_access enable row level security;
alter table shoply_private.expense_events enable row level security;
revoke all on shoply_private.expense_access, shoply_private.expense_events from public, anon, authenticated;

create or replace function public.read_salary_book()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'version', coalesce(s.version, 0), 'state', s.state,
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', e.name, 'amount', e.amount, 'month', e.month, 'round', e.round, 'createdAt', e.created_at,
        'expenseDate', e.expense_date, 'startsTurn', e.starts_turn
      ) order by e.seq)
      from shoply_private.expense_events e where e.user_id = u.id
    ), '[]'::jsonb)
  )
  from (select auth.uid() as id) u
  left join public.salary_intervals s on s.user_id = u.id
  where u.id is not null;
$$;

create or replace function public.write_salary_expense(
  p_version bigint, p_state jsonb, p_count bigint, p_name text, p_amount bigint, p_pin text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  previous public.salary_intervals%rowtype;
  access_row shoply_private.expense_access%rowtype;
  event_month text := p_state->>'month';
  event_round integer := (p_state->>'round')::integer;
  paid_total bigint;
  expenses_first boolean;
  event_time timestamptz := now();
begin
  if owner_id is null then raise exception 'Sign in to use Expenses.'; end if;
  select * into previous from public.salary_intervals where user_id = owner_id for update;
  if p_version is distinct from coalesce(previous.version, 0)
    or p_count is distinct from coalesce((select max(seq) from shoply_private.expense_events where user_id = owner_id), 0)
  then return '{"error":"conflict"}'; end if;

  if p_name is null then
    select * into access_row from shoply_private.expense_access where user_id = owner_id for update;
    if not found then return '{"error":"This account needs an Expenses passcode."}'; end if;
    if access_row.retry_at > now() then return '{"error":"Too many attempts. Try again in one minute."}'; end if;
    if p_pin is null or p_pin !~ '^[0-9]{4}$'
      or extensions.crypt(p_pin, access_row.pin_hash) is distinct from access_row.pin_hash then
      update shoply_private.expense_access set
        failures = (failures + 1) % 5,
        retry_at = case when failures >= 4 then now() + interval '1 minute' end
      where user_id = owner_id;
      return '{"error":"Incorrect passcode."}';
    end if;
    event_round := event_round - 1;
    select coalesce(sum(amount), 0), coalesce(bool_or(starts_turn), false) into paid_total, expenses_first
    from shoply_private.expense_events
    where user_id = owner_id and seq > coalesce((
      select max(seq) from shoply_private.expense_events where user_id = owner_id and name is null
    ), 0);
    if p_amount is distinct from paid_total or event_round is distinct from
      (case when previous.state->>'month' = event_month then (previous.state->>'round')::integer else 1 end)
    then return '{"error":"conflict"}'; end if;
    if not expenses_first and exists (
      select 1 from jsonb_array_elements(p_state->'recipients') r
      where r->>'id' <> 'expenses'
        and not exists (
          select 1 from jsonb_array_elements(p_state->'payments') p
          where p->>'recipientId' = r->>'id' and (p->>'round')::integer = event_round
        )
        and coalesce((select sum((p->>'amount')::bigint) from jsonb_array_elements(p_state->'payments') p
          where p->>'recipientId' = r->>'id'), 0) < coalesce((r->>'monthlyMax')::bigint, 9223372036854775807)
    ) then raise exception 'Pay the remaining recipients first.'; end if;
    update shoply_private.expense_access set failures = 0, retry_at = null where user_id = owner_id;
  else
    p_name := btrim(p_name);
    if p_amount not between 1 and 999999999999 or length(p_name) not between 1 and 120 then
      raise exception 'Enter an expense name and a positive amount.';
    end if;
  end if;

  -- Append the event and save the updated salary round in one transaction.
  if p_version = 0 then
    insert into public.salary_intervals(user_id, version, state) values (owner_id, 1, p_state);
  else
    update public.salary_intervals set version = version + 1, state = p_state where user_id = owner_id;
  end if;
  insert into shoply_private.expense_events(user_id, seq, name, amount, month, round, created_at)
  values (owner_id, p_count + 1, p_name, p_amount, event_month, event_round, event_time);
  return jsonb_build_object('event', jsonb_build_object(
    'name', p_name, 'amount', p_amount, 'month', event_month, 'round', event_round, 'createdAt', event_time
  ));
exception when unique_violation then return '{"error":"conflict"}';
end;
$$;

revoke all on function public.read_salary_book(), public.write_salary_expense(bigint,jsonb,bigint,text,bigint,text) from public, anon;
grant execute on function public.read_salary_book(), public.write_salary_expense(bigint,jsonb,bigint,text,bigint,text) to authenticated;
commit;
