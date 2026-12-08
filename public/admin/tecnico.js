// Historial detallado de UN tecnico: fecha, entrada y salida (con ubicacion visible),
// mas las acciones de desactivar/reactivar y eliminar su cuenta.
// Se llega aqui haciendo clic en el nombre de un tecnico desde el panel principal.

let tecnicoId = null;
let tecnicoInfo = null;
let configEmpresa = null;
let fechaHistorialSeleccionada = new Date();

async function iniciar() {
  const perfilAdmin = await requerirSesion(['superadmin', 'admin', 'supervisor', 'encargado']);
  if (!perfilAdmin) return;

  const parametros = new URLSearchParams(window.location.search);
  tecnicoId = parametros.get('id');

  document.getElementById('btn-salir').addEventListener('click', cerrarSesion);

  if (!tecnicoId) {
    document.getElementById('nombre-tecnico').textContent = 'Tecnico no encontrado';
    return;
  }

  configEmpresa = await obtenerConfiguracionEmpresa();

  document.getElementById('cal-anterior').addEventListener('click', () => moverMes(-1));
  document.getElementById('cal-siguiente').addEventListener('click', () => moverMes(1));

  document.getElementById('btn-solicitar-ubicacion').addEventListener('click', solicitarUbicacionAhora);
  document.getElementById('btn-alternar-activo').addEventListener('click', alternarActivo);
  document.getElementById('btn-eliminar-tecnico').addEventListener('click', eliminarTecnico);
  document.getElementById('form-correccion').addEventListener('submit', agregarRegistroCorreccion);
  document.getElementById('corr-fecha').value = formatoFechaISOLocal(new Date());

  await cargarInfoTecnico();
  if (tecnicoInfo) configEmpresa = horarioDe(tecnicoInfo);
  await cargarMes();
  await cargarUbicacionActual();
  setInterval(cargarUbicacionActual, 30 * 1000);
}

async function cargarInfoTecnico() {
  const { data, error } = await supabaseCliente
    .from('perfiles')
    .select('id, nombre, activo, categoria, creado_en, sucursal_id')
    .eq('id', tecnicoId)
    .single();

  if (error || !data) {
    document.getElementById('nombre-tecnico').textContent = 'Tecnico no encontrado';
    return;
  }

  tecnicoInfo = data;
  document.getElementById('nombre-tecnico').textContent = data.nombre;

  const partes = [data.activo ? 'Activo' : 'Inactivo'];
  partes.push(data.categoria ? ETIQUETAS_CATEGORIA[data.categoria] || data.categoria : 'Sin categoria');
  document.getElementById('detalle-tecnico').textContent = partes.join(' — ');

  const btnAlternar = document.getElementById('btn-alternar-activo');
  btnAlternar.textContent = data.activo ? 'Desactivar' : 'Reactivar';
  btnAlternar.hidden = false;
  document.getElementById('btn-eliminar-tecnico').hidden = false;

  const select = document.getElementById('sel-sucursal-empleado');
  select.innerHTML = '<option value="">Sin sucursal</option>' + sucursalesCache
    .map((s) => `<option value="${s.id}">${escaparHtml(s.nombre)}</option>`).join('');
  select.value = data.sucursal_id || '';
  select.onchange = cambiarSucursalEmpleado;
}

async function cambiarSucursalEmpleado(evento) {
  const valor = evento.target.value || null;
  const aviso = document.getElementById('mensaje-sucursal-empleado');
  const { error } = await supabaseCliente.from('perfiles').update({ sucursal_id: valor }).eq('id', tecnicoId);
  aviso.textContent = error ? 'No se pudo guardar: ' + error.message : 'Guardado';
  setTimeout(() => { aviso.textContent = ''; }, 3000);
}

// ---------- Ubicacion en este momento (se actualiza sola cada 30 segundos) ----------

