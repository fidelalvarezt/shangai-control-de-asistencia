-- Horario propio por colaborador, vacaciones y faltas justificadas (con foto).
-- Solo agrega cosas: no borra ni cambia datos existentes.

-- Horario propio (sustituye al de su sucursal si horario_propio = true)
alter table public.perfiles add column if not exists horario_propio boolean not null default false;
alter table public.perfiles add column if not exists hora_entrada_propia time;
alter table public.perfiles add column if not exists hora_salida_propia time;
alter table public.perfiles add column if not exists horas_jornada_propia numeric;
alter table public.perfiles add column if not exists usa_comida_propia boolean not null default false;
alter table public.perfiles add column if not exists minutos_comida_propia integer not null default 60;
-- Dias que trabaja: 0 = domingo ... 6 = sabado (por omision lunes a sabado)
alter table public.perfiles add column if not exists dias_laborales smallint[] not null default '{1,2,3,4,5,6}';

-- Quien puede administrar a un empleado: admin/superadmin, o el encargado de su sucursal
create or replace function public.puede_gestionar_empleado(emp uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select es_admin()
    or coalesce((select es_encargado_de(p.sucursal_id) from perfiles p where p.id = emp and p.rol = 'tecnico'), false)
$$;
grant execute on function public.puede_gestionar_empleado(uuid) to authenticated, service_role;

-- Vacaciones y faltas justificadas
create table if not exists public.ausencias (
  id uuid primary key default gen_random_uuid(),
  tecnico_id uuid not null references public.perfiles(id) on delete cascade,
  tipo text not null check (tipo in ('vacaciones', 'justificada')),
  desde date not null,
  hasta date not null,
  motivo text,
  foto_path text,
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now(),
  check (hasta >= desde)
);
create index if not exists ausencias_tecnico_fechas on public.ausencias (tecnico_id, desde, hasta);
alter table public.ausencias enable row level security;
grant select, insert, update, delete on public.ausencias to authenticated, service_role;

create policy ausencias_select on public.ausencias for select using (puede_ver_empleado(tecnico_id));
create policy ausencias_insert on public.ausencias for insert with check (puede_gestionar_empleado(tecnico_id));
create policy ausencias_update on public.ausencias for update using (puede_gestionar_empleado(tecnico_id)) with check (puede_gestionar_empleado(tecnico_id));
create policy ausencias_delete on public.ausencias for delete using (puede_gestionar_empleado(tecnico_id));

-- Fotos de justificantes (privadas). Ruta: <tecnico_id>/<archivo>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('justificantes', 'justificantes', false, 8388608, array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'])
on conflict (id) do nothing;

create policy justificantes_select on storage.objects for select to authenticated
  using (bucket_id = 'justificantes' and public.puede_ver_empleado(((storage.foldername(name))[1])::uuid));
create policy justificantes_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'justificantes' and public.puede_gestionar_empleado(((storage.foldername(name))[1])::uuid));
create policy justificantes_delete on storage.objects for delete to authenticated
  using (bucket_id = 'justificantes' and public.puede_gestionar_empleado(((storage.foldername(name))[1])::uuid));

-- Las checadas guardan el horario de ESE dia: ahora respeta el horario propio.
create or replace function public.registros_forzar_hora()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_suc record;
  v_perfil_suc uuid;
  v_dist double precision;
  v_prec double precision;
  v_hay boolean := false;
  v_ok boolean := false;
  v_dudoso boolean := false;
  v_motivos text[] := '{}';
  v_general record;
  v_asignada record;
  v_perfil record;
begin
  if auth.uid() is null then
    return new;
  end if;

  new.ts_servidor := now();
  new.sin_internet := (new.origen = 'offline');
  if new.origen = 'offline' then
    if new.ts_dispositivo is not null
       and new.ts_dispositivo <= now() + interval '2 minutes'
       and new.ts_dispositivo >= now() - interval '4 hours' then
      new.ts_servidor := least(new.ts_dispositivo, now());
    else
      v_motivos := array_append(v_motivos, 'Hora del celular no valida'::text);
    end if;
  end if;

  select sucursal_id, horario_propio, hora_entrada_propia, horas_jornada_propia, usa_comida_propia
    into v_perfil from perfiles where id = new.tecnico_id;
  v_perfil_suc := v_perfil.sucursal_id;
  select hora_entrada, horas_jornada into v_general from configuracion_empresa where id = 1;
  new.sucursal_id := v_perfil_suc;
  new.hora_entrada_turno := v_general.hora_entrada;
  new.horas_jornada_turno := coalesce(v_general.horas_jornada, 8);
  new.usa_comida_turno := false;
  if v_perfil_suc is not null then
    select hora_entrada, horas_jornada, usa_comida into v_asignada from sucursales where id = v_perfil_suc;
    if found then
      new.hora_entrada_turno := coalesce(v_asignada.hora_entrada, v_general.hora_entrada);
      new.horas_jornada_turno := coalesce(v_asignada.horas_jornada, v_general.horas_jornada, 8);
      new.usa_comida_turno := coalesce(v_asignada.usa_comida, false);
    end if;
  end if;
  if coalesce(v_perfil.horario_propio, false) and v_perfil.hora_entrada_propia is not null then
    new.hora_entrada_turno := v_perfil.hora_entrada_propia;
    new.horas_jornada_turno := coalesce(v_perfil.horas_jornada_propia, new.horas_jornada_turno);
    new.usa_comida_turno := coalesce(v_perfil.usa_comida_propia, false);
  end if;

  if new.tipo in ('entrada', 'salida') then
    v_prec := coalesce(new.precision_m, 0);
    for v_suc in
      select lat, lng, coalesce(radio_gps_m, 9) as radio from sucursales
      where activa and lat is not null and lng is not null
        and (v_perfil_suc is null or id = v_perfil_suc)
    loop
      v_hay := true;
      if new.lat is not null and new.lng is not null then
        v_dist := 2 * 6371000 * asin(sqrt(
          power(sin(radians(new.lat - v_suc.lat) / 2), 2) +
          cos(radians(v_suc.lat)) * cos(radians(new.lat)) *
          power(sin(radians(new.lng - v_suc.lng) / 2), 2)));
        if v_dist <= v_suc.radio + least(v_prec, 25) then
          v_ok := true;
        elsif v_prec > 25 and v_prec <= 200 and v_dist <= v_suc.radio + v_prec then
          v_dudoso := true;
        end if;
      end if;
    end loop;

    if new.ubicacion_simulada then
      new.fuera_sucursal := true;
      v_motivos := array_append(v_motivos, 'Ubicacion simulada'::text);
    elsif v_hay and not v_ok then
      if v_dudoso then
        v_motivos := array_append(v_motivos, 'GPS impreciso'::text);
      else
        new.fuera_sucursal := true;
      end if;
    end if;
    if new.fuera_sucursal then
      new.nota := case when new.nota is null or new.nota = '' then 'FUERA DE SUCURSAL'
                       when new.nota like '%FUERA DE SUCURSAL%' then new.nota
                       else new.nota || ' · FUERA DE SUCURSAL' end;
    end if;
  end if;

  new.por_revisar := case when array_length(v_motivos, 1) > 0 then array_to_string(v_motivos, ', ') else null end;
  return new;
end $function$;
