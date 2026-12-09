// Perfil del colaborador: su horario propio (sustituye al de la sucursal) y sus
// vacaciones y faltas justificadas (con foto de la receta o justificante).
// Usa tecnicoId, tecnicoInfo, configEmpresa y cargarMes() de tecnico.js.

const NOMBRES_DIAS = [['L', 1], ['M', 2], ['M', 3], ['J', 4], ['V', 5], ['S', 6], ['D', 0]];
const BUCKET_JUSTIFICANTES = 'justificantes';

let modoHorario = 'sucursal';
let diasElegidos = [...DIAS_LABORALES_DEFAULT];
let todasLasAusencias = [];
let tipoAusencia = 'vacaciones';
let fotoAusencia = null; // { blob, nombre, tipo }
const urlsFirmadas = {};

function puedeEditarPerfil() {
  const rol = window.perfilActual && window.perfilActual.rol;
  return ['superadmin', 'admin', 'encargado'].includes(rol);
}

// tecnico.js la llama cuando ya cargo al colaborador.
function iniciarHorarioAusencias() {
  if (!tecnicoInfo) return;
  const editable = puedeEditarPerfil();
  const primerNombre = (tecnicoInfo.nombre || '').trim().split(/\s+/)[0] || '';
  document.getElementById('titulo-horario-propio').textContent = primerNombre ? `Horario de ${primerNombre}` : 'Horario';

  // ----- Horario propio -----
  modoHorario = tecnicoInfo.horario_propio ? 'propio' : 'sucursal';
  diasElegidos = Array.isArray(tecnicoInfo.dias_laborales) && tecnicoInfo.dias_laborales.length
    ? tecnicoInfo.dias_laborales.map(Number)
    : [...DIAS_LABORALES_DEFAULT];
  const base = horarioBaseDe(tecnicoInfo);
  document.getElementById('hp-entrada').value = (tecnicoInfo.hora_entrada_propia || base.hora_entrada || '09:00').slice(0, 5);
  document.getElementById('hp-salida').value = (tecnicoInfo.hora_salida_propia || base.hora_salida || '18:00').slice(0, 5);
  document.getElementById('hp-comida').checked = tecnicoInfo.horario_propio ? !!tecnicoInfo.usa_comida_propia : !!base.usa_comida;
  document.getElementById('hp-minutos').value = tecnicoInfo.minutos_comida_propia || base.minutos_comida || 60;

  document.querySelectorAll('.seg-control button').forEach((b) => {
    b.addEventListener('click', () => { modoHorario = b.dataset.modo; pintarHorarioPropio(); });
  });
  document.getElementById('hp-comida').addEventListener('change', pintarHorarioPropio);
  document.getElementById('form-horario-propio').addEventListener('submit', guardarHorarioPropio);
  vigilarFormulario('form-horario-propio');

  if (!editable) {
    document.querySelectorAll('#form-horario-propio input, #form-horario-propio button').forEach((el) => { el.disabled = true; });
    document.getElementById('hp-guardar').hidden = true;
    document.getElementById('btn-nueva-ausencia').hidden = true;
  }
  pintarHorarioPropio();

  // ----- Vacaciones y justificantes -----
  document.getElementById('btn-nueva-ausencia').addEventListener('click', abrirFormularioAusencia);
  document.getElementById('aus-cancelar').addEventListener('click', cerrarFormularioAusencia);
  document.querySelectorAll('.aus-tipo').forEach((b) => {
    b.addEventListener('click', () => { tipoAusencia = b.dataset.tipo; pintarTipoAusencia(); });
  });
  document.getElementById('aus-desde').addEventListener('change', () => {
    const desde = document.getElementById('aus-desde').value;
    const hasta = document.getElementById('aus-hasta');
    if (desde && (!hasta.value || hasta.value < desde)) hasta.value = desde;
  });
  document.getElementById('aus-foto').addEventListener('change', elegirFotoAusencia);
  document.getElementById('form-ausencia').addEventListener('submit', guardarAusencia);
  vigilarFormulario('form-ausencia', cerrarFormularioAusencia);

  document.getElementById('visor-cerrar').addEventListener('click', () => { document.getElementById('visor-foto').hidden = true; });
  document.getElementById('visor-foto').addEventListener('click', (e) => {
    if (e.target.id === 'visor-foto') document.getElementById('visor-foto').hidden = true;
  });

  cargarListaAusencias();
}

// ---------- Horario propio ----------

