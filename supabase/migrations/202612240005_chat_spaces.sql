create table public.chat_spaces (
 id uuid primary key default gen_random_uuid(),
 name text not null check (char_length(name) between 1 and 80),
 image_url text,
 owner_id uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
create table public.chat_space_members (
 space_id uuid not null references public.chat_spaces(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 role text not null check (role in ('owner','admin','member')),
 primary key(space_id,user_id)
);
alter table public.chat_spaces enable row level security;
alter table public.chat_space_members enable row level security;
create function public.chat_is_space_member(p_space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.chat_space_members where space_id=p_space and user_id=auth.uid());
$$;
revoke all on function public.chat_is_space_member(uuid) from public;
grant execute on function public.chat_is_space_member(uuid) to authenticated;
create policy space_read on public.chat_spaces for select to authenticated using (public.chat_is_space_member(id));
create policy space_members_read on public.chat_space_members for select to authenticated using (public.chat_is_space_member(space_id));
grant select on public.chat_spaces, public.chat_space_members to authenticated;
create function public.chat_create_space(p_name text, p_image text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
 if auth.uid() is null or p_name is null or char_length(trim(p_name)) not between 1 and 80 then raise exception 'Nom invalide'; end if;
 if p_image is not null and (p_image !~ '^https://' or char_length(p_image)>2048) then raise exception 'Image invalide'; end if;
 insert into public.chat_spaces(name,image_url,owner_id) values(trim(p_name),p_image,auth.uid()) returning id into v_id;
 insert into public.chat_space_members(space_id,user_id,role) values(v_id,auth.uid(),'owner');
 return v_id;
end $$;
revoke all on function public.chat_create_space(text,text) from public;
grant execute on function public.chat_create_space(text,text) to authenticated;
