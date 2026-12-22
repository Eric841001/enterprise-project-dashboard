-- Estimates are separate from confirmed assignments and never modify them.
create table public.workload_estimates (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.resources(id),
  project_id uuid not null references public.projects(id),
  month date not null check (extract(day from month) = 1),
  estimated_hours numeric(7,2) not null check (estimated_hours >= 0),
  available_hours numeric(7,2) not null check (available_hours > 0),
  basis text not null check (length(trim(basis)) between 1 and 1000),
  source_reference text not null check (length(trim(source_reference)) between 1 and 500),
  updated_at timestamptz not null default now(),
  updated_by uuid not null default auth.uid() references auth.users(id),
  unique (resource_id, project_id, month),
  check (estimated_hours <= available_hours)
);
alter table public.workload_estimates enable row level security;
create policy estimates_read on public.workload_estimates for select to authenticated using (public.is_approved_user());
create policy estimates_insert on public.workload_estimates for insert to authenticated with check (public.is_approved_user() and public.current_role() in ('admin','manager') and updated_by = auth.uid());
create policy estimates_update on public.workload_estimates for update to authenticated using (public.is_approved_user() and public.current_role() in ('admin','manager')) with check (public.is_approved_user() and public.current_role() in ('admin','manager'));
create function public.touch_workload_estimate() returns trigger language plpgsql set search_path=public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
create trigger workload_estimates_touch before update on public.workload_estimates for each row execute function public.touch_workload_estimate();
grant select, insert, update on public.workload_estimates to authenticated;
revoke all on public.workload_estimates from anon;
