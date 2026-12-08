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

  document.getElementById('buscador-tecnicos').addEventListener('input', (evento) => {
    filtrarYPintarTecnicos(evento.target.value);
  });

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
  const registros = await obtenerRegistrosEnRango(idsTecnicos, inicio, fin);
  const porTecnico = agruparPorTecnico(registros);

  const filas = tecnicosActivos.map((tecnico) => {
    const registrosDelTecnico = porTecnico[tecnico.id] || [];
    const entrada = registrosDelTecnico.find((r) => r.tipo === 'entrada') || null;
    const horario = horarioDe(tecnico);
    const esRetardo = !!(entrada && horario.hora_entrada
      && esEntradaConRetardo(entrada.ts_servidor, horario.hora_entrada));
    return { tecnico, entrada, esRetardo, registros: registrosDelTecnico };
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
  filtrarYPintarTecnicos(document.getElementById('buscador-tecnicos').value);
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
  if (!fila.entrada) return { clave: 'falta', texto: 'Falta', detalle: '' };
  const tipos = new Set(fila.registros.map((r) => r.tipo));
  const hora = formatoHora(fila.entrada.ts_servidor);
  if (tipos.has('salida')) return { clave: 'salio', texto: 'Salio', detalle: hora };
  if (tipos.has('inicio_comida') && !tipos.has('fin_comida')) return { clave: 'comida', texto: 'En comida', detalle: hora };
  return fila.esRetardo
    ? { clave: 'retardo', texto: 'Retardo', detalle: hora }
    : { clave: 'a-tiempo', texto: 'A tiempo', detalle: hora };
}

function bloqueSucursal(nombre, sucursal, filas) {
  const presentes = filas.filter((f) => f.entrada).length;
  const aTiempo = filas.filter((f) => f.entrada && !f.esRetardo).length;
  const retardos = filas.filter((f) => f.entrada && f.esRetardo).length;
  const faltan = filas.length - presentes;
  const pct = filas.length ? Math.round((presentes / filas.length) * 100) : 0;
  const horario = sucursal && sucursal.hora_entrada
    ? `${formatoHoraTexto(sucursal.hora_entrada)} a ${sucursal.hora_salida ? formatoHoraTexto(sucursal.hora_salida) : '--'}${sucursal.usa_comida ? ' · con comida' : ''}`
    : '';

  const orden = { retardo: 0, falta: 1, comida: 2, 'a-tiempo': 3, salio: 4 };
  const filasOrdenadas = filas
    .map((f) => ({ f, e: estadoDeFila(f) }))
    .sort((a, b) => orden[a.e.clave] - orden[b.e.clave] || a.f.tecnico.nombre.localeCompare(b.f.tecnico.nombre));

  const personas = filasOrdenadas.length
    ? filasOrdenadas.map(({ f, e }) => `
        <a href="/admin/tecnico.html?id=${f.tecnico.id}" class="dash-persona">
          <span class="dash-punto estado-${e.clave}"></span>
          <span class="dash-persona-nombre">${escaparHtml(f.tecnico.nombre)}</span>
          <span class="dash-persona-hora">${e.detalle}</span>
          <span class="dash-persona-estado estado-${e.clave}">${e.texto}</span>
        </a>`).join('')
    : '<p class="dash-vacio">Sin empleados asignados. Asignalos desde Configuracion o desde la ficha de cada empleado.</p>';

  return `
    <section class="dash-sucursal${sucursal ? '' : ' dash-sin-sucursal'}">
      <header class="dash-cabecera">
        <div>
          <h2>${escaparHtml(nombre)}</h2>
          ${horario ? `<p>${horario}</p>` : ''}
        </div>
        <div class="dash-presentes"><strong>${presentes}</strong><span>/${filas.length}</span></div>
      </header>
      <div class="dash-barra"><span style="width:${pct}%"></span></div>
      <div class="dash-kpis">
        <div><strong class="txt-verde">${aTiempo}</strong><span>A tiempo</span></div>
        <div><strong class="txt-rojo">${retardos}</strong><span>Retardo</span></div>
        <div><strong class="txt-gris">${faltan}</strong><span>Faltan</span></div>
      </div>
      <div class="dash-personas">${personas}</div>
    </section>`;
}

function pintarDashboard() {
  const contenedor = document.getElementById('dashboard-sucursales');
  const sucursales = sucursalesCache.filter((s) => s.activa);

  const bloques = [];
  for (const s of sucursales) {
    bloques.push(bloqueSucursal(s.nombre, s, filasDelDia.filter((f) => f.tecnico.sucursal_id === s.id)));
  }
  const sinSucursal = filasDelDia.filter((f) => !f.tecnico.sucursal_id || !sucursales.some((s) => s.id === f.tecnico.sucursal_id));
  if (perfilAdmin.rol !== 'encargado' && (sinSucursal.length || !sucursales.length)) {
    bloques.push(bloqueSucursal(sucursales.length ? 'Sin sucursal' : 'Empleados', null, sinSucursal));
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
