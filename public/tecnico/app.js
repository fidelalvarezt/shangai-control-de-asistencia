// Pantalla principal del tecnico: boton inteligente, historial de hoy y de la semana,
// el manejo de la cola sin conexion, y las notificaciones de retardo.
// La precision del GPS y las horas calculadas NO se le muestran al tecnico (eso
// es solo para el panel del admin); aqui solo importan los horarios en si.

let perfil = null;
let configEmpresa = null;
let registrosHoy = [];
let procesando = false;
let sincronizando = false;
let intervaloUbicacion = null;
let ultimoEnvioUbicacionMs = 0;

const MINUTOS_ENTRE_UBICACIONES = 2;
const MS_MINIMO_ENTRE_ENVIOS_UBICACION = 30 * 1000;

async function iniciar() {
  perfil = await requerirSesion(['tecnico']);
  if (!perfil) return;
  await obtenerConfiguracionEmpresa();
  await completarHorarioPropio(perfil);
  // Su horario propio, o el de su sucursal (o el general si no tiene sucursal).
  configEmpresa = horarioDe(perfil);
  const hoyAus = new Date();
  configEmpresa.ausencias = await obtenerAusencias([perfil.id], hoyAus, new Date(hoyAus.getFullYear(), hoyAus.getMonth(), hoyAus.getDate() + 8));
  pintarInfoSucursal();

  document.getElementById('saludo').textContent = `Hola, ${perfil.nombre}`;
  document.getElementById('btn-salir').addEventListener('click', cerrarSesion);
  document.getElementById('btn-accion').addEventListener('click', manejarClicBoton);
  document.getElementById('btn-comida').addEventListener('click', () => manejarClicBoton('inicio_comida'));
  setInterval(pintarRecordatorioComida, 30000);

  actualizarReloj();
  setInterval(actualizarReloj, 1000);
  // Mientras este trabajando, las horas de hoy (y las de la semana, que
  // incluyen el dia de hoy en curso) suben solas en el mini dashboard.
  setInterval(() => {
    actualizarStatsHoy();
    cargarResumenSemana();
  }, 60000);

  // En cuanto vuelve la señal, se intenta mandar lo pendiente. El intervalo es
  // un respaldo por si el navegador no avisa bien el cambio de conexion.
  window.addEventListener('online', intentarSincronizar);
  window.addEventListener('offline', actualizarIndicadorConexion);
  setInterval(intentarSincronizar, 20000);

  await cargarEstadoDelDia();
  await cargarResumenSemana();
  intentarSincronizar();
  iniciarEscuchaSolicitudUbicacion();
  iniciarEscuchaVisibilidad();
  iniciarCambioContrasena();
  const yaEntro = registrosHoy.some((r) => r.tipo === 'entrada');
  prepararAvisos(perfil, configEmpresa, yaEntro);
}

// Si la oficina pidio la ubicacion en los ultimos 15 minutos y todavia no se ha
// respondido esa solicitud, se comparte sola.
async function revisarSolicitudUbicacion() {
  if (!navigator.onLine || !perfil) return;
  const desde = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { data, error } = await supabaseCliente
    .from('solicitudes_ubicacion')
    .select('id, creado_en')
    .eq('tecnico_id', perfil.id)
    .gte('creado_en', desde)
    .order('creado_en', { ascending: false })
    .limit(1);
  if (error || !data || data.length === 0) return;
  const clave = 'solicitud_ubicacion_atendida';
  if (localStorage.getItem(clave) === data[0].id) return;
  localStorage.setItem(clave, data[0].id);
  compartirUbicacionAhora();
}

// ---------- Cambiar mi contrasena ----------

