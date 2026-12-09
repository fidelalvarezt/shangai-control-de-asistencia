// Servidor web de "Control de Asistencia".
// (1) Sirve los archivos de la app (carpeta "public").
// (2) Entrega al navegador las claves publicas de Supabase y VAPID mediante /config.js.
// (3) Expone /api/tecnicos: unico lugar donde se puede crear/eliminar una cuenta de
//     tecnico, porque para eso hace falta la clave secreta "service_role" de Supabase,
//     que nunca debe llegar al navegador.
// (4) Revisa cada minuto si algun tecnico con horario configurado no ha registrado su
//     entrada 5 minutos despues de su hora, y si es asi le manda una notificacion push.

const express = require('express');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');
const webpush = require('web-push');

const app = express();
app.use(express.json());

const PUERTO = process.env.PORT || 3000;

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY;
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:admin@example.com';

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.warn('AVISO: faltan las variables de entorno SUPABASE_URL y/o SUPABASE_ANON_KEY');
}
if (!SUPABASE_SERVICE_ROLE_KEY) {
  console.warn('AVISO: falta SUPABASE_SERVICE_ROLE_KEY. La creacion de tecnicos no va a funcionar hasta agregarla.');
}
if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
  console.warn('AVISO: faltan las llaves VAPID. Las notificaciones de retardo no van a funcionar.');
} else {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
}

// Cliente con permisos de administrador: SOLO se usa aqui, en el servidor. Nunca se manda al navegador.
const clienteAdmin = SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  : null;

// Las claves "anon" y VAPID_PUBLIC_KEY estan pensadas para ser publicas (viven en el
// navegador). La seguridad de verdad la da RLS en la base de datos y la llave privada
// VAPID (que nunca sale de aqui). Por eso es seguro entregarlas asi.
app.get('/config.js', (req, res) => {
  res.type('application/javascript');
  res.send(
    `window.SUPABASE_URL = ${JSON.stringify(SUPABASE_URL || '')};\n` +
    `window.SUPABASE_ANON_KEY = ${JSON.stringify(SUPABASE_ANON_KEY || '')};\n` +
    `window.VAPID_PUBLIC_KEY = ${JSON.stringify(VAPID_PUBLIC_KEY || '')};\n`
  );
});

// Confirma que quien llama esta autenticado y es admin. Regresa el usuario o null.
async function obtenerAdminDesdeToken(req) {
  const encabezado = req.headers.authorization || '';
  const token = encabezado.startsWith('Bearer ') ? encabezado.slice(7) : null;
  if (!token || !clienteAdmin) return null;

  const { data: { user }, error } = await clienteAdmin.auth.getUser(token);
  if (error || !user) return null;

  const { data: perfil } = await clienteAdmin
    .from('perfiles')
    .select('rol, sucursal_id')
    .eq('id', user.id)
    .single();

  if (!perfil || !['admin', 'superadmin', 'encargado'].includes(perfil.rol)) return null;
  if (perfil.rol === 'encargado' && !perfil.sucursal_id) return null;
  user.rol = perfil.rol;
  user.sucursal_id = perfil.sucursal_id;
  return user;
}

// Un encargado solo puede gestionar empleados (tecnicos) de su sucursal.
async function puedeGestionarEmpleado(admin, idEmpleado) {
  if (admin.rol === 'superadmin' || admin.rol === 'admin') return true;
  const { data } = await clienteAdmin.from('perfiles').select('rol, sucursal_id').eq('id', idEmpleado).single();
  return !!data && data.rol === 'tecnico' && data.sucursal_id === admin.sucursal_id;
}

// Dominio reservado (RFC 2606) para cuentas que entran con nombre de usuario.
const DOMINIO_USUARIOS = 'usuarios.example.com';
function correoDesdeUsuario(texto) {
  const limpio = String(texto || '').trim().toLowerCase();
  return limpio.includes('@') ? limpio : `${limpio}@${DOMINIO_USUARIOS}`;
}

