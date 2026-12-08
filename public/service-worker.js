// Service Worker de Control de Asistencia.
// Guarda en cache el "cascaron" de la app para que abra aunque no haya internet.
// IMPORTANTE: nunca toca llamadas a Supabase (*.supabase.co); esas siempre van
// directo a la red, o las maneja la cola offline (bloque 3).

const NOMBRE_CACHE = 'control-asistencia-shangai-v29';

const ARCHIVOS_APP = [
  '/',
  '/tecnico/login.html',
  '/tecnico/index.html',
  '/admin/index.html',
  '/admin/tecnico.html',
  '/admin/configuracion.html',
  '/admin/reportes.html',
  '/css/estilos.css',
  '/js/supabase-cliente.js',
  '/js/sesion.js',
  '/js/registrar-sw.js',
  '/js/util.js',
  '/js/configuracion.js',
  '/js/ver-clave.js',
  '/js/gps.js',
  '/js/avisos.js',
  '/vendor/jspdf.umd.min.js',
  '/vendor/jspdf.plugin.autotable.min.js',
  '/js/db-local.js',
  '/js/registros.js',
  '/js/admin-datos.js',
  '/tecnico/app.js',
  '/admin/app.js',
  '/admin/tecnico.js',
  '/admin/reporte-individual.js',
  '/js/sin-guardar.js',
  '/admin/configuracion.js',
  '/admin/reportes.js',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/img/login-bg.jpg',
  '/img/logo-completo.png',
];

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches.open(NOMBRE_CACHE).then((cache) => cache.addAll(ARCHIVOS_APP))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys().then((nombres) =>
      Promise.all(
        nombres
          .filter((nombre) => nombre !== NOMBRE_CACHE)
          .map((nombre) => caches.delete(nombre))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (evento) => {
  const url = new URL(evento.request.url);

  // Las llamadas a Supabase nunca se interceptan: deben ir siempre a la red real.
  if (url.hostname.endsWith('supabase.co')) {
    return;
  }

  // Para el resto (el cascaron de la app): red primero, y si no hay internet,
  // se usa lo ultimo que quedo guardado en cache.
  evento.respondWith(
    fetch(evento.request)
      .then((respuesta) => {
        const copia = respuesta.clone();
        caches.open(NOMBRE_CACHE).then((cache) => cache.put(evento.request, copia));
        return respuesta;
      })
      .catch(() => caches.match(evento.request))
  );
});

// ---------- Notificaciones push (avisos de retardo) ----------

self.addEventListener('push', (evento) => {
  let datos = { titulo: 'Control de Asistencia', cuerpo: 'Tienes una notificacion nueva.' };
  try {
    if (evento.data) datos = evento.data.json();
  } catch (error) {
    // Si el mensaje no viene en el formato esperado, se usa el texto generico de arriba.
  }

  const esSolicitudUbicacion = datos.tipo === 'solicitud_ubicacion';

  evento.waitUntil(
    self.registration.showNotification(datos.titulo, {
      body: datos.cuerpo,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      vibrate: [200, 100, 200],
      tag: esSolicitudUbicacion ? 'solicitud-ubicacion-control-tecnico' : 'retardo-control-tecnico',
      renotify: true,
      requireInteraction: true,
      data: { tipo: datos.tipo || 'retardo' },
    })
  );
});

// Al tocar la notificacion, abre (o enfoca) la pantalla del tecnico. Si era una
// solicitud de ubicacion, le avisa a la app (por mensaje si ya estaba abierta, o
// por la URL si se tuvo que abrir de cero) para que comparta su ubicacion ya mismo.
self.addEventListener('notificationclick', (evento) => {
  const tipo = evento.notification.data && evento.notification.data.tipo;
  evento.notification.close();

  evento.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((listaClientes) => {
      for (const cliente of listaClientes) {
        if (cliente.url.includes('/tecnico/') && 'focus' in cliente) {
          if (tipo === 'solicitud_ubicacion' && 'postMessage' in cliente) {
            cliente.postMessage({ tipo: 'solicitud_ubicacion' });
          }
          return cliente.focus();
        }
      }
      if (clients.openWindow) {
        const url = tipo === 'solicitud_ubicacion'
          ? '/tecnico/index.html?compartir_ubicacion=1'
          : '/tecnico/index.html';
        return clients.openWindow(url);
      }
    })
  );
});
