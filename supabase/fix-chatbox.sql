begin;

create table if not exists public.chatbox_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null check (nickname in ('Zoshua', 'Top', 'Person 3')),
  body text not null check (char_length(body) <= 2000 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default now()
);

create index if not exists chatbox_messages_account_history
  on public.chatbox_messages (user_id, id desc);

alter table public.chatbox_messages enable row level security;
revoke all on public.chatbox_messages from public, anon, authenticated;
grant select, insert (user_id, nickname, body) on public.chatbox_messages to authenticated;

do $chat$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'chatbox_messages'
      and policyname = 'Read account chat'
  ) then
    create policy "Read account chat" on public.chatbox_messages for select to authenticated
      using (user_id = (select auth.uid()));
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'chatbox_messages'
      and policyname = 'Post to account chat'
  ) then
    create policy "Post to account chat" on public.chatbox_messages for insert to authenticated
      with check (user_id = (select auth.uid()));
  end if;

  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'chatbox_messages'
  ) then
    alter publication supabase_realtime add table public.chatbox_messages;
  end if;
end
$chat$;

commit;
