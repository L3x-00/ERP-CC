create table public.preferencias_taller (
  id boolean primary key default true check (id),
  plan boolean not null default true,
  responsable boolean not null default true,
  siguiente boolean not null default true,
  anticipar boolean not null default true,
  version integer not null default 1 check(version > 0),
  modificado_por uuid references public.usuarios(id) on delete set null,
  modificado_en timestamptz not null default now()
);
alter table public.preferencias_taller enable row level security;
revoke all on public.preferencias_taller from public,anon,authenticated,service_role;
grant select,update on public.preferencias_taller to service_role;
insert into public.preferencias_taller default values;

create or replace function privado.anticipar_promesas() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select anticipar from public.preferencias_taller where id),false)
$$;
revoke all on function privado.anticipar_promesas() from public,anon,authenticated;
