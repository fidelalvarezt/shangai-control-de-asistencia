// Reportes de asistencia dentro de la app: por semana (lunes a sabado) o por mes,
// por sucursal o empleado. Se ven en pantalla y se pueden imprimir, bajar en PDF o en Excel.
// Todo se calcula en el navegador a partir de los mismos datos que ya usa el
// panel; no se guarda nada nuevo en la base de datos.

let configEmpresa = null;
let todosLosTecnicos = [];

async function iniciar() {
  const perfilAdmin = await requerirSesion(['superadmin', 'admin', 'supervisor', 'encargado']);
  if (!perfilAdmin) return;

  document.getElementById('btn-salir').addEventListener('click', cerrarSesion);

  configEmpresa = await obtenerConfiguracionEmpresa();
  todosLosTecnicos = await obtenerTodosLosTecnicos();
  pintarSelectorTecnicos();

  const hoy = new Date();
  document.getElementById('rep-fecha-semana').value = formatoFechaISOLocal(hoy);
  document.getElementById('rep-mes').value = formatoFechaISOLocal(hoy).slice(0, 7);

  document.querySelectorAll('input[name="tipo-periodo"]').forEach((radio) => {
    radio.addEventListener('change', () => { actualizarVisibilidadCampos(); generarReporte(); });
  });
  document.getElementById('periodo-anterior').addEventListener('click', () => moverPeriodo(-1));
  document.getElementById('periodo-siguiente').addEventListener('click', () => moverPeriodo(1));
  document.getElementById('rep-tecnico').addEventListener('change', () => generarReporte());

  document.getElementById('form-reporte').addEventListener('submit', generarReporte);
  document.getElementById('btn-imprimir').addEventListener('click', imprimirReporte);
  document.getElementById('btn-pdf').addEventListener('click', descargarPdf);
  document.getElementById('btn-excel').addEventListener('click', descargarExcel);
  pintarSelectorSucursales();
  actualizarVisibilidadCampos();
  generarReporte();
}

// Flechas del periodo: una semana o un mes hacia atras / adelante.
function moverPeriodo(delta) {
  const tipo = document.querySelector('input[name="tipo-periodo"]:checked').value;
  if (tipo === 'semana') {
    const campo = document.getElementById('rep-fecha-semana');
    const [a, m, d] = campo.value.split('-').map(Number);
    campo.value = formatoFechaISOLocal(new Date(a, m - 1, d + delta * 7));
  } else {
    const campo = document.getElementById('rep-mes');
    const [a, m] = campo.value.split('-').map(Number);
    campo.value = formatoFechaISOLocal(new Date(a, m - 1 + delta, 1)).slice(0, 7);
  }
  actualizarVisibilidadCampos();
  generarReporte();
}

function textoPeriodoCorto() {
  const tipo = document.querySelector('input[name="tipo-periodo"]:checked').value;
  if (tipo === 'semana') {
    const [a, m, d] = document.getElementById('rep-fecha-semana').value.split('-').map(Number);
    const r = rangoSemanaLaboral(new Date(a, m - 1, d));
    const f = (x) => x.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '');
    return `${f(r.inicio)} – ${f(r.ultimoDia)}`;
  }
  const [a, m] = document.getElementById('rep-mes').value.split('-').map(Number);
  const t = new Date(a, m - 1, 1).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function pintarSelectorTecnicos() {
  const select = document.getElementById('rep-tecnico');
  for (const tecnico of todosLosTecnicos) {
    const opcion = document.createElement('option');
    opcion.value = tecnico.id;
    opcion.textContent = tecnico.nombre + (tecnico.activo ? '' : ' (inactivo)');
    select.appendChild(opcion);
  }
}