function iniciarCambioContrasena() {
  const btnMostrar = document.getElementById('btn-mostrar-cambiar-contrasena');
  const formulario = document.getElementById('form-cambiar-contrasena');
  const mensaje = document.getElementById('mensaje-contrasena-tecnico');

  btnMostrar.addEventListener('click', () => {
    formulario.hidden = !formulario.hidden;
    mensaje.hidden = true;
  });

  formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    mensaje.hidden = true;

    const nueva = document.getElementById('nueva-contrasena-tecnico').value;
    const confirmar = document.getElementById('confirmar-contrasena-tecnico').value;

    if (nueva.length < 8) {
      mensaje.textContent = 'La contrasena debe tener al menos 8 caracteres.';
      mensaje.className = 'mensaje-confirmacion advertencia';
      mensaje.hidden = false;
      return;
    }
    if (nueva !== confirmar) {
      mensaje.textContent = 'Las dos contrasenas no coinciden.';
      mensaje.className = 'mensaje-confirmacion advertencia';
      mensaje.hidden = false;
      return;
    }

    const boton = document.getElementById('btn-guardar-contrasena-tecnico');
    boton.disabled = true;
    boton.textContent = 'Guardando...';

    const { error } = await supabaseCliente.auth.updateUser({ password: nueva });

    boton.disabled = false;
    boton.textContent = 'Guardar contrasena';

    if (error) {
      mensaje.textContent = 'No se pudo guardar: ' + error.message;
      mensaje.className = 'mensaje-confirmacion advertencia';
      mensaje.hidden = false;
      return;
    }

    formulario.reset();
    formulario.hidden = true;
    mensaje.textContent = 'Contrasena actualizada.';
    mensaje.className = 'mensaje-confirmacion exito';
    mensaje.hidden = false;
  });
}

// En el celular, el navegador pausa los setInterval en cuanto la pantalla se
// bloquea o la app queda minimizada mucho tiempo (para ahorrar bateria), asi
// que el envio automatico cada 2 minutos se puede atrasar. Para que no se
// quede con una ubicacion vieja, en cuanto la app vuelve a estar visible se
// manda una actualizacion de inmediato (sin esperar al siguiente ciclo).
function iniciarEscuchaVisibilidad() {
  const intentarPonerseAlDia = () => {
    const accion = siguienteAccion(registrosHoy, configEmpresa.usa_comida);
    const enJornadaActiva = accion !== 'entrada' && accion !== null;
    if (!enJornadaActiva) return;
    if (Date.now() - ultimoEnvioUbicacionMs < MS_MINIMO_ENTRE_ENVIOS_UBICACION) return;
    enviarUbicacionActual();
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') intentarPonerseAlDia();
  });
  window.addEventListener('focus', intentarPonerseAlDia);
  window.addEventListener('pageshow', intentarPonerseAlDia);
}

// ---------- Solicitud de ubicacion desde el admin ----------
// El admin puede pedir la ubicacion actual desde la pagina de este tecnico.
// Le llega una notificacion push; al tocarla, se comparte la ubicacion sola,
// sin que el tecnico tenga que hacer nada mas.

function iniciarEscuchaSolicitudUbicacion() {
  const parametrosUrl = new URLSearchParams(window.location.search);
  if (parametrosUrl.get('compartir_ubicacion') === '1') {
    compartirUbicacionAhora();
    window.history.replaceState({}, '', '/tecnico/index.html');
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (evento) => {
      if (evento.data && evento.data.tipo === 'solicitud_ubicacion') {
        compartirUbicacionAhora();
      }
    });
  }
}

async function compartirUbicacionAhora() {
  const ubicacion = await obtenerUbicacion(15000);
  if (ubicacion.error || ubicacion.lat == null) {
    mostrarMensaje('La oficina pidio tu ubicacion, pero no se pudo obtener (revisa el permiso de GPS).', true);
    return;
  }

  const { error } = await supabaseCliente.from('ubicaciones_tiempo_real').insert({
    tecnico_id: perfil.id,
    lat: ubicacion.lat,
    lng: ubicacion.lng,
    precision_m: ubicacion.precision_m,
  });

  if (error) {
    mostrarMensaje('La oficina pidio tu ubicacion, pero no se pudo enviar. Intenta de nuevo.', true);
    return;
  }

  mostrarMensaje('Tu ubicacion fue compartida con la oficina.', false);
}

function actualizarReloj() {
  document.getElementById('reloj').textContent = new Date().toLocaleTimeString('es-MX');
}

async function cargarEstadoDelDia() {
  const delServidor = await obtenerRegistrosDelDia(perfil.id, new Date());

  // Se agregan tambien los registros de hoy que quedaron pendientes en el celular
  // (por si la app se cerro sin conexion y se vuelve a abrir mas tarde).
  const { inicio, fin } = limitesDelDiaLocal(new Date());
  const cola = await listarCola();
  const pendientesHoy = cola
    .filter((item) => item.tecnico_id === perfil.id)
    .filter((item) => {
      const fecha = new Date(item.ts_dispositivo);
      return fecha >= inicio && fecha < fin;
    })
    .map((item) => ({
      id: `pendiente-${item.idLocal}`,
      idLocal: item.idLocal,
      tipo: item.tipo,
      ts_servidor: item.ts_dispositivo,
      ts_dispositivo: item.ts_dispositivo,
      precision_m: item.precision_m,
      nota: item.nota,
      pendienteSync: true,
    }));

  registrosHoy = [...delServidor, ...pendientesHoy].sort(
    (a, b) => new Date(a.ts_servidor) - new Date(b.ts_servidor)
  );

  pintarBotonYEstado();
  actualizarStatsHoy();
  pintarHistorialHoy();
  actualizarIndicadorConexion();
  actualizarRastreoUbicacion();
}

