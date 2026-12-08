// Acceso a la tabla "registros" desde la app del tecnico:
// leer lo que paso hoy/esta semana, crear un evento nuevo, y sincronizar
// lo que se haya guardado sin conexion.
// IMPORTANTE: nunca se actualiza ni se borra un registro existente, solo se insertan nuevos.

async function obtenerRegistrosDelDia(tecnicoId, fecha) {
  const { inicio, fin } = limitesDelDiaLocal(fecha);
  const { data, error } = await supabaseCliente
    .from('registros')
    .select('id, tipo, ts_servidor, ts_dispositivo, lat, lng, precision_m, nota')
    .eq('tecnico_id', tecnicoId)
    .gte('ts_servidor', inicio.toISOString())
    .lt('ts_servidor', fin.toISOString())
    .order('ts_servidor', { ascending: true });

  if (error) {
    console.error('Error al leer registros del dia:', error);
    return [];
  }
  return data;
}

// Registros desde 8 dias atras: alcanza para la semana actual (lunes a hoy)
// y para revisar el dia laboral anterior aunque hoy sea lunes.
async function obtenerRegistrosDeLaSemana(tecnicoId) {
  const hoy = new Date();
  const inicioSemana = new Date(hoy);
  inicioSemana.setDate(hoy.getDate() - 8);
  inicioSemana.setHours(0, 0, 0, 0);

  const { data, error } = await supabaseCliente
    .from('registros')
    .select('id, tipo, ts_servidor, nota, hora_entrada_turno')
    .eq('tecnico_id', tecnicoId)
    .gte('ts_servidor', inicioSemana.toISOString())
    .order('ts_servidor', { ascending: true });

  if (error) {
    console.error('Error al leer registros de la semana:', error);
    return [];
  }
  return data;
}

// Arma el contenido del evento (sin "origen" todavia; eso se decide segun haya o no conexion).
// "notaExtra" permite marcar un registro con un motivo especifico,
// y tiene prioridad sobre la nota automatica de precision/ubicacion.
function construirRegistro(tecnicoId, tipo, ubicacion, notaExtra) {
  const notaAutomatica = ubicacion.precision_m && ubicacion.precision_m > 100
    ? 'precision baja'
    : (ubicacion.error ? `sin ubicacion: ${ubicacion.error}` : null);

  return {
    tecnico_id: tecnicoId,
    tipo,
    ts_dispositivo: new Date().toISOString(),
    dispositivo: navigator.userAgent.slice(0, 200),
    lat: ubicacion.lat ?? null,
    lng: ubicacion.lng ?? null,
    precision_m: ubicacion.precision_m ?? null,
    ubicacion_simulada: !!ubicacion.simulada,
    nota: notaExtra || notaAutomatica,
  };
}

// Intenta guardar un registro. Si hay internet, lo manda directo a Supabase.
// Si no hay internet (o la red falla aunque el navegador diga que si hay),
// lo guarda en la cola del celular para enviarlo despues, sin hacer esperar al tecnico.
async function crearRegistro(tecnicoId, tipo, ubicacion, notaExtra) {
  const base = construirRegistro(tecnicoId, tipo, ubicacion, notaExtra);

  if (!navigator.onLine) {
    return await encolarRegistro(base);
  }

  const { data, error } = await supabaseCliente
    .from('registros')
    .insert({ ...base, origen: 'online' })
    .select()
    .single();

  if (error) {
    // El navegador creia que habia conexion pero la peticion no paso: se guarda igual.
    return await encolarRegistro(base);
  }

  return { data, error: null, encolado: false };
}

async function encolarRegistro(base) {
  const idLocal = crypto.randomUUID();
  const item = { ...base, origen: 'offline', idLocal };
  await agregarACola(item);

  // Objeto "optimista": se ve y se comporta como un registro real en la pantalla
  // mientras se sincroniza de verdad con el servidor.
  const optimista = {
    id: `pendiente-${idLocal}`,
    idLocal,
    tipo: item.tipo,
    ts_servidor: item.ts_dispositivo,
    ts_dispositivo: item.ts_dispositivo,
    lat: item.lat,
    lng: item.lng,
    precision_m: item.precision_m,
    nota: item.nota,
    pendienteSync: true,
  };

  return { data: optimista, error: null, encolado: true };
}

// Manda a Supabase todo lo que este pendiente en la cola, en el mismo orden en que
// se creo. Se detiene en cuanto un envio falla, para no desordenar la secuencia del dia
// (si el 2 no se pudo mandar, tampoco se manda el 3).
async function sincronizarCola(alSincronizarUno) {
  const pendientes = await listarCola();
  let enviados = 0;

  for (const item of pendientes) {
    const { idLocal, ...registro } = item;
    const { data, error } = await supabaseCliente
      .from('registros')
      .insert(registro)
      .select()
      .single();

    if (error) break;

    await eliminarDeCola(idLocal);
    enviados++;
    if (alSincronizarUno) alSincronizarUno(idLocal, data);
  }

  return enviados;
}