function pintarSelectorSucursales() {
  const select = document.getElementById('rep-sucursal');
  const activas = sucursalesCache.filter((s) => s.activa);
  for (const sucursal of activas) {
    const opcion = document.createElement('option');
    opcion.value = sucursal.id;
    opcion.textContent = sucursal.nombre;
    select.appendChild(opcion);
  }
  // Chips de sucursal (un encargado solo ve la suya: no se muestran).
  const chips = document.getElementById('chips-sucursal');
  if (activas.length <= 1) {
    chips.hidden = true;
  } else {
    const opciones = [{ id: '', nombre: 'Todas' }, ...activas];
    chips.innerHTML = opciones.map((o) => `<button type="button" class="chip${o.id === '' ? ' activo' : ''}" data-id="${o.id}">${escaparHtml(o.nombre)}</button>`).join('');
    chips.querySelectorAll('.chip').forEach((chip) => chip.addEventListener('click', () => {
      chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('activo', c === chip));
      select.value = chip.dataset.id;
      select.dispatchEvent(new Event('change'));
      generarReporte();
    }));
  }
  select.addEventListener('change', () => {
    const elegido = select.value;
    const selectTecnico = document.getElementById('rep-tecnico');
    for (const opcion of selectTecnico.options) {
      if (!opcion.value) continue;
      const tecnico = todosLosTecnicos.find((t) => t.id === opcion.value);
      opcion.hidden = !!elegido && (!tecnico || tecnico.sucursal_id !== elegido);
    }
    if (selectTecnico.selectedOptions[0] && selectTecnico.selectedOptions[0].hidden) selectTecnico.value = '';
  });
}

function actualizarVisibilidadCampos() {
  const tipo = document.querySelector('input[name="tipo-periodo"]:checked').value;
  document.getElementById('campo-semana').hidden = tipo !== 'semana';
  document.getElementById('campo-mes').hidden = tipo !== 'mes';
  document.getElementById('periodo-texto').textContent = textoPeriodoCorto();
}

// Lunes a sabado de la semana que contiene "fecha" (hora local). El domingo
// se deja fuera a proposito: la semana laboral de la empresa es de 6 dias.
function rangoSemanaLaboral(fecha) {
  const diaSemana = fecha.getDay(); // 0 = domingo, 1 = lunes, ... 6 = sabado
  const diasDesdeElLunes = diaSemana === 0 ? 6 : diaSemana - 1;

  const lunes = new Date(fecha);
  lunes.setDate(fecha.getDate() - diasDesdeElLunes);
  lunes.setHours(0, 0, 0, 0);

  const sabado = new Date(lunes);
  sabado.setDate(lunes.getDate() + 5);

  const finExclusivo = new Date(sabado);
  finExclusivo.setDate(sabado.getDate() + 1);

  return { inicio: lunes, fin: finExclusivo, ultimoDia: sabado };
}

function rangoMesCalendario(valorMes) {
  const [anio, mes] = valorMes.split('-').map(Number);
  const inicio = new Date(anio, mes - 1, 1);
  const fin = new Date(anio, mes, 1);
  const ultimoDia = new Date(fin.getTime() - 24 * 60 * 60 * 1000);
  return { inicio, fin, ultimoDia };
}

// Ultimo reporte generado: se reusa para imprimir, PDF y Excel sin volver a consultar.
let reporteActual = null;

function leerPeriodo() {
  const tipo = document.querySelector('input[name="tipo-periodo"]:checked').value;
  if (tipo === 'semana') {
    const valorFecha = document.getElementById('rep-fecha-semana').value;
    if (!valorFecha) return { error: 'Elige una fecha.' };
    const [anio, mes, dia] = valorFecha.split('-').map(Number);
    const rango = rangoSemanaLaboral(new Date(anio, mes - 1, dia));
    return {
      inicio: rango.inicio,
      fin: rango.fin,
      etiqueta: `Semana del ${formatoFechaExcel(rango.inicio)} al ${formatoFechaExcel(rango.ultimoDia)}`,
      archivo: `reporte_semana_${formatoFechaISOLocal(rango.inicio)}_a_${formatoFechaISOLocal(rango.ultimoDia)}`,
    };
  }
  const valorMes = document.getElementById('rep-mes').value;
  if (!valorMes) return { error: 'Elige un mes.' };
  const rango = rangoMesCalendario(valorMes);
  const nombreMes = rango.inicio.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
  return {
    inicio: rango.inicio,
    fin: rango.fin,
    etiqueta: nombreMes.charAt(0).toUpperCase() + nombreMes.slice(1),
    archivo: `reporte_mes_${valorMes}`,
  };
}

