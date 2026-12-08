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

  document.getElementById('tarjetas-sucursales').addEventListener('click', manejarClickSucursal);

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
    return { tecnico, entrada, esRetardo };
  });

  // Quien entro mas temprano va arriba; quien todavia no registra, hasta abajo.
  filas.sort((a, b) => {
    if (a.entrada && b.entrada) return new Date(a.entrada.ts_servidor) - new Date(b.entrada.ts_servidor);
    if (a.entrada) return -1;
    if (b.entrada) return 1;
    return a.tecnico.nombre.localeCompare(b.tecnico.nombre);
  });

  filasDelDia = filas;
  pintarTarjetasSucursales();
  pintarVistaFiltrada();
}

// ---------- Sucursales (lo primero que se ve) ----------

function perteneceASeleccion(tecnico) {
  if (sucursalSeleccionada === null) return true;
  if (sucursalSeleccionada === 'ninguna') return !tecnico.sucursal_id;
  return tecnico.sucursal_id === sucursalSeleccionada;
}

function nombreSeleccion() {
  if (sucursalSeleccionada === null) return '';
  if (sucursalSeleccionada === 'ninguna') return 'Sin sucursal';
  const s = sucursalesCache.find((x) => x.id === sucursalSeleccionada);
  return s ? s.nombre : '';
}

function pintarVistaFiltrada() {
  const nombre = nombreSeleccion();
  document.getElementById('titulo-resumen').textContent = nombre ? `Entradas del dia · ${nombre}` : 'Entradas del dia';
  document.getElementById('titulo-lista').textContent = nombre ? `Empleados · ${nombre}` : 'Empleados';
  pintarTarjetasResumen(filasDelDia.filter((f) => perteneceASeleccion(f.tecnico)));
  filtrarYPintarTecnicos(document.getElementById('buscador-tecnicos').value);
}

function pintarTarjetasSucursales() {
  const contenedor = document.getElementById('tarjetas-sucursales');
  const sucursales = sucursalesCache.filter((s) => s.activa);

  if (!sucursales.length) {
    contenedor.innerHTML = `
      <a href="/admin/configuracion.html" class="tarjeta-sucursal tarjeta-sucursal-vacia">
        <strong>Agrega tus sucursales</strong>
        <span>Ve a Configuracion para dar de alta cada sucursal y asignarle empleados.</span>
      </a>`;
    return;
  }

  const grupos = sucursales.map((s) => ({ id: s.id, nombre: s.nombre }));
  if (filasDelDia.some((f) => !f.tecnico.sucursal_id)) grupos.push({ id: 'ninguna', nombre: 'Sin sucursal' });

  contenedor.innerHTML = grupos.map((g) => {
    const filas = filasDelDia.filter((f) => (g.id === 'ninguna' ? !f.tecnico.sucursal_id : f.tecnico.sucursal_id === g.id));
    const presentes = filas.filter((f) => f.entrada).length;
    const retardos = filas.filter((f) => f.entrada && f.esRetardo).length;
    const faltan = filas.length - presentes;
    const activa = sucursalSeleccionada === g.id ? ' seleccionada' : '';
    return `
      <button type="button" class="tarjeta-sucursal${activa}${g.id === 'ninguna' ? ' sin-sucursal' : ''}" data-id="${g.id}">
        <span class="tarjeta-sucursal-nombre">${escaparHtml(g.nombre)}</span>
        <span class="tarjeta-sucursal-total"><strong>${presentes}</strong> de ${filas.length} presentes</span>
        <span class="tarjeta-sucursal-detalle">
          <span class="punto punto-rojo"></span>${retardos} retardo${retardos === 1 ? '' : 's'}
          <span class="punto punto-gris"></span>${faltan} falta${faltan === 1 ? '' : 'n'}
        </span>
      </button>`;
  }).join('');
}

