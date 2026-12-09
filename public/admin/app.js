// Panel de administracion: tablero de hoy y lista de tecnicos con buscador.
// El detalle de cada tecnico (fechas, horas, y las acciones de
// desactivar/reactivar/eliminar) vive en su propia pagina: /admin/tecnico.html

let perfilAdmin = null;
let configEmpresa = null;
let tecnicosActivos = [];
let todosLosTecnicosCache = [];
let fechaResumenSeleccionada = new Date();
// null = todas las sucursales; 'ninguna' = empleados sin sucursal; si no, el id.
let sucursalSeleccionada = null;
let filasDelDia = [];

async function iniciar() {
  perfilAdmin = await requerirSesion(['superadmin', 'admin', 'supervisor', 'encargado']);
  if (!perfilAdmin) return;

  document.getElementById('saludo-admin').textContent = `Hola, ${perfilAdmin.nombre}`;
  const fechaTexto = new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  document.getElementById('fecha-hoy').textContent =
    fechaTexto.charAt(0).toUpperCase() + fechaTexto.slice(1);
  document.getElementById('btn-salir').addEventListener('click', cerrarSesion);


  const inputFecha = document.getElementById('fecha-resumen-dia');
  inputFecha.value = formatoFechaISOLocal(fechaResumenSeleccionada);
  inputFecha.addEventListener('change', () => {
    if (!inputFecha.value) return;
    const [anio, mes, dia] = inputFecha.value.split('-').map(Number);
    fechaResumenSeleccionada = new Date(anio, mes - 1, dia);
    cargarResumenDelDia();
  });


  configEmpresa = await obtenerConfiguracionEmpresa();
  if (perfilAdmin.rol === 'encargado') {
    sucursalSeleccionada = perfilAdmin.sucursal_id || 'ninguna';
    sucursalesCache = sucursalesCache.filter((s) => s.id === perfilAdmin.sucursal_id);
  }
  tecnicosActivos = await obtenerTecnicosActivos();
  todosLosTecnicosCache = await obtenerTodosLosTecnicos();
  await cargarResumenDelDia();
}

// ---------- Resumen del dia: a que hora entro cada tecnico ----------

// Formatea un texto "HH:MM:SS" (como viene hora_entrada de Supabase) sin pasar
// por Date/UTC, para no correr el riesgo de desfasarlo por la zona horaria.
function formatoHoraTexto(horaTexto) {
  const [h, m] = horaTexto.split(':').map(Number);
  const ampm = h < 12 ? 'a.m.' : 'p.m.';
  let h12 = h % 12;
  if (h12 === 0) h12 = 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

// Dos iniciales para el avatar (primer nombre + primer apellido).
function obtenerIniciales(nombre) {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  const iniciales = partes.slice(0, 2).map((p) => p.charAt(0).toUpperCase());
  return iniciales.join('') || '?';
}

async function cargarResumenDelDia() {
  const { inicio, fin } = limitesDelDiaLocal(fechaResumenSeleccionada);
  const idsTecnicos = tecnicosActivos.map((t) => t.id);
  const [registros, ausencias] = await Promise.all([
    obtenerRegistrosEnRango(idsTecnicos, inicio, fin),
    obtenerAusencias(idsTecnicos, inicio, new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + 1)),
  ]);
  const porTecnico = agruparPorTecnico(registros);
  const claveDia = formatoFechaISOLocal(inicio);

  const filas = tecnicosActivos.map((tecnico) => {
    const registrosDelTecnico = porTecnico[tecnico.id] || [];
    const entrada = registrosDelTecnico.find((r) => r.tipo === 'entrada') || null;
    const horario = horarioDe(tecnico);
    const esRetardo = !!(entrada && horario.hora_entrada
      && esEntradaConRetardo(entrada.ts_servidor, horario.hora_entrada));
    const ausencia = ausenciaDelDia(ausencias, tecnico.id, claveDia);
    const laboral = esDiaLaboral(horario, inicio);
    return { tecnico, entrada, esRetardo, registros: registrosDelTecnico, ausencia, laboral };
  });

  // Quien entro mas temprano va arriba; quien todavia no registra, hasta abajo.
  filas.sort((a, b) => {
    if (a.entrada && b.entrada) return new Date(a.entrada.ts_servidor) - new Date(b.entrada.ts_servidor);
    if (a.entrada) return -1;
    if (b.entrada) return 1;
    return a.tecnico.nombre.localeCompare(b.tecnico.nombre);
  });

  filasDelDia = filas;
  pintarDashboard();
}

