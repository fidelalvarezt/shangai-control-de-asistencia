-- Esquema MINIMO que necesita "Control de Asistencia" (v41).
-- Pegar completo en Supabase > SQL Editor de un proyecto NUEVO.
-- Despues: crear el primer usuario en Authentication > Users y ejecutar el bloque
-- "PRIMER ADMINISTRADOR" del final con su id.

-- ===== Tipos =====
create type rol as enum ('admin', 'supervisor', 'tecnico');
create type categoria_empleado as enum ('oficina', 'ingenieria', 'tecnicos');
create type tipo_registro as enum ('entrada', 'salida', 'inicio_extra', 'fin_extra', 'inicio_comida', 'fin_comida');
create type origen_registro as enum ('online', 'offline');

-- ===== Tablas =====
create table perfiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nombre text not null,
  rol rol not null default 'tecnico',
  categoria categoria_empleado,           -- 'tecnicos' activa el flujo de comida
  activo boolean not null default true,
  tarifa_hora numeric,
  creado_en timestamptz not null default now()
);

create table registros (
  id uuid primary key default gen_random_uuid(),
  tecnico_id uuid not null references perfiles(id),
  tipo tipo_registro not null,
  ts_servidor timestamptz not null default now(),   -- hora oficial
  ts_dispositivo timestamptz,
  dispositivo text,
  origen origen_registro not null default 'online',
  nota text,
  lat double precision,
  lng double precision,
  precision_m numeric,
  creado_en timestamptz not null default now()
);
create index registros_tecnico_ts on registros (tecnico_id, ts_servidor desc);

create table ubicaciones_tiempo_real (
  id uuid primary key default gen_random_uuid(),
  tecnico_id uuid not null references perfiles(id),
  ts_servidor timestamptz not null default now(),
  lat double precision not null,
  lng double precision not null,
  precision_m numeric
);
create index ubic_tecnico_ts on ubicaciones_tiempo_real (tecnico_id, ts_servidor desc);

create table suscripciones_push (
  id uuid primary key default gen_random_uuid(),
  tecnico_id uuid not null references perfiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  creado_en timestamptz not null default now()
);

-- Una sola fila (id = 1). Cambia las horas a las de la empresa.
create table configuracion_empresa (
  id integer primary key default 1 check (id = 1),
  hora_entrada time,
  hora_salida time,
  horas_jornada numeric not null default 8,
  actualizado_en timestamptz not null default now()
);
insert into configuracion_empresa (hora_entrada, hora_salida, horas_jornada)
values ('08:00', '17:00', 8);

create table notificaciones_retardo_enviadas (
  tecnico_id uuid not null references perfiles(id) on delete cascade,
  fecha date not null,
  enviado_en timestamptz not null default now(),
  primary key (tecnico_id, fecha)
);

-- ===== Rol del usuario actual (lo usan las politicas) =====
create or replace function public.mi_rol()
returns rol language sql stable security definer set search_path to 'public' as $$
  select rol from perfiles where id = auth.uid()
$$;

-- ===== Los registros no se pueden editar ni borrar =====
create or replace function bloquear_cambios() returns trigger language plpgsql as $$
begin raise exception 'Esta tabla es solo de lectura/insercion'; end $$;
create trigger registros_no_update_delete before update or delete on registros
  for each row execute function bloquear_cambios();
create trigger registros_no_truncate before truncate on registros
  for each statement execute function bloquear_cambios();

-- La hora oficial la pone el servidor, no el celular.
create or replace function registros_forzar_hora() returns trigger language plpgsql as $$
begin
  -- El administrador (service role, sin auth.uid) puede agregar registros con hora propia.
  if auth.uid() is not null then new.ts_servidor := now(); end if;
  return new;
end $$;
create trigger registros_normalizar_insert before insert on registros
  for each row execute function registros_forzar_hora();