function manejarClickSucursal(evento) {
  const tarjeta = evento.target.closest('button.tarjeta-sucursal');
  if (!tarjeta || perfilAdmin.rol === 'encargado') return;
  const id = tarjeta.dataset.id;
  sucursalSeleccionada = sucursalSeleccionada === id ? null : id;
  pintarTarjetasSucursales();
  pintarVistaFiltrada();
}

function pintarTarjetasResumen(filas) {
  const contenedor = document.getElementById('grid-tecnicos-dia');
  const subtitulo = document.getElementById('subtitulo-hora-esperada');

  const aTiempo = filas.filter((f) => f.entrada && !f.esRetardo).length;
  const conRetardo = filas.filter((f) => f.entrada && f.esRetardo).length;
  const sinRegistrar = filas.filter((f) => !f.entrada).length;
  document.getElementById('stat-a-tiempo').textContent = aTiempo;
  document.getElementById('stat-retardo').textContent = conRetardo;
  document.getElementById('stat-sin-registrar-dia').textContent = sinRegistrar;

  const sucursalSel = sucursalesCache.find((s) => s.id === sucursalSeleccionada);
  const horaRef = sucursalSel
    ? horarioDe({ sucursal_id: sucursalSel.id }).hora_entrada
    : (sucursalesCache.length ? null : configEmpresa && configEmpresa.hora_entrada);
  subtitulo.textContent = horaRef ? `Entrada: ${formatoHoraTexto(horaRef)}` : '';

  contenedor.innerHTML = '';

  if (filas.length === 0) {
    contenedor.innerHTML = '<p class="historial-vacio">No hay empleados activos aqui.</p>';
    return;
  }

  for (const fila of filas) {
    const estado = !fila.entrada ? 'sin-registrar' : fila.esRetardo ? 'retardo' : 'a-tiempo';
    const estadoInfo = {
      'a-tiempo': { texto: 'A tiempo', icono: 'ti-check' },
      retardo: { texto: 'Retardo', icono: 'ti-alert-triangle' },
      'sin-registrar': { texto: 'Sin registrar', icono: 'ti-clock-pause' },
    }[estado];

    const categoriaTexto = fila.tecnico.categoria
      ? (ETIQUETAS_CATEGORIA[fila.tecnico.categoria] || fila.tecnico.categoria)
      : '';

    const horaHtml = fila.entrada
      ? formatoHora(fila.entrada.ts_servidor)
      : '--:--';

    const ubicacionHtml = fila.entrada && fila.entrada.lat != null && fila.entrada.lng != null
      ? `<a href="https://www.google.com/maps?q=${fila.entrada.lat},${fila.entrada.lng}" target="_blank" rel="noopener" class="tecnico-dia-ubicacion">
           <i class="ti ti-map-pin" aria-hidden="true"></i>Ver ubicacion
         </a>`
      : '';

    const tarjeta = document.createElement('div');
    tarjeta.className = `tarjeta-tecnico-dia estado-${estado}`;
    tarjeta.innerHTML = `
      <a href="/admin/tecnico.html?id=${fila.tecnico.id}" class="tecnico-dia-cabecera">
        <span class="tecnico-dia-avatar">${obtenerIniciales(fila.tecnico.nombre)}</span>
        <div class="tecnico-dia-identidad">
          <p class="tecnico-dia-nombre">${escaparHtml(fila.tecnico.nombre)}</p>
          ${categoriaTexto ? `<span class="tecnico-dia-categoria">${categoriaTexto}</span>` : ''}
        </div>
      </a>
      <div class="tecnico-dia-hora ${!fila.entrada ? 'tecnico-dia-hora-vacio' : ''}">${horaHtml}</div>
      <div class="tecnico-dia-pie">
        <span class="tecnico-dia-estado-pill">
          <i class="ti ${estadoInfo.icono}" aria-hidden="true"></i>${estadoInfo.texto}
        </span>
        ${ubicacionHtml}
      </div>
    `;

    contenedor.appendChild(tarjeta);
  }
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