// Mini dashboard: hora de entrada de hoy y horas trabajadas hoy. Si todavia
// esta en jornada activa, las horas se calculan al vuelo contra la hora
// actual (por eso se refresca cada minuto, ver setInterval en iniciar()).
function actualizarStatsHoy() {
  const elEntrada = document.getElementById('stat-entrada-hoy');
  const elHoras = document.getElementById('stat-horas-hoy');
  if (!elEntrada || !elHoras) return;

  const horasJornada = configEmpresa ? configEmpresa.horas_jornada : 8;
  const resumen = calcularResumenDia(registrosHoy, horasJornada);

  elEntrada.textContent = formatoHora(resumen.entrada && resumen.entrada.ts_servidor);

  if (resumen.entrada && resumen.salida) {
    elHoras.textContent = resumen.horasTrabajadas.toFixed(1) + 'h';
  } else if (resumen.entrada) {
    const horasHastaAhora = Math.max(0, (Date.now() - new Date(resumen.entrada.ts_servidor).getTime()) / 1000 / 60 / 60);
    elHoras.textContent = horasHastaAhora.toFixed(1) + 'h';
  } else {
    elHoras.textContent = '--';
  }
}

function pintarBotonYEstado() {
  const boton = document.getElementById('btn-accion');
  const estadoTexto = document.getElementById('estado-actual');
  const btnComida = document.getElementById('btn-comida');
  const accion = siguienteAccion(registrosHoy, configEmpresa.usa_comida);

  boton.className = 'boton-inteligente';
  btnComida.hidden = !puedeIniciarComida(registrosHoy, configEmpresa.usa_comida);
  btnComida.textContent = `Iniciar comida (${minutosComida()} min)`;
  pintarRecordatorioComida();

  if (!accion) {
    boton.textContent = 'Jornada terminada';
    boton.disabled = true;
    boton.classList.add('boton-terminado');
    estadoTexto.textContent = 'Ya registraste tu salida de hoy.';
    return;
  }

  boton.textContent = ETIQUETAS_ACCION[accion];
  boton.disabled = false;
  boton.classList.add(`boton-${accion.replace(/_/g, '-')}`);

  const textosEstado = {
    entrada: 'Aun no registras tu entrada',
    inicio_comida: 'Trabajando',
    fin_comida: 'En tu comida',
    salida: 'Trabajando',
  };
  estadoTexto.textContent = textosEstado[accion] || '';
}

function minutosComida() {
  return Number(configEmpresa && configEmpresa.minutos_comida) || 60;
}

// Recordatorio diario del tiempo de comida y, durante la comida, cuanto le queda.
function pintarRecordatorioComida() {
  const caja = document.getElementById('recordatorio-comida');
  if (!caja || !configEmpresa) return;
  const minutos = minutosComida();
  const tipos = new Set(registrosHoy.map((r) => r.tipo));
  caja.className = 'recordatorio-comida';
  if (!configEmpresa.usa_comida || tipos.has('salida') || tipos.has('fin_comida')) {
    caja.hidden = true;
    return;
  }
  if (tipos.has('inicio_comida')) {
    const inicio = registrosHoy.find((r) => r.tipo === 'inicio_comida');
    const usados = Math.floor((Date.now() - new Date(inicio.ts_servidor).getTime()) / 60000);
    const restan = minutos - usados;
    if (restan > 0) {
      caja.textContent = `Te quedan ${restan} min de comida.`;
    } else {
      caja.textContent = `Ya pasaron tus ${minutos} min de comida. Registra tu regreso.`;
      caja.classList.add('pasado');
    }
  } else {
    caja.textContent = `Recuerda: hoy tienes ${minutos} min de comida.`;
  }
  caja.hidden = false;
}