// ---------- Dashboard por sucursal ----------
// Un bloque por sucursal: presentes de cuantos, a tiempo / retardo / faltan,
// barra de asistencia y la lista de su gente con su estado de ahorita.

function perteneceASeleccion(tecnico) {
  if (sucursalSeleccionada === null) return true;
  if (sucursalSeleccionada === 'ninguna') return !tecnico.sucursal_id;
  return tecnico.sucursal_id === sucursalSeleccionada;
}

function estadoDeFila(fila) {
  if (!fila.entrada && fila.ausencia) return { clave: fila.ausencia.tipo, texto: TEXTO_AUSENCIA[fila.ausencia.tipo], detalle: '', nota: fila.ausencia.motivo || '' };
  if (!fila.entrada && fila.laboral === false) return { clave: 'descanso', texto: 'Descansa', detalle: '', nota: 'Hoy no le toca' };
  if (!fila.entrada) return { clave: 'falta', texto: 'Falta', detalle: '' };
  const tipos = new Set(fila.registros.map((r) => r.tipo));
  const hora = formatoHora(fila.entrada.ts_servidor);
  if (tipos.has('salida')) return { clave: 'salio', texto: 'Salio', detalle: hora };
  if (tipos.has('inicio_comida') && !tipos.has('fin_comida')) return { clave: 'comida', texto: 'En comida', detalle: hora };
  return fila.esRetardo
    ? { clave: 'retardo', texto: 'Retardo', detalle: hora }
    : { clave: 'a-tiempo', texto: 'A tiempo', detalle: hora };
}

// Colores de acento por sucursal (dentro de la paleta del logo).
const ACENTOS_SUCURSAL = ['rojo', 'amarillo', 'negro', 'naranja'];

function bloqueSucursal(nombre, sucursal, filas, indice = 0) {
  const presentes = filas.filter((f) => f.entrada).length;
  const aTiempo = filas.filter((f) => f.entrada && !f.esRetardo).length;
  const retardos = filas.filter((f) => f.entrada && f.esRetardo).length;
  const fuera = filas.filter((f) => !f.entrada && (f.ausencia || f.laboral === false)).length;
  const faltan = filas.length - presentes - fuera;
  const esperados = filas.length - fuera;
  const pct = esperados ? Math.round((presentes / esperados) * 100) : 0;
  const horario = sucursal && sucursal.hora_entrada
    ? `${formatoHoraTexto(sucursal.hora_entrada)} – ${sucursal.hora_salida ? formatoHoraTexto(sucursal.hora_salida) : '--'}`
    : '';
  const acento = sucursal ? ACENTOS_SUCURSAL[indice % ACENTOS_SUCURSAL.length] : 'gris';

  const orden = { retardo: 0, falta: 1, comida: 2, 'a-tiempo': 3, salio: 4, justificada: 5, vacaciones: 6, descanso: 7 };
  const filasOrdenadas = filas
    .map((f) => ({ f, e: estadoDeFila(f) }))
    .sort((a, b) => orden[a.e.clave] - orden[b.e.clave] || a.f.tecnico.nombre.localeCompare(b.f.tecnico.nombre));

  const iconos = { 'a-tiempo': '✓', retardo: '⏰', falta: '✕', comida: '🍽', salio: '👋', vacaciones: '☀', justificada: '📄', descanso: '–' };
  const personas = filasOrdenadas.length
    ? filasOrdenadas.map(({ f, e }, i) => `
        <a href="/admin/tecnico.html?id=${f.tecnico.id}" class="d2-persona" style="--i:${i}">
          <span class="d2-avatar estado-${e.clave}">${escaparHtml(obtenerIniciales(f.tecnico.nombre))}</span>
          <span class="d2-persona-texto">
            <strong>${escaparHtml(f.tecnico.nombre)}</strong>
            <small>${e.detalle ? 'Entró ' + e.detalle : e.nota ? escaparHtml(e.nota) : 'Sin checar hoy'}</small>
          </span>
          <span class="d2-chip estado-${e.clave}"><i aria-hidden="true">${iconos[e.clave]}</i>${e.texto === 'Salio' ? 'Salió' : e.texto}</span>
        </a>`).join('')
    : '<p class="dash-vacio">Sin empleados asignados. Asígnalos desde Configuración o desde la ficha de cada empleado.</p>';

  // Anillo de asistencia (SVG): circunferencia de r=34 ≈ 213.6
  const circ = 2 * Math.PI * 34;
  const anillo = `
    <svg class="d2-anillo" viewBox="0 0 80 80" aria-hidden="true">
      <circle cx="40" cy="40" r="34" class="d2-anillo-fondo"/>
      <circle cx="40" cy="40" r="34" class="d2-anillo-valor" style="--lleno:${(circ * (1 - pct / 100)).toFixed(1)};stroke-dasharray:${circ.toFixed(1)}"/>
    </svg>`;

  return `
    <section class="d2-sucursal acento-${acento}" style="--i:${indice}">
      <header class="d2-cabecera">
        <div class="d2-titulo">
          <span class="d2-etiqueta">${sucursal ? 'Sucursal' : 'Equipo'}</span>
          <h2>${escaparHtml(nombre)}</h2>
          ${horario ? `<p><span class="d2-nowrap">🕘 ${horario}</span>${sucursal.usa_comida ? ` <span class="d2-nowrap">· 🍽 ${sucursal.minutos_comida || 60} min</span>` : ''}</p>` : ''}
        </div>
        <div class="d2-anillo-caja" title="${pct}% presentes">
          ${anillo}
          <div class="d2-anillo-texto"><strong>${presentes}</strong><span>de ${esperados}</span></div>
        </div>
      </header>
      <div class="d2-kpis">
        <div class="d2-kpi verde"><strong>${aTiempo}</strong><span>A tiempo</span></div>
        <div class="d2-kpi amarillo"><strong>${retardos}</strong><span>Retardos</span></div>
        <div class="d2-kpi gris"><strong>${faltan}</strong><span>Faltan</span></div>
      </div>
      <div class="d2-personas">${personas}</div>
    </section>`;
}

