// Panel de administracion: tablero de hoy y lista de tecnicos con buscador.
// El detalle de cada tecnico (fechas, horas, y las acciones de
// desactivar/reactivar/eliminar) vive en su propia pagina: /admin/tecnico.html

let perfilAdmin = null;
let configEmpresa = null;
let tecnicosActivos = [];
let todosLosTecnicosCache = [];
let fechaResumenSeleccionada = new Date();

async function iniciar() {
  perfilAdmin = await requerirSesion(['admin', 'supervisor']);
  if (!perfilAdmin) return;

  document.getElementById('saludo-admin').textContent = `Hola, ${perfilAdmin.nombre}`;
  const fechaTexto = new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  document.getElementById('fecha-hoy').textContent =
    fechaTexto.charAt(0).toUpperCase() + fechaTexto.slice(1) + ' — esto es lo que pasa hoy con tus tecnicos';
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
  tecnicosActivos = await obtenerTecnicosActivos();
  await cargarResumenDelDia();
  await cargarListaTecnicos();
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
    const esRetardo = !!(entrada && configEmpresa && configEmpresa.hora_entrada
      && esEntradaConRetardo(entrada.ts_servidor, configEmpresa.hora_entrada));
    return { tecnico, entrada, esRetardo };
  });

  // Quien entro mas temprano va arriba; quien todavia no registra, hasta abajo.
  filas.sort((a, b) => {
    if (a.entrada && b.entrada) return new Date(a.entrada.ts_servidor) - new Date(b.entrada.ts_servidor);
    if (a.entrada) return -1;
    if (b.entrada) return 1;
    return a.tecnico.nombre.localeCompare(b.tecnico.nombre);
  });

  pintarTarjetasResumen(filas);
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

  subtitulo.textContent = configEmpresa && configEmpresa.hora_entrada
    ? `Hora esperada de entrada: ${formatoHoraTexto(configEmpresa.hora_entrada)}`
    : '';

  contenedor.innerHTML = '';

  if (filas.length === 0) {
    contenedor.innerHTML = '<p class="historial-vacio">No hay tecnicos activos.</p>';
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
          <p class="tecnico-dia-nombre">${fila.tecnico.nombre}</p>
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
  const filtrados = busqueda
    ? todosLosTecnicosCache.filter((t) => t.nombre.toLowerCase().includes(busqueda))
    : todosLosTecnicosCache;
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
        <strong>${tecnico.nombre}</strong>
        ${categoria}
        ${insignia}
      </a>
      <i class="ti ti-chevron-right" aria-hidden="true"></i>
    `;

    lista.appendChild(li);
  }
}

iniciar();