// Mientras el tecnico este en su jornada activa (ya registro entrada, todavia no
// la salida), se manda su ubicacion cada 2 minutos para que el admin pueda verla,
// sin ninguna notificacion de por medio (no distrae al tecnico mientras trabaja).
// Fuera de ese rango (antes de entrada, o despues de salida) no se manda nada.
function actualizarRastreoUbicacion() {
  const accion = siguienteAccion(registrosHoy, configEmpresa.usa_comida);
  const enJornadaActiva = accion !== 'entrada' && accion !== null;

  if (enJornadaActiva && !intervaloUbicacion) {
    enviarUbicacionActual();
    intervaloUbicacion = setInterval(enviarUbicacionActual, MINUTOS_ENTRE_UBICACIONES * 60 * 1000);
  } else if (!enJornadaActiva && intervaloUbicacion) {
    clearInterval(intervaloUbicacion);
    intervaloUbicacion = null;
  }
}

async function enviarUbicacionActual() {
  // No es un evento critico como una checada: si no hay conexion en este momento,
  // simplemente se salta y se intenta de nuevo en el siguiente ciclo de 2 minutos.
  if (!navigator.onLine) return;

  const ubicacion = await obtenerUbicacion(10000);
  if (ubicacion.error || ubicacion.lat == null) return;

  const { error } = await supabaseCliente.from('ubicaciones_tiempo_real').insert({
    tecnico_id: perfil.id,
    lat: ubicacion.lat,
    lng: ubicacion.lng,
    precision_m: ubicacion.precision_m,
  });

  if (!error) ultimoEnvioUbicacionMs = Date.now();
}

function pintarHistorialHoy() {
  const lista = document.getElementById('lista-historial-hoy');
  lista.innerHTML = '';
  if (registrosHoy.length === 0) {
    lista.innerHTML = '<li class="historial-vacio">Aun no tienes registros hoy</li>';
    return;
  }
  for (const registro of registrosHoy) {
    const li = document.createElement('li');
    let detalle = '';

    if (registro.pendienteSync) {
      detalle = ' (pendiente de enviar)';
      li.classList.add('historial-pendiente');
    }

    if (registro.nota === NOTA_AGREGADO_ADMIN) {
      detalle += ' (agregado por admin)';
    }
    if (registro.nota === NOTA_COMIDA_OMITIDA && registro.tipo === 'fin_comida') {
      detalle += ' (omitida)';
    }

    const esRetardo = registro.tipo === 'entrada' && esEntradaConRetardo(registro.ts_servidor, configEmpresa.hora_entrada);
    if (esRetardo) {
      li.classList.add('historial-retardo');
      detalle += ' - retardo';
    }

    li.textContent = `${ETIQUETAS_CONFIRMACION[registro.tipo]} - ${formatoHora(registro.ts_servidor)}${detalle}`;
    lista.appendChild(li);
  }
}

