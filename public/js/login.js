// Logica de la pantalla de inicio de sesion.
// Al entrar exitosamente, revisa el rol del usuario en la tabla "perfiles"
// y lo manda a la pantalla que le corresponde (tecnico o admin).

const formulario = document.getElementById('form-login');
const btnEntrar = document.getElementById('btn-entrar');
const mensajeError = document.getElementById('mensaje-error');
const mensajeCargando = document.getElementById('mensaje-cargando');

function mostrarError(texto) {
  mensajeError.textContent = texto;
  mensajeError.hidden = false;
}

async function redirigirSegunRol() {
  const { data: { user } } = await supabaseCliente.auth.getUser();
  if (!user) return;

  const { data: perfil, error } = await supabaseCliente
    .from('perfiles')
    .select('rol, activo')
    .eq('id', user.id)
    .single();

  if (error || !perfil) {
    mostrarError('No se encontro tu perfil. Pide al administrador que revise tu cuenta.');
    await supabaseCliente.auth.signOut();
    return;
  }

  if (!perfil.activo) {
    mostrarError('Tu cuenta esta desactivada. Contacta al administrador.');
    await supabaseCliente.auth.signOut();
    return;
  }

  window.location.href = perfil.rol === 'tecnico' ? '/tecnico/' : '/admin/';
}

// Si ya hay una sesion activa (por ejemplo, el navegador la recordaba), entra directo.
redirigirSegunRol();

formulario.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  mensajeError.hidden = true;
  btnEntrar.disabled = true;
  mensajeCargando.hidden = false;

  const correo = document.getElementById('correo').value.trim();
  const clave = document.getElementById('clave').value;

  const { error } = await supabaseCliente.auth.signInWithPassword({
    email: correo,
    password: clave,
  });

  if (error) {
    mensajeCargando.hidden = true;
    btnEntrar.disabled = false;
    mostrarError('Correo o contrasena incorrectos.');
    return;
  }

  await redirigirSegunRol();
});