-- ===== RLS =====
alter table perfiles enable row level security;
alter table registros enable row level security;
alter table ubicaciones_tiempo_real enable row level security;
alter table suscripciones_push enable row level security;
alter table configuracion_empresa enable row level security;
alter table notificaciones_retardo_enviadas enable row level security;

create policy perfiles_select on perfiles for select using (id = auth.uid() or mi_rol() = 'admin');
create policy perfiles_admin_all on perfiles for all using (mi_rol() = 'admin') with check (mi_rol() = 'admin');

create policy registros_insert_propio on registros for insert
  with check (tecnico_id = auth.uid() and mi_rol() = 'tecnico');
create policy registros_select_propio on registros for select
  using (tecnico_id = auth.uid() or mi_rol() in ('admin', 'supervisor'));

create policy ubicaciones_insert_propia on ubicaciones_tiempo_real for insert
  with check (tecnico_id = auth.uid());
create policy ubicaciones_select_propio on ubicaciones_tiempo_real for select
  using (tecnico_id = auth.uid() or mi_rol() in ('admin', 'supervisor'));

create policy suscripciones_select_propio on suscripciones_push for select
  using (tecnico_id = auth.uid() or mi_rol() = 'admin');
create policy suscripciones_insert_propio on suscripciones_push for insert with check (tecnico_id = auth.uid());
create policy suscripciones_update_propio on suscripciones_push for update
  using (tecnico_id = auth.uid()) with check (tecnico_id = auth.uid());
create policy suscripciones_delete_propio on suscripciones_push for delete using (tecnico_id = auth.uid());

create policy configuracion_select_todos on configuracion_empresa for select using (auth.uid() is not null);
create policy configuracion_update_admin on configuracion_empresa for update
  using (mi_rol() = 'admin') with check (mi_rol() = 'admin');
create policy configuracion_insert_admin on configuracion_empresa for insert with check (mi_rol() = 'admin');

create policy retardos_select_admin on notificaciones_retardo_enviadas for select using (mi_rol() = 'admin');

-- ===== PRIMER ADMINISTRADOR =====
-- 1) Crea el usuario en Authentication > Users (correo + contrasena, "Auto Confirm").
-- 2) Reemplaza el UUID y el nombre y ejecuta:
-- insert into perfiles (id, nombre, rol) values ('UUID-DEL-USUARIO', 'Administrador', 'admin');

-- ===== Sucursales (Shangai Import) =====
-- El administrador las agrega desde Configuracion. Cada registro se marca con
-- la sucursal activa mas cercana cuyo radio contiene su GPS.
create table sucursales (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  direccion text,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  radio_m integer not null default 150 check (radio_m between 20 and 5000),
  activa boolean not null default true,
  creado_en timestamptz not null default now()
);
alter table sucursales enable row level security;
create policy sucursales_select_todos on sucursales for select using (auth.uid() is not null);
create policy sucursales_admin_insert on sucursales for insert with check (mi_rol() = 'admin');
create policy sucursales_admin_update on sucursales for update using (mi_rol() = 'admin') with check (mi_rol() = 'admin');
create policy sucursales_admin_delete on sucursales for delete using (mi_rol() = 'admin');

-- ===== Endurecimiento sugerido por Supabase =====
alter function public.registros_forzar_hora() set search_path = public;
alter function public.bloquear_cambios() set search_path = public;
revoke execute on function public.mi_rol() from anon, public;
grant execute on function public.mi_rol() to authenticated;