function pintarHorarioPropio() {
  document.querySelectorAll('.seg-control button').forEach((b) => b.classList.toggle('activo', b.dataset.modo === modoHorario));
  const propio = modoHorario === 'propio';
  document.getElementById('hp-detalle').hidden = !propio;

  const cont = document.getElementById('hp-dias');
  cont.innerHTML = NOMBRES_DIAS.map(([letra, num]) =>
    `<button type="button" class="hp-dia${diasElegidos.includes(num) ? ' activo' : ''}" data-dia="${num}" aria-pressed="${diasElegidos.includes(num)}">${letra}</button>`).join('');
  cont.querySelectorAll('.hp-dia').forEach((b) => {
    b.disabled = !puedeEditarPerfil();
    b.addEventListener('click', () => {
      const num = Number(b.dataset.dia);
      diasElegidos = diasElegidos.includes(num) ? diasElegidos.filter((d) => d !== num) : [...diasElegidos, num].sort();
      formulariosConCambios.add('form-horario-propio');
      pintarHorarioPropio();
    });
  });
  document.getElementById('hp-minutos-fila').hidden = !document.getElementById('hp-comida').checked;

  const base = horarioBaseDe(tecnicoInfo);
  const nombreBase = base.sucursal ? base.sucursal.nombre : 'la empresa';
  const rango = base.hora_entrada ? ` (${String(base.hora_entrada).slice(0, 5)} – ${base.hora_salida ? String(base.hora_salida).slice(0, 5) : '--'})` : '';
  const nombre = (tecnicoInfo.nombre || '').trim().split(/\s+/)[0];
  document.getElementById('hp-nota').textContent = propio
    ? `Reemplaza al horario de ${nombreBase}${rango} solo para ${nombre}.`
    : `Usa el horario de ${nombreBase}${rango}, de lunes a sábado.`;
}

function calcularJornadaPropia(entrada, salida, usaComida, minutosComida) {
  const [h1, m1] = entrada.split(':').map(Number);
  const [h2, m2] = salida.split(':').map(Number);
  let horas = (h2 * 60 + m2 - h1 * 60 - m1) / 60;
  if (usaComida) horas -= minutosComida / 60;
  return Math.max(1, Math.round(horas * 2) / 2);
}

async function guardarHorarioPropio(evento) {
  evento.preventDefault();
  const mensaje = document.getElementById('hp-mensaje');
  const propio = modoHorario === 'propio';
  const cambios = { horario_propio: propio };

  if (propio) {
    const entrada = document.getElementById('hp-entrada').value;
    const salida = document.getElementById('hp-salida').value;
    if (!entrada || !salida) return mostrarMensajeInline(mensaje, 'Pon la hora de entrada y de salida.', true);
    if (salida <= entrada) return mostrarMensajeInline(mensaje, 'La salida debe ser después de la entrada.', true);
    if (diasElegidos.length === 0) return mostrarMensajeInline(mensaje, 'Elige al menos un día de trabajo.', true);
    const usaComida = document.getElementById('hp-comida').checked;
    const minutos = Math.min(240, Math.max(5, parseInt(document.getElementById('hp-minutos').value, 10) || 60));
    Object.assign(cambios, {
      hora_entrada_propia: entrada,
      hora_salida_propia: salida,
      usa_comida_propia: usaComida,
      minutos_comida_propia: minutos,
      horas_jornada_propia: calcularJornadaPropia(entrada, salida, usaComida, minutos),
      dias_laborales: diasElegidos,
    });
  }

  const boton = document.getElementById('hp-guardar');
  boton.disabled = true;
  const { error } = await supabaseCliente.from('perfiles').update(cambios).eq('id', tecnicoId);
  boton.disabled = false;
  if (error) return mostrarMensajeInline(mensaje, 'No se pudo guardar: ' + error.message, true);

  Object.assign(tecnicoInfo, cambios);
  if (!propio) tecnicoInfo.horario_propio = false;
  configEmpresa = horarioDe(tecnicoInfo);
  marcarGuardado('form-horario-propio');
  mostrarMensajeInline(mensaje, 'Horario guardado', false);
  pintarHorarioPropio();
  await cargarMes();
}

function mostrarMensajeInline(el, texto, esError) {
  el.textContent = texto;
  el.className = 'mensaje-horario-inline ' + (esError ? 'error' : 'exito');
  setTimeout(() => { if (el.textContent === texto) el.textContent = ''; }, 4000);
}

// ---------- Vacaciones y justificantes ----------

async function cargarListaAusencias() {
  todasLasAusencias = await obtenerAusencias([tecnicoId]);
  pintarListaAusencias();
}

function rangoFechasTexto(a) {
  const f = (clave) => {
    const [y, m, d] = clave.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '');
  };
  if (a.desde === a.hasta) return f(a.desde);
  const dias = Math.round((new Date(a.hasta + 'T00:00:00') - new Date(a.desde + 'T00:00:00')) / 86400000) + 1;
  return `${f(a.desde)} – ${f(a.hasta)} · ${dias} días`;
}

