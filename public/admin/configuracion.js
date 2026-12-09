// Configuracion general de la empresa: horario laboral (aplicable a todo el
// personal, una sola fila en "configuracion_empresa") y alta de tecnicos.
// Tambien administra las sucursales (tabla "sucursales").

async function iniciar() {
  const perfilAdmin = await requerirSesion(['superadmin', 'admin', 'supervisor', 'encargado']);
  if (!perfilAdmin) return;

  document.getElementById('btn-salir').addEventListener('click', cerrarSesion);
  document.getElementById('form-horario').addEventListener('submit', guardarHorario);
  document.getElementById('form-nuevo-tecnico').addEventListener('submit', manejarAltaTecnico);

  document.getElementById('form-sucursal').addEventListener('submit', guardarSucursal);
  document.getElementById('suc-comida').addEventListener('change', (e) => {
    document.getElementById('fila-minutos-comida').hidden = !e.target.checked;
  });
  document.getElementById('btn-mi-ubicacion').addEventListener('click', usarMiUbicacion);
  document.getElementById('btn-cancelar-sucursal').addEventListener('click', async () => {
    if (!(await confirmarSiHayCambios())) return;
    limpiarFormularioSucursal();
    document.getElementById('form-sucursal').hidden = true;
    document.getElementById('btn-mostrar-form-sucursal').hidden = false;
  });
  document.getElementById('lista-sucursales').addEventListener('click', manejarClickSucursal);

  perfilActual = perfilAdmin;
  esAdmin = perfilAdmin.rol === 'admin' || perfilAdmin.rol === 'superadmin';
  esSuperadmin = perfilAdmin.rol === 'superadmin';
  esEncargado = perfilAdmin.rol === 'encargado';

  document.getElementById('form-mi-clave').addEventListener('submit', cambiarMiClave);
  document.getElementById('na-puesto').addEventListener('change', actualizarCampoSucursalEquipo);
  if (esAdmin) {
    document.getElementById('panel-administradores').hidden = false;
    document.getElementById('panel-categorias').hidden = false;
    document.getElementById('form-nuevo-admin').addEventListener('submit', manejarAltaAdmin);
    document.getElementById('form-categoria').addEventListener('submit', guardarCategoria);
    document.getElementById('lista-categorias').addEventListener('click', manejarClickCategoria);
    document.getElementById('lista-admins').addEventListener('change', cambiarCategoriaEquipo);
    document.getElementById('btn-mostrar-form-categoria').addEventListener('click', () => {
      limpiarFormularioCategoria();
      mostrarForm('form-categoria', 'btn-mostrar-form-categoria');
    });
    document.getElementById('btn-cancelar-categoria').addEventListener('click', async () => {
      if (!(await confirmarSiHayCambios())) return;
      limpiarFormularioCategoria();
    });
  }

  await cargarConfiguracion();
  if (esEncargado) {
    // El encargado solo ve y edita su sucursal.
    sucursalesCache = sucursalesCache.filter((s) => s.id === perfilAdmin.sucursal_id);
    document.getElementById('panel-horario-general').hidden = true;
  } else if (!esAdmin) {
    document.getElementById('form-sucursal').hidden = true;
  }
  pintarSucursales();
  llenarSelectSucursales();
  llenarSelectsCategorias();
  if (esAdmin) { cargarAdministradores(); pintarCategorias(); }
  if (esEncargado && sucursalesCache[0]) {
    editarSucursal(sucursalesCache[0]);
    document.getElementById('btn-mostrar-form-sucursal').hidden = true;
  }
  if (!esAdmin) document.getElementById('btn-mostrar-form-sucursal').hidden = true;
  if (esEncargado) document.getElementById('tile-horario').hidden = true;
  if (esAdmin) document.getElementById('tile-equipo').hidden = false;
  if (esAdmin) document.getElementById('tile-categorias').hidden = false;
  const config = configuracionEmpresaCache;
  document.getElementById('cnt-horario').textContent = config && config.hora_entrada ? config.hora_entrada.slice(0, 5) : '--';
  document.getElementById('cfg-tiles').addEventListener('click', async (e) => {
    const tile = e.target.closest('.cfg-tile');
    if (tile && await confirmarSiHayCambios()) mostrarPanel(tile.dataset.panel);
  });
  // Aviso de "salir sin guardar" en sucursales, colaboradores y equipo.
  vigilarFormulario('form-sucursal', () => {
    limpiarFormularioSucursal();
    if (!esEncargado) {
      document.getElementById('form-sucursal').hidden = true;
      document.getElementById('btn-mostrar-form-sucursal').hidden = false;
    } else if (sucursalesCache[0]) {
      editarSucursal(sucursalesCache[0]);
    }
  });
  const descartarAlta = (idForm, idBoton) => () => {
    document.getElementById(idForm).reset();
    document.getElementById(idForm).hidden = true;
    document.getElementById(idBoton).hidden = false;
  };
  vigilarFormulario('form-nuevo-tecnico', descartarAlta('form-nuevo-tecnico', 'btn-mostrar-form-empleado'));
  vigilarFormulario('form-nuevo-admin', descartarAlta('form-nuevo-admin', 'btn-mostrar-form-admin'));
  vigilarFormulario('form-categoria', limpiarFormularioCategoria);
  document.getElementById('btn-mostrar-form-sucursal').addEventListener('click', () => {
    limpiarFormularioSucursal();
    document.getElementById('form-sucursal').hidden = false;
    document.getElementById('btn-mostrar-form-sucursal').hidden = true;
    document.getElementById('btn-cancelar-sucursal').hidden = false;
    document.getElementById('suc-nombre').focus();
  });
  document.getElementById('btn-mostrar-form-empleado').addEventListener('click', () => mostrarForm('form-nuevo-tecnico', 'btn-mostrar-form-empleado'));
  document.getElementById('btn-mostrar-form-admin').addEventListener('click', () => mostrarForm('form-nuevo-admin', 'btn-mostrar-form-admin'));
  cargarEmpleados();
  mostrarPanel('panel-sucursales');
}

