-- À exécuter dans le projet Supabase commun, après motamii_profiles.
begin;
create table if not exists public.chat_requests (
 id uuid primary key default gen_random_uuid(),
 sender_id uuid not null references auth.users(id) on delete cascade,
 recipient_id uuid not null references auth.users(id) on delete cascade,
 state text not null default 'pending' check (state in ('pending','accepted','declined')),
 created_at timestamptz not null default now(),
 check (sender_id <> recipient_id),
 unique(sender_id,recipient_id)
);
alter table public.chat_requests enable row level security;
revoke all on public.chat_requests from public, anon, authenticated;
grant select on public.chat_requests to authenticated;
create policy chat_requests_read on public.chat_requests for select to authenticated
 using (auth.uid() = sender_id or auth.uid() = recipient_id);
create or replace function public.chat_request_by_code(code uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); target uuid;
begin
 if me is null then raise exception 'Connexion requise'; end if;
 select user_id into target from public.motamii_profiles where share_code = code;
 if target is null then return 'not_found'; end if;
 if target = me then return 'self'; end if;
 if exists(select 1 from public.chat_requests where sender_id = target and recipient_id = me and state in ('pending','accepted')) then return 'incoming'; end if;
 insert into public.chat_requests(sender_id,recipient_id) values(me,target)
 on conflict(sender_id,recipient_id) do nothing;
 if found then return 'sent'; end if;
 return 'exists';
end; $$;
create or replace function public.chat_list_requests()
returns table(id uuid, sender_id uuid, recipient_id uuid, state text, other_name text, created_at timestamptz)
language sql security definer set search_path = '' as $$
 select r.id,r.sender_id,r.recipient_id,r.state,coalesce(nullif(p.display_name,''),'Compte Motamii'),r.created_at
 from public.chat_requests r left join public.motamii_profiles p
 on p.user_id = case when r.sender_id = auth.uid() then r.recipient_id else r.sender_id end
 where auth.uid() is not null and (r.sender_id = auth.uid() or r.recipient_id = auth.uid())
 order by r.created_at desc;
$$;
create or replace function public.chat_answer_request(request_id uuid, accept_request boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null or accept_request is null then return false; end if;
 update public.chat_requests set state = case when accept_request then 'accepted' else 'declined' end
 where id = request_id and recipient_id = auth.uid() and state = 'pending';
 return found;
end; $$;
revoke all on function public.chat_request_by_code(uuid), public.chat_list_requests(), public.chat_answer_request(uuid,boolean) from public, anon;
grant execute on function public.chat_request_by_code(uuid), public.chat_list_requests(), public.chat_answer_request(uuid,boolean) to authenticated;
commit;