let turnoReporte = 0;

async function generarReporte(evento) {
  if (evento) evento.preventDefault();
  const miTurno = ++turnoReporte;

  const periodo = leerPeriodo();
  if (periodo.error) {
    mostrarMensajeReporte(periodo.error, true);
    return;
  }

  const idTecnicoElegido = document.getElementById('rep-tecnico').value;
  const idSucursalElegida = document.getElementById('rep-sucursal').value;

  let tecnicosAIncluir = todosLosTecnicos;
  if (idSucursalElegida) tecnicosAIncluir = tecnicosAIncluir.filter((t) => t.sucursal_id === idSucursalElegida);
  if (idTecnicoElegido) tecnicosAIncluir = tecnicosAIncluir.filter((t) => t.id === idTecnicoElegido);

  if (tecnicosAIncluir.length === 0) {
    mostrarMensajeReporte('No hay empleados para incluir en el reporte.', true);
    return;
  }

  const boton = document.getElementById('btn-generar-reporte');
  boton.disabled = true;
  boton.textContent = 'Generando...';
  document.getElementById('mensaje-reporte').hidden = true;

  try {
    const idsTecnicos = tecnicosAIncluir.map((t) => t.id);
    document.body.classList.add('reporte-cargando');
    const registros = await obtenerRegistrosEnRango(idsTecnicos, periodo.inicio, periodo.fin, true);
    if (miTurno !== turnoReporte) return; // ya se pidio otro periodo
    const registrosPorTecnico = agruparPorTecnico(registros);

    const filas = [];
    const resumenPorTecnico = {};

    for (const tecnico of tecnicosAIncluir) {
      const porDia = agruparPorDia(registrosPorTecnico[tecnico.id] || []);
      const claves = Object.keys(porDia).sort();
      const horario = horarioDe(tecnico);

      resumenPorTecnico[tecnico.id] = {
        nombre: tecnico.nombre,
        sucursal: horario.sucursal ? horario.sucursal.nombre : '',
        dias: 0,
        horas: 0,
        extra: 0,
        retardos: 0,
        fuera: 0,
        revisar: 0,
        faltas: 0,
      };

      for (const clave of claves) {
        // Se usa el horario y la sucursal que la persona tenia ESE dia (guardados en
        // la checada). Si la checada es vieja y no los trae, se usa la configuracion actual.
        const primera = porDia[clave].find((r) => r.tipo === 'entrada') || porDia[clave][0];
        const jornadaDia = primera && primera.horas_jornada_turno != null ? Number(primera.horas_jornada_turno) : horario.horas_jornada;
        const horaEntradaDia = (primera && primera.hora_entrada_turno) || horario.hora_entrada;
        const sucursalDia = primera && primera.sucursal_id
          ? (sucursalesCache.find((x) => x.id === primera.sucursal_id) || horario.sucursal)
          : horario.sucursal;
        const resumenDia = calcularResumenDia(porDia[clave], jornadaDia);
        const [anio, mes, dia] = clave.split('-').map(Number);
        const fecha = new Date(anio, mes - 1, dia);
        const esRetardo = !!(resumenDia.entrada && esEntradaConRetardo(resumenDia.entrada.ts_servidor, horaEntradaDia));
        const comidaOmitida = resumenDia.inicioComida && resumenDia.inicioComida.nota === NOTA_COMIDA_OMITIDA;
        const fuera = [resumenDia.entrada, resumenDia.salida].some((r) => estaFuera(r));

        filas.push({
          tecnico: tecnico.nombre,
          categoria: tecnico.categoria ? (ETIQUETAS_CATEGORIA[tecnico.categoria] || tecnico.categoria) : '',
          sucursal: sucursalDia ? sucursalDia.nombre : '',
          fecha,
          clave,
          entrada: horaDe(resumenDia.entrada),
          retardo: esRetardo,
          marcoEn: nombreSucursal(resumenDia.entrada),
          inicioComida: comidaOmitida ? 'Omitida' : horaDe(resumenDia.inicioComida),
          finComida: comidaOmitida ? '' : horaDe(resumenDia.finComida),
          salida: horaDe(resumenDia.salida),
          horas: resumenDia.salida ? resumenDia.horasTrabajadas : null,
          extra: resumenDia.horasExtra > 0 ? resumenDia.horasExtra : 0,
          fuera,
          revisar: motivosRevisar(porDia[clave]),
        });

        const r = resumenPorTecnico[tecnico.id];
        r.dias += 1;
        r.horas += resumenDia.horasTrabajadas || 0;
        r.extra += resumenDia.horasExtra || 0;
        if (esRetardo) r.retardos += 1;
        if (fuera) r.fuera += 1;
        if (filas[filas.length - 1].revisar) r.revisar += 1;
      }

      // Faltas: dias laborables (lunes a sabado) del periodo, hasta hoy, sin ninguna
      // checada. Solo desde que la persona empezo (alta o su primera checada).
      const inicioPersona = new Date(Math.min(
        tecnico.creado_en ? new Date(tecnico.creado_en).getTime() : Infinity,
        claves.length ? new Date(claves[0] + 'T00:00:00').getTime() : Infinity
      ));
      inicioPersona.setHours(0, 0, 0, 0);
      const finFaltas = new Date(Math.min(periodo.fin.getTime(), Date.now()));
      for (let dia = new Date(periodo.inicio); dia < finFaltas; dia.setDate(dia.getDate() + 1)) {
        if (dia.getDay() === 0 || dia < inicioPersona) continue;
        const claveDia = formatoFechaISOLocal(dia);
        if (porDia[claveDia]) continue;
        filas.push({
          tecnico: tecnico.nombre, categoria: '', sucursal: horario.sucursal ? horario.sucursal.nombre : '',
          fecha: new Date(dia), clave: claveDia, entrada: '', retardo: false, marcoEn: '', inicioComida: '',
          finComida: '', salida: '', horas: null, extra: 0, fuera: false, revisar: '', falta: true,
        });
        resumenPorTecnico[tecnico.id].faltas += 1;
      }
    }

    if (filas.length === 0) {
      reporteActual = null;
      document.getElementById('hoja-reporte').hidden = true;
      document.getElementById('barra-reporte').hidden = true;
      document.getElementById('tablero-reporte').hidden = true;
      mostrarMensajeReporte(`No hay registros en: ${periodo.etiqueta}.`, true);
      return;
    }

    filas.sort((a, b) => a.tecnico.localeCompare(b.tecnico) || (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0));
    const resumen = Object.values(resumenPorTecnico)
      .filter((r) => r.dias > 0 || r.faltas > 0)
      .sort((a, b) => a.nombre.localeCompare(b.nombre));

    const sucursalElegida = idSucursalElegida
      ? (sucursalesCache.find((s) => s.id === idSucursalElegida) || {}).nombre
      : 'Todas las sucursales';

    reporteActual = { periodo, filas, resumen, sucursal: sucursalElegida, generado: new Date() };
    pintarTablero();
    pintarHojaReporte();
    document.getElementById('barra-reporte').hidden = false;
  } catch (error) {
    console.error('Error generando el reporte:', error);
    mostrarMensajeReporte('No se pudo generar el reporte. Intenta de nuevo.', true);
  } finally {
    boton.disabled = false;
    boton.textContent = 'Ver reporte';
    if (miTurno === turnoReporte) document.body.classList.remove('reporte-cargando');
  }
}

