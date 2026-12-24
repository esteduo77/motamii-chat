-- Après 202612240001_chat_requests.sql
begin;
create table if not exists public.chat_messages (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null references public.chat_requests(id) on delete cascade,
 sender_id uuid not null references auth.users(id) on delete cascade,
 body text not null check (char_length(btrim(body)) between 1 and 4000),
 created_at timestamptz not null default now()
);
create index if not exists chat_messages_history on public.chat_messages(request_id,created_at,id);
alter table public.chat_messages enable row level security;
revoke all on public.chat_messages from public, anon, authenticated;
grant select, insert on public.chat_messages to authenticated;
create policy chat_messages_read on public.chat_messages for select to authenticated
 using (exists(select 1 from public.chat_requests r where r.id = request_id and r.state = 'accepted' and (r.sender_id = auth.uid() or r.recipient_id = auth.uid())));
create policy chat_messages_send on public.chat_messages for insert to authenticated
 with check (sender_id = auth.uid() and exists(select 1 from public.chat_requests r where r.id = request_id and r.state = 'accepted' and (r.sender_id = auth.uid() or r.recipient_id = auth.uid())));
commit;