// ---------- Categorias ----------
// Cada categoria tiene un nivel de permisos; el rol interno sale de ahi.
const ROL_DE_NIVEL = { total: 'admin', sucursal: 'encargado', colaborador: 'tecnico' };

// Acepta categoria_id (nuevo) o, por compatibilidad con pantallas viejas en
// cache, rol/categoria (antiguos) y lo traduce a la categoria equivalente.
async function resolverCategoria(cuerpo) {
  if (cuerpo.categoria_id) {
    const { data } = await clienteAdmin.from('categorias').select('id, nombre, nivel').eq('id', cuerpo.categoria_id).single();
    return data || null;
  }
  const nombre = cuerpo.rol === 'admin' ? 'Gerencia'
    : cuerpo.rol === 'encargado' ? 'Encargado de sucursal'
    : cuerpo.categoria === 'administracion' ? 'Administración'
    : 'Colaboradores generales';
  const { data } = await clienteAdmin.from('categorias').select('id, nombre, nivel').eq('nombre', nombre).maybeSingle();
  if (data) return data;
  const nivel = cuerpo.rol === 'admin' ? 'total' : cuerpo.rol === 'encargado' ? 'sucursal' : 'colaborador';
  const { data: otra } = await clienteAdmin.from('categorias').select('id, nombre, nivel').eq('nivel', nivel).order('orden').limit(1);
  return (otra && otra[0]) || null;
}

// Acceso total (desarrollador, Gerencia, RRHH...) asigna cualquier categoria;
// un encargado solo categorias de colaboradores.
function puedeAsignarCategoria(admin, categoria) {
  if (admin.rol === 'superadmin' || admin.rol === 'admin') return true;
  return categoria.nivel === 'colaborador';
}

// Cambia la categoria (y con ella los permisos) de una persona.
app.patch('/api/personas/:id/categoria', async (req, res) => {
  if (!clienteAdmin) {
    return res.status(503).json({ error: 'Falta la clave SUPABASE_SERVICE_ROLE_KEY en el servidor.' });
  }
  const admin = await obtenerAdminDesdeToken(req);
  if (!admin) return res.status(403).json({ error: 'No tienes permiso para hacer esto.' });

  const id = req.params.id;
  const { data: persona } = await clienteAdmin.from('perfiles').select('id, rol, sucursal_id').eq('id', id).single();
  if (!persona) return res.status(404).json({ error: 'No se encontro a esa persona.' });
  if (persona.rol === 'superadmin') return res.status(403).json({ error: 'El desarrollador no tiene categoria.' });
  if (!(await puedeGestionarEmpleado(admin, id))) {
    return res.status(403).json({ error: 'Esa persona no es de tu sucursal.' });
  }
  const categoria = await resolverCategoria({ categoria_id: (req.body || {}).categoria_id });
  if (!categoria) return res.status(400).json({ error: 'Categoria invalida.' });
  if (!puedeAsignarCategoria(admin, categoria)) {
    return res.status(403).json({ error: 'Solo puedes asignar categorias de colaboradores.' });
  }
  const cambios = { categoria_id: categoria.id, rol: ROL_DE_NIVEL[categoria.nivel] };
  if (req.body && 'sucursal_id' in req.body && admin.rol !== 'encargado') cambios.sucursal_id = req.body.sucursal_id || null;
  const sucursalFinal = 'sucursal_id' in cambios ? cambios.sucursal_id : persona.sucursal_id;
  if (categoria.nivel === 'sucursal' && !sucursalFinal) {
    return res.status(400).json({ error: 'Primero asigna la sucursal que va a encargar.' });
  }
  const { error } = await clienteAdmin.from('perfiles').update(cambios).eq('id', id);
  if (error) return res.status(400).json({ error: error.message });
  res.json({ ok: true, categoria });
});

