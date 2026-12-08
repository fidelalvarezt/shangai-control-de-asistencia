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