-- ===== Usuario principal (superadmin, el desarrollador) =====
-- Control total. Los administradores del cliente no pueden verlo cambiar,
-- borrarlo ni crear otros administradores. Entra con nombre de usuario:
-- por dentro su correo es <usuario>@usuarios.example.com (dominio reservado).
alter type rol add value if not exists 'superadmin';
alter table perfiles add column if not exists usuario text unique;
-- (en una base nueva, ejecuta lo siguiente en otra corrida despues del ALTER TYPE)
create or replace function public.es_admin()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select rol in ('admin', 'superadmin') from perfiles where id = auth.uid()), false)
$$;
revoke execute on function public.es_admin() from anon, public;
grant execute on function public.es_admin() to authenticated;
alter policy perfiles_select on perfiles using (id = auth.uid() or es_admin());
alter policy perfiles_admin_all on perfiles using (mi_rol() = 'superadmin') with check (mi_rol() = 'superadmin');
alter policy perfiles_admin_all on perfiles rename to perfiles_superadmin_all;
create policy perfiles_admin_insert on perfiles for insert
  with check (mi_rol() = 'admin' and rol in ('tecnico', 'supervisor'));
create policy perfiles_admin_update on perfiles for update
  using (mi_rol() = 'admin' and rol <> 'superadmin')
  with check (mi_rol() = 'admin' and rol <> 'superadmin' and (rol in ('tecnico', 'supervisor') or id = auth.uid()));
create policy perfiles_admin_delete on perfiles for delete
  using (mi_rol() = 'admin' and rol in ('tecnico', 'supervisor'));
alter policy registros_select_propio on registros
  using (tecnico_id = auth.uid() or mi_rol() in ('admin', 'superadmin', 'supervisor'));
alter policy ubicaciones_select_propio on ubicaciones_tiempo_real
  using (tecnico_id = auth.uid() or mi_rol() in ('admin', 'superadmin', 'supervisor'));
alter policy suscripciones_select_propio on suscripciones_push using (tecnico_id = auth.uid() or es_admin());
alter policy configuracion_update_admin on configuracion_empresa using (es_admin()) with check (es_admin());
alter policy configuracion_insert_admin on configuracion_empresa with check (es_admin());
alter policy retardos_select_admin on notificaciones_retardo_enviadas using (es_admin());
alter policy sucursales_admin_insert on sucursales with check (es_admin());
alter policy sucursales_admin_update on sucursales using (es_admin()) with check (es_admin());
alter policy sucursales_admin_delete on sucursales using (es_admin());

-- ===== Permisos de tablas =====
-- Los proyectos nuevos de Supabase ya no dan permisos automaticos a las tablas
-- creadas por SQL. Sin esto la app no puede leer ni el perfil al iniciar sesion.
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;
grant select, insert, update, delete on perfiles, configuracion_empresa, sucursales, suscripciones_push to authenticated;
grant select, insert on registros, ubicaciones_tiempo_real to authenticated;
grant select on notificaciones_retardo_enviadas to authenticated;
grant all on all tables in schema public to service_role;

-- ===== Sucursales con horario propio y encargados =====
-- Jerarquia: superadmin (desarrollador) > admin (gerente general) > encargado (una sucursal) > tecnico.
alter type rol add value if not exists 'encargado';
alter table sucursales add column if not exists hora_entrada time,
  add column if not exists hora_salida time,
  add column if not exists horas_jornada numeric not null default 8,
  add column if not exists usa_comida boolean not null default true;
alter table perfiles add column if not exists sucursal_id uuid references sucursales(id) on delete set null;
create index if not exists perfiles_sucursal on perfiles (sucursal_id);
-- (en una base nueva, lo siguiente en otra corrida despues del ALTER TYPE)
create or replace function public.mi_sucursal()
returns uuid language sql stable security definer set search_path to 'public' as $$
  select sucursal_id from perfiles where id = auth.uid()