async function cargarConfiguracion() {
  const config = await obtenerConfiguracionEmpresa(true);

  document.getElementById('cfg-hora-entrada').value = config.hora_entrada ? config.hora_entrada.slice(0, 5) : '';
  document.getElementById('cfg-hora-salida').value = config.hora_salida ? config.hora_salida.slice(0, 5) : '';
  document.getElementById('cfg-horas-jornada').value = config.horas_jornada || 8;
}

// ---------- Sucursales ----------

let esAdmin = false;
let esSuperadmin = false;
let esEncargado = false;
let perfilActual = null;

function pintarSucursales() {
  const lista = document.getElementById('lista-sucursales');
  const sucursales = sucursalesCache;
  document.getElementById('cnt-sucursales').textContent = sucursales.length;
  document.getElementById('contador-sucursales').textContent =
    sucursales.length === 1 ? '1 sucursal' : `${sucursales.length} sucursales`;

  if (!sucursales.length) {
    lista.innerHTML = '<li class="sucursal-vacia">Todavia no hay sucursales. Agrega la primera abajo.</li>';
    return;
  }

  lista.innerHTML = sucursales.map((s) => {
    const mapa = `https://www.google.com/maps?q=${s.lat},${s.lng}`;
    const horario = s.hora_entrada ? `${s.hora_entrada.slice(0, 5)}-${(s.hora_salida || '').slice(0, 5)}` : 'sin horario';
    const acciones = esAdmin ? `
        <div class="sucursal-acciones">
          <button type="button" class="btn-icono" data-accion="editar" data-id="${s.id}" title="Editar"><i class="ti ti-pencil" aria-hidden="true"></i></button>
          <button type="button" class="btn-icono peligro" data-accion="borrar" data-id="${s.id}" title="Borrar"><i class="ti ti-trash" aria-hidden="true"></i></button>
        </div>` : '';
    return `
      <li class="sucursal-item">
        <span class="sucursal-icono"><i class="ti ti-building-store" aria-hidden="true"></i></span>
        <div class="sucursal-datos">
          <a href="${mapa}" target="_blank" rel="noopener" class="sucursal-nombre">${escaparHtml(s.nombre)}</a>
          <span>${horario} · ${s.usa_comida ? `comida ${s.minutos_comida || 60} min` : 'sin comida'}</span>
          <span>${s.direccion ? escaparHtml(s.direccion) + ' · ' : ''}${s.telefono ? escaparHtml(s.telefono) + ' · ' : ''}${s.radio_m} m</span>
        </div>${acciones}
      </li>`;
  }).join('');
}