function iconoAusencia(tipo) {
  return tipo === 'vacaciones'
    ? '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
    : '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>';
}

function miniaturaFoto(a, clase = 'aus-thumb') {
  if (!a.foto_path) return '';
  if (/\.pdf$/i.test(a.foto_path)) return `<button type="button" class="${clase} aus-thumb-pdf" data-foto="${escaparHtml(a.foto_path)}">PDF</button>`;
  return `<button type="button" class="${clase}" data-foto="${escaparHtml(a.foto_path)}" aria-label="Ver justificante"><img alt="" data-src-foto="${escaparHtml(a.foto_path)}" /></button>`;
}

function pintarListaAusencias() {
  const cont = document.getElementById('lista-ausencias');
  if (todasLasAusencias.length === 0) {
    cont.innerHTML = '<p class="historial-vacio">Sin vacaciones ni justificantes registrados.</p>';
    return;
  }
  const editable = puedeEditarPerfil();
  cont.innerHTML = todasLasAusencias.map((a) => `
    <div class="aus-item">
      <div class="aus-ico ${a.tipo === 'vacaciones' ? 'vac' : 'jus'}">${iconoAusencia(a.tipo)}</div>
      <div class="aus-txt">
        <b>${a.tipo === 'vacaciones' ? 'Vacaciones' : 'Falta justificada'}</b>
        <small>${escaparHtml(rangoFechasTexto(a))}${a.motivo ? ' · ' + escaparHtml(a.motivo) : ''}</small>
      </div>
      ${miniaturaFoto(a)}
      ${editable ? `<button type="button" class="aus-quitar" data-id="${a.id}" aria-label="Quitar">&times;</button>` : ''}
    </div>`).join('');
  cont.querySelectorAll('.aus-quitar').forEach((b) => b.addEventListener('click', () => quitarAusencia(b.dataset.id)));
  activarFotosAusencia(cont);
}

// Detalle de un dia con vacaciones o falta justificada (lo usa tecnico.js).
function htmlDetalleAusencia(a) {
  const registrado = a.creado_en ? new Date(a.creado_en).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '') : '';
  return `
    <div class="aus-detalle">
      ${a.foto_path ? miniaturaFoto(a, 'aus-thumb grande') : `<div class="aus-ico grande ${a.tipo === 'vacaciones' ? 'vac' : 'jus'}">${iconoAusencia(a.tipo)}</div>`}
      <div>
        <b>${a.motivo ? escaparHtml(a.motivo) : (a.tipo === 'vacaciones' ? 'Vacaciones' : 'Falta justificada')}</b>
        <p>${escaparHtml(rangoFechasTexto(a))}</p>
        ${a.foto_path ? '<p>Toca la foto para verla completa.</p>' : ''}
        ${registrado ? `<p class="aus-detalle-pie">Registrado el ${escaparHtml(registrado)}</p>` : ''}
      </div>
    </div>`;
}

async function urlFoto(path) {
  if (urlsFirmadas[path]) return urlsFirmadas[path];
  const { data, error } = await supabaseCliente.storage.from(BUCKET_JUSTIFICANTES).createSignedUrl(path, 3600);
  if (error || !data) return null;
  urlsFirmadas[path] = data.signedUrl;
  return data.signedUrl;
}

function activarFotosAusencia(contenedor) {
  contenedor.querySelectorAll('img[data-src-foto]').forEach(async (img) => {
    const url = await urlFoto(img.dataset.srcFoto);
    if (url) img.src = url;
  });
  contenedor.querySelectorAll('[data-foto]').forEach((b) => {
    b.addEventListener('click', async () => {
      const url = await urlFoto(b.dataset.foto);
      if (!url) return;
      if (/\.pdf$/i.test(b.dataset.foto)) { window.open(url, '_blank', 'noopener'); return; }
      document.getElementById('visor-img').src = url;
      document.getElementById('visor-foto').hidden = false;
    });
  });
}