// Tabla "Esta semana" (lunes a hoy): solo horas de entrada, comida y salida.
// Tambien revisa el ultimo dia anterior trabajado para avisar si llego tarde.
async function cargarResumenSemana() {
  const registros = await obtenerRegistrosDeLaSemana(perfil.id);
  const porDia = {};
  for (const r of registros) (porDia[formatoFechaISOLocal(new Date(r.ts_servidor))] ||= []).push(r);
  const hoy = new Date();
  const hoyClave = formatoFechaISOLocal(hoy);
  const lunes = new Date(hoy);
  lunes.setDate(hoy.getDate() - ((hoy.getDay() + 6) % 7));
  const lunesClave = formatoFechaISOLocal(lunes);
  // Horas cortas para que la tabla quepa en el celular: "9:05 a.m."
  const hora = (r) => (r ? formatoHora(r.ts_servidor).replace(/^0/, '') : '');
  const sinMeridiano = (t) => t.replace(/\s?[ap]\.\s?m\./, '');
  const rangoComida = (i, f) => {
    if (!f) return hora(i);
    const a = hora(i), b = hora(f);
    return a.slice(-4) === b.slice(-4) ? `${sinMeridiano(a)}–${b}` : `${a}–${b}`;
  };
  const horaEntradaDe = (lista) => {
    const e = lista.find((r) => r.tipo === 'entrada');
    return (e && e.hora_entrada_turno) || configEmpresa.hora_entrada;
  };

  const cuerpo = document.getElementById('cuerpo-tabla-semana');
  cuerpo.innerHTML = '';
  const dias = Object.keys(porDia).filter((c) => c >= lunesClave && c <= hoyClave).sort();
  if (dias.length === 0) {
    cuerpo.innerHTML = '<tr><td colspan="4" class="historial-vacio">Sin registros esta semana</td></tr>';
  }
  for (const clave of dias) {
    const r = calcularResumenDia(porDia[clave], configEmpresa.horas_jornada);
    const [a, m, d] = clave.split('-').map(Number);
    const esRetardo = r.entrada && esEntradaConRetardo(r.entrada.ts_servidor, horaEntradaDe(porDia[clave]));
    const omitida = r.inicioComida && r.inicioComida.nota === NOTA_COMIDA_OMITIDA;
    const comida = omitida ? 'Omitida' : r.inicioComida ? rangoComida(r.inicioComida, r.finComida) : '';
    const fila = document.createElement('tr');
    fila.innerHTML = `
      <td class="celda-dia">${new Date(a, m - 1, d).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric' }).replace('.', '')}</td>
      <td class="${esRetardo ? 'celda-retardo' : ''}">${hora(r.entrada)}</td>
      <td class="celda-comida">${comida}</td>
      <td>${hora(r.salida)}</td>
    `;
    cuerpo.appendChild(fila);
  }

  // Alerta: el ultimo dia anterior a hoy en que checo entrada, si llego tarde.
  const anteriores = Object.keys(porDia).filter((c) => c < hoyClave && porDia[c].some((x) => x.tipo === 'entrada')).sort();
  const ultimo = anteriores[anteriores.length - 1];
  const alerta = document.getElementById('alerta-retardo');
  alerta.hidden = true;
  if (!ultimo || localStorage.getItem('alertaRetardoVista') === hoyClave + ultimo) return;
  const entrada = porDia[ultimo].find((x) => x.tipo === 'entrada');
  const horaEsperada = horaEntradaDe(porDia[ultimo]);
  if (!esEntradaConRetardo(entrada.ts_servidor, horaEsperada)) return;
  const [a, m, d] = ultimo.split('-').map(Number);
  const fechaUltimo = new Date(a, m - 1, d);
  const ayer = new Date(hoy); ayer.setDate(hoy.getDate() - 1);
  const cuando = ultimo === formatoFechaISOLocal(ayer) ? 'Ayer' : 'El ' + fechaUltimo.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric' });
  const [hh, mm] = horaEsperada.split(':').map(Number);
  const esperada = new Date(fechaUltimo); esperada.setHours(hh, mm, 0, 0);
  document.getElementById('alerta-retardo-texto').innerHTML =
    `<strong>${cuando} llegaste tarde.</strong> Checaste a las ${formatoHora(entrada.ts_servidor)} y tu entrada es a las ${formatoHora(esperada.toISOString())}`;
  alerta.hidden = false;
  document.getElementById('alerta-retardo-cerrar').onclick = () => {
    localStorage.setItem('alertaRetardoVista', hoyClave + ultimo);
    alerta.hidden = true;
  };
}

async function manejarClicBoton(accionElegida) {
  if (procesando) return;
  const accion = typeof accionElegida === 'string' ? accionElegida : siguienteAccion(registrosHoy, configEmpresa.usa_comida);
  if (!accion) return;
  // Ahora que la salida es el boton principal desde la entrada, se confirma si
  // todavia no es su hora de salida (para no checarla por error).
  if (accion === 'salida' && configEmpresa.hora_salida) {
    const [hs, ms] = configEmpresa.hora_salida.split(':').map(Number);
    const ahora = new Date();
    if (ahora.getHours() * 60 + ahora.getMinutes() < hs * 60 + ms - 15
      && !window.confirm(`Tu salida es a las ${configEmpresa.hora_salida.slice(0, 5)}. ¿Registrar tu salida ahora? Ya no podrás checar más hoy.`)) return;
  }

  procesando = true;
  const boton = document.getElementById('btn-accion');
  const textoOriginal = boton.textContent;
  boton.disabled = true;
  boton.textContent = 'Obteniendo ubicacion...';

  // Entrada y salida solo se pueden checar dentro de la sucursal (la comida no).
  const requiereSucursal = accion === 'entrada' || accion === 'salida';
  const ubicacion = requiereSucursal ? await obtenerUbicacionPrecisa() : await obtenerUbicacion();

  let avisoRevisar = '';
  if (requiereSucursal) {
    const verificacion = verificarUbicacionParaChecar(ubicacion, perfil);
    if (verificacion.revisar) avisoRevisar = ' Tu GPS estaba impreciso: la oficina lo revisará.';
    if (!verificacion.ok) {
      procesando = false;
      boton.disabled = false;
      boton.textContent = textoOriginal;
      mostrarMensaje(verificacion.mensaje, true);
      return;
    }
  }

  boton.textContent = 'Guardando...';
  const { data, error, encolado } = await crearRegistro(perfil.id, accion, ubicacion);

  procesando = false;

  if (error) {
    mostrarMensaje('No se pudo registrar. Intenta de nuevo.', true);
    boton.disabled = false;
    boton.textContent = textoOriginal;
    return;
  }

  registrosHoy.push(data);
  if (accion === 'entrada') reprogramarRecordatorios(configEmpresa, true);
  if (accion === 'inicio_comida') programarFinDeComida(data.ts_servidor, minutosComida());
  if (accion === 'fin_comida' || accion === 'salida') programarFinDeComida(null);
  pintarBotonYEstado();
  actualizarStatsHoy();
  pintarHistorialHoy();
  actualizarIndicadorConexion();
  actualizarRastreoUbicacion();
  cargarResumenSemana();

  if (encolado) {
    mostrarMensaje(
      `${ETIQUETAS_CONFIRMACION[accion]} ${formatoHora(data.ts_servidor)} - sin conexion, se enviara solo.`,
      true
    );
    intentarSincronizar();
  } else {
    const extra = accion === 'entrada' && configEmpresa.usa_comida ? ` Recuerda: hoy tienes ${minutosComida()} min de comida.` : '';
    mostrarMensaje(`${ETIQUETAS_CONFIRMACION[accion]} ${formatoHora(data.ts_servidor)}${extra}${avisoRevisar}`, !!avisoRevisar);
  }
}

