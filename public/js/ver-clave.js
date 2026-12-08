// Agrega un boton de "ojo" a cada campo de contrasena para mostrarla u ocultarla.
(function () {
  const OJO = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const OJO_TACHADO = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.8 9.8 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/></svg>';

  function agregar(input) {
    if (input.dataset.conOjo) return;
    input.dataset.conOjo = '1';
    const envoltura = document.createElement('div');
    envoltura.className = 'campo-clave';
    input.parentNode.insertBefore(envoltura, input);
    envoltura.appendChild(input);

    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'btn-ver-clave';
    boton.setAttribute('aria-label', 'Mostrar contrasena');
    boton.innerHTML = OJO;
    boton.addEventListener('click', () => {
      const oculta = input.type === 'password';
      input.type = oculta ? 'text' : 'password';
      boton.innerHTML = oculta ? OJO_TACHADO : OJO;
      boton.setAttribute('aria-label', oculta ? 'Ocultar contrasena' : 'Mostrar contrasena');
      input.focus();
    });
    envoltura.appendChild(boton);

    // Al enviar el formulario se vuelve a ocultar.
    if (input.form) input.form.addEventListener('submit', () => {
      input.type = 'password';
      boton.innerHTML = OJO;
    });
  }

  function iniciar() {
    document.querySelectorAll('input[type="password"]').forEach(agregar);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
