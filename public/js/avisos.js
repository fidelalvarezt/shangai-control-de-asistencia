// Avisos para el empleado:
// - En el navegador / app instalada desde la web: notificaciones push (retardo y
//   "la oficina pide tu ubicacion"). Hay que pedirle permiso al empleado.
// - Dentro del APK (Android): las push web no funcionan, asi que se programan
//   recordatorios locales en el propio celular a la hora de entrada + 5 minutos.

function esAppNativa() {
  return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
}

function pluginNativo(nombre) {
  return esAppNativa() && window.Capacitor.Plugins ? window.Capacitor.Plugins[nombre] : null;
}

async function prepararAvisos(persona, horario, yaEntroHoy) {
  try {
    if (esAppNativa()) {
      await reprogramarRecordatorios(horario, yaEntroHoy, true);
      return;
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) || !window.VAPID_PUBLIC_KEY) {
      return;
    }
    if (Notification.permission === 'granted') {
      await suscribirPush(persona);
      return;
    }
    if (Notification.permission === 'denied') return;

    const aviso = document.getElementById('aviso-notificaciones');
    const boton = document.getElementById('btn-activar-avisos');
    if (!aviso || !boton) return;
    aviso.hidden = false;
    boton.addEventListener('click', async () => {
      boton.disabled = true;
      const permiso = await Notification.requestPermission();
      if (permiso === 'granted') {
        await suscribirPush(persona);
        aviso.hidden = true;
      } else {
        aviso.hidden = true;
      }
    });
  } catch (error) {
    console.error('No se pudieron preparar los avisos:', error);
  }
}

function claveVapidABytes(base64) {
  const relleno = '='.repeat((4 - (base64.length % 4)) % 4);
  const limpio = (base64 + relleno).replace(/-/g, '+').replace(/_/g, '/');
  const crudo = atob(limpio);
  return Uint8Array.from([...crudo].map((c) => c.charCodeAt(0)));
}

async function suscribirPush(persona) {
  const registro = await navigator.serviceWorker.ready;
  let suscripcion = await registro.pushManager.getSubscription();
  if (!suscripcion) {
    suscripcion = await registro.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: claveVapidABytes(window.VAPID_PUBLIC_KEY),
    });
  }
  const datos = suscripcion.toJSON();
  const { error } = await supabaseCliente.from('suscripciones_push').upsert(
    { tecnico_id: persona.id, endpoint: datos.endpoint, p256dh: datos.keys.p256dh, auth: datos.keys.auth },
    { onConflict: 'endpoint' }
  );
  if (error) console.error('No se pudo guardar la suscripcion de avisos:', error);
}

// Recordatorios locales del APK: uno por dia (lunes a sabado, proximos 7 dias) a la
// hora de entrada + 5 min. El de hoy se quita si ya checo su entrada. Se rehacen
// cada vez que abre la app o checa, asi siempre quedan al dia.
const ID_BASE_RECORDATORIO = 1000;

async function reprogramarRecordatorios(horario, yaEntroHoy, pedirPermiso) {
  const notificaciones = pluginNativo('LocalNotifications');
  if (!notificaciones || !horario || !horario.hora_entrada) return;
  try {
    let permiso = await notificaciones.checkPermissions();
    if (permiso.display !== 'granted' && pedirPermiso) permiso = await notificaciones.requestPermissions();
    if (permiso.display !== 'granted') return;

    const ids = [];
    for (let i = 0; i < 8; i++) ids.push({ id: ID_BASE_RECORDATORIO + i });
    await notificaciones.cancel({ notifications: ids });

    const [h, m] = horario.hora_entrada.split(':').map(Number);
    const textoHora = horario.hora_entrada.slice(0, 5);
    const ahora = new Date();
    const programadas = [];
    for (let i = 0; i < 7; i++) {
      const dia = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + i, h, m + 5, 0);
      if (typeof esDiaLaboral === 'function' ? !esDiaLaboral(horario, dia) : dia.getDay() === 0) continue;
      if (horario.ausencias && horario.ausencias.some((x) => x.desde <= formatoFechaISOLocal(dia) && x.hasta >= formatoFechaISOLocal(dia))) continue;
      if (dia <= ahora) continue;
      if (i === 0 && yaEntroHoy) continue;
      programadas.push({
        id: ID_BASE_RECORDATORIO + i,
        title: 'Retardo en tu entrada',
        body: `Aún no registras tu entrada (tu horario es a las ${textoHora}). Toca para checar.`,
        schedule: { at: dia, allowWhileIdle: true },
      });
    }
    if (programadas.length) await notificaciones.schedule({ notifications: programadas });
  } catch (error) {
    console.error('No se pudieron programar los recordatorios:', error);
  }
}

// APK: aviso cuando se acaba el tiempo de comida. Con inicio = null se cancela.
const ID_FIN_COMIDA = 2000;
async function programarFinDeComida(inicioIso, minutos) {
  const notificaciones = pluginNativo('LocalNotifications');
  if (!notificaciones) return;
  try {
    await notificaciones.cancel({ notifications: [{ id: ID_FIN_COMIDA }] });
    if (!inicioIso) return;
    const at = new Date(new Date(inicioIso).getTime() + minutos * 60000);
    if (at <= new Date()) return;
    await notificaciones.schedule({ notifications: [{
      id: ID_FIN_COMIDA,
      title: 'Terminó tu tiempo de comida',
      body: `Ya pasaron tus ${minutos} min de comida. Registra tu regreso.`,
      schedule: { at, allowWhileIdle: true },
    }] });
  } catch (error) {
    console.error('No se pudo programar el aviso de comida:', error);
  }
}
