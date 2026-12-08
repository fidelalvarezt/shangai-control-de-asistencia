// Registra el service worker: hace que la app sea instalable y funcione sin internet.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch((error) => {
      console.error('No se pudo registrar el service worker:', error);
    });
  });
}

// Boton "Actualizar": recarga la app (busca la version nueva) sin cerrarla.
(function agregarBotonActualizar() {
  function crear() {
    const salir = document.getElementById('btn-salir');
    if (!salir || document.getElementById('btn-actualizar')) return;
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.id = 'btn-actualizar';
    boton.className = 'btn-actualizar';
    boton.title = 'Actualizar';
    boton.setAttribute('aria-label', 'Actualizar');
    boton.innerHTML =
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M20 11a8.1 8.1 0 0 0-15.5-2M4 5v4h4"/><path d="M4 13a8.1 8.1 0 0 0 15.5 2M20 19v-4h-4"/></svg>' +
      '<span class="texto-boton">Actualizar</span>';
    boton.addEventListener('click', async () => {
      boton.classList.add('girando');
      boton.disabled = true;
      try {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg) await reg.update();
        }
      } catch (e) { /* sin internet: se recarga igual */ }
      window.location.reload();
    });
    salir.parentNode.insertBefore(boton, salir);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', crear);
  } else {
    crear();
  }
})();