$$;
create or replace function public.es_encargado_de(suc uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select rol = 'encargado' and sucursal_id is not null and sucursal_id = suc from perfiles where id = auth.uid()), false)
$$;
create or replace function public.puede_ver_empleado(emp uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select emp = auth.uid()
    or coalesce((select rol in ('admin','superadmin','supervisor') from perfiles where id = auth.uid()), false)
    or coalesce((select es_encargado_de(p.sucursal_id) from perfiles p where p.id = emp), false)
$$;
revoke execute on function public.mi_sucursal(), public.es_encargado_de(uuid), public.puede_ver_empleado(uuid) from anon, public;
grant execute on function public.mi_sucursal(), public.es_encargado_de(uuid), public.puede_ver_empleado(uuid) to authenticated;
alter policy perfiles_select on perfiles using (id = auth.uid() or es_admin() or es_encargado_de(sucursal_id));
create policy perfiles_encargado_update on perfiles for update
  using (mi_rol() = 'encargado' and rol = 'tecnico' and es_encargado_de(sucursal_id))
  with check (mi_rol() = 'encargado' and rol = 'tecnico' and es_encargado_de(sucursal_id));
alter policy perfiles_admin_insert on perfiles with check (mi_rol() = 'admin' and rol in ('tecnico', 'supervisor', 'encargado'));
alter policy perfiles_admin_update on perfiles
  using (mi_rol() = 'admin' and rol <> 'superadmin')
  with check (mi_rol() = 'admin' and rol <> 'superadmin' and (rol in ('tecnico', 'supervisor', 'encargado') or id = auth.uid()));
alter policy perfiles_admin_delete on perfiles using (mi_rol() = 'admin' and rol in ('tecnico', 'supervisor', 'encargado'));
alter policy registros_select_propio on registros using (puede_ver_empleado(tecnico_id));
alter policy ubicaciones_select_propio on ubicaciones_tiempo_real using (puede_ver_empleado(tecnico_id));
create policy sucursales_encargado_update on sucursales for update
  using (es_encargado_de(id)) with check (es_encargado_de(id));
alter table sucursales add column if not exists telefono text;
-- Radio chico (Fidel: menor a 10 m). La app suma el margen de error del GPS (hasta 25 m).
-- Radio usado por la app (columna nueva sin el minimo de 20 m de radio_m, que queda obsoleta).
alter table sucursales add column if not exists radio_gps_m integer not null default 9 check (radio_gps_m between 3 and 5000);

-- Categorias de Shangai: solo Administracion y Colaboradores generales.
alter type categoria_empleado add value if not exists 'administracion';
alter type categoria_empleado add value if not exists 'colaboradores';
-- ===== Correcciones: hora real sin internet + checadas fuera de sucursal =====
-- Hora oficial: la pone el servidor. Si la checada se hizo SIN INTERNET, se usa la
-- hora del celular (solo si no es futura y tiene menos de 72 h), porque es la hora
-- real en que se checo. Ademas, una entrada o salida hecha fuera del radio de la
-- sucursal (o sin GPS) queda marcada en la nota como "FUERA DE SUCURSAL".
create or replace function registros_forzar_hora() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_suc record;
  v_perfil_suc uuid;
  v_dist double precision;
  v_hay boolean := false;
  v_ok boolean := false;
begin
  if auth.uid() is not null then
    new.ts_servidor := now();
    if new.origen = 'offline' and new.ts_dispositivo is not null
       and new.ts_dispositivo <= now() + interval '2 minutes'
       and new.ts_dispositivo >= now() - interval '72 hours' then
      new.ts_servidor := least(new.ts_dispositivo, now());
    end if;

    if new.tipo in ('entrada', 'salida') then
      select sucursal_id into v_perfil_suc from perfiles where id = new.tecnico_id;
      for v_suc in
        select lat, lng, radio_gps_m from sucursales
        where activa and lat is not null and lng is not null
          and (v_perfil_suc is null or id = v_perfil_suc)
      loop
        v_hay := true;
        if new.lat is not null and new.lng is not null then
          v_dist := 2 * 6371000 * asin(sqrt(
            power(sin(radians(new.lat - v_suc.lat) / 2), 2) +
            cos(radians(v_suc.lat)) * cos(radians(new.lat)) *
            power(sin(radians(new.lng - v_suc.lng) / 2), 2)));
          if v_dist <= coalesce(v_suc.radio_gps_m, 9) + least(coalesce(new.precision_m, 0), 25) then
            v_ok := true;
          end if;
        end if;
      end loop;
      if v_hay and not v_ok then
        new.nota := case when new.nota is null or new.nota = '' then 'FUERA DE SUCURSAL'
                         else new.nota || ' · FUERA DE SUCURSAL' end;
      end if;
    end if;
  end if;
  return new;
end $$;
revoke execute on function registros_forzar_hora() from public, anon;

-- ===== Pedir ubicacion sin notificaciones (sirve tambien dentro del APK) =====
-- El servidor anota la solicitud; la app del empleado la revisa cada 20 s mientras
-- esta abierta y comparte su ubicacion sola.
create table if not exists solicitudes_ubicacion (
  id uuid primary key default gen_random_uuid(),
  tecnico_id uuid not null references perfiles(id) on delete cascade,
  creado_en timestamptz not null default now()
);
create index if not exists solicitudes_ubicacion_tecnico on solicitudes_ubicacion (tecnico_id, creado_en desc);
alter table solicitudes_ubicacion enable row level security;
create policy solicitudes_ubicacion_select_propio on solicitudes_ubicacion
  for select to authenticated using (tecnico_id = auth.uid());
grant select on solicitudes_ubicacion to authenticated;
grant all on solicitudes_ubicacion to service_role;
-- ===== Segunda revision: historial fijo, sin internet, GPS falso e impreciso =====
-- Cada checada guarda la sucursal y el horario que tenia la persona ESE dia, y sus
-- marcas (sin internet, fuera de sucursal, por revisar). Asi los reportes viejos no
-- cambian si despues se modifica la sucursal o el horario.
alter table registros add column if not exists sucursal_id uuid references sucursales(id) on delete set null;
alter table registros add column if not exists hora_entrada_turno time;
alter table registros add column if not exists horas_jornada_turno numeric;
alter table registros add column if not exists usa_comida_turno boolean;
alter table registros add column if not exists sin_internet boolean not null default false;
alter table registros add column if not exists fuera_sucursal boolean not null default false;
alter table registros add column if not exists ubicacion_simulada boolean not null default false;
alter table registros add column if not exists por_revisar text;

create or replace function registros_forzar_hora() returns trigger
language plpgsql security definer set search_path = public as $$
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
begin
  if auth.uid() is null then
    return new; -- service role (alta manual del admin): se respeta tal cual
  end if;

  -- 1) Hora oficial. Sin internet se acepta la hora del celular solo si tiene
  --    menos de 4 horas y no es futura; si no, la hora de llegada y "por revisar".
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

  -- 2) Foto del turno de ese dia: sucursal asignada y su horario (o el general).
  select sucursal_id into v_perfil_suc from perfiles where id = new.tecnico_id;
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

  -- 3) Ubicacion (solo entrada y salida).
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
          v_dudoso := true; -- bajo techo: el GPS falla, pero puede estar en el local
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
end $$;
revoke execute on function registros_forzar_hora() from public, anon;

