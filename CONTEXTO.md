# Contexto: "Control de Asistencia" (para replicarlo en otra empresa)

> **Nota sobre el codigo:** este codigo (service worker v41) esta reconstruido del historial de la sesion. Sus Write/Edit se reaplicaron en orden sin errores y todos los .js pasan `node --check`. **No es lo que sirve hoy produccion:** al 2026-12-07 Railway sirve otro despliegue (12-13 oct 2026, service worker v33) con funciones extra (selfie, QR por sitio, geocercas, alertas, `registros_efectivos`). Esta carpeta es la version "Control de Asistencia" con tarjetas tipo Odoo y comida; el esquema minimo esta en `supabase/schema.sql`.

Documento pensado para pegarse al inicio de una sesión nueva de Claude Code. Describe qué es la app, cómo está construida, qué decisiones se tomaron, qué trampas hay y qué cambiar para otra empresa.

---

## 1. Qué es

PWA de control de asistencia para personal de campo, hecha para "AyC del Sureste". Dos perfiles:

**Técnico (celular)**
- Mini dashboard con reloj, estado del día y un botón grande de acción: Entrada → (Inicio comida → Fin comida) → Salida.
- La comida solo aplica a la categoría `tecnicos`, y puede omitirse ("Omitir comida").
- Cada registro guarda geolocalización (lat/lng/precisión).
- Lista de hoy, tabla de la semana, 3 tarjetas de estadísticas (horas hoy, horas semana, etc.).
- Puede cambiar su propia contraseña.
- Manda su ubicación cada 2 min mientras la app está abierta, con "catch-up" al reabrirla.
- Cola offline en IndexedDB: si no hay red, guarda el registro y lo sube después.

**Administrador (web, también usable en celular)**
- Dashboard "Resumen del día": tarjetas por técnico, estilo Odoo. Cada una tiene avatar con iniciales, hora de entrada grande, pill de estado (A tiempo / Retardo / Sin registrar) y enlace "Ver ubicación".
- Selector de fecha y 3 contadores (a tiempo / retardo / sin registrar).
- Lista de técnicos con buscador.
- Ficha de técnico: mapa OpenStreetMap incrustado con la última ubicación, botón "Solicitar ubicación ahora" (push), selector de fecha y tabla con Entrada | Inicio comida | Fin comida | Salida | Horas | Extra, con ubicación de cada marca.
- Reportes: Excel por semana (lunes a sábado) o mes, con hojas Resumen y Detalle (SheetJS, en el navegador).
- Configuración: hora de entrada esperada, tolerancia, alta de técnicos con contraseña temporal que se muestra una sola vez.
- Notificación push al administrador/técnico por retardos (cron en el servidor).

---

## 2. Stack y despliegue

| Capa | Tecnología |
|---|---|
| Servidor | Node.js + Express (`server.js`), sirve `public/` y la API admin |
| Base de datos y Auth | Supabase (Postgres + RLS + Auth). Proyecto actual `hkngexcnxdwdceirsvob` |
| Frontend | HTML/CSS/JS vanilla (sin framework ni build), módulos por página |
| PWA | `manifest.json` + `service-worker.js` (caché versionado, se sube la versión en cada deploy) |
| Push | `web-push` con claves VAPID; suscripciones en `suscripciones_push` |
| Mapa | iframe de OpenStreetMap (sin API key) |
| Excel | SheetJS (xlsx) en el cliente |
| Hosting | Railway: https://control-tecnico-production.up.railway.app |
| APK Android | Capacitor, carga la URL de Railway (`server.url`) |

Comando de deploy usado (CLI de Railway, desde la carpeta del proyecto):
```
railway up -y -p <PROJECT_ID> -s <SERVICE_ID> -e <ENV_ID> -m "mensaje"
```
Para otra empresa hay que crear proyecto y servicio propios en Railway y un proyecto propio en Supabase.

### Variables de entorno (Railway)
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`: se exponen al navegador vía `/config.js`.
- `SUPABASE_SERVICE_ROLE_KEY`: solo servidor, nunca al cliente.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`: se generan con `npx web-push generate-vapid-keys`.
- `PORT`: lo pone Railway.

---

## 3. Estructura de archivos

