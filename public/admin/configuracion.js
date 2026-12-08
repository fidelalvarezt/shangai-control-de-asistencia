// Configuracion general de la empresa: horario laboral (aplicable a todo el
// personal, una sola fila en "configuracion_empresa") y alta de tecnicos.
// La ubicacion de la empresa ya no es un dato editable aqui: es fija en el
// codigo (ver UBICACION_EMPRESA en /js/configuracion.js), porque nunca cambia.

async function iniciar() {
  const perfilAdmin = await requerirSesion(['admin', 'supervisor']);
  if (!perfilAdmin) return;

  document.getElementById('btn-salir').addEventListener('click', cerrarSesion);
  document.getElementById('form-horario').addEventListener('submit', guardarHorario);
  document.getElementById('form-nuevo-tecnico').addEventListener('submit', manejarAltaTecnico);

  pintarEnlaceUbicacion();
  await cargarConfiguracion();
}

async function cargarConfiguracion() {
  const config = await obtenerConfiguracionEmpresa(true);

  document.getElementById('cfg-hora-entrada').value = config.hora_entrada ? config.hora_entrada.slice(0, 5) : '';
  document.getElementById('cfg-hora-salida').value = config.hora_salida ? config.hora_salida.slice(0, 5) : '';
  document.getElementById('cfg-horas-jornada').value = config.horas_jornada || 8;
}

function pintarEnlaceUbicacion() {
  const parrafo = document.getElementById('enlace-ubicacion-actual');
  const url = `https://www.google.com/maps?q=${UBICACION_EMPRESA.lat},${UBICACION_EMPRESA.lng}`;
  parrafo.innerHTML = `Ubicacion registrada: <a href="${url}" target="_blank" rel="noopener" class="enlace-tecnico">${UBICACION_EMPRESA.nombre}</a>`;
}

async function guardarHorario(evento) {
  evento.preventDefault();

  const horaEntrada = document.getElementById('cfg-hora-entrada').value || null;
  const horaSalida = document.getElementById('cfg-hora-salida').value || null;
  const horasJornada = parseFloat(document.getElementById('cfg-horas-jornada').value) || 8;

  const { error } = await supabaseCliente
    .from('configuracion_empresa')
    .update({
      hora_entrada: horaEntrada,
      hora_salida: horaSalida,
      horas_jornada: horasJornada,
      actualizado_en: new Date().toISOString(),
    })
    .eq('id', 1);

  mostrarMensaje('mensaje-horario', error ? 'No se pudo guardar: ' + error.message : 'Horario guardado para toda la empresa.', !!error);
  if (!error) await cargarConfiguracion();
}

// El mensaje de alta de tecnico no se oculta solo: trae la contrasena temporal
// y el admin necesita tiempo para copiarla.
function mostrarMensaje(idElemento, texto, esError) {
  const caja = document.getElementById(idElemento);
  caja.textContent = texto;
  caja.className = esError ? 'mensaje-confirmacion advertencia' : 'mensaje-confirmacion exito';
  caja.hidden = false;
  if (idElemento !== 'mensaje-alta') {
    setTimeout(() => { caja.hidden = true; }, 5000);
  }
}

// ---------- Alta de tecnicos ----------

function generarContrasenaTemporal() {
  const caracteres = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytesAleatorios = new Uint8Array(14);
  crypto.getRandomValues(bytesAleatorios);
  return Array.from(bytesAleatorios, (b) => caracteres[b % caracteres.length]).join('');
}

async function manejarAltaTecnico(evento) {
  evento.preventDefault();

  const nombre = document.getElementById('nt-nombre').value.trim();
  const correo = document.getElementById('nt-correo').value.trim();
  const categoria = document.getElementById('nt-categoria').value;
  const contrasena = generarContrasenaTemporal();

  const boton = document.getElementById('btn-crear-tecnico');
  boton.disabled = true;
  boton.textContent = 'Creando...';

  const { data: { session } } = await supabaseCliente.auth.getSession();

  try {
    const respuesta = await fetch('/api/tecnicos', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ nombre, correo, contrasena, categoria }),
    });

    const resultado = await respuesta.json();

    if (!respuesta.ok) {
      mostrarMensaje('mensaje-alta', resultado.error || 'No se pudo crear el tecnico.', true);
      return;
    }

    mostrarMensaje(
      'mensaje-alta',
      `Cuenta creada para ${nombre}. Correo: ${correo} - Contrasena temporal: ${contrasena} ` +
      `(compartesela para que entre por primera vez; luego la puede cambiar).`,
      false
    );
    document.getElementById('form-nuevo-tecnico').reset();
  } catch (error) {
    mostrarMensaje('mensaje-alta', 'No se pudo conectar con el servidor. Intenta de nuevo.', true);
  } finally {
    boton.disabled = false;
    boton.textContent = 'Crear cuenta de tecnico';
  }
}

iniciar();
