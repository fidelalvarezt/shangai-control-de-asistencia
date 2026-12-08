# APK Android (Capacitor)

El APK solo envuelve la web: `capacitor.config.json` carga la URL de Railway (`server.url`). Los cambios web no requieren recompilar.
Cambia `server.url`, `appId` y `appName` para otra empresa.

## Requisitos (probados)
- Node 22, **JDK 21** (el 17 falla), Android SDK (cmdline-tools + licencias aceptadas), `local.properties` con `sdk.dir=...`.

## Pasos
1. En una carpeta nueva, copiar `capacitor.config.json`, `package.json` y `www/`. Ejecutar `npm install`.
2. `npx cap add android`
3. Copiar `android-personalizado/app/src/main/` encima de `android/app/src/main/`. Incluye:
   - `AndroidManifest.xml` con permisos INTERNET y de ubicacion (sin ellos las checadas quedan sin coordenadas).
   - `res/` con iconos (logo blanco sobre azul `#211f5c`) y `strings.xml` con nombre "Asistencia".
4. `npx cap sync android`
5. `cd android` y `gradlew.bat assembleDebug`
6. APK: `android/app/build/outputs/apk/debug/app-debug.apk`

Limitaciones: Web Push no funciona en el WebView del APK (haria falta Firebase) y no hay GPS en segundo plano.