function horaDe(registro) {
  return registro ? formatoHora(registro.ts_servidor) : '';
}

function comidaTexto(f) {
  if (f.inicioComida === 'Omitida') return 'Omitida';
  if (!f.inicioComida) return '';
  return f.inicioComida + ' - ' + (f.finComida || '…');
}

// Marcas que la oficina debe revisar en un dia: checadas sin internet, GPS
// impreciso, ubicacion simulada u hora del celular no valida.
function motivosRevisar(registrosDelDia) {
  const motivos = new Set();
  for (const r of registrosDelDia) {
    if (r.sin_internet) motivos.add('Sin internet');
    if (r.por_revisar) r.por_revisar.split(',').forEach((m) => motivos.add(m.trim()));
  }
  const bonitos = { 'Ubicacion simulada': 'GPS falso', 'Hora del celular no valida': 'Hora no válida' };
  return [...motivos].map((m) => bonitos[m] || m).join(', ');
}

function estaFuera(registro) {
  if (!registro) return false;
  if (registro.fuera_sucursal) return true;
  if (registro.hora_entrada_turno !== undefined && registro.sucursal_id !== undefined && registro.hora_entrada_turno !== null) return false;
  if (registro.nota && registro.nota.includes('FUERA DE SUCURSAL')) return true;
  return registro.lat != null && !sucursalDelRegistro(registro.lat, registro.lng, registro.precision_m);
}

