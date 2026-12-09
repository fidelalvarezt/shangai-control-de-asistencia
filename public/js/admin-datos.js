// Acceso a datos para el panel admin: lista de tecnicos y sus registros,
// para el tablero de hoy y la tabla de asistencia. Todo de solo lectura
// (las reglas de RLS ya permiten al admin ver todo, pero nunca editar registros).

// Ultima ubicacion de seguimiento (cada 2 min mientras esta en jornada activa) de un tecnico.
// Regresa null si nunca ha mandado ninguna (o no ha trabajado hoy todavia).
async function obtenerUltimaUbicacion(tecnicoId) {
  const { data, error } = await supabaseCliente
    .from('ubicaciones_tiempo_real')
    .select('lat, lng, precision_m, ts_servidor')
    .eq('tecnico_id', tecnicoId)
    .order('ts_servidor', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('Error al leer la ultima ubicacion:', error);
    return null;
  }
  return data;
}

async function obtenerTecnicosActivos() {
  const { data, error } = await supabaseCliente
    .from('perfiles')
    .select('id, nombre, categoria, sucursal_id, ' + COLUMNAS_HORARIO_PROPIO)
    .eq('rol', 'tecnico')
    .eq('activo', true)
    .order('nombre', { ascending: true });

  if (error) {
    console.error('Error al leer tecnicos:', error);
    return [];
  }
  return data;
}

// Para la lista de "Tecnicos" del panel: todos, activos e inactivos, para poder
// desactivar/reactivar/eliminar. Activos primero, luego por nombre.
async function obtenerTodosLosTecnicos() {
  const { data, error } = await supabaseCliente
    .from('perfiles')
    .select('id, nombre, activo, categoria, sucursal_id, creado_en, ' + COLUMNAS_HORARIO_PROPIO)
    .eq('rol', 'tecnico')
    .order('activo', { ascending: false })
    .order('nombre', { ascending: true });

  if (error) {
    console.error('Error al leer tecnicos:', error);
    return [];
  }
  return data;
}

async function obtenerRegistrosEnRango(idsTecnicos, inicio, fin, estricto = false) {
  if (idsTecnicos.length === 0) return [];

  // Supabase entrega maximo 1,000 filas por consulta: se piden por paginas.
  const TAMANO_PAGINA = 1000;
  const todos = [];
  for (let desde = 0; ; desde += TAMANO_PAGINA) {
    const { data, error } = await supabaseCliente
      .from('registros')
      .select('id, tecnico_id, tipo, ts_servidor, lat, lng, precision_m, nota, sucursal_id, hora_entrada_turno, horas_jornada_turno, sin_internet, fuera_sucursal, por_revisar')
      .in('tecnico_id', idsTecnicos)
      .gte('ts_servidor', inicio.toISOString())
      .lt('ts_servidor', fin.toISOString())
      .order('ts_servidor', { ascending: true })
      .order('id', { ascending: true })
      .range(desde, desde + TAMANO_PAGINA - 1);

    if (error) {
      console.error('Error al leer registros:', error);
      if (estricto) throw error;
      return todos;
    }
    todos.push(...data);
    if (data.length < TAMANO_PAGINA) break;
  }
  return todos;
}

// Rangos de fecha para los filtros Hoy / Semana / Mes (siempre en hora local).
function rangoHoy() {
  return limitesDelDiaLocal(new Date());
}

function rangoSemana() {
  const hoy = new Date();
  const inicio = new Date(hoy);
  inicio.setDate(hoy.getDate() - 6);
  inicio.setHours(0, 0, 0, 0);
  const { fin } = limitesDelDiaLocal(hoy);
  return { inicio, fin };
}

function rangoMes() {
  const hoy = new Date();
  const inicio = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
  const { fin } = limitesDelDiaLocal(hoy);
  return { inicio, fin };
}

// Agrupa una lista de registros (de varios tecnicos) por tecnico_id.
function agruparPorTecnico(registros) {
  const porTecnico = {};
  for (const registro of registros) {
    if (!porTecnico[registro.tecnico_id]) porTecnico[registro.tecnico_id] = [];
    porTecnico[registro.tecnico_id].push(registro);
  }
  return porTecnico;
}

// Agrupa los registros de un tecnico por dia local (clave "aaaa-mm-dd").
function agruparPorDia(registros) {
  const porDia = {};
  for (const registro of registros) {
    const fecha = new Date(registro.ts_servidor);
    const clave = fecha.getFullYear() + '-' +
      String(fecha.getMonth() + 1).padStart(2, '0') + '-' +
      String(fecha.getDate()).padStart(2, '0');
    if (!porDia[clave]) porDia[clave] = [];
    porDia[clave].push(registro);
  }
  return porDia;
}

// Muestra la hora de un registro y, si tiene GPS, sus coordenadas visibles
// debajo (no escondidas en un hover), con un link para abrirlas en Google Maps.
// Se usa en el historial de cada tecnico.
function celdaConUbicacion(registro) {
  const hora = formatoHora(registro && registro.ts_servidor);

  if (!registro || registro.lat == null || registro.lng == null) {
    return `<span class="hora-registro">${hora}</span>`;
  }

  const url = `https://www.google.com/maps?q=${registro.lat},${registro.lng}`;
  const coords = `${registro.lat.toFixed(5)}, ${registro.lng.toFixed(5)}`;
  const precisionTexto = registro.precision_m != null ? ` (±${Math.round(registro.precision_m)} m)` : '';
  const sucursal = sucursalDelRegistro(registro.lat, registro.lng, registro.precision_m);
  const etiquetaEmpresa = sucursal
    ? ` <span class="etiqueta-empresa"><i class="ti ti-building-store" aria-hidden="true"></i>${escaparHtml(sucursal.nombre)}</span>`
    : '';

  return `
    <span class="hora-registro">${hora}</span>
    <a href="${url}" target="_blank" rel="noopener" class="enlace-ubicacion">
      <i class="ti ti-map-pin" aria-hidden="true"></i>${coords}${precisionTexto}
    </a>${etiquetaEmpresa}
  `;
}