// Crea la cuenta de acceso de un tecnico nuevo (solo un admin puede hacerlo).
app.post('/api/tecnicos', async (req, res) => {
  if (!clienteAdmin) {
    return res.status(503).json({
      error: 'Esta funcion todavia no esta configurada: falta la clave SUPABASE_SERVICE_ROLE_KEY en el servidor.',
    });
  }

  const admin = await obtenerAdminDesdeToken(req);
  if (!admin) {
    return res.status(403).json({ error: 'No tienes permiso para hacer esto.' });
  }

  const { nombre, correo: correoOUsuario, contrasena } = req.body || {};

  if (!nombre || !correoOUsuario || !contrasena) {
    return res.status(400).json({ error: 'Falta nombre, usuario o contrasena.' });
  }
  const categoria = await resolverCategoria(req.body || {});
  if (!categoria) {
    return res.status(400).json({ error: 'Elige una categoria.' });
  }
  const rolNuevo = ROL_DE_NIVEL[categoria.nivel];
  if (!puedeAsignarCategoria(admin, categoria)) {
    return res.status(403).json({ error: 'Solo puedes asignar categorias de colaboradores.' });
  }
  let sucursalId = req.body.sucursal_id || null;
  if (admin.rol === 'encargado') sucursalId = admin.sucursal_id;
  if (categoria.nivel === 'sucursal' && !sucursalId) {
    return res.status(400).json({ error: 'Elige la sucursal que va a encargar.' });
  }
  if (categoria.nivel === 'total') sucursalId = null;
  if (!correoOUsuario.includes('@') && !/^[a-z0-9._-]{3,30}$/i.test(correoOUsuario.trim())) {
    return res.status(400).json({ error: 'El usuario solo puede tener letras, numeros, punto, guion y guion bajo (3 a 30).' });
  }
  const correo = correoDesdeUsuario(correoOUsuario);
  const usuario = correoOUsuario.includes('@') ? null : correoOUsuario.trim().toLowerCase();
  if (contrasena.length < 8) {
    return res.status(400).json({ error: 'La contrasena debe tener al menos 8 caracteres.' });
  }

  const { data: nuevoUsuario, error: errorCrear } = await clienteAdmin.auth.admin.createUser({
    email: correo,
    password: contrasena,
    email_confirm: true,
  });

  if (errorCrear) {
    const mensaje = errorCrear.message.includes('already been registered')
      ? 'Ese usuario o correo ya tiene una cuenta.'
      : errorCrear.message;
    return res.status(400).json({ error: mensaje });
  }

  const { error: errorPerfil } = await clienteAdmin.from('perfiles').insert({
    id: nuevoUsuario.user.id,
    nombre,
    usuario,
    rol: rolNuevo,
    categoria_id: categoria.id,
    activo: true,
    sucursal_id: sucursalId,
  });

  if (errorPerfil) {
    // Si el perfil no se pudo crear, no dejamos una cuenta de acceso huerfana.
    await clienteAdmin.auth.admin.deleteUser(nuevoUsuario.user.id);
    return res.status(400).json({ error: 'No se pudo crear el perfil: ' + errorPerfil.message });
  }

  res.json({ id: nuevoUsuario.user.id, nombre, correo, usuario, rol: rolNuevo });
});