function horasTexto(valor) {
  return valor != null ? valor.toFixed(2) : '';
}

function fechaCorta(fecha) {
  return fecha.toLocaleDateString('es-MX', { weekday: 'short', day: '2-digit', month: '2-digit' });
}

function pintarHojaReporte() {
  const { periodo, filas, resumen, sucursal, generado } = reporteActual;
  const e = escaparHtml;
  const filasResumen = resumen.map((r) => `
    <tr>
      <td data-label="Empleado" class="celda-titulo">${e(r.nombre)}</td><td data-label="Sucursal">${e(r.sucursal)}</td>
      <td data-label="Días" class="num">${r.dias}</td><td data-label="Horas" class="num">${r.horas.toFixed(2)}</td>
      <td data-label="Extra" class="num">${r.extra > 0 ? r.extra.toFixed(2) : ''}</td>
      <td data-label="Retardos" class="num">${r.retardos || ''}</td><td data-label="Faltas" class="num">${r.faltas || ''}</td><td data-label="Fuera" class="num">${r.fuera || ''}</td><td data-label="Revisar" class="num">${r.revisar || ''}</td>
    </tr>`).join('');
  const filasDetalle = filas.map((f) => f.falta ? `
    <tr class="fila-falta">
      <td data-label="Empleado" class="celda-titulo">${e(f.tecnico)}</td><td data-label="Fecha">${e(fechaCorta(f.fecha))}</td>
      <td colspan="6" data-label="Asistencia"><span class="marca-falta">Falta</span></td>
    </tr>` : `
    <tr>
      <td data-label="Empleado" class="celda-titulo">${e(f.tecnico)}</td><td data-label="Fecha">${e(fechaCorta(f.fecha))}</td>
      <td data-label="Entrada">${e(f.entrada)}${f.retardo ? ' <span class="marca-retardo">R</span>' : ''}</td>
      <td data-label="Comida">${e(comidaTexto(f))}</td>
      <td data-label="Salida">${e(f.salida)}</td>
      <td data-label="Horas" class="num">${horasTexto(f.horas)}</td>
      <td data-label="Checó en">${f.fuera ? '<span class="marca-fuera">Fuera</span>' : e(f.marcoEn)}</td>
      <td data-label="Revisar">${f.revisar ? '<span class="marca-revisar">' + e(f.revisar) + '</span>' : ''}</td>
    </tr>`).join('');

  const hoja = document.getElementById('hoja-reporte');
  hoja.innerHTML = `
    <header class="hoja-encabezado">
      <img src="/img/logo-completo.png" alt="Shangai Import" class="hoja-logo" />
      <div>
        <h2>Reporte de asistencia</h2>
        <p>${e(periodo.etiqueta)} · ${e(sucursal)}</p>
        <p class="hoja-generado">Generado el ${e(generado.toLocaleString('es-MX'))}</p>
      </div>
    </header>

    <h3>Resumen</h3>
    <div class="tabla-scroll">
      <table class="tabla-reporte">
        <thead><tr><th>Empleado</th><th>Sucursal</th><th>Días</th><th>Horas</th><th>Extra</th><th>Retardos</th><th>Faltas</th><th>Fuera</th><th>Revisar</th></tr></thead>
        <tbody>${filasResumen}</tbody>
      </table>
    </div>

    <h3>Detalle por día</h3>
    <div class="tabla-scroll">
      <table class="tabla-reporte">
        <thead><tr><th>Empleado</th><th>Fecha</th><th>Entrada</th><th>Comida</th><th>Salida</th><th>Horas</th><th>Checó en</th><th>Revisar</th></tr></thead>
        <tbody>${filasDetalle}</tbody>
      </table>
    </div>
    <p class="hoja-nota">R = retardo. "Falta" = día laboral sin ninguna checada. "Fuera" = checó fuera de su sucursal. "Revisar" = checó sin internet, con GPS impreciso o falso: conviene confirmarlo.</p>
  `;
  hoja.hidden = false;
}

