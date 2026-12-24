-- Run after the chat messages migration.
create table if not exists public.chat_read_states (
  request_id uuid not null references public.chat_requests(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_read_at timestamptz not null,
  primary key (request_id, user_id)
);
alter table public.chat_read_states enable row level security;
create policy "read own chat states" on public.chat_read_states
  for select to authenticated using (user_id = auth.uid());
grant select on public.chat_read_states to authenticated;

create or replace function public.chat_mark_read(p_request_id uuid, p_message_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare seen_at timestamptz;
begin
  if auth.uid() is null or not exists (
    select 1 from public.chat_requests r where r.id = p_request_id
      and r.state = 'accepted' and auth.uid() in (r.sender_id, r.recipient_id)
  ) then return; end if;
  select m.created_at into seen_at from public.chat_messages m
    where m.id = p_message_id and m.request_id = p_request_id;
  if seen_at is null then return; end if;
  insert into public.chat_read_states(request_id,user_id,last_read_at)
    values(p_request_id,auth.uid(),seen_at)
    on conflict (request_id,user_id) do update
      set last_read_at = greatest(chat_read_states.last_read_at, excluded.last_read_at);
end;
$$;
revoke all on function public.chat_mark_read(uuid,uuid) from public;
grant execute on function public.chat_mark_read(uuid,uuid) to authenticated;

create or replace function public.chat_unread_counts()
returns table(request_id uuid, unread_count bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  select r.id, count(m.id)
  from public.chat_requests r
  join public.chat_messages m on m.request_id = r.id and m.sender_id <> auth.uid()
  left join public.chat_read_states s on s.request_id = r.id and s.user_id = auth.uid()
  where auth.uid() is not null and r.state = 'accepted'
    and auth.uid() in (r.sender_id, r.recipient_id)
    and (s.last_read_at is null or m.created_at > s.last_read_at)
  group by r.id;
$$;
revoke all on function public.chat_unread_counts() from public;
grant execute on function public.chat_unread_counts() to authenticated;
