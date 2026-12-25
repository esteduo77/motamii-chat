begin;
create table public.chat_attachments (
 id uuid primary key default gen_random_uuid(),
 direct_message_id uuid references public.chat_messages(id) on delete cascade,
 space_message_id uuid references public.chat_space_messages(id) on delete cascade,
 uploader_id uuid not null references auth.users(id) on delete cascade,
 object_path text not null unique,
 file_name text not null check (char_length(file_name) between 1 and 255),
 mime_type text not null,
 size_bytes bigint not null check (size_bytes between 1 and 10485760),
 created_at timestamptz not null default now(),
 check ((direct_message_id is null) <> (space_message_id is null)),
 check (object_path like uploader_id::text || '/%')
);
create index on public.chat_attachments(direct_message_id);
create index on public.chat_attachments(space_message_id);
alter table public.chat_attachments enable row level security;
revoke all on public.chat_attachments from anon, authenticated;
grant select,insert on public.chat_attachments to authenticated;
create policy attachment_read on public.chat_attachments for select to authenticated using (
 exists(select 1 from public.chat_messages m where m.id=direct_message_id)
 or exists(select 1 from public.chat_space_messages m where m.id=space_message_id)
);
create policy attachment_insert on public.chat_attachments for insert to authenticated with check (
 uploader_id=auth.uid() and (
 exists(select 1 from public.chat_messages m where m.id=direct_message_id and m.sender_id=auth.uid())
 or exists(select 1 from public.chat_space_messages m where m.id=space_message_id and m.sender_id=auth.uid())
 )
);
insert into storage.buckets(id,name,public,file_size_limit) values('chat-attachments','chat-attachments',false,10485760)
on conflict(id) do nothing;
create policy chat_attachment_upload on storage.objects for insert to authenticated with check (
 bucket_id='chat-attachments' and (storage.foldername(name))[1]=auth.uid()::text
);
create policy chat_attachment_download on storage.objects for select to authenticated using (
 bucket_id='chat-attachments' and exists(select 1 from public.chat_attachments a where a.object_path=name)
);
create policy chat_attachment_cleanup on storage.objects for delete to authenticated using (
 bucket_id='chat-attachments' and (storage.foldername(name))[1]=auth.uid()::text
);
commit;