// Acepta "lat, lng" o un link de Google Maps con @lat,lng, q=lat,lng o !3dlat!4dlng.
function leerCoordenadas(texto) {
  const t = decodeURIComponent(String(texto || '').trim());
  const patrones = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/,
  ];
  for (const patron of patrones) {
    const m = t.match(patron);
    if (m) {
      const lat = parseFloat(m[1]);
      const lng = parseFloat(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  return null;
}

function usarMiUbicacion() {
  if (!navigator.geolocation) {
    mostrarMensaje('mensaje-sucursal', 'Este dispositivo no permite leer la ubicacion.', true);
    return;
  }
  const boton = document.getElementById('btn-mi-ubicacion');
  boton.disabled = true;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      document.getElementById('suc-coordenadas').value =
        `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
      boton.disabled = false;
    },
    () => {
      mostrarMensaje('mensaje-sucursal', 'No se pudo obtener tu ubicacion. Revisa el permiso de GPS.', true);
      boton.disabled = false;
    },
    { enableHighAccuracy: true, timeout: 15000 }
  );
}

async function guardarSucursal(evento) {
  evento.preventDefault();
  const id = document.getElementById('suc-id').value;
  const coords = leerCoordenadas(document.getElementById('suc-coordenadas').value);
  if (!coords) {
    mostrarMensaje('mensaje-sucursal',
      'No reconozco esa ubicacion. Usa el formato 21.1619, -86.8515 o un link completo de Google Maps (los links cortos maps.app.goo.gl no traen coordenadas).', true);
    return;
  }
  const fila = {
    nombre: document.getElementById('suc-nombre').value.trim(),
    direccion: document.getElementById('suc-direccion').value.trim() || null,
    telefono: document.getElementById('suc-telefono').value.trim() || null,
    lat: coords.lat,
    lng: coords.lng,
    radio_gps_m: parseInt(document.getElementById('suc-radio').value, 10) || 9,
    hora_entrada: document.getElementById('suc-entrada').value || null,
    hora_salida: document.getElementById('suc-salida').value || null,
    usa_comida: document.getElementById('suc-comida').checked,
    minutos_comida: Math.min(240, Math.max(5, parseInt(document.getElementById('suc-minutos-comida').value, 10) || 60)),
  };
  fila.horas_jornada = calcularJornada(fila.hora_entrada, fila.hora_salida, fila.usa_comida, fila.minutos_comida);

  const consulta = id
    ? supabaseCliente.from('sucursales').update(fila).eq('id', id)
    : supabaseCliente.from('sucursales').insert(fila);
  const { error } = await consulta;

  if (error) {
    mostrarMensaje('mensaje-sucursal', 'No se pudo guardar: ' + error.message, true);
    return;
  }
  marcarGuardado('form-sucursal');
  mostrarMensaje('mensaje-sucursal', id ? 'Sucursal actualizada.' : 'Sucursal agregada.', false);
  if (!esEncargado) {
    limpiarFormularioSucursal();
    document.getElementById('form-sucursal').hidden = true;
    document.getElementById('btn-mostrar-form-sucursal').hidden = false;
  }
  await obtenerSucursales(true);
  if (esEncargado) sucursalesCache = sucursalesCache.filter((s) => s.id === perfilActual.sucursal_id);
  pintarSucursales();
  llenarSelectSucursales();
}

function llenarSelectSucursales() {
  const select = document.getElementById('nt-sucursal');
  const actual = select.value;
  select.innerHTML = '<option value="">Sin sucursal</option>' + sucursalesCache
    .filter((s) => s.activa)
    .map((s) => `<option value="${s.id}">${escaparHtml(s.nombre)}</option>`).join('');
  if (sucursalesCache.length === 1) select.value = sucursalesCache[0].id;
  else select.value = actual;
  if (esEncargado) select.disabled = true;

  const selectEncargado = document.getElementById('na-sucursal');
  selectEncargado.innerHTML = sucursalesCache
    .filter((s) => s.activa)
    .map((s) => `<option value="${s.id}">${escaparHtml(s.nombre)}</option>`).join('');
}

function editarSucursal(sucursal) {
  document.getElementById('form-sucursal').hidden = false;
  document.getElementById('btn-mostrar-form-sucursal').hidden = true;
  document.getElementById('suc-id').value = sucursal.id;
  document.getElementById('suc-nombre').value = sucursal.nombre;
  document.getElementById('suc-direccion').value = sucursal.direccion || '';
  document.getElementById('suc-telefono').value = sucursal.telefono || '';
  document.getElementById('suc-coordenadas').value = `${sucursal.lat}, ${sucursal.lng}`;
  document.getElementById('suc-radio').value = sucursal.radio_m;
  document.getElementById('suc-entrada').value = sucursal.hora_entrada ? sucursal.hora_entrada.slice(0, 5) : '';
  document.getElementById('suc-salida').value = sucursal.hora_salida ? sucursal.hora_salida.slice(0, 5) : '';
  document.getElementById('suc-comida').checked = !!sucursal.usa_comida;
  document.getElementById('suc-minutos-comida').value = sucursal.minutos_comida || 60;
  document.getElementById('fila-minutos-comida').hidden = !sucursal.usa_comida;
  document.getElementById('btn-guardar-sucursal').textContent = 'Guardar cambios';
  document.getElementById('btn-cancelar-sucursal').hidden = esEncargado;
}

// Horas de jornada = salida - entrada, menos el tiempo de comida si hay.
function calcularJornada(entrada, salida, usaComida, minutosComida = 60) {
  if (!entrada || !salida) return 8;
  const [h1, m1] = entrada.split(':').map(Number);
  const [h2, m2] = salida.split(':').map(Number);
  let horas = (h2 * 60 + m2 - h1 * 60 - m1) / 60;
  if (usaComida) horas -= minutosComida / 60;
  return Math.max(1, Math.round(horas * 2) / 2);
}

function limpiarFormularioSucursal() {
  document.getElementById('form-sucursal').reset();
  document.getElementById('suc-id').value = '';
  document.getElementById('suc-radio').value = 9;
  document.getElementById('suc-entrada').value = '09:00';
  document.getElementById('suc-salida').value = '18:00';
  document.getElementById('suc-comida').checked = true;
  document.getElementById('suc-minutos-comida').value = 60;
  document.getElementById('fila-minutos-comida').hidden = false;
  document.getElementById('btn-guardar-sucursal').textContent = 'Agregar sucursal';
  document.getElementById('btn-cancelar-sucursal').hidden = true;
}

async function manejarClickSucursal(evento) {
  const boton = evento.target.closest('button[data-accion]');
  if (!boton) return;
  const sucursal = sucursalesCache.find((s) => s.id === boton.dataset.id);
  if (!sucursal) return;

  if (boton.dataset.accion === 'editar') {
    if (!(await confirmarSiHayCambios())) return;
    editarSucursal(sucursal);
    document.getElementById('suc-nombre').focus();
    return;
  }

  if (boton.dataset.accion === 'borrar') {
    // Confirmacion en dos toques, sin dialogos del navegador.
    if (boton.dataset.confirmar !== '1') {
      boton.dataset.confirmar = '1';
      boton.classList.add('confirmar');
      boton.title = 'Toca otra vez para borrar';
      setTimeout(() => { boton.dataset.confirmar = ''; boton.classList.remove('confirmar'); }, 4000);
      return;
    }
    const { error } = await supabaseCliente.from('sucursales').delete().eq('id', sucursal.id);
    if (error) {
      mostrarMensaje('mensaje-sucursal', 'No se pudo borrar: ' + error.message, true);
      return;
    }
    mostrarMensaje('mensaje-sucursal', `Se borro ${sucursal.nombre}.`, false);
    await obtenerSucursales(true);
    pintarSucursales();
  }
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
      body: JSON.stringify({ nombre, correo, contrasena, categoria_id: categoria, sucursal_id: document.getElementById('nt-sucursal').value || null }),
    });

    const resultado = await respuesta.json();

    if (!respuesta.ok) {
      mostrarMensaje('mensaje-alta', resultado.error || 'No se pudo crear el tecnico.', true);
      return;
    }

    mostrarMensaje(
      'mensaje-alta',
      `Cuenta creada para ${nombre}. Usuario: ${correo} - Contrasena temporal: ${contrasena} ` +
      `(compartesela para que entre por primera vez; luego la puede cambiar).`,
      false
    );
    document.getElementById('form-nuevo-tecnico').reset();
    marcarGuardado('form-nuevo-tecnico');
    llenarSelectSucursales();
    llenarSelectsCategorias();
    cargarEmpleados();
  } catch (error) {
    mostrarMensaje('mensaje-alta', 'No se pudo conectar con el servidor. Intenta de nuevo.', true);
  } finally {
    boton.disabled = false;
    boton.textContent = 'Crear cuenta';
  }
}

// ---------- Administradores (solo usuario principal) ----------

async function cargarAdministradores() {
  const { data } = await supabaseCliente
    .from('perfiles')
    .select('id, nombre, usuario, rol, activo, sucursal_id, categoria_id')
    .in('rol', ['admin', 'superadmin', 'encargado'])
    .order('nombre');
  // El desarrollador no se muestra: es un usuario oculto con control total.
  const equipo = (data || []).filter((p) => p.rol !== 'superadmin' || p.id === perfilActual.id);
  document.getElementById('cnt-equipo').textContent = equipo.filter((p) => p.rol !== 'superadmin').length;
  const lista = document.getElementById('lista-admins');
  if (!equipo.length) {
    lista.innerHTML = '<li class="sucursal-vacia">Todavia no hay nadie con acceso al panel.</li>';
    return;
  }
  lista.innerHTML = equipo.map((p) => {
    const s = sucursalesCache.find((x) => x.id === p.sucursal_id);
    const editable = p.rol !== 'superadmin' && p.id !== perfilActual.id;
    const detalle = p.rol === 'superadmin'
      ? 'Desarrollador (tu)'
      : [p.usuario, p.rol === 'encargado' && s ? s.nombre : '', p.activo ? '' : 'inactivo'].filter(Boolean).map(escaparHtml).join(' · ');
    const selector = editable
      ? `<select class="sel-categoria-persona" data-id="${p.id}" data-actual="${p.categoria_id || ''}" aria-label="Categoria de ${escaparHtml(p.nombre)}">${opcionesCategorias(categoriasCache, p.categoria_id)}</select>`
      : `<span class="pill-contador">${escaparHtml(p.rol === 'superadmin' ? 'Desarrollador' : nombreCategoria(p))}</span>`;
    return `
    <li class="sucursal-item">
      <div class="sucursal-datos">
        <strong>${escaparHtml(p.nombre)}</strong>
        <span>${detalle}</span>
      </div>
      ${selector}
    </li>`;
  }).join('');
}

function opcionesCategorias(lista, seleccionada) {
  return lista.map((c) => `<option value="${c.id}"${c.id === seleccionada ? ' selected' : ''}>${escaparHtml(c.nombre)}</option>`).join('');
}

// Cambiar la categoria de alguien del equipo desde la lista (p. ej. de
// Gerencia a Recursos Humanos, o regresarlo a colaborador).
async function cambiarCategoriaEquipo(evento) {
  const select = evento.target.closest('.sel-categoria-persona');
  if (!select) return;
  const categoria = categoriasCache.find((c) => c.id === select.value);
  const body = { categoria_id: select.value };
  const { data: { session } } = await supabaseCliente.auth.getSession();
  try {
    const r = await fetch(`/api/personas/${select.dataset.id}/categoria`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify(body),
    });
    const res = await r.json();
    if (!r.ok) {
      select.value = select.dataset.actual;
      mostrarMensaje('mensaje-admin', res.error || 'No se pudo cambiar.', true);
      return;
    }
    mostrarMensaje('mensaje-admin', categoria && categoria.nivel === 'colaborador'
      ? `Listo: ahora es ${categoria.nombre} y aparece en Empleados.`
      : 'Categoria cambiada.', false);
    cargarAdministradores();
    cargarEmpleados();
    pintarCategorias();
  } catch (e) {
    select.value = select.dataset.actual;
    mostrarMensaje('mensaje-admin', 'No se pudo conectar con el servidor.', true);
  }
}

async function manejarAltaAdmin(evento) {
  evento.preventDefault();
  const nombre = document.getElementById('na-nombre').value.trim();
  const usuario = document.getElementById('na-usuario').value.trim().toLowerCase();
  const contrasena = generarContrasenaTemporal();
  const boton = document.getElementById('btn-crear-admin');
  boton.disabled = true;

  const { data: { session } } = await supabaseCliente.auth.getSession();
  try {
    const respuesta = await fetch('/api/tecnicos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({
        nombre, correo: usuario, contrasena,
        categoria_id: document.getElementById('na-puesto').value,
        sucursal_id: document.getElementById('na-sucursal').value || null,
      }),
    });
    const resultado = await respuesta.json();
    if (!respuesta.ok) {
      mostrarMensajeFijo('mensaje-admin', resultado.error || 'No se pudo crear.', true);
      return;
    }
    mostrarMensajeFijo('mensaje-admin',
      `Cuenta creada. Usuario: ${usuario} - Contrasena temporal: ${contrasena} (que la cambie al entrar, en Configuracion).`, false);
    document.getElementById('form-nuevo-admin').reset();
    marcarGuardado('form-nuevo-admin');
    llenarSelectsCategorias();
    cargarAdministradores();
    pintarCategorias();
  } catch (e) {
    mostrarMensajeFijo('mensaje-admin', 'No se pudo conectar con el servidor.', true);
  } finally {
    boton.disabled = false;
  }
}

function mostrarMensajeFijo(idElemento, texto, esError) {
  const caja = document.getElementById(idElemento);
  caja.textContent = texto;
  caja.className = esError ? 'mensaje-confirmacion advertencia' : 'mensaje-confirmacion exito';
  caja.hidden = false;
}

async function cambiarMiClave(evento) {
  evento.preventDefault();
  const nueva = document.getElementById('mi-clave').value;
  if (nueva.length < 8) {
    mostrarMensaje('mensaje-clave', 'Minimo 8 caracteres.', true);
    return;
  }
  const { error } = await supabaseCliente.auth.updateUser({ password: nueva });
  mostrarMensaje('mensaje-clave', error ? 'No se pudo cambiar: ' + error.message : 'Contrasena cambiada.', !!error);
  if (!error) document.getElementById('form-mi-clave').reset();
}

// ---------- Tablero de configuracion ----------

function mostrarPanel(id) {
  document.querySelectorAll('.cfg-panel').forEach((p) => { p.classList.toggle('cfg-oculto', p.id !== id); });
  document.querySelectorAll('.cfg-tile').forEach((t) => t.classList.toggle('activo', t.dataset.panel === id));
  if (id === 'panel-administradores') document.getElementById('panel-administradores').hidden = false;
}

function mostrarForm(idForm, idBoton) {
  document.getElementById(idForm).hidden = false;
  document.getElementById(idBoton).hidden = true;
  const primero = document.querySelector(`#${idForm} input:not([type=hidden])`);
  if (primero) primero.focus();
}

async function cargarEmpleados() {
  const { data } = await supabaseCliente
    .from('perfiles')
    .select('id, nombre, usuario, activo, sucursal_id, categoria_id')
    .eq('rol', 'tecnico')
    .order('activo', { ascending: false })
    .order('nombre');
  const empleados = data || [];
  document.getElementById('cnt-empleados').textContent = empleados.filter((e) => e.activo).length;
  const lista = document.getElementById('lista-empleados');
  if (!empleados.length) {
    lista.innerHTML = '<li class="sucursal-vacia">Todavia no hay empleados.</li>';
    return;
  }
  lista.innerHTML = empleados.map((e) => {
    const s = sucursalesCache.find((x) => x.id === e.sucursal_id);
    return `
      <li class="sucursal-item${e.activo ? '' : ' item-inactivo'}">
        <a href="/admin/tecnico.html?id=${e.id}" class="sucursal-datos enlace-fila">
          <strong>${escaparHtml(e.nombre)}</strong>
          <span>${[s ? s.nombre : 'Sin sucursal', nombreCategoria(e), e.usuario].filter(Boolean).map(escaparHtml).join(' · ')}${e.activo ? '' : ' · inactivo'}</span>
        </a>
        <i class="ti ti-chevron-right" aria-hidden="true"></i>
      </li>`;
  }).join('');
}

// ---------- Categorias ----------

// Llena los selects de alta: Empleados usa categorias de colaboradores; el
// equipo con acceso usa las de acceso total y las de encargado de sucursal.
function llenarSelectsCategorias() {
  const deColaborador = categoriasCache.filter((c) => c.nivel === 'colaborador');
  const conAcceso = categoriasCache.filter((c) => c.nivel !== 'colaborador');
  const selEmp = document.getElementById('nt-categoria');
  selEmp.innerHTML = '<option value="" disabled>Selecciona una categoria</option>' + opcionesCategorias(deColaborador);
  const predeterminada = deColaborador.find((c) => c.predeterminada) || deColaborador[0];
  selEmp.value = predeterminada ? predeterminada.id : '';
  const selEq = document.getElementById('na-puesto');
  selEq.innerHTML = opcionesCategorias(conAcceso);
  actualizarCampoSucursalEquipo();
}

function actualizarCampoSucursalEquipo() {
  const c = categoriasCache.find((x) => x.id === document.getElementById('na-puesto').value);
  document.getElementById('campo-na-sucursal').hidden = !c || c.nivel !== 'sucursal';
}

async function pintarCategorias() {
  await obtenerCategorias(true);
  const { data: personas } = await supabaseCliente.from('perfiles').select('categoria_id').neq('rol', 'superadmin');
  const cuantos = {};
  (personas || []).forEach((p) => { cuantos[p.categoria_id] = (cuantos[p.categoria_id] || 0) + 1; });
  document.getElementById('cnt-categorias').textContent = categoriasCache.length;
  const lista = document.getElementById('lista-categorias');
  lista.innerHTML = categoriasCache.map((c) => {
    const n = cuantos[c.id] || 0;
    const borrar = c.predeterminada ? '' :
      `<button type="button" class="btn-icono peligro" data-accion="borrar" data-id="${c.id}" title="Borrar"><i class="ti ti-trash" aria-hidden="true"></i></button>`;
    return `
      <li class="sucursal-item">
        <span class="sucursal-icono"><i class="ti ${c.nivel === 'total' ? 'ti-shield-check' : c.nivel === 'sucursal' ? 'ti-building-store' : 'ti-user'}" aria-hidden="true"></i></span>
        <div class="sucursal-datos">
          <strong>${escaparHtml(c.nombre)}</strong>
          <span>${NIVELES_CATEGORIA[c.nivel]} · ${n === 1 ? '1 persona' : n + ' personas'}${c.predeterminada ? ' · predeterminada' : ''}</span>
        </div>
        <div class="sucursal-acciones">
          <button type="button" class="btn-icono" data-accion="editar" data-id="${c.id}" title="Editar"><i class="ti ti-pencil" aria-hidden="true"></i></button>
          ${borrar}
        </div>
      </li>`;
  }).join('');
}

function limpiarFormularioCategoria() {
  const form = document.getElementById('form-categoria');
  form.reset();
  document.getElementById('cat-id').value = '';
  document.getElementById('cat-nivel').disabled = false;
  document.getElementById('btn-guardar-categoria').textContent = 'Agregar categoria';
  form.hidden = true;
  document.getElementById('btn-mostrar-form-categoria').hidden = false;
}

async function guardarCategoria(evento) {
  evento.preventDefault();
  const id = document.getElementById('cat-id').value;
  const nombre = document.getElementById('cat-nombre').value.trim();
  const nivel = document.getElementById('cat-nivel').value;
  const actual = categoriasCache.find((c) => c.id === id);
  const fila = actual && actual.predeterminada ? { nombre } : { nombre, nivel };
  const consulta = id
    ? supabaseCliente.from('categorias').update(fila).eq('id', id)
    : supabaseCliente.from('categorias').insert(fila);
  const { error } = await consulta;
  if (error) {
    const texto = /duplicate|unique/i.test(error.message) ? 'Ya existe una categoria con ese nombre.' : 'No se pudo guardar: ' + error.message;
    mostrarMensaje('mensaje-categoria', texto, true);
    return;
  }
  marcarGuardado('form-categoria');
  mostrarMensaje('mensaje-categoria', id ? 'Categoria actualizada.' : `Categoria "${nombre}" agregada.`, false);
  limpiarFormularioCategoria();
  await pintarCategorias();
  llenarSelectsCategorias();
  cargarAdministradores();
  cargarEmpleados();
}

async function manejarClickCategoria(evento) {
  const boton = evento.target.closest('button[data-accion]');
  if (!boton) return;
  const categoria = categoriasCache.find((c) => c.id === boton.dataset.id);
  if (!categoria) return;

  if (boton.dataset.accion === 'editar') {
    if (!(await confirmarSiHayCambios())) return;
    mostrarForm('form-categoria', 'btn-mostrar-form-categoria');
    document.getElementById('cat-id').value = categoria.id;
    document.getElementById('cat-nombre').value = categoria.nombre;
    document.getElementById('cat-nivel').value = categoria.nivel;
    // Las predeterminadas solo cambian de nombre, no de permisos.
    document.getElementById('cat-nivel').disabled = categoria.predeterminada;
    document.getElementById('btn-guardar-categoria').textContent = 'Guardar cambios';
    marcarGuardado('form-categoria');
    return;
  }

  if (boton.dataset.accion === 'borrar') {
    if (boton.dataset.confirmar !== '1') {
      boton.dataset.confirmar = '1';
      boton.classList.add('confirmar');
      boton.title = 'Toca otra vez para borrar';
      setTimeout(() => { boton.dataset.confirmar = ''; boton.classList.remove('confirmar'); }, 4000);
      return;
    }
    const { error } = await supabaseCliente.from('categorias').delete().eq('id', categoria.id);
    if (error) {
      const texto = /foreign key|violates/i.test(error.message)
        ? `No se puede borrar: hay personas en ${categoria.nombre}. Cambialas de categoria primero.`
        : 'No se pudo borrar: ' + error.message;
      mostrarMensaje('mensaje-categoria', texto, true);
      return;
    }
    mostrarMensaje('mensaje-categoria', `Se borro ${categoria.nombre}.`, false);
    await pintarCategorias();
    llenarSelectsCategorias();
  }
}

iniciar();