// Elimina definitivamente la cuenta de un tecnico (solo admin).
// SOLO se permite si el tecnico nunca registro asistencia: la bitacora de
// registros es la fuente de la verdad de las horas trabajadas y nunca se
// destruye. Si ya tiene registros, hay que desactivarlo en vez de borrarlo
// (eso se hace directo desde el navegador, sin pasar por aqui).
app.delete('/api/tecnicos/:id', async (req, res) => {
  if (!clienteAdmin) {
    return res.status(503).json({
      error: 'Esta funcion todavia no esta configurada: falta la clave SUPABASE_SERVICE_ROLE_KEY en el servidor.',
    });
  }

  const admin = await obtenerAdminDesdeToken(req);
  if (!admin) {
    return res.status(403).json({ error: 'No tienes permiso para hacer esto.' });
  }

  const idTecnico = req.params.id;

  const { data: perfilBorrar } = await clienteAdmin.from('perfiles').select('rol').eq('id', idTecnico).single();
  if (perfilBorrar && perfilBorrar.rol === 'superadmin') {
    return res.status(403).json({ error: 'El usuario principal no se puede eliminar.' });
  }
  if (idTecnico === admin.id) {
    return res.status(403).json({ error: 'No puedes eliminar tu propia cuenta.' });
  }
  if (!(await puedeGestionarEmpleado(admin, idTecnico))) {
    return res.status(403).json({ error: 'Ese empleado no es de tu sucursal.' });
  }

  const { count, error: errorConteo } = await clienteAdmin
    .from('registros')
    .select('id', { count: 'exact', head: true })
    .eq('tecnico_id', idTecnico);

  if (errorConteo) {
    return res.status(400).json({ error: errorConteo.message });
  }

  if (count > 0) {
    return res.status(409).json({
      error: `Este tecnico ya tiene ${count} registro(s) de asistencia guardados. ` +
        'No se puede eliminar sin perder ese historial de horas. Usa "Desactivar" en su lugar.',
    });
  }

  const { error: errorBorrar } = await clienteAdmin.auth.admin.deleteUser(idTecnico);
  if (errorBorrar) {
    return res.status(400).json({ error: errorBorrar.message });
  }

  res.json({ ok: true });
});

// Agrega un registro a nombre de un tecnico (correccion de administrador).
// La bitacora nunca se edita ni se borra: esto solo AGREGA un renglon nuevo,
// marcado con una nota, para cuando a alguien se le olvido checar algo por completo.
app.post('/api/registros', async (req, res) => {
  if (!clienteAdmin) {
    return res.status(503).json({
      error: 'Esta funcion todavia no esta configurada: falta la clave SUPABASE_SERVICE_ROLE_KEY en el servidor.',
    });
  }

  const admin = await obtenerAdminDesdeToken(req);
  if (!admin) {
    return res.status(403).json({ error: 'No tienes permiso para hacer esto.' });
  }

  const { tecnicoId, tipo, fecha, hora } = req.body || {};
  if (tecnicoId && !(await puedeGestionarEmpleado(admin, tecnicoId))) {
    return res.status(403).json({ error: 'Ese empleado no es de tu sucursal.' });
  }

  const tiposValidos = ['entrada', 'salida'];
  if (!tecnicoId || !tiposValidos.includes(tipo) || !fecha || !hora) {
    return res.status(400).json({ error: 'Falta tecnico, tipo, fecha u hora.' });
  }

  // fecha/hora vienen en hora local de Merida (UTC-6); se convierten a UTC a mano.
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const [horaNum, minutoNum] = hora.split(':').map(Number);
  if (!anio || !mes || !dia || Number.isNaN(horaNum) || Number.isNaN(minutoNum)) {
    return res.status(400).json({ error: 'Fecha u hora invalida.' });
  }
  const marcaTiempoUTC = new Date(Date.UTC(anio, mes - 1, dia, horaNum + HORAS_DIFERENCIA_MERIDA, minutoNum));

  const { data, error } = await clienteAdmin
    .from('registros')
    .insert({
      tecnico_id: tecnicoId,
      tipo,
      ts_servidor: marcaTiempoUTC.toISOString(),
      ts_dispositivo: marcaTiempoUTC.toISOString(),
      dispositivo: 'Agregado por administrador',
      origen: 'online',
      nota: 'agregado por administrador',
    })
    .select()
    .single();

  if (error) {
    return res.status(400).json({ error: error.message });
  }

  res.json({ ok: true, registro: data });
});

