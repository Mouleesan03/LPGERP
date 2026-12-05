-- Product photos: one public image per product, stored in Supabase Storage.
-- Files live at product-images/<org_id>/<product_id>-<timestamp>.webp so every business has its own folder.

alter table public.products add column if not exists image_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- Anyone may view (bucket is public: product photos are not secret).
-- Only staff of the business that owns the folder may add, change or remove files.
create policy product_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and private.is_staff(((storage.foldername(name))[1])::uuid));
create policy product_images_update on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and private.is_staff(((storage.foldername(name))[1])::uuid));
create policy product_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and private.is_staff(((storage.foldername(name))[1])::uuid));