function abrirFormularioAusencia() {
  const form = document.getElementById('form-ausencia');
  form.reset();
  fotoAusencia = null;
  document.getElementById('aus-foto-prev').hidden = true;
  document.getElementById('aus-foto-texto').textContent = 'Tomar foto o elegir de la galería';
  const hoy = formatoFechaISOLocal(new Date());
  document.getElementById('aus-desde').value = diaElegido || hoy;
  document.getElementById('aus-hasta').value = diaElegido || hoy;
  tipoAusencia = diaElegido && diasDelMes[diaElegido] && diasDelMes[diaElegido].estado === 'falta' ? 'justificada' : 'vacaciones';
  pintarTipoAusencia();
  form.hidden = false;
  document.getElementById('btn-nueva-ausencia').hidden = true;
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function cerrarFormularioAusencia() {
  const form = document.getElementById('form-ausencia');
  form.hidden = true;
  marcarGuardado('form-ausencia');
  document.getElementById('btn-nueva-ausencia').hidden = !puedeEditarPerfil();
}

function pintarTipoAusencia() {
  document.querySelectorAll('.aus-tipo').forEach((b) => b.classList.toggle('activo', b.dataset.tipo === tipoAusencia));
  document.getElementById('aus-foto-titulo').textContent = tipoAusencia === 'justificada'
    ? 'Foto del justificante o receta'
    : 'Foto o documento (opcional)';
  document.getElementById('aus-motivo').placeholder = tipoAusencia === 'justificada' ? 'Ej. Cita médica' : 'Ej. Vacaciones de fin de año';
}

// Reduce la foto (max 1600 px, JPEG) para que suba rapido desde el celular.
async function reducirImagen(archivo) {
  try {
    const bitmap = await createImageBitmap(archivo);
    const escala = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * escala);
    canvas.height = Math.round(bitmap.height * escala);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
    return blob ? { blob, ext: 'jpg', tipo: 'image/jpeg' } : null;
  } catch (e) {
    return null;
  }
}

async function elegirFotoAusencia(evento) {
  const archivo = evento.target.files && evento.target.files[0];
  const prev = document.getElementById('aus-foto-prev');
  const texto = document.getElementById('aus-foto-texto');
  if (!archivo) return;
  if (archivo.type === 'application/pdf') {
    fotoAusencia = { blob: archivo, ext: 'pdf', tipo: 'application/pdf' };
    prev.hidden = true;
    texto.textContent = `PDF: ${archivo.name} · toca para cambiar`;
    return;
  }
  const reducida = await reducirImagen(archivo);
  const ext = (archivo.name.split('.').pop() || 'jpg').toLowerCase();
  fotoAusencia = reducida || { blob: archivo, ext, tipo: archivo.type || 'image/jpeg' };
  prev.src = URL.createObjectURL(fotoAusencia.blob);
  prev.hidden = false;
  texto.textContent = 'Toca para cambiar la foto';
}

async function guardarAusencia(evento) {
  evento.preventDefault();
  const mensaje = document.getElementById('aus-mensaje');
  const desde = document.getElementById('aus-desde').value;
  const hasta = document.getElementById('aus-hasta').value;
  const motivo = document.getElementById('aus-motivo').value.trim();
  if (!desde || !hasta) return mostrarMensajeInline(mensaje, 'Pon las fechas.', true);
  if (hasta < desde) return mostrarMensajeInline(mensaje, '"Hasta" no puede ser antes de "Desde".', true);
  if (tipoAusencia === 'justificada' && !motivo && !fotoAusencia) {
    return mostrarMensajeInline(mensaje, 'Escribe el motivo o agrega la foto del justificante.', true);
  }

  const boton = document.getElementById('aus-guardar');
  boton.disabled = true;
  boton.textContent = 'Guardando...';
  try {
    let fotoPath = null;
    if (fotoAusencia) {
      fotoPath = `${tecnicoId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${fotoAusencia.ext}`;
      const { error: errorFoto } = await supabaseCliente.storage
        .from(BUCKET_JUSTIFICANTES)
        .upload(fotoPath, fotoAusencia.blob, { contentType: fotoAusencia.tipo, upsert: false });
      if (errorFoto) throw new Error('No se pudo subir la foto: ' + errorFoto.message);
    }
    const { error } = await supabaseCliente.from('ausencias').insert({
      tecnico_id: tecnicoId, tipo: tipoAusencia, desde, hasta, motivo: motivo || null, foto_path: fotoPath,
    });
    if (error) throw new Error('No se pudo guardar: ' + error.message);

    cerrarFormularioAusencia();
    await cargarListaAusencias();
    await cargarMes();
  } catch (e) {
    mostrarMensajeInline(mensaje, e.message, true);
  } finally {
    boton.disabled = false;
    boton.textContent = 'Guardar';
  }
}

async function quitarAusencia(id) {
  const a = todasLasAusencias.find((x) => x.id === id);
  if (!a) return;
  const texto = `¿Quitar ${a.tipo === 'vacaciones' ? 'las vacaciones' : 'la falta justificada'} (${rangoFechasTexto(a)})?`;
  if (!confirm(texto)) return;
  const { error } = await supabaseCliente.from('ausencias').delete().eq('id', id);
  if (error) { alert('No se pudo quitar: ' + error.message); return; }
  if (a.foto_path) await supabaseCliente.storage.from(BUCKET_JUSTIFICANTES).remove([a.foto_path]);
  await cargarListaAusencias();
  await cargarMes();
}
