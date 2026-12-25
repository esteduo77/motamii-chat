begin;
create table public.chat_calls (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null references public.chat_requests(id) on delete cascade,
 caller_id uuid not null references auth.users(id),
 callee_id uuid not null references auth.users(id),
 mode text not null check(mode in ('audio','video')),
 state text not null default 'ringing' check(state in ('ringing','accepted','declined','ended')),
 created_at timestamptz not null default now()
);
create table public.chat_call_signals (
 id bigint generated always as identity primary key,
 call_id uuid not null references public.chat_calls(id) on delete cascade,
 sender_id uuid not null references auth.users(id),
 payload jsonb not null,
 created_at timestamptz not null default now()
);
create index on public.chat_calls(callee_id,created_at);
create index on public.chat_call_signals(call_id,id);
alter table public.chat_calls enable row level security;
alter table public.chat_call_signals enable row level security;
revoke all on public.chat_calls,public.chat_call_signals from anon,authenticated;
grant select on public.chat_calls,public.chat_call_signals to authenticated;
create policy call_read on public.chat_calls for select to authenticated using(auth.uid() in (caller_id,callee_id));
create policy signal_read on public.chat_call_signals for select to authenticated using (
 exists(select 1 from public.chat_calls c where c.id=call_id and auth.uid() in(c.caller_id,c.callee_id))
);
create function public.chat_call_start(p_request uuid,p_mode text) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_other uuid; v_id uuid;
begin
 if auth.uid() is null or p_mode not in ('audio','video') then raise exception 'Invalid call'; end if;
 select case when sender_id=auth.uid() then recipient_id else sender_id end into v_other
 from public.chat_requests where id=p_request and state='accepted' and auth.uid() in(sender_id,recipient_id);
 if v_other is null then raise exception 'Discussion unavailable'; end if;
 insert into public.chat_calls(request_id,caller_id,callee_id,mode) values(p_request,auth.uid(),v_other,p_mode) returning id into v_id;
 return v_id;
end $$;
create function public.chat_call_state(p_call uuid,p_state text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then return false; end if;
 update public.chat_calls set state=p_state where id=p_call and (
 (state='ringing' and callee_id=auth.uid() and p_state in ('accepted','declined') and created_at>now()-interval '90 seconds')
 or (state in ('ringing','accepted') and auth.uid() in(caller_id,callee_id) and p_state='ended')
 );
 return found;
end $$;
create function public.chat_call_signal(p_call uuid,p_payload jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.chat_calls where id=p_call and state='accepted' and auth.uid() in(caller_id,callee_id)) then raise exception 'Call unavailable'; end if;
 if octet_length(p_payload::text)>65536 then raise exception 'Signal too large'; end if;
 insert into public.chat_call_signals(call_id,sender_id,payload) values(p_call,auth.uid(),p_payload);
end $$;
revoke all on function public.chat_call_start(uuid,text),public.chat_call_state(uuid,text),public.chat_call_signal(uuid,jsonb) from public;
grant execute on function public.chat_call_start(uuid,text),public.chat_call_state(uuid,text),public.chat_call_signal(uuid,jsonb) to authenticated;
commit;