function pintarDashboard() {
  const contenedor = document.getElementById('dashboard-sucursales');
  const sucursales = sucursalesCache.filter((s) => s.activa);

  const bloques = [];
  sucursales.forEach((s, i) => {
    bloques.push(bloqueSucursal(s.nombre, s, filasDelDia.filter((f) => f.tecnico.sucursal_id === s.id), i));
  });
  const sinSucursal = filasDelDia.filter((f) => !f.tecnico.sucursal_id || !sucursales.some((s) => s.id === f.tecnico.sucursal_id));
  if (perfilAdmin.rol !== 'encargado' && (sinSucursal.length || !sucursales.length)) {
    bloques.push(bloqueSucursal(sucursales.length ? 'Sin sucursal' : 'Empleados', null, sinSucursal, sucursales.length));
  }
  if (!sucursales.length && perfilAdmin.rol !== 'encargado') {
    bloques.unshift(`<a href="/admin/configuracion.html" class="dash-aviso">Agrega tus sucursales en Configuracion para ver un tablero por sucursal.</a>`);
  }
  contenedor.innerHTML = bloques.join('');
}

// ---------- Lista de tecnicos (con buscador) ----------
// El detalle (fechas, horas) y las acciones de desactivar/reactivar/
// eliminar viven en la pagina propia de cada tecnico: aqui solo se navega.

async function cargarListaTecnicos() {
  todosLosTecnicosCache = await obtenerTodosLosTecnicos();
  filtrarYPintarTecnicos(document.getElementById('buscador-tecnicos').value);
}

function filtrarYPintarTecnicos(texto) {
  const busqueda = texto.trim().toLowerCase();
  const deLaSucursal = todosLosTecnicosCache.filter(perteneceASeleccion);
  const filtrados = busqueda
    ? deLaSucursal.filter((t) => t.nombre.toLowerCase().includes(busqueda))
    : deLaSucursal;
  pintarListaTecnicos(filtrados);
}

function pintarListaTecnicos(tecnicos) {
  const lista = document.getElementById('lista-tecnicos');
  lista.innerHTML = '';

  if (tecnicos.length === 0) {
    lista.innerHTML = '<li class="historial-vacio">No se encontraron tecnicos</li>';
    return;
  }

  for (const tecnico of tecnicos) {
    const li = document.createElement('li');
    li.className = 'fila-tecnico';

    const insignia = tecnico.activo
      ? '<span class="badge badge-activo">Activo</span>'
      : '<span class="badge badge-inactivo">Inactivo</span>';
    const categoria = tecnico.categoria
      ? `<span class="badge badge-categoria">${ETIQUETAS_CATEGORIA[tecnico.categoria] || tecnico.categoria}</span>`
      : '';

    li.innerHTML = `
      <a href="/admin/tecnico.html?id=${tecnico.id}" class="enlace-tecnico fila-tecnico-info">
        <strong>${escaparHtml(tecnico.nombre)}</strong>
        ${categoria}
        ${insignia}
      </a>
      <i class="ti ti-chevron-right" aria-hidden="true"></i>
    `;

    lista.appendChild(li);
  }
}

iniciar();