// Pide a un tecnico que comparta su ubicacion ahora mismo (solo admin).
// Manda un push; el tecnico la comparte al tocar la notificacion (ver
// service-worker.js y tecnico/app.js). No fuerza nada si no tiene
// notificaciones activadas: en ese caso se avisa al admin.
app.post('/api/tecnicos/:id/solicitar-ubicacion', async (req, res) => {
  if (!clienteAdmin) {
    return res.status(503).json({
      error: 'Esta funcion todavia no esta configurada: falta la clave SUPABASE_SERVICE_ROLE_KEY en el servidor.',
    });
  }

  const admin = await obtenerAdminDesdeToken(req);
  if (!admin) {
    return res.status(403).json({ error: 'No tienes permiso para hacer esto.' });
  }

  const idTecnico = req.params.id;
  if (!(await puedeGestionarEmpleado(admin, idTecnico))) {
    return res.status(403).json({ error: 'Ese empleado no es de tu sucursal.' });
  }

  const { data: tecnico, error: errorTecnico } = await clienteAdmin
    .from('perfiles')
    .select('nombre')
    .eq('id', idTecnico)
    .single();

  if (errorTecnico || !tecnico) {
    return res.status(404).json({ error: 'Tecnico no encontrado.' });
  }

  // 1) Se anota la solicitud: la app del empleado la revisa cada 20 s mientras esta
  //    abierta (funciona tambien dentro del APK, donde no llegan las push web).
  const { error: errorSolicitud } = await clienteAdmin
    .from('solicitudes_ubicacion')
    .insert({ tecnico_id: idTecnico });
  if (errorSolicitud) {
    return res.status(400).json({ error: errorSolicitud.message });
  }

  // 2) Ademas, si tiene avisos activados en su navegador, se le manda una notificacion.
  let enviados = 0;
  if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
    const { data: suscripciones } = await clienteAdmin
      .from('suscripciones_push')
      .select('endpoint, p256dh, auth')
      .eq('tecnico_id', idTecnico);

    const payload = JSON.stringify({
      tipo: 'solicitud_ubicacion',
      titulo: 'Se solicita tu ubicacion',
      cuerpo: 'La oficina quiere saber donde estas ahorita. Toca para compartir tu ubicacion.',
    });

    for (const suscripcion of suscripciones || []) {
      try {
        await webpush.sendNotification(
          { endpoint: suscripcion.endpoint, keys: { p256dh: suscripcion.p256dh, auth: suscripcion.auth } },
          payload
        );
        enviados++;
      } catch (errorEnvio) {
        if (errorEnvio.statusCode === 404 || errorEnvio.statusCode === 410) {
          await clienteAdmin.from('suscripciones_push').delete().eq('endpoint', suscripcion.endpoint);
        } else {
          console.error('Error enviando solicitud de ubicacion:', errorEnvio.message);
        }
      }
    }
  }

  res.json({ ok: true, enviados, nombre: tecnico.nombre });
});

app.use(express.static(path.join(__dirname, 'public')));

// ---------- Vigilante de retardos ----------
// Merida (Yucatan) ya no cambia de horario (reforma 2022): siempre UTC-6.
// Como el servidor corre en UTC, el ajuste se hace a mano en vez de usar
// una libreria de zonas horarias.
const HORAS_DIFERENCIA_MERIDA = 6;

function horaMeridaAhora() {
  const desplazada = new Date(Date.now() - HORAS_DIFERENCIA_MERIDA * 60 * 60 * 1000);
  return {
    anio: desplazada.getUTCFullYear(),
    mes: desplazada.getUTCMonth(),
    dia: desplazada.getUTCDate(),
    horas: desplazada.getUTCHours(),
    minutos: desplazada.getUTCMinutes(),
  };
}

function limitesDelDiaMeridaUTC(anio, mes, dia) {
  // Medianoche en Merida equivale a las 06:00 UTC del mismo dia (UTC-6).
  const inicio = new Date(Date.UTC(anio, mes, dia, HORAS_DIFERENCIA_MERIDA, 0, 0));
  const fin = new Date(inicio.getTime() + 24 * 60 * 60 * 1000);
  return { inicio, fin };
}