// Manda a Supabase todo lo que este guardado en el celular esperando conexion.
async function intentarSincronizar() {
  if (sincronizando || !navigator.onLine) {
    actualizarIndicadorConexion();
    return;
  }

  const pendientesAntes = await contarCola();
  if (pendientesAntes === 0) {
    actualizarIndicadorConexion();
    return;
  }

  sincronizando = true;
  actualizarIndicadorConexion();

  const enviados = await sincronizarCola((idLocal, dataReal) => {
    const indice = registrosHoy.findIndex((registro) => registro.idLocal === idLocal);
    if (indice !== -1) {
      registrosHoy[indice] = dataReal;
      pintarHistorialHoy();
    }
  });

  sincronizando = false;
  actualizarIndicadorConexion();

  if (enviados > 0) {
    cargarResumenSemana();
  }
}

async function actualizarIndicadorConexion() {
  const banner = document.getElementById('banner-conexion');
  const pendientes = await contarCola();

  if (!navigator.onLine) {
    banner.textContent = pendientes > 0
      ? `Sin conexion. ${pendientes} registro(s) guardado(s) en tu celular; se enviaran solos.`
      : 'Sin conexion. Tus registros se guardaran en el celular.';
    banner.hidden = false;
    banner.className = 'banner-conexion sin-conexion';
    return;
  }

  if (sincronizando) {
    banner.textContent = 'Sincronizando...';
    banner.hidden = false;
    banner.className = 'banner-conexion sincronizando';
    return;
  }

  if (pendientes > 0) {
    banner.textContent = `${pendientes} registro(s) pendientes de enviar...`;
    banner.hidden = false;
    banner.className = 'banner-conexion sincronizando';
    return;
  }

  banner.hidden = true;
}

function mostrarMensaje(texto, esAdvertencia) {
  const caja = document.getElementById('mensaje-confirmacion');
  caja.textContent = texto;
  caja.className = esAdvertencia ? 'mensaje-confirmacion advertencia' : 'mensaje-confirmacion exito';
  caja.hidden = false;
  clearTimeout(window._timeoutMensaje);
  window._timeoutMensaje = setTimeout(() => { caja.hidden = true; }, 6000);
}

function pintarInfoSucursal() {
  const caja = document.getElementById('info-sucursal');
  if (!caja) return;
  const h = configEmpresa;
  const horas = h.hora_entrada
    ? `${h.hora_entrada.slice(0, 5)} a ${h.hora_salida ? h.hora_salida.slice(0, 5) : '--:--'}`
    : 'Sin horario';
  caja.innerHTML = `
    <span class="info-sucursal-nombre">${h.sucursal ? escaparHtml(h.sucursal.nombre) : 'Shangai Import'}</span>
    <span>${horas} · ${h.usa_comida ? `comida ${h.minutos_comida || 60} min` : 'sin comida'}</span>`;
}

iniciar();
