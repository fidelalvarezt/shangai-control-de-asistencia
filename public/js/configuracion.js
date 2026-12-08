// Configuracion general de la empresa: un solo horario laboral para todo el
// personal (ya no es por persona). Vive en la tabla "configuracion_empresa",
// que siempre tiene una unica fila (id = 1).

let configuracionEmpresaCache = null;

async function obtenerConfiguracionEmpresa(forzarRecarga = false) {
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

// Ubicacion fisica de la empresa: nunca ha cambiado en 13 años, asi que se deja
// fija en el codigo en vez de ser un dato editable desde el panel. Se usa para
// marcar automaticamente los registros hechos cerca de aqui como "desde la empresa".
const UBICACION_EMPRESA = {
  nombre: 'Alarmas y Camaras Del Sureste',
  lat: 20.9958646,
  lng: -89.571365,
};

const RADIO_EMPRESA_METROS = 150;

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

// Un registro se considera "desde la empresa" cuando su GPS cae dentro del radio
// fijado alrededor de la ubicacion de la empresa.
function esDesdeLaEmpresa(lat, lng) {
  if (lat == null || lng == null) return false;
  return distanciaEnMetros(lat, lng, UBICACION_EMPRESA.lat, UBICACION_EMPRESA.lng) <= RADIO_EMPRESA_METROS;
}

// Etiquetas legibles para la categoria de cada persona del personal.
const ETIQUETAS_CATEGORIA = {
  oficina: 'Oficina',
  ingenieria: 'Ingenieria',
  tecnicos: 'Tecnicos',
};