// Tablero visual arriba de la hoja: totales y una barra por empleado.
function pintarTablero() {
  const { resumen } = reporteActual;
  const e = escaparHtml;
  const t = resumen.reduce((acc, r) => {
    acc.dias += r.dias; acc.retardos += r.retardos; acc.faltas += r.faltas;
    acc.horas += r.horas; acc.extra += r.extra; acc.revisar += r.revisar + r.fuera;
    return acc;
  }, { dias: 0, retardos: 0, faltas: 0, horas: 0, extra: 0, revisar: 0 });
  const asistencia = t.dias + t.faltas ? Math.round((t.dias / (t.dias + t.faltas)) * 100) : null;
  const puntualidad = t.dias ? Math.round(((t.dias - t.retardos) / t.dias) * 100) : null;

  const filas = resumen.map((r) => {
    const total = r.dias + r.faltas || 1;
    const ok = r.dias - r.retardos;
    const tecnico = todosLosTecnicos.find((x) => x.nombre === r.nombre);
    const pct = (n) => (n / total) * 100;
    return `
      <a class="tablero-persona" ${tecnico ? `href="/admin/tecnico.html?id=${encodeURIComponent(tecnico.id)}"` : ''}>
        <div class="tablero-persona-nombre"><strong>${e(r.nombre)}</strong><span>${e(r.sucursal)}</span></div>
        <div class="tablero-barra" title="${ok} a tiempo, ${r.retardos} retardos, ${r.faltas} faltas">
          <i class="b-ok" style="width:${pct(ok)}%"></i><i class="b-ret" style="width:${pct(r.retardos)}%"></i><i class="b-falta" style="width:${pct(r.faltas)}%"></i>
        </div>
        <div class="tablero-persona-datos">
          <span>${r.dias}<small>/${r.dias + r.faltas} días</small></span>
          <span>${r.horas.toFixed(1)}<small> h</small></span>
          ${r.revisar + r.fuera ? '<span class="tablero-alerta" title="Por revisar"><i class="ti ti-alert-triangle"></i>' + (r.revisar + r.fuera) + '</span>' : ''}
        </div>
      </a>`;
  }).join('');

  const tablero = document.getElementById('tablero-reporte');
  tablero.innerHTML = `
    <div class="perfil-kpis tablero-kpis">
      <div class="perfil-kpi"><span class="perfil-kpi-valor">${asistencia != null ? asistencia + '%' : '—'}</span><span class="perfil-kpi-label">Asistencia</span></div>
      <div class="perfil-kpi kpi-verde"><span class="perfil-kpi-valor">${puntualidad != null ? puntualidad + '%' : '—'}</span><span class="perfil-kpi-label">Puntualidad</span></div>
      <div class="perfil-kpi kpi-amarillo"><span class="perfil-kpi-valor">${t.retardos}</span><span class="perfil-kpi-label">Retardos</span></div>
      <div class="perfil-kpi kpi-rojo"><span class="perfil-kpi-valor">${t.faltas}</span><span class="perfil-kpi-label">Faltas</span></div>
      <div class="perfil-kpi"><span class="perfil-kpi-valor">${Math.round(t.horas)}</span><span class="perfil-kpi-label">Horas</span></div>
    </div>
    <section class="inicio-panel">
      <div class="inicio-panel-head">
        <h2>Por empleado</h2>
        <span class="tablero-leyenda"><span><i class="punto a-tiempo"></i>A tiempo</span><span><i class="punto retardo"></i>Retardo</span><span><i class="punto falta"></i>Falta</span></span>
      </div>
      <div class="tablero-lista">${filas}</div>
    </section>`;
  tablero.hidden = false;
}

