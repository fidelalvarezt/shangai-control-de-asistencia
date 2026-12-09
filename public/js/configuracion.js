// Configuracion general de la empresa: un solo horario laboral para todo el
// personal (ya no es por persona). Vive en la tabla "configuracion_empresa",
// que siempre tiene una unica fila (id = 1).

let configuracionEmpresaCache = null;

async function obtenerConfiguracionEmpresa(forzarRecarga = false) {
  await obtenerSucursales(forzarRecarga);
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

// Horario que le toca a una persona: su horario propio si lo tiene; si no, el de
// su sucursal; si no, el general de la empresa. Regresa el mismo formato que configuracion_empresa,
// mas usa_comida y la sucursal.
function horarioDe(persona) {
  const base = horarioBaseDe(persona);
  base.dias_laborales = DIAS_LABORALES_DEFAULT;
  base.propio = false;
  if (persona && persona.horario_propio && persona.hora_entrada_propia) {
    base.hora_entrada = persona.hora_entrada_propia;
    base.hora_salida = persona.hora_salida_propia || base.hora_salida;
    base.horas_jornada = Number(persona.horas_jornada_propia) || base.horas_jornada;
    base.usa_comida = !!persona.usa_comida_propia;
    base.minutos_comida = persona.minutos_comida_propia ?? base.minutos_comida;
    if (Array.isArray(persona.dias_laborales)) base.dias_laborales = persona.dias_laborales.map(Number);
    base.propio = true;
  }
  return base;
}

// Columnas del horario propio de cada persona (tabla perfiles).
const COLUMNAS_HORARIO_PROPIO = 'horario_propio, hora_entrada_propia, hora_salida_propia, horas_jornada_propia, usa_comida_propia, minutos_comida_propia, dias_laborales';
// Lunes a sabado (0 = domingo).
const DIAS_LABORALES_DEFAULT = [1, 2, 3, 4, 5, 6];

// Agrega a "persona" los datos de su horario propio (si la base aun no los tiene, no pasa nada).
async function completarHorarioPropio(persona) {
  if (!persona || !persona.id) return persona;
  const { data, error } = await supabaseCliente.from('perfiles').select(COLUMNAS_HORARIO_PROPIO).eq('id', persona.id).maybeSingle();
  if (!error && data) Object.assign(persona, data);
  return persona;
}

// ¿Le toca trabajar ese dia? (segun su horario: el propio o lunes a sabado)
function esDiaLaboral(horario, fecha) {
  const dias = horario && Array.isArray(horario.dias_laborales) ? horario.dias_laborales : DIAS_LABORALES_DEFAULT;
  return dias.includes(fecha.getDay());
}

// Vacaciones y faltas justificadas de varias personas que tocan el rango [inicio, fin).
async function obtenerAusencias(idsTecnicos, inicio, fin) {
  if (!idsTecnicos || idsTecnicos.length === 0) return [];
  let consulta = supabaseCliente
    .from('ausencias')
    .select('id, tecnico_id, tipo, desde, hasta, motivo, foto_path, creado_por, creado_en')
    .in('tecnico_id', idsTecnicos)
    .order('desde', { ascending: false });
  if (inicio) consulta = consulta.gte('hasta', formatoFechaISOLocal(inicio));
  if (fin) consulta = consulta.lt('desde', formatoFechaISOLocal(fin));
  const { data, error } = await consulta;
  if (error) {
    console.error('Error al leer vacaciones/justificantes:', error);
    return [];
  }
  return data || [];
}

// La ausencia (vacaciones o justificada) que cubre el dia "clave" (aaaa-mm-dd), o null.
function ausenciaDelDia(ausencias, tecnicoId, clave) {
  return (ausencias || []).find((a) => (!tecnicoId || a.tecnico_id === tecnicoId) && a.desde <= clave && a.hasta >= clave) || null;
}

const TEXTO_AUSENCIA = { vacaciones: 'Vacaciones', justificada: 'Justificada' };

function horarioBaseDe(persona) {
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
    usa_comida: persona ? ['colaboradores', 'tecnicos'].includes(persona.categoria) : false,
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
