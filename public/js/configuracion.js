// Configuracion general de la empresa: un solo horario laboral para todo el
// personal (ya no es por persona). Vive en la tabla "configuracion_empresa",
// que siempre tiene una unica fila (id = 1).

let configuracionEmpresaCache = null;

async function obtenerConfiguracionEmpresa(forzarRecarga = false) {
  await Promise.all([obtenerSucursales(forzarRecarga), obtenerCategorias(forzarRecarga)]);
  if (configuracionEmpresaCache && !forzarRecarga) return configuracionEmpresaCache;

  const { data, error } = await supabaseCliente
    .from('configuracion_empresa')
    .select('hora_entrada, hora_salida, horas_jornada, minutos_comida')
    .eq('id', 1)
    .single();

  if (error || !data) {
    console.error('Error al leer la configuracion de la empresa:', error);
    return { hora_entrada: null, hora_salida: null, horas_jornada: 8 };
  }

  configuracionEmpresaCache = data;
  return data;
}

// Sucursales de la empresa: las da de alta el administrador en Configuracion
// (tabla "sucursales"). Se usan para marcar automaticamente cada registro con la
// sucursal desde la que se hizo, si el GPS cae dentro del radio de alguna.
let sucursalesCache = [];

async function obtenerSucursales(forzarRecarga = false) {
  if (sucursalesCache.length && !forzarRecarga) return sucursalesCache;
  const { data, error } = await supabaseCliente
    .from('sucursales')
    .select('id, nombre, direccion, lat, lng, radio_m:radio_gps_m, activa, telefono, hora_entrada, hora_salida, horas_jornada, usa_comida, minutos_comida')
    .order('nombre');
  if (error) {
    console.error('Error al leer las sucursales:', error);
    return sucursalesCache;
  }
  sucursalesCache = data || [];
  return sucursalesCache;
}

// Distancia en metros entre dos coordenadas (formula de Haversine).
function distanciaEnMetros(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const radianes = Math.PI / 180;
  const dLat = (lat2 - lat1) * radianes;
  const dLng = (lng2 - lng1) * radianes;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * radianes) * Math.cos(lat2 * radianes) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Devuelve la sucursal activa mas cercana cuyo radio contiene el punto, o null.
// Se suma el margen de error del GPS del celular (hasta 25 m), porque dentro de
// un local el GPS suele fallar 10 a 30 m y con un radio chico casi nadie "estaria" ahi.
const MARGEN_GPS_MAXIMO = 25;
function sucursalDelRegistro(lat, lng, precision) {
  if (lat == null || lng == null) return null;
  let mejor = null;
  let mejorDistancia = Infinity;
  for (const sucursal of sucursalesCache) {
    if (!sucursal.activa) continue;
    const d = distanciaEnMetros(lat, lng, sucursal.lat, sucursal.lng);
    const margen = Math.min(Number(precision) || 0, MARGEN_GPS_MAXIMO);
    if (d <= sucursal.radio_m + margen && d < mejorDistancia) {
      mejor = sucursal;
      mejorDistancia = d;
    }
  }
  return mejor;
}

// Horario que le toca a una persona: el de su sucursal si lo tiene, si no el
// general de la empresa. Regresa el mismo formato que configuracion_empresa,
// mas usa_comida y la sucursal.
function horarioDe(persona) {
  const general = configuracionEmpresaCache || { hora_entrada: null, hora_salida: null, horas_jornada: 8 };
  const sucursal = persona && persona.sucursal_id
    ? sucursalesCache.find((s) => s.id === persona.sucursal_id) || null
    : null;
  if (sucursal) {
    return {
      hora_entrada: sucursal.hora_entrada || general.hora_entrada,
      hora_salida: sucursal.hora_salida || general.hora_salida,
      horas_jornada: Number(sucursal.horas_jornada) || general.horas_jornada || 8,
      usa_comida: !!sucursal.usa_comida,
      minutos_comida: sucursal.minutos_comida ?? general.minutos_comida ?? 60,
      sucursal,
    };
  }
  return {
    hora_entrada: general.hora_entrada,
    hora_salida: general.hora_salida,
    horas_jornada: general.horas_jornada || 8,
    usa_comida: !!persona,
    minutos_comida: general.minutos_comida ?? 60,
    sucursal: null,
  };
}

// Escapa texto escrito por usuarios antes de meterlo en HTML.
function escaparHtml(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// Etiquetas legibles para la categoria de cada persona del personal.
const ETIQUETAS_CATEGORIA = {
  administracion: 'Administración',
  colaboradores: 'Colaboradores generales',
  oficina: 'Oficina',
  ingenieria: 'Ingenieria',
  tecnicos: 'Tecnicos',
};

// ---------- Categorias de usuario ----------
// Las crea el admin (tabla "categorias"). Cada una tiene un nivel de permisos:
// total (igual que Gerencia), sucursal (encargado) o colaborador (solo checa).
let categoriasCache = [];

const NIVELES_CATEGORIA = {
  total: 'Acceso total',
  sucursal: 'Solo su sucursal',
  colaborador: 'Solo checa asistencia',
};

async function obtenerCategorias(forzarRecarga = false) {
  if (categoriasCache.length && !forzarRecarga) return categoriasCache;
  const { data, error } = await supabaseCliente
    .from('categorias')
    .select('id, nombre, nivel, predeterminada, orden')
    .order('orden')
    .order('nombre');
  if (error) {
    console.error('Error al leer las categorias:', error);
    return categoriasCache;
  }
  categoriasCache = data || [];
  return categoriasCache;
}

// Nombre de la categoria de una persona (o la etiqueta vieja si no tiene).
function nombreCategoria(persona) {
  if (!persona) return '';
  const c = categoriasCache.find((x) => x.id === persona.categoria_id);
  if (c) return c.nombre;
  return persona.categoria ? (ETIQUETAS_CATEGORIA[persona.categoria] || persona.categoria) : '';
}