function imprimirReporte() {
  if (!reporteActual) return;
  if (esAppNativa()) {
    // Dentro del APK no hay impresion directa: se genera el PDF y se abre para imprimir.
    descargarPdf();
    return;
  }
  window.print();
}

function construirPdf() {
  const { periodo, filas, resumen, sucursal, generado } = reporteActual;
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
  const ancho = doc.internal.pageSize.getWidth();

  doc.setFillColor(28, 28, 28);
  doc.rect(0, 0, ancho, 22, 'F');
  doc.setFillColor(255, 194, 14);
  doc.rect(0, 22, ancho, 1.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('Reporte de asistencia', 14, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Shangai Import · ${periodo.etiqueta} · ${sucursal}`, 14, 17);
  doc.setTextColor(90, 90, 90);
  doc.setFontSize(8);
  doc.text(`Generado el ${generado.toLocaleString('es-MX')}`, 14, 29);

  const estilo = {
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 1.8, lineColor: [225, 225, 225] },
    headStyles: { fillColor: [215, 25, 31], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 248, 248] },
    margin: { left: 14, right: 14 },
  };

  doc.setTextColor(28, 28, 28);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Resumen', 14, 36);
  doc.autoTable({
    ...estilo,
    startY: 38,
    head: [['Empleado', 'Sucursal', 'Días', 'Horas', 'Extra', 'Retardos', 'Faltas', 'Fuera', 'Revisar']],
    body: resumen.map((r) => [r.nombre, r.sucursal, r.dias, r.horas.toFixed(2), r.extra > 0 ? r.extra.toFixed(2) : '', r.retardos || '', r.faltas || '', r.fuera || '', r.revisar || '']),
  });

  let y = doc.lastAutoTable.finalY + 9;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Detalle por día', 14, y);
  doc.autoTable({
    ...estilo,
    startY: y + 2,
    head: [['Empleado', 'Fecha', 'Entrada', 'Comida', 'Salida', 'Horas', 'Checó en', 'Revisar']],
    body: filas.map((f) => f.falta ? [f.tecnico, fechaCorta(f.fecha), { content: 'Falta', colSpan: 6, styles: { textColor: [215, 25, 31], fontStyle: 'bold' } }] : [
      f.tecnico,
      fechaCorta(f.fecha),
      f.entrada + (f.retardo ? '  (R)' : ''),
      comidaTexto(f),
      f.salida,
      horasTexto(f.horas),
      f.fuera ? 'Fuera' : f.marcoEn,
      f.revisar,
    ]),
    didParseCell: (datos) => {
      if (datos.section === 'body' && datos.column.index === 6 && datos.cell.raw === 'Fuera') {
        datos.cell.styles.textColor = [215, 25, 31];
        datos.cell.styles.fontStyle = 'bold';
      }
      if (datos.section === 'body' && datos.column.index === 7 && datos.cell.raw) {
        datos.cell.styles.textColor = [150, 90, 0];
      }
      if (datos.section === 'body' && datos.column.index === 2 && String(datos.cell.raw).includes('(R)')) {
        datos.cell.styles.textColor = [180, 110, 0];
        datos.cell.styles.fontStyle = 'bold';
      }
    },
  });

  y = doc.lastAutoTable.finalY + 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(110, 110, 110);
  doc.text('Falta = día laboral sin checadas. (R) = retardo. "Fuera" = checó fuera de su sucursal. "Revisar" = sin internet, GPS impreciso o falso.', 14, y);

  const paginas = doc.internal.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(140, 140, 140);
    doc.text(`Página ${i} de ${paginas}`, ancho - 14, doc.internal.pageSize.getHeight() - 8, { align: 'right' });
  }
  return doc;
}

async function descargarPdf() {
  if (!reporteActual) return;
  const boton = document.getElementById('btn-pdf');
  boton.disabled = true;
  try {
    const doc = construirPdf();
    const nombre = `${reporteActual.periodo.archivo}.pdf`;
    const archivos = pluginNativo('Filesystem');
    const compartir = pluginNativo('Share');
    if (archivos && compartir) {
      // APK: se guarda el PDF en el celular y se abre el menu para abrirlo,
      // imprimirlo o mandarlo por WhatsApp / correo.
      const base64 = doc.output('datauristring').split(',')[1];
      const resultado = await archivos.writeFile({ path: nombre, data: base64, directory: 'CACHE' });
      await compartir.share({ title: nombre, url: resultado.uri, dialogTitle: 'Abrir o compartir el reporte' });
    } else {
      doc.save(nombre);
    }
  } catch (error) {
    console.error('Error al crear el PDF:', error);
    mostrarMensajeReporte('No se pudo crear el PDF. Intenta de nuevo.', true);
  } finally {
    boton.disabled = false;
  }
}

function descargarExcel() {
  if (!reporteActual) return;
  const { filas, resumen, periodo } = reporteActual;
  const filasDetalle = filas.map((f) => ({
    Tecnico: f.tecnico,
    Asistencia: f.falta ? 'Falta' : 'Asistió',
    Categoria: f.categoria,
    Fecha: formatoFechaExcel(f.fecha),
    Entrada: f.entrada,
    Retardo: f.retardo ? 'Si' : '',
    Sucursal: f.sucursal,
    'Marco en': f.fuera ? 'Fuera' : f.marcoEn,
    'Inicio comida': f.inicioComida,
    'Fin comida': f.finComida,
    Salida: f.salida,
    'Horas trabajadas': f.horas != null ? Number(f.horas.toFixed(2)) : '',
    'Horas extra': f.extra > 0 ? Number(f.extra.toFixed(2)) : '',
    Revisar: f.revisar,
  }));
  const filasResumen = resumen.map((r) => ({
    Tecnico: r.nombre,
    Sucursal: r.sucursal,
    'Dias trabajados': r.dias,
    'Horas totales': Number(r.horas.toFixed(2)),
    'Horas extra totales': Number(r.extra.toFixed(2)),
    Retardos: r.retardos,
    Faltas: r.faltas,
    'Fuera de sucursal': r.fuera,
    'Dias por revisar': r.revisar,
  }));
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasResumen), 'Resumen');
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasDetalle), 'Detalle');
  XLSX.writeFile(libro, `${periodo.archivo}.xlsx`);
}

function mostrarMensajeReporte(texto, esError) {
  const caja = document.getElementById('mensaje-reporte');
  caja.textContent = texto;
  caja.className = esError ? 'mensaje-confirmacion advertencia' : 'mensaje-confirmacion exito';
  caja.hidden = false;
}

iniciar();

function nombreSucursal(registro) {
  if (!registro || registro.lat == null) return '';
  const sucursal = sucursalDelRegistro(registro.lat, registro.lng, registro.precision_m);
  return sucursal ? sucursal.nombre : 'Fuera';
}
