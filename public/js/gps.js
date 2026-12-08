// Obtiene la ubicacion GPS del navegador envuelta en una Promesa,
// con limite de tiempo para que el boton nunca se quede "pensando" para siempre.
// Si el tecnico niega el permiso o el GPS falla, no truena: regresa un error
// y el registro se guarda igual, sin ubicacion (mejor eso que bloquear su entrada/salida).

function obtenerUbicacion(tiempoLimiteMs = 15000) {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) {
      resolve({ error: 'sin_soporte' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (posicion) => {
        resolve({
          lat: posicion.coords.latitude,
          lng: posicion.coords.longitude,
          precision_m: Math.round(posicion.coords.accuracy),
        });
      },
      (error) => {
        resolve({ error: error.code === 1 ? 'permiso_denegado' : 'no_disponible' });
      },
      { enableHighAccuracy: true, timeout: tiempoLimiteMs, maximumAge: 0 }
    );
  });
}

// Ubicacion lo mas precisa posible para checar: escucha el GPS unos segundos y se
// queda con la lectura mas precisa (la primera suele ser burda). Termina antes si
// ya tiene una lectura buena.
function obtenerUbicacionPrecisa(tiempoMaximoMs = 12000, precisionBuenaM = 15) {
  // En el APK se usa el GPS nativo, que ademas avisa si la ubicacion es simulada.
  const nativo = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()
    && window.Capacitor.Plugins && window.Capacitor.Plugins.UbicacionSegura;
  if (nativo) {
    return Promise.race([
      nativo.obtener().then(
        (r) => ({ lat: r.lat, lng: r.lng, precision_m: Math.round(r.precision), simulada: !!r.simulada }),
        (e) => ({ error: String(e && e.message || e).includes('permiso') ? 'permiso_denegado' : 'no_disponible' })
      ),
      new Promise((resolve) => setTimeout(() => resolve({ error: 'no_disponible' }), tiempoMaximoMs + 8000)),
    ]);
  }
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) {
      resolve({ error: 'sin_soporte' });
      return;
    }
    let mejor = null;
    let terminado = false;
    let idVigilancia = null;
    const terminar = (resultado) => {
      if (terminado) return;
      terminado = true;
      if (idVigilancia != null) navigator.geolocation.clearWatch(idVigilancia);
      clearTimeout(temporizador);
      resolve(resultado);
    };
    const temporizador = setTimeout(() => terminar(mejor || { error: 'no_disponible' }), tiempoMaximoMs);
    idVigilancia = navigator.geolocation.watchPosition(
      (posicion) => {
        const lectura = {
          lat: posicion.coords.latitude,
          lng: posicion.coords.longitude,
          precision_m: Math.round(posicion.coords.accuracy),
        };
        if (!mejor || lectura.precision_m < mejor.precision_m) mejor = lectura;
        if (mejor.precision_m <= precisionBuenaM) terminar(mejor);
      },
      (error) => {
        if (error.code === 1) terminar({ error: 'permiso_denegado' });
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: tiempoMaximoMs }
    );
  });
}

// Revisa que el empleado este dentro de su sucursal para poder checar entrada o
// salida. Usa el radio de la sucursal mas el margen de error del GPS (max 25 m).
// Si no hay sucursales cargadas (por ejemplo, la app se abrio sin internet), deja
// pasar: el servidor marcara la checada como "FUERA DE SUCURSAL" si no cuadra.
function verificarUbicacionParaChecar(ubicacion, persona) {
  if (!ubicacion || ubicacion.error || ubicacion.lat == null) {
    return {
      ok: false,
      mensaje: ubicacion && ubicacion.error === 'permiso_denegado'
        ? 'Para checar debes permitir que la app use tu ubicación.'
        : 'No se pudo obtener tu ubicación. Enciende el GPS e intenta de nuevo.',
    };
  }
  const candidatas = (typeof sucursalesCache !== 'undefined' ? sucursalesCache : []).filter(
    (s) => s.activa && s.lat != null && s.lng != null && (!persona.sucursal_id || s.id === persona.sucursal_id)
  );
  if (candidatas.length === 0) return { ok: true };

  if (ubicacion.simulada) {
    return {
      ok: false,
      mensaje: 'Tu celular está usando una ubicación falsa (app de GPS simulado). Desactívala para poder checar.',
    };
  }

  let masCercana = null;
  let dudosa = false;
  const precision = Number(ubicacion.precision_m) || 0;
  for (const sucursal of candidatas) {
    const distancia = distanciaEnMetros(ubicacion.lat, ubicacion.lng, sucursal.lat, sucursal.lng);
    const radio = Number(sucursal.radio_m);
    if (distancia <= radio + Math.min(precision, MARGEN_GPS_MAXIMO)) return { ok: true, sucursal };
    // Bajo techo el GPS falla mucho: si el error cubre la sucursal, se deja checar
    // y queda "por revisar" para la oficina.
    if (precision > MARGEN_GPS_MAXIMO && precision <= 200 && distancia <= radio + precision) dudosa = true;
    if (!masCercana || distancia < masCercana.distancia) masCercana = { sucursal, distancia };
  }
  if (dudosa) return { ok: true, revisar: 'GPS impreciso', sucursal: masCercana.sucursal };
  const senalDebil = Number(ubicacion.precision_m) > 30
    ? ' Tu señal de GPS es débil: sal a un lugar abierto, espera unos segundos e intenta de nuevo.'
    : '';
  return {
    ok: false,
    mensaje: `Estás a ${Math.round(masCercana.distancia)} m de ${masCercana.sucursal.nombre}. Solo puedes checar dentro de la sucursal.${senalDebil}`,
  };
}