async function cargarUbicacionActual() {
  const { inicio, fin } = rangoHoy();
  const registrosHoyTecnico = await obtenerRegistrosEnRango([tecnicoId], inicio, fin);
  const accion = siguienteAccion(registrosHoyTecnico, configEmpresa && configEmpresa.usa_comida);
  const enJornadaActiva = accion !== 'entrada' && accion !== null;

  const indicador = document.getElementById('indicador-jornada');
  indicador.textContent = enJornadaActiva ? 'En jornada' : 'Sin jornada activa';
  indicador.className = enJornadaActiva ? 'badge badge-activo' : 'badge badge-inactivo';

  const ultimaUbicacion = await obtenerUltimaUbicacion(tecnicoId);
  const panel = document.getElementById('panel-ubicacion-actual');

  if (!ultimaUbicacion) {
    panel.innerHTML = `<p class="historial-vacio">${enJornadaActiva ? 'Esperando su primera ubicacion del dia (puede tardar unos minutos)...' : 'No esta en jornada activa. Aun no hay ubicacion registrada hoy.'}</p>`;
    return;
  }

  const minutos = Math.max(0, Math.round((Date.now() - new Date(ultimaUbicacion.ts_servidor).getTime()) / 60000));
  const haceTexto = minutos === 0 ? 'hace un momento' : `hace ${minutos} min`;
  const url = `https://www.google.com/maps?q=${ultimaUbicacion.lat},${ultimaUbicacion.lng}`;
  const precisionTexto = ultimaUbicacion.precision_m != null ? ` (±${Math.round(ultimaUbicacion.precision_m)} m)` : '';

  const aviso = enJornadaActiva
    ? ''
    : '<p class="historial-vacio">No esta en jornada activa ahorita; esta es su ultima ubicacion conocida de hoy.</p>';

  // Mapa embebido (OpenStreetMap, sin necesidad de llave ni de abrir otra pestaña).
  const margenMapa = 0.006;
  const bbox = [
    ultimaUbicacion.lng - margenMapa,
    ultimaUbicacion.lat - margenMapa,
    ultimaUbicacion.lng + margenMapa,
    ultimaUbicacion.lat + margenMapa,
  ].map((n) => n.toFixed(6)).join(',');
  const srcMapa = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&marker=${ultimaUbicacion.lat},${ultimaUbicacion.lng}&layer=mapnik`;

  panel.innerHTML = `
    ${aviso}
    <iframe class="mapa-ubicacion" src="${srcMapa}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" title="Mapa de la ultima ubicacion"></iframe>
    <p class="ubicacion-actual-texto">
      <i class="ti ti-map-pin" aria-hidden="true"></i>
      <a href="${url}" target="_blank" rel="noopener" class="enlace-tecnico">
        ${ultimaUbicacion.lat.toFixed(5)}, ${ultimaUbicacion.lng.toFixed(5)}
      </a>${precisionTexto} — ${formatoHora(ultimaUbicacion.ts_servidor)} (${haceTexto})
    </p>
  `;
}

// El admin puede pedir la ubicacion de un tecnico fuera del ciclo normal de
// cada 2 minutos (por ejemplo si no esta en jornada activa). Se le manda un
// push; el la comparte al tocarla (ver service-worker.js y tecnico/app.js).
async function solicitarUbicacionAhora() {
  const boton = document.getElementById('btn-solicitar-ubicacion');
  const mensaje = document.getElementById('mensaje-solicitar-ubicacion');
  boton.disabled = true;
  boton.textContent = 'Enviando...';
  mensaje.textContent = '';

  const { data: { session } } = await supabaseCliente.auth.getSession();

  try {
    const respuesta = await fetch(`/api/tecnicos/${tecnicoId}/solicitar-ubicacion`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const resultado = await respuesta.json();

    if (!respuesta.ok) {
      mensaje.textContent = resultado.error || 'No se pudo enviar la solicitud.';
      mensaje.className = 'mensaje-horario-inline error';
      return;
    }

    mensaje.textContent = resultado.enviados > 0
      ? `Se le avisó a ${tecnicoInfo.nombre}. En cuanto la comparta, se actualiza aquí arriba.`
      : `Solicitud enviada. La ubicación de ${tecnicoInfo.nombre} llegará sola en cuanto tenga la app abierta.`;
    mensaje.className = 'mensaje-horario-inline exito';
  } catch (error) {
    mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
    mensaje.className = 'mensaje-horario-inline error';
  } finally {
    boton.disabled = false;
    boton.innerHTML = '<i class="ti ti-current-location" aria-hidden="true"></i> Solicitar ubicacion ahora';
  }
}

// ---------- Mini dashboard + calendario del mes ----------

let mesVisible = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let diaElegido = formatoFechaISOLocal(new Date());
let diasDelMes = {};

function moverMes(delta) {
  mesVisible = new Date(mesVisible.getFullYear(), mesVisible.getMonth() + delta, 1);
  const hoy = new Date();
  diaElegido = mesVisible.getFullYear() === hoy.getFullYear() && mesVisible.getMonth() === hoy.getMonth()
    ? formatoFechaISOLocal(hoy)
    : null;
  cargarMes();
}

// Estado de un dia: a-tiempo, retardo, falta, pendiente (hoy sin entrada), descanso o nada.
async function cargarMes() {
  const inicio = new Date(mesVisible);
  const fin = new Date(mesVisible.getFullYear(), mesVisible.getMonth() + 1, 1);
  const registros = await obtenerRegistrosEnRango([tecnicoId], inicio, fin);
  const porDia = agruparPorDia(registros);
  const hoyClave = formatoFechaISOLocal(new Date());

  const primeraClave = Object.keys(porDia).sort()[0];
  const inicioPersona = new Date(Math.min(
    tecnicoInfo && tecnicoInfo.creado_en ? new Date(tecnicoInfo.creado_en).getTime() : Infinity,
    primeraClave ? new Date(primeraClave + 'T00:00:00').getTime() : Infinity
  ));
  inicioPersona.setHours(0, 0, 0, 0);

  diasDelMes = {};
  const totales = { asistencias: 0, retardos: 0, faltas: 0, horas: 0, laborables: 0 };

  for (let dia = new Date(inicio); dia < fin; dia.setDate(dia.getDate() + 1)) {
    const clave = formatoFechaISOLocal(dia);
    const lista = porDia[clave];
    let estado = 'nada';
    let resumen = null;
    let revisar = false;

    if (lista) {
      const entradaReg = lista.find((r) => r.tipo === 'entrada');
      const jornada = entradaReg && entradaReg.horas_jornada_turno != null ? Number(entradaReg.horas_jornada_turno) : configEmpresa.horas_jornada;
      const horaEntrada = (entradaReg && entradaReg.hora_entrada_turno) || configEmpresa.hora_entrada;
      resumen = calcularResumenDia(lista, jornada);
      const tarde = resumen.entrada && esEntradaConRetardo(resumen.entrada.ts_servidor, horaEntrada);
      estado = tarde ? 'retardo' : 'a-tiempo';
      revisar = lista.some((r) => r.fuera_sucursal || r.sin_internet || r.por_revisar);
      totales.asistencias += 1;
      if (tarde) totales.retardos += 1;
      totales.horas += resumen.horasTrabajadas || 0;
    } else if (dia.getDay() === 0) {
      estado = 'descanso';
    } else if (clave === hoyClave) {
      estado = 'pendiente';
    } else if (clave < hoyClave && dia >= inicioPersona) {
      estado = 'falta';
      totales.faltas += 1;
    }
    if (dia.getDay() !== 0 && clave <= hoyClave && dia >= inicioPersona) totales.laborables += 1;
    diasDelMes[clave] = { estado, resumen, revisar, registros: lista || [] };
  }

  const nombreMes = inicio.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
  document.getElementById('cal-titulo').textContent = nombreMes.charAt(0).toUpperCase() + nombreMes.slice(1);
  document.getElementById('kpi-asistencias').textContent = `${totales.asistencias}/${totales.laborables}`;
  document.getElementById('kpi-retardos').textContent = totales.retardos;
  document.getElementById('kpi-faltas').textContent = totales.faltas;
  document.getElementById('kpi-horas').textContent = Math.round(totales.horas);
  document.getElementById('kpis-nota').textContent = `Resumen de ${nombreMes}`;

  pintarCalendario();
  pintarDetalleDia();
}

function pintarCalendario() {
  const contenedor = document.getElementById('calendario');
  const nombres = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  let html = nombres.map((n) => `<div class="cal-dia-nombre">${n}</div>`).join('');
  const primerDia = (mesVisible.getDay() + 6) % 7; // lunes = 0
  for (let i = 0; i < primerDia; i++) html += '<div></div>';

  const hoyClave = formatoFechaISOLocal(new Date());
  for (const [clave, info] of Object.entries(diasDelMes)) {
    const numero = Number(clave.slice(8));
    const clases = ['cal-dia', 'estado-' + info.estado];
    if (clave === hoyClave) clases.push('es-hoy');
    if (clave === diaElegido) clases.push('elegido');
    const marca = info.revisar ? '<i class="cal-marca" title="Revisar"></i>' : '';
    html += `<button type="button" class="${clases.join(' ')}" data-dia="${clave}">${numero}${marca}</button>`;
  }
  contenedor.innerHTML = html;
  contenedor.querySelectorAll('.cal-dia').forEach((boton) => {
    boton.addEventListener('click', () => {
      diaElegido = boton.dataset.dia;
      pintarCalendario();
      pintarDetalleDia();
    });
  });
}

const TEXTO_ESTADO = {
  'a-tiempo': ['A tiempo', 'badge-activo'],
  retardo: ['Retardo', 'badge-retardo'],
  falta: ['Falta', 'badge-falta'],
  pendiente: ['Aún no llega', 'badge-inactivo'],
  descanso: ['Descanso', 'badge-inactivo'],
  nada: ['Sin registros', 'badge-inactivo'],
};

function pintarDetalleDia() {
  const titulo = document.getElementById('detalle-dia-titulo');
  const estadoEl = document.getElementById('detalle-dia-estado');
  const cuerpo = document.getElementById('detalle-dia');
  const info = diaElegido && diasDelMes[diaElegido];

  if (!info) {
    titulo.textContent = 'Elige un día del calendario';
    estadoEl.textContent = '';
    estadoEl.className = 'badge';
    cuerpo.innerHTML = '';
    return;
  }

  const [anio, mes, dia] = diaElegido.split('-').map(Number);
  const fecha = new Date(anio, mes - 1, dia);
  const texto = fecha.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  titulo.textContent = texto.charAt(0).toUpperCase() + texto.slice(1);
  const [etiqueta, clase] = TEXTO_ESTADO[info.estado];
  estadoEl.textContent = etiqueta;
  estadoEl.className = 'badge ' + clase;

  if (!info.resumen) {
    cuerpo.innerHTML = `<p class="historial-vacio">${info.estado === 'falta' ? 'No checó ese día.' : 'Sin checadas.'}</p>`;
    return;
  }

  const r = info.resumen;
  const avisos = [];
  for (const reg of info.registros) {
    if (reg.fuera_sucursal) avisos.push('Checó fuera de su sucursal');
    if (reg.sin_internet) avisos.push('Checó sin internet');
    if (reg.por_revisar) avisos.push(reg.por_revisar.replace('Ubicacion simulada', 'GPS falso'));
  }
  const fila = (icono, nombre, registro) => `
    <div class="dia-fila">
      <span class="dia-fila-nombre"><i class="ti ${icono}" aria-hidden="true"></i>${nombre}</span>
      <span class="dia-fila-valor">${registro ? celdaConUbicacion(registro) + etiquetaNota(registro) : '<span class="hora-registro vacia">—</span>'}</span>
    </div>`;
  cuerpo.innerHTML = `
    ${fila('ti-login', 'Entrada', r.entrada)}
    ${r.inicioComida || r.finComida ? fila('ti-tools-kitchen-2', 'Comida', r.inicioComida) + fila('ti-arrow-back-up', 'Regreso', r.finComida) : ''}
    ${fila('ti-logout', 'Salida', r.salida)}
    <div class="dia-total">
      <span>Horas trabajadas</span>
      <strong>${r.horasTrabajadas != null ? r.horasTrabajadas.toFixed(1) + ' h' : '—'}${r.horasExtra > 0 ? ` <small>(+${r.horasExtra.toFixed(1)} extra)</small>` : ''}</strong>
    </div>
    ${avisos.length ? `<p class="dia-avisos"><i class="ti ti-alert-triangle" aria-hidden="true"></i>${[...new Set(avisos)].map(escaparHtml).join(' · ')}</p>` : ''}
  `;
}

// Etiqueta chiquita junto a una hora cuando ese registro tiene una nota especial
// (agregado a mano por un administrador, o comida omitida).
function etiquetaNota(registro) {
  if (!registro || !registro.nota) return '';
  if (registro.nota === NOTA_AGREGADO_ADMIN) return ' <span class="etiqueta-informativa">agregado</span>';
  if (registro.nota === NOTA_COMIDA_OMITIDA) return ' <span class="etiqueta-informativa">omitida</span>';
  return '';
}

// ---------- Desactivar / reactivar / eliminar ----------

async function alternarActivo() {
  const nuevoEstado = !tecnicoInfo.activo;
  const confirmacion = nuevoEstado
    ? `¿Reactivar a ${tecnicoInfo.nombre}? Va a poder volver a entrar y registrar su jornada.`
    : `¿Desactivar a ${tecnicoInfo.nombre}? Ya no va a poder iniciar sesion ni registrar entrada/salida. Su historial de horas se conserva completo.`;

  if (!confirm(confirmacion)) return;

  const { error } = await supabaseCliente
    .from('perfiles')
    .update({ activo: nuevoEstado })
    .eq('id', tecnicoId);

  if (error) {
    alert('No se pudo actualizar: ' + error.message);
    return;
  }

  await cargarInfoTecnico();
}

async function eliminarTecnico() {
  const confirmado = confirm(
    `¿Eliminar definitivamente a ${tecnicoInfo.nombre}?\n\n` +
    'Esto solo funciona si nunca ha registrado asistencia. Si ya tiene historial, ' +
    'te vamos a pedir que lo desactives en su lugar. Esta accion no se puede deshacer.'
  );
  if (!confirmado) return;

  const { data: { session } } = await supabaseCliente.auth.getSession();

  try {
    const respuesta = await fetch(`/api/tecnicos/${tecnicoId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const resultado = await respuesta.json();

    if (!respuesta.ok) {
      alert(resultado.error || 'No se pudo eliminar al tecnico.');
      return;
    }

    alert(`${tecnicoInfo.nombre} fue eliminado. Vas a volver al panel.`);
    window.location.href = '/admin/';
  } catch (error) {
    alert('No se pudo conectar con el servidor. Intenta de nuevo.');
  }
}

