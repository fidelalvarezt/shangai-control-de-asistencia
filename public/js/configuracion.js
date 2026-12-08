// Configuracion general de la empresa: un solo horario laboral para todo el
// personal (ya no es por persona). Vive en la tabla "configuracion_empresa",
// que siempre tiene una unica fila (id = 1).

let configuracionEmpresaCache = null;

async function obtenerConfiguracionEmpresa(forzarRecarga = false) {
  await obtenerSucursales(forzarRecarga);
  if (configuracionEmpresaCache && !forzarRecarga) return configuracionEmpresaCache;

  const { data, error } = await supabaseCliente
    .from('configuracion_empresa')
    .select('hora_entrada, hora_salida, horas_jornada')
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
    .select('id, nombre, direccion, lat, lng, radio_m, activa')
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
function sucursalDelRegistro(lat, lng) {
  if (lat == null || lng == null) return null;
  let mejor = null;
  let mejorDistancia = Infinity;
  for (const sucursal of sucursalesCache) {
    if (!sucursal.activa) continue;
    const d = distanciaEnMetros(lat, lng, sucursal.lat, sucursal.lng);
    if (d <= sucursal.radio_m && d < mejorDistancia) {
      mejor = sucursal;
      mejorDistancia = d;
    }
  }
  return mejor;
}

// Escapa texto escrito por usuarios antes de meterlo en HTML.
function escaparHtml(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// Etiquetas legibles para la categoria de cada persona del personal.
const ETIQUETAS_CATEGORIA = {
  oficina: 'Oficina',
  ingenieria: 'Ingenieria',
  tecnicos: 'Tecnicos',
};
