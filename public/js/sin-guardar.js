// Aviso de "salir sin guardar": si el admin empezo a llenar o editar un
// formulario vigilado (sucursal, colaborador, etc.) y quiere irse de la
// pantalla, cambiar de seccion, salir o recargar, se le pregunta primero.

const formulariosConCambios = new Set();
const alDescartarFormulario = {};

function vigilarFormulario(idFormulario, alDescartar) {
  const form = document.getElementById(idFormulario);
  if (!form) return;
  const marcar = () => formulariosConCambios.add(idFormulario);
  form.addEventListener('input', marcar);
  form.addEventListener('change', marcar);
  form.addEventListener('reset', () => formulariosConCambios.delete(idFormulario));
  if (alDescartar) alDescartarFormulario[idFormulario] = alDescartar;
}

function marcarGuardado(idFormulario) {
  formulariosConCambios.delete(idFormulario);
}

function hayCambiosSinGuardar() {
  for (const id of formulariosConCambios) {
    const form = document.getElementById(id);
    if (form && !form.hidden && form.offsetParent !== null) return true;
  }
  return false;
}

function descartarCambios() {
  for (const id of [...formulariosConCambios]) {
    formulariosConCambios.delete(id);
    if (alDescartarFormulario[id]) alDescartarFormulario[id]();
  }
}

// Ventana propia (no la del navegador) con dos botones claros.
function preguntarSalirSinGuardar() {
  return new Promise((resolver) => {
    let fondo = document.getElementById('modal-sin-guardar');
    if (!fondo) {
      fondo = document.createElement('div');
      fondo.id = 'modal-sin-guardar';
      fondo.className = 'modal-fondo';
      fondo.innerHTML = `
        <div class="modal-caja" role="alertdialog" aria-modal="true" aria-labelledby="modal-sin-guardar-titulo">
          <div class="modal-icono" aria-hidden="true">!</div>
          <h2 id="modal-sin-guardar-titulo">¿Salir sin guardar?</h2>
          <p>Tienes cambios que todavía no guardas. Si sales ahora, se van a perder.</p>
          <div class="modal-botones">
            <button type="button" class="btn-modal-seguir">Seguir editando</button>
            <button type="button" class="btn-modal-salir">Salir sin guardar</button>
          </div>
        </div>`;
      document.body.appendChild(fondo);
    }
    const cerrar = (respuesta) => {
      fondo.classList.remove('visible');
      document.removeEventListener('keydown', teclas);
      resolver(respuesta);
    };
    const teclas = (e) => { if (e.key === 'Escape') cerrar(false); };
    fondo.querySelector('.btn-modal-seguir').onclick = () => cerrar(false);
    fondo.querySelector('.btn-modal-salir').onclick = () => cerrar(true);
    fondo.onclick = (e) => { if (e.target === fondo) cerrar(false); };
    document.addEventListener('keydown', teclas);
    fondo.classList.add('visible');
    fondo.querySelector('.btn-modal-seguir').focus();
  });
}

// Para acciones dentro de la misma pantalla (cambiar de seccion, cancelar...):
// regresa true si se puede continuar.
async function confirmarSiHayCambios() {
  if (!hayCambiosSinGuardar()) return true;
  const salir = await preguntarSalirSinGuardar();
  if (salir) descartarCambios();
  return salir;
}

// Recargar o cerrar la pestaña: aviso del navegador.
window.addEventListener('beforeunload', (e) => {
  if (!hayCambiosSinGuardar()) return;
  e.preventDefault();
  e.returnValue = '';
});

// Enlaces (Volver al panel, nombres, etc.) y botones Salir / Actualizar.
document.addEventListener('click', async (e) => {
  const enlace = e.target.closest('a[href]');
  const boton = e.target.closest('#btn-salir, #btn-actualizar');
  const destino = enlace && enlace.target !== '_blank' && !enlace.getAttribute('href').startsWith('#') ? enlace : null;
  if (!destino && !boton) return;
  if (!hayCambiosSinGuardar()) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (!(await preguntarSalirSinGuardar())) return;
  formulariosConCambios.clear();
  if (destino) window.location.href = destino.href;
  else boton.click();
}, true);
