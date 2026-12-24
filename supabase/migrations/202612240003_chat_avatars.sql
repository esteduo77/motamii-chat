-- Après les migrations 001 et 002.
begin;
create or replace function public.chat_list_contacts()
returns table(id uuid, sender_id uuid, recipient_id uuid, state text, other_name text, created_at timestamptz, other_avatar text)
language sql security definer set search_path = '' as $$
 select r.id,r.sender_id,r.recipient_id,r.state,coalesce(nullif(p.display_name,''),'Compte Motamii'),r.created_at,p.avatar_url
 from public.chat_requests r left join public.motamii_profiles p
 on p.user_id = case when r.sender_id = auth.uid() then r.recipient_id else r.sender_id end
 where auth.uid() is not null and (r.sender_id = auth.uid() or r.recipient_id = auth.uid())
 order by r.created_at desc;
$$;
revoke all on function public.chat_list_contacts() from public, anon;
grant execute on function public.chat_list_contacts() to authenticated;
commit;
