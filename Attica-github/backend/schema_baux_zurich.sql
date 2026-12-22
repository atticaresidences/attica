-- Copie de la migration appliquée le 22.12.2026 dans le projet Zurich kgaqvahylwbijpmzkhpw
-- (nom de migration : baux_sous_site_location_schema). Déjà exécutée : NE PAS relancer.
create table if not exists public.baux_applications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  type text not null check (type in ('annuelle','mensuelle','parking')),
  status text not null default 'new' check (status in ('new','reviewing','accepted','rejected','archived')),
  applicant_name text, applicant_email text, applicant_phone text,
  data jsonb not null default '{}'::jsonb,
  files jsonb not null default '[]'::jsonb,
  notes text not null default ''
);
create index if not exists baux_applications_created_at_idx on public.baux_applications (created_at desc);
create index if not exists baux_applications_status_idx on public.baux_applications (status);
create index if not exists baux_applications_type_idx on public.baux_applications (type);
create table if not exists public.baux_admins (email text primary key check (email = lower(email)), created_at timestamptz not null default now());
alter table public.baux_admins enable row level security;
create or replace function public.is_baux_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.baux_admins b join auth.users u on lower(u.email) = b.email where u.id = auth.uid());
$$;
revoke all on function public.is_baux_admin() from public, anon;
grant execute on function public.is_baux_admin() to authenticated;
alter table public.baux_applications enable row level security;
create policy "baux admins read baux_applications" on public.baux_applications for select to authenticated using (public.is_baux_admin());
create policy "baux admins update baux_applications" on public.baux_applications for update to authenticated using (public.is_baux_admin()) with check (public.is_baux_admin());
create policy "baux admins delete baux_applications" on public.baux_applications for delete to authenticated using (public.is_baux_admin());
revoke all on public.baux_applications from anon;
revoke all on public.baux_admins from anon, authenticated;
insert into storage.buckets (id, name, public) values ('baux-applications', 'baux-applications', false) on conflict (id) do nothing;
create policy "baux admins read baux files" on storage.objects for select to authenticated using (bucket_id = 'baux-applications' and public.is_baux_admin());
create policy "baux admins delete baux files" on storage.objects for delete to authenticated using (bucket_id = 'baux-applications' and public.is_baux_admin());
insert into public.baux_admins (email) values ('info@atticaresidences.ch'), ('info@segurimmo.ch') on conflict do nothing;