// ---------- Agregar registro (correccion de administrador) ----------
// Para cuando a un tecnico se le olvido por completo checar algo. Nunca edita ni
// borra nada existente: solo agrega un renglon nuevo, marcado como "agregado".

const ETIQUETAS_TIPO_CORTO = {
  entrada: 'Entrada',
  salida: 'Salida',
};

async function agregarRegistroCorreccion(evento) {
  evento.preventDefault();

  const tipo = document.getElementById('corr-tipo').value;
  const fecha = document.getElementById('corr-fecha').value;
  const hora = document.getElementById('corr-hora').value;

  if (!hora) {
    mostrarMensajeCorreccion('Elige una hora.', true);
    return;
  }

  const confirmado = confirm(
    `¿Agregar "${ETIQUETAS_TIPO_CORTO[tipo]}" para ${tecnicoInfo.nombre} el ${fecha} a las ${hora}?\n\n` +
    'Esto se guarda de forma permanente en su historial, marcado como agregado por ti.'
  );
  if (!confirmado) return;

  const boton = document.getElementById('btn-agregar-registro');
  boton.disabled = true;
  boton.textContent = 'Agregando...';

  const { data: { session } } = await supabaseCliente.auth.getSession();

  try {
    const respuesta = await fetch('/api/registros', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ tecnicoId, tipo, fecha, hora }),
    });
    const resultado = await respuesta.json();

    if (!respuesta.ok) {
      mostrarMensajeCorreccion(resultado.error || 'No se pudo agregar el registro.', true);
      return;
    }

    mostrarMensajeCorreccion('Registro agregado correctamente.', false);
    document.getElementById('corr-hora').value = '';

    await cargarMes();
    await cargarUbicacionActual();
  } catch (error) {
    mostrarMensajeCorreccion('No se pudo conectar con el servidor. Intenta de nuevo.', true);
  } finally {
    boton.disabled = false;
    boton.textContent = 'Agregar registro';
  }
}

function mostrarMensajeCorreccion(texto, esError) {
  const caja = document.getElementById('mensaje-correccion');
  caja.textContent = texto;
  caja.className = esError ? 'mensaje-confirmacion advertencia' : 'mensaje-confirmacion exito';
  caja.hidden = false;
  setTimeout(() => { caja.hidden = true; }, 5000);
}

iniciar();
