// Utilidades de fecha/hora y calculo de horas trabajadas y horas extra.
// Todo se calcula "al vuelo" a partir de la bitacora de "registros";
// nunca se guarda un total fijo en la base de datos.

// Nota que marca un registro que el administrador agrego a mano (correccion),
// por ejemplo cuando a un tecnico se le olvido checar algo por completo.
const NOTA_AGREGADO_ADMIN = 'agregado por administrador';

// Nota que marca cuando un tecnico decide no tomar su comida ese dia (ver
// boton "Omitir comida"). Se guarda como un inicio+fin de comida de 0 minutos,
// para que el ciclo del dia se complete igual sin inventar un tipo de registro nuevo.
const NOTA_COMIDA_OMITIDA = 'comida omitida';

// Regresa el inicio (00:00) y el fin (00:00 del dia siguiente) de un dia, en hora local.
function limitesDelDiaLocal(fecha) {
  const inicio = new Date(fecha);
  inicio.setHours(0, 0, 0, 0);
  const fin = new Date(inicio);
  fin.setDate(fin.getDate() + 1);
  return { inicio, fin };
}

function formatoHora(fechaIso) {
  if (!fechaIso) return '--:--';
  return new Date(fechaIso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
}

function formatoFechaCorta(fecha) {
  return fecha.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' });
}

// Fecha en formato dd/mm/aaaa, para los reportes.
function formatoFechaExcel(fecha) {
  const dd = String(fecha.getDate()).padStart(2, '0');
  const mm = String(fecha.getMonth() + 1).padStart(2, '0');
  const aaaa = fecha.getFullYear();
  return `${dd}/${mm}/${aaaa}`;
}

// Fecha en formato aaaa-mm-dd en hora LOCAL (a diferencia de fecha.toISOString(),
// que usa UTC y puede regresar el dia equivocado dependiendo de la hora del dia).
// Sirve para precargar campos <input type="date">.
function formatoFechaISOLocal(fecha) {
  const aaaa = fecha.getFullYear();
  const mm = String(fecha.getMonth() + 1).padStart(2, '0');
  const dd = String(fecha.getDate()).padStart(2, '0');
  return `${aaaa}-${mm}-${dd}`;
}

// Recibe los registros de UN dia (de un solo tecnico) y calcula
// las horas de cada evento, mas horas trabajadas y horas extra de ese dia.
// Si hay mas de un registro del mismo tipo en el dia, se usa el primero.
// El tiempo de comida (si existe) se resta de las horas trabajadas: no cuenta
// como tiempo pagado.
function calcularResumenDia(registrosDelDia, horasJornada) {
  const porTipo = {};
  for (const registro of registrosDelDia) {
    if (!porTipo[registro.tipo]) porTipo[registro.tipo] = registro;
  }

  const entrada = porTipo.entrada || null;
  const salida = porTipo.salida || null;
  const inicioComida = porTipo.inicio_comida || null;
  const finComida = porTipo.fin_comida || null;

  let horasTrabajadas = null;
  let horasExtra = 0;

  if (entrada && salida) {
    const msTotal = new Date(salida.ts_servidor) - new Date(entrada.ts_servidor);
    const msComida = (inicioComida && finComida)
      ? Math.max(0, new Date(finComida.ts_servidor) - new Date(inicioComida.ts_servidor))
      : 0;
    horasTrabajadas = Math.max(0, (msTotal - msComida) / 1000 / 60 / 60);
    horasExtra = Math.max(0, horasTrabajadas - horasJornada);
  }

  return { entrada, salida, inicioComida, finComida, horasTrabajadas, horasExtra };
}

// A partir de los registros del dia, decide cual es el siguiente paso del boton
// inteligente. Los tecnicos de categoria "tecnicos" pasan tambien por su comida
// (o la omiten); el resto (oficina/ingenieria) va directo de entrada a salida.
// Regresa null cuando ya se completo el ciclo del dia (ya se registro la salida).
function siguienteAccion(registrosDelDia, categoria) {
  if (registrosDelDia.length === 0) return 'entrada';

  const tiposPresentes = new Set(registrosDelDia.map((r) => r.tipo));
  if (tiposPresentes.has('salida')) return null;

  // La comida es opcional: solo entrada y salida son obligatorias. Si la persona
  // inicio su comida, lo siguiente es terminarla; si no, lo siguiente es la salida
  // (la comida se inicia con un boton aparte, ver puedeIniciarComida).
  if (tiposPresentes.has('inicio_comida') && !tiposPresentes.has('fin_comida')) return 'fin_comida';
  return 'salida';
}

function puedeIniciarComida(registrosDelDia, usaComida) {
  const tipos = new Set(registrosDelDia.map((r) => r.tipo));
  return !!usaComida && tipos.has('entrada') && !tipos.has('inicio_comida') && !tipos.has('salida');
}

const ETIQUETAS_ACCION = {
  entrada: 'Registrar entrada',
  inicio_comida: 'Iniciar comida',
  fin_comida: 'Terminar comida',
  salida: 'Registrar salida',
};

// Compara la hora en que se registro una entrada contra el horario esperado del
// tecnico (hora_entrada, texto "HH:MM:SS" que viene de Supabase). Regresa true si
// se registro mas de 5 minutos tarde. Usa la hora local del navegador (por eso
// funciona igual en el celular del tecnico que en la compu del admin, sin
// necesidad de manejar zonas horarias a mano).
function esEntradaConRetardo(tsServidorEntrada, horaEntrada) {
  if (!tsServidorEntrada || !horaEntrada) return false;
  const fecha = new Date(tsServidorEntrada);
  const minutosRegistro = fecha.getHours() * 60 + fecha.getMinutes();
  const [horaEsperada, minutoEsperado] = horaEntrada.split(':').map(Number);
  return minutosRegistro > (horaEsperada * 60 + minutoEsperado + 5);
}

const ETIQUETAS_CONFIRMACION = {
  entrada: 'Entrada registrada',
  inicio_comida: 'Inicio de comida registrado',
  fin_comida: 'Fin de comida registrado',
  salida: 'Salida registrada',
};