```
server.js                      Express: /config.js, API admin, cron de retardos, web-push
public/
  index.html                   login
  manifest.json, service-worker.js, iconos
  css/estilos.css              paleta: --azul #211f5c, --naranja, --verde, --rojo; fuente Manrope; iconos Tabler
  js/
    util.js                    calcularResumenDia, siguienteAccion, formatoFechaISOLocal, constantes de notas
    admin-datos.js             agruparPorTecnico, obtenerRegistrosEnRango, celdaConUbicacion
    (supabase client, auth, cola offline)
  tecnico/index.html, app.js   dashboard del técnico
  admin/
    index.html, app.js         resumen del día + lista de técnicos
    tecnico.html, tecnico.js   ficha por técnico (mapa, fecha, tabla)
    reportes.html, reportes.js Excel semanal/mensual
    configuracion.html, .js    horarios y alta de técnicos
```

### Endpoints del servidor (todos validan Bearer token y que `perfiles.rol = 'admin'`)
- `POST /api/tecnicos`: crea usuario con `auth.admin.createUser` y contraseña temporal.
- `DELETE /api/tecnicos/:id`
- `POST /api/tecnicos/:id/solicitar-ubicacion`: push con `{tipo:'solicitud_ubicacion', titulo, cuerpo}`.
- `/api/registros`: corrección admin (solo entrada/salida).
- Cron cada 60 s (`revisarRetardos`): manda push por retardo y evita duplicados con una tabla de enviados.

---

## 4. Modelo de datos (Supabase)

Mínimo imprescindible para la app tal como funciona hoy:

- **perfiles**: `id` (= auth.users.id), `nombre`, `rol` (enum: admin | supervisor | tecnico), `activo`, `categoria` (enum; `tecnicos` activa la comida), `tarifa_hora`, `empresa_id`.
- **registros** (inmutable): `tecnico_id`, `tipo` (enum `tipo_registro`: entrada, salida, inicio_extra, fin_extra, inicio_comida, fin_comida), `ts_servidor` (hora real, la fuente de verdad), `ts_dispositivo`, `origen` (online/offline), `lat`, `lng`, `precision_m`, `nota`, `empresa_id`.
- **ubicaciones_tiempo_real**: `tecnico_id`, `ts_servidor`, `lat`, `lng`, `precision_m`.
- **suscripciones_push**: `tecnico_id`, `endpoint`, `p256dh`, `auth`.
- **configuracion_empresa**: una fila por empresa con `hora_entrada`, `hora_salida`, `horas_jornada`, `tolerancia_reloj_min` y otros.
- **notificaciones_retardo_enviadas**: `tecnico_id`, `fecha`, para no repetir pushes.

Tablas extra que ya existen en el proyecto actual (de una versión más completa; hoy no son esenciales y se pueden omitir en el clon):
`empresas`, `sitios` + `sitios_qr` (geocercas y QR por sitio), `asignaciones_sitio`, `correcciones`, `alertas`, `bitacora_admin`, `dispositivos`, `documentos_legales` + `aceptaciones`, `recordatorios_enviados`, `avisos_jornada_incompleta`, y las vistas `registros_efectivos`, `jornadas`, `documentos_vigentes`. La mayoría de las tablas llevan `empresa_id` con un valor por defecto fijo: la base ya está preparada para multiempresa, pero hoy hay una sola empresa.

### Seguridad (RLS)
- Función `mi_rol()` devuelve el rol del usuario autenticado; las políticas se apoyan en ella.
- El técnico solo hace INSERT y SELECT de sus propios registros (`tecnico_id = auth.uid()` y rol tecnico). Admin y supervisor leen todo.
- `registros` es append-only: triggers `registros_no_update_delete` y `registros_no_truncate`. Las correcciones van en una tabla aparte (`correcciones`) y la vista `registros_efectivos` las aplica, para tener trazabilidad.
- Un trigger `registros_normalizar_insert` fuerza la hora del servidor, así el celular no puede falsear la hora.
- `configuracion_empresa`: lectura para cualquier autenticado, escritura solo admin.

---

## 5. Reglas de negocio importantes

- **Hora oficial = `ts_servidor`**, no la del celular.
- **Retardo**: entrada posterior a `hora_entrada` + tolerancia. La hora esperada se muestra con un parser de texto (`formatoHoraTexto`), no con `Date`, para evitar bugs de zona horaria.
- **Secuencia** (`siguienteAccion(registrosDelDia, categoria)`): sin registros → `entrada`. Si ya hay `salida` → `null`. Si la categoría es `tecnicos` y falta comida → `inicio_comida`, luego `fin_comida`. Después → `salida`.
- **Omitir comida**: se guarda con una nota especial (`NOTA_COMIDA_OMITIDA`) para que cuente como comida resuelta.
- **Horas trabajadas** = salida − entrada − comida. Si la jornada sigue abierta se calcula con el tiempo transcurrido hasta ahora.
- **Semana laboral**: lunes a sábado.
- **Timezone**: se agrupa por fecha local (`formatoFechaISOLocal`), nunca con `toISOString()` directo.
- Alta de técnicos con contraseña temporal. Se probó invitación por correo, pero el SMTP por defecto de Supabase no entregaba los mensajes, así que se descartó. El técnico cambia su contraseña desde su perfil.

