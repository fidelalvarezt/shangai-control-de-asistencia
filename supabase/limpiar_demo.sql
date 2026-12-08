-- BORRA TODOS LOS DATOS DE DEMOSTRACION (usuarios con perfiles.es_demo = true).
-- Correr una sola vez en Supabase > SQL Editor antes de arrancar con datos reales.
-- Los registros normalmente no se pueden borrar; aqui se apaga ese candado solo
-- durante el borrado y se vuelve a encender al final.
begin;
alter table registros disable trigger registros_no_update_delete;
delete from registros where tecnico_id in (select id from perfiles where es_demo);
alter table registros enable trigger registros_no_update_delete;
delete from ubicaciones_tiempo_real where tecnico_id in (select id from perfiles where es_demo);
delete from solicitudes_ubicacion where tecnico_id in (select id from perfiles where es_demo);
delete from suscripciones_push where tecnico_id in (select id from perfiles where es_demo);
delete from notificaciones_retardo_enviadas where tecnico_id in (select id from perfiles where es_demo);
create temp table ids_demo on commit drop as select id from perfiles where es_demo;
delete from perfiles where id in (select id from ids_demo);
delete from auth.identities where user_id in (select id from ids_demo);
delete from auth.users where id in (select id from ids_demo);
commit;