async function revisarRetardos() {
  if (!clienteAdmin || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return;

  try {
    const { data: config } = await clienteAdmin
      .from('configuracion_empresa')
      .select('hora_entrada')
      .eq('id', 1)
      .single();
    const { data: sucursales } = await clienteAdmin
      .from('sucursales')
      .select('id, hora_entrada, activa');
    const horaPorSucursal = {};
    for (const s of sucursales || []) if (s.hora_entrada) horaPorSucursal[s.id] = s.hora_entrada;

    const ahora = horaMeridaAhora();
    const minutosAhora = ahora.horas * 60 + ahora.minutos;

    const { inicio, fin } = limitesDelDiaMeridaUTC(ahora.anio, ahora.mes, ahora.dia);
    const fechaHoy = `${ahora.anio}-${String(ahora.mes + 1).padStart(2, '0')}-${String(ahora.dia).padStart(2, '0')}`;

    const { data: todos, error: errorTecnicos } = await clienteAdmin
      .from('perfiles')
      .select('id, nombre, sucursal_id')
      .eq('rol', 'tecnico')
      .eq('activo', true);

    if (errorTecnicos || !todos) return;

    // Cada quien con la hora de entrada de su sucursal (o la general).
    const tecnicos = [];
    for (const t of todos) {
      const horaEntrada = (t.sucursal_id && horaPorSucursal[t.sucursal_id]) || (config && config.hora_entrada);
      if (!horaEntrada) continue;
      const [h, m] = horaEntrada.split(':').map(Number);
      if (minutosAhora < h * 60 + m + 5) continue;
      tecnicos.push({ ...t, horaEntrada });
    }

    for (const tecnico of tecnicos) {
      const { data: yaNotificado } = await clienteAdmin
        .from('notificaciones_retardo_enviadas')
        .select('tecnico_id')
        .eq('tecnico_id', tecnico.id)
        .eq('fecha', fechaHoy)
        .maybeSingle();

      if (yaNotificado) continue;

      const { count: registrosEntrada } = await clienteAdmin
        .from('registros')
        .select('id', { count: 'exact', head: true })
        .eq('tecnico_id', tecnico.id)
        .eq('tipo', 'entrada')
        .gte('ts_servidor', inicio.toISOString())
        .lt('ts_servidor', fin.toISOString());

      if (registrosEntrada > 0) continue;

      const { data: suscripciones } = await clienteAdmin
        .from('suscripciones_push')
        .select('endpoint, p256dh, auth')
        .eq('tecnico_id', tecnico.id);

      if (suscripciones && suscripciones.length > 0) {
        const payload = JSON.stringify({
          titulo: 'Retardo en tu entrada',
          cuerpo: `${tecnico.nombre}, aun no registras tu entrada (el horario es a las ${tecnico.horaEntrada.slice(0, 5)}). Toca para checar.`,
        });

        for (const suscripcion of suscripciones) {
          try {
            await webpush.sendNotification(
              { endpoint: suscripcion.endpoint, keys: { p256dh: suscripcion.p256dh, auth: suscripcion.auth } },
              payload
            );
          } catch (errorEnvio) {
            if (errorEnvio.statusCode === 404 || errorEnvio.statusCode === 410) {
              // El navegador revoco esta suscripcion; se borra para no reintentar en vano.
              await clienteAdmin.from('suscripciones_push').delete().eq('endpoint', suscripcion.endpoint);
            } else {
              console.error('Error enviando notificacion push:', errorEnvio.message);
            }
          }
        }
      }

      await clienteAdmin
        .from('notificaciones_retardo_enviadas')
        .insert({ tecnico_id: tecnico.id, fecha: fechaHoy });
    }
  } catch (error) {
    console.error('Error revisando retardos:', error.message);
  }
}

if (clienteAdmin && VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  setInterval(revisarRetardos, 60 * 1000);
  revisarRetardos();
}

app.listen(PUERTO, () => {
  console.log(`Control de Asistencia escuchando en el puerto ${PUERTO}`);
});
