// Funciones compartidas para proteger pantallas.
// Toda pantalla que requiera estar logueado llama a requerirSesion([...roles]).

// Revisa que haya una sesion activa y que el rol del usuario sea uno de los permitidos.
// Si todo esta bien, regresa el perfil (nombre, rol, etc). Si no, redirige al login.
async function requerirSesion(rolesPermitidos) {
  const { data: { session } } = await supabaseCliente.auth.getSession();
  if (!session) {
    window.location.href = '/tecnico/login.html';
    return null;
  }

  const { data: perfil, error } = await supabaseCliente
    .from('perfiles')
    .select('id, nombre, rol, activo, categoria, categoria_id, sucursal_id')
    .eq('id', session.user.id)
    .single();

  if (error || !perfil || !perfil.activo) {
    await supabaseCliente.auth.signOut();
    window.location.href = '/tecnico/login.html';
    return null;
  }

  if (rolesPermitidos && !rolesPermitidos.includes(perfil.rol)) {
    // Si un tecnico entra a /admin/ (o un admin a /tecnico/), lo mandamos a su pantalla.
    window.location.href = perfil.rol === 'tecnico' ? '/tecnico/' : '/admin/';
    return null;
  }

  window.perfilActual = perfil;
  return perfil;
}

async function cerrarSesion() {
  await supabaseCliente.auth.signOut();
  window.location.href = '/tecnico/login.html';
}