---

## 6. Limitaciones conocidas y lecciones aprendidas

1. **Push no funciona dentro del APK (WebView)**. Web Push solo va en navegador/PWA instalada. Para el APK haría falta Firebase Cloud Messaging; no se implementó.
2. **Ubicación continua con pantalla bloqueada no es posible** en web ni en WebView: los timers se suspenden. Necesitaría un plugin nativo de geolocalización en segundo plano. Por eso existe la solicitud por push ("¿dónde estás?") y el catch-up al reabrir.
3. **iOS** exige instalar la PWA en la pantalla de inicio para recibir push.
4. **Geolocalización en el APK** requiere permisos en `AndroidManifest.xml` (INTERNET, ACCESS_FINE/COARSE_LOCATION) y el plugin `@capacitor/geolocation`. Sin eso, las entradas quedan con lat/lng nulos (pasó).
5. **Service worker**: hay que subir la versión del caché en cada deploy o los usuarios ven la versión vieja.
6. **Botón "Salir" recortado** en anchos móviles muy chicos en el header admin (pendiente menor).
7. **Cuidado con `<a>` anidados** en las tarjetas: la tarjeta es un `div` y solo la cabecera es enlace.
8. Los radios dentro de `.formulario-alta` heredaban estilo de caja; se resolvió con un reset de mayor especificidad.
9. Correcciones admin (`/api/registros`) solo permiten entrada/salida; no cubren comidas.
10. Cambiar contraseñas por SQL: `crypt(pw, gen_salt('bf'))` sobre `auth.users`; `confirmed_at` es columna generada (solo se toca `email_confirmed_at`).

---

## 7. Build del APK (Capacitor)

- Proyecto Capacitor aparte (`control-asistencia-app`), con `capacitor.config.json` apuntando `server.url` a la URL de Railway. **Los cambios web no requieren recompilar el APK.**
- Requisitos que funcionaron: Node, **JDK 21** (el 17 falla con `invalid source release: 21`), Android SDK (cmdline-tools + licencias aceptadas) y `gradlew.bat assembleDebug`.
- Nombre en launcher: "Asistencia"; ícono: logo blanco sobre fondo azul `#211f5c`.
- Salida: `android/app/build/outputs/apk/debug/app-debug.apk` (debug; para publicar en Play Store haría falta un release firmado).

---

## 8. Qué cambiar para la otra empresa

1. Crear proyecto Supabase nuevo y aplicar el esquema de la sección 4 (mínimo imprescindible + RLS + triggers de inmutabilidad). Crear el primer usuario admin y su fila en `perfiles`.
2. Crear servicio en Railway con las variables de la sección 2 y claves VAPID nuevas.
3. Branding: nombre en `manifest.json`, títulos de las páginas, textos de push y del servidor, íconos, y paleta en `estilos.css` (`--azul`, `--naranja`).
4. Reglas de la empresa: hora de entrada, tolerancia, días laborales (¿lunes a sábado u otro?), si hay comida y para qué categorías (hoy: solo `tecnicos`), y si se necesitan horas extra.
5. Decidir si usarán APK o solo PWA. Si el celular es Android y se quiere push confiable, la PWA instalada desde Chrome es más simple que el APK.
6. Si la empresa quiere geocercas, selfie o QR por sitio, ya hay columnas en el esquema actual (`sitios`, `foto_path`, `qr_*`); falta construir la interfaz.
7. Dominio propio opcional (Railway lo permite).

---

## 9. Pendientes no pedidos / ideas a futuro

- Push nativo vía Firebase para el APK.
- Geolocalización en segundo plano con plugin nativo.
- Chat interno o mensajes admin→técnico.
- APK firmado para Play Store.
- Corrección admin de comidas.
- Arreglar el botón "Salir" recortado en móvil.

---

## 10. Cómo trabajamos (preferencias del usuario)

- Español, respuestas directas; prefiere que se implemente y se verifique en vivo en vez de recibir solo opciones.
- Quiere visuales "tipo Odoo": limpios, tarjetas, optimizados para celular, sin barras de tiempo ni adornos innecesarios.
- Trabaja de forma remota; la computadora de la oficina es donde corren las herramientas de build (no se pueden responder avisos UAC).
- Se verifica cada deploy con los logs/estado de Railway y capturas en escritorio y móvil.