-- Usuarios de demostracion (se borran con supabase/limpiar_demo.sql)
alter table perfiles add column if not exists es_demo boolean not null default false;

-- 2026-12-08: comida opcional; minutos de comida configurables (por sucursal y general).
alter table public.sucursales add column if not exists minutos_comida integer not null default 60 check (minutos_comida between 0 and 240);
alter table public.configuracion_empresa add column if not exists minutos_comida integer not null default 60 check (minutos_comida between 0 and 240);

-- ===== Categorias personalizables (2026-12-09) =====
-- Categorias de usuario personalizables (pedido de Fidel 2026-12-09).
-- Cada categoria tiene un nivel de permisos que decide el rol interno:
--   total       -> admin      (ve y administra todo, igual que Gerencia)
--   sucursal    -> encargado  (solo su sucursal y sus colaboradores)
--   colaborador -> tecnico    (solo checa su asistencia)
-- El desarrollador (superadmin) no tiene categoria y nunca cambia.
create table if not exists public.categorias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique check (length(trim(nombre)) between 2 and 60),
  nivel text not null check (nivel in ('total', 'sucursal', 'colaborador')),
  predeterminada boolean not null default false,
  orden int not null default 100,
  creado_en timestamptz not null default now()
);
grant select, insert, update, delete on public.categorias to authenticated;
grant all on public.categorias to service_role;
alter table public.categorias enable row level security;
create policy categorias_select on public.categorias for select using (auth.uid() is not null);
create policy categorias_insert on public.categorias for insert with check (es_admin());
create policy categorias_update on public.categorias for update using (es_admin()) with check (es_admin());
create policy categorias_delete on public.categorias for delete using (es_admin() and not predeterminada);

