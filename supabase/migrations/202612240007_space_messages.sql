create table public.chat_space_messages (
 id uuid primary key default gen_random_uuid(),
 space_id uuid not null references public.chat_spaces(id) on delete cascade,
 sender_id uuid not null references auth.users(id),
 body text not null check (char_length(trim(body)) between 1 and 4000),
 created_at timestamptz not null default now()
);
create index on public.chat_space_messages(space_id,created_at desc,id desc);
create table public.chat_space_reads (
 space_id uuid not null references public.chat_spaces(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 last_read_at timestamptz not null,
 primary key(space_id,user_id)
);
alter table public.chat_space_messages enable row level security;
alter table public.chat_space_reads enable row level security;
create policy space_messages_read on public.chat_space_messages for select to authenticated using (public.chat_is_space_member(space_id));
create policy space_messages_send on public.chat_space_messages for insert to authenticated with check (sender_id=auth.uid() and public.chat_is_space_member(space_id));
grant select,insert on public.chat_space_messages to authenticated;
create function public.chat_space_history(p_space uuid)
returns table(id uuid,sender_id uuid,body text,created_at timestamptz,display_name text,avatar text)
language sql stable security definer set search_path = '' as $$
 select m.id,m.sender_id,m.body,m.created_at,coalesce(p.display_name,'Compte Motamii'),p.avatar_url::text
 from (select * from public.chat_space_messages where space_id=p_space and public.chat_is_space_member(p_space) order by created_at desc,id desc limit 100) m
 left join public.motamii_profiles p on p.user_id=m.sender_id
 order by m.created_at,m.id;
$$;
create function public.chat_space_mark_read(p_space uuid,p_message uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_time timestamptz;
begin
 if auth.uid() is null or not public.chat_is_space_member(p_space) then return; end if;
 select created_at into v_time from public.chat_space_messages where id=p_message and space_id=p_space;
 if v_time is null then return; end if;
 insert into public.chat_space_reads(space_id,user_id,last_read_at) values(p_space,auth.uid(),v_time)
 on conflict(space_id,user_id) do update set last_read_at=greatest(chat_space_reads.last_read_at,excluded.last_read_at);
end $$;
create function public.chat_space_unread()
returns table(space_id uuid, unread_count bigint)
language sql stable security definer set search_path = '' as $$
 select m.space_id,count(*) from public.chat_space_messages m
 left join public.chat_space_reads r on r.space_id=m.space_id and r.user_id=auth.uid()
 where public.chat_is_space_member(m.space_id) and m.sender_id<>auth.uid()
 and (r.last_read_at is null or m.created_at>r.last_read_at)
 group by m.space_id;
$$;
revoke all on function public.chat_space_history(uuid),public.chat_space_mark_read(uuid,uuid),public.chat_space_unread() from public;
grant execute on function public.chat_space_history(uuid),public.chat_space_mark_read(uuid,uuid),public.chat_space_unread() to authenticated;
