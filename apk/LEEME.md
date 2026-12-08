# APK Android de Asistencia Shangai (Capacitor)

El APK solo envuelve la web publicada en Railway (`server.url` en `capacitor.config.json`).
Los cambios web NO requieren volver a generar el APK.

Se compila solo en GitHub Actions (workflow "Generar APK") al cambiar algo dentro de `apk/`,
o a mano desde la pestaña Actions > Generar APK > Run workflow. El APK queda como artefacto
"asistencia-shangai-apk".

`android-personalizado/` trae el AndroidManifest con permisos de internet y ubicación, el nombre
"Asistencia Shangai" y los iconos con el logo de Shangai.

Plugins: geolocation, local-notifications (recordatorio de entrada), filesystem + share (PDF de reportes).
Limitaciones: Web Push no funciona dentro del APK; los recordatorios de retardo son notificaciones locales.
