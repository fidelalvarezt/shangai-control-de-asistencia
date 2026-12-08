# Control de Asistencia

PWA de asistencia para personal de campo (Node/Express + Supabase). Version reconstruida: service worker `control-tecnico-v41`.
Lee `CONTEXTO.md` para entender el diseno, las reglas de negocio y que cambiar para otra empresa.

## Estructura
- `server.js`, `package.json`: servidor Express (sirve `public/`, API de administrador, push y cron de retardos).
- `public/`: la app (login, `tecnico/`, `admin/`, `js/`, `css/`, `icons/`, `img/`).
- `supabase/schema.sql`: esquema minimo de base de datos con RLS (pegar en el SQL Editor de un proyecto nuevo).
- `apk-capacitor/`: configuracion del APK Android (Capacitor) y archivos Android personalizados.

## Poner a correr en otra computadora
1. Instalar Node 22 o mayor.
2. En esta carpeta: `npm install`
3. Crear proyecto en Supabase, ejecutar `supabase/schema.sql` y crear el primer admin (instrucciones al final del SQL).
4. Generar claves push: `npx web-push generate-vapid-keys`
5. Crear `.env` (o variables en Railway):
   ```
   SUPABASE_URL=https://TU-PROYECTO.supabase.co
   SUPABASE_ANON_KEY=...
   SUPABASE_SERVICE_ROLE_KEY=...
   VAPID_PUBLIC_KEY=...
   VAPID_PRIVATE_KEY=...
   VAPID_SUBJECT=mailto:tu@correo.com
   ```
   Nota: `server.js` lee `process.env`; para usar `.env` en local arranca con `node --env-file=.env server.js`.
6. `npm start` y abrir http://localhost:3000
7. Deploy en Railway: `railway up` (instalar CLI y `railway login`/`railway link`).

## Personalizar para otra empresa
- Textos y nombre: `public/manifest.json`, `<title>` de cada HTML, textos push en `server.js`.
- Colores: variables `--azul`, `--naranja` en `public/css/estilos.css`.
- Logo e imagenes: `public/img/` y `public/icons/` (192 y 512 px).
- Horarios: pantalla Configuracion del administrador (o tabla `configuracion_empresa`).
- Categorias: enum `categoria_empleado` en el SQL (hoy: oficina, ingenieria, tecnicos; solo `tecnicos` usa comida).
- Sube la version de `NOMBRE_CACHE` en `public/service-worker.js` en cada despliegue.

## APK
Ver `apk-capacitor/LEEME.md`.

## Atencion
- Los archivos de `public/img/` e `icons/` son los de AyC del Sureste; reemplazalos para otra empresa.
- El `.env.example` apunta al proyecto Supabase de AyC; cambialo.