insert into public.categorias (nombre, nivel, predeterminada, orden) values
  ('Gerencia', 'total', true, 1),
  ('Recursos Humanos', 'total', true, 2),
  ('Colaboradores generales', 'colaborador', true, 3),
  ('Encargado de sucursal', 'sucursal', false, 10),
  ('Administración', 'colaborador', false, 11)
on conflict (nombre) do nothing;

alter table public.perfiles add column if not exists categoria_id uuid references public.categorias(id) on delete restrict;

create or replace function public.rol_de_nivel(n text) returns rol
language sql immutable set search_path = public as $$
  select case n when 'total' then 'admin'::rol when 'sucursal' then 'encargado'::rol else 'tecnico'::rol end
$$;

-- Mantiene perfiles.rol alineado con su categoria.
create or replace function public.perfiles_sincronizar_categoria() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_nivel text;
begin
  if new.rol = 'superadmin' then
    new.categoria_id := null;
    return new;
  end if;
  if new.categoria_id is null then
    select id into new.categoria_id from categorias
     where nivel = case new.rol when 'admin' then 'total' when 'encargado' then 'sucursal' else 'colaborador' end
     order by orden limit 1;
  end if;
  select nivel into v_nivel from categorias where id = new.categoria_id;
  if v_nivel is not null then
    new.rol := rol_de_nivel(v_nivel);
  end if;
  return new;
end $$;
drop trigger if exists perfiles_sincronizar_categoria on public.perfiles;
create trigger perfiles_sincronizar_categoria before insert or update of categoria_id, rol on public.perfiles
  for each row execute function public.perfiles_sincronizar_categoria();

-- Las predeterminadas no cambian de nivel; si cambia el nivel de otra, se
-- actualiza el rol de quienes la tienen.
create or replace function public.categorias_proteger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.predeterminada := old.predeterminada;
  if old.predeterminada and new.nivel <> old.nivel then
    raise exception 'Los permisos de una categoria predeterminada no se pueden cambiar';
  end if;
  return new;
end $$;
drop trigger if exists categorias_proteger on public.categorias;
create trigger categorias_proteger before update on public.categorias
  for each row execute function public.categorias_proteger();

create or replace function public.categorias_propagar_nivel() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.nivel <> old.nivel then
    update perfiles set rol = rol_de_nivel(new.nivel) where categoria_id = new.id and rol <> 'superadmin';
  end if;
  return new;
end $$;
drop trigger if exists categorias_propagar_nivel on public.categorias;
create trigger categorias_propagar_nivel after update on public.categorias
  for each row execute function public.categorias_propagar_nivel();

-- Migrar a la gente que ya existe.
update public.perfiles p set categoria_id = c.id from public.categorias c
 where p.categoria_id is null and p.rol <> 'superadmin' and c.nombre = case
   when p.rol = 'admin' then 'Gerencia'
   when p.rol = 'encargado' then 'Encargado de sucursal'
   when p.categoria = 'administracion' then 'Administración'
   else 'Colaboradores generales' end;
