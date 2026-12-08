// Reportes de asistencia exportados a Excel: por semana (lunes a sabado, un
// bloque de 6 dias) o por mes completo, para todos los tecnicos o solo uno.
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

  document.querySelectorAll('input[name="tipo-periodo"]').forEach((radio) => {
    radio.addEventListener('change', actualizarVisibilidadCampos);
  });
  actualizarVisibilidadCampos();

  const hoy = new Date();
  document.getElementById('rep-fecha-semana').value = formatoFechaISOLocal(hoy);
  document.getElementById('rep-mes').value = formatoFechaISOLocal(hoy).slice(0, 7);

  document.getElementById('form-reporte').addEventListener('submit', generarReporte);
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

function actualizarVisibilidadCampos() {
  const tipo = document.querySelector('input[name="tipo-periodo"]:checked').value;
  document.getElementById('campo-semana').hidden = tipo !== 'semana';
  document.getElementById('campo-mes').hidden = tipo !== 'mes';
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

async function generarReporte(evento) {
  evento.preventDefault();

  const tipo = document.querySelector('input[name="tipo-periodo"]:checked').value;
  const idTecnicoElegido = document.getElementById('rep-tecnico').value;

  let inicio;
  let fin;
  let etiquetaPeriodo;
  let nombreArchivo;

  if (tipo === 'semana') {
    const valorFecha = document.getElementById('rep-fecha-semana').value;
    if (!valorFecha) {
      mostrarMensajeReporte('Elige una fecha.', true);
      return;
    }
    const [anio, mes, dia] = valorFecha.split('-').map(Number);
    const rango = rangoSemanaLaboral(new Date(anio, mes - 1, dia));
    inicio = rango.inicio;
    fin = rango.fin;
    etiquetaPeriodo = `semana del ${formatoFechaExcel(rango.inicio)} al ${formatoFechaExcel(rango.ultimoDia)}`;
    nombreArchivo = `reporte_semana_${formatoFechaISOLocal(rango.inicio)}_a_${formatoFechaISOLocal(rango.ultimoDia)}.xlsx`;
  } else {
    const valorMes = document.getElementById('rep-mes').value;
    if (!valorMes) {
      mostrarMensajeReporte('Elige un mes.', true);
      return;
    }
    const rango = rangoMesCalendario(valorMes);
    inicio = rango.inicio;
    fin = rango.fin;
    etiquetaPeriodo = rango.inicio.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
    nombreArchivo = `reporte_mes_${valorMes}.xlsx`;
  }

  const tecnicosAIncluir = idTecnicoElegido
    ? todosLosTecnicos.filter((t) => t.id === idTecnicoElegido)
    : todosLosTecnicos;

  if (tecnicosAIncluir.length === 0) {
    mostrarMensajeReporte('No hay tecnicos para incluir en el reporte.', true);
    return;
  }

  const boton = document.getElementById('btn-generar-reporte');
  boton.disabled = true;
  boton.textContent = 'Generando...';

  try {
    const idsTecnicos = tecnicosAIncluir.map((t) => t.id);
    const registros = await obtenerRegistrosEnRango(idsTecnicos, inicio, fin);
    const registrosPorTecnico = agruparPorTecnico(registros);

    const filasDetalle = [];
    const resumenPorTecnico = {};

    for (const tecnico of tecnicosAIncluir) {
      const porDia = agruparPorDia(registrosPorTecnico[tecnico.id] || []);
      const claves = Object.keys(porDia).sort();

      resumenPorTecnico[tecnico.id] = {
        nombre: tecnico.nombre,
        diasTrabajados: 0,
        horasTotales: 0,
        horasExtraTotales: 0,
        retardos: 0,
      };

      for (const clave of claves) {
        const horario = horarioDe(tecnico);
        const resumenDia = calcularResumenDia(porDia[clave], horario.horas_jornada);
        const [anio, mes, dia] = clave.split('-').map(Number);
        const fechaFila = new Date(anio, mes - 1, dia);
        const esRetardo = !!(resumenDia.entrada && esEntradaConRetardo(resumenDia.entrada.ts_servidor, horario.hora_entrada));

        const comidaOmitida = resumenDia.inicioComida && resumenDia.inicioComida.nota === NOTA_COMIDA_OMITIDA;

        filasDetalle.push({
          Tecnico: tecnico.nombre,
          Categoria: tecnico.categoria ? (ETIQUETAS_CATEGORIA[tecnico.categoria] || tecnico.categoria) : '',
          Fecha: formatoFechaExcel(fechaFila),
          Entrada: formatoHora(resumenDia.entrada && resumenDia.entrada.ts_servidor),
          Retardo: esRetardo ? 'Si' : '',
          Sucursal: horario.sucursal ? horario.sucursal.nombre : '',
          'Marco en': nombreSucursal(resumenDia.entrada),
          'Inicio comida': comidaOmitida ? 'Omitida' : formatoHora(resumenDia.inicioComida && resumenDia.inicioComida.ts_servidor),
          'Fin comida': comidaOmitida ? '' : formatoHora(resumenDia.finComida && resumenDia.finComida.ts_servidor),
          Salida: formatoHora(resumenDia.salida && resumenDia.salida.ts_servidor),
          'Horas trabajadas': resumenDia.horasTrabajadas != null ? Number(resumenDia.horasTrabajadas.toFixed(2)) : '',
          'Horas extra': resumenDia.horasExtra > 0 ? Number(resumenDia.horasExtra.toFixed(2)) : '',
        });

        const resumenTecnico = resumenPorTecnico[tecnico.id];
        resumenTecnico.diasTrabajados += 1;
        resumenTecnico.horasTotales += resumenDia.horasTrabajadas || 0;
        resumenTecnico.horasExtraTotales += resumenDia.horasExtra || 0;
        if (esRetardo) resumenTecnico.retardos += 1;
      }
    }

    if (filasDetalle.length === 0) {
      mostrarMensajeReporte(`No hay registros en la ${etiquetaPeriodo} para exportar.`, true);
      return;
    }

    filasDetalle.sort((a, b) => a.Tecnico.localeCompare(b.Tecnico) || (a.Fecha < b.Fecha ? -1 : a.Fecha > b.Fecha ? 1 : 0));

    const filasResumen = Object.values(resumenPorTecnico)
      .filter((r) => r.diasTrabajados > 0)
      .sort((a, b) => a.nombre.localeCompare(b.nombre))
      .map((r) => ({
        Tecnico: r.nombre,
        'Dias trabajados': r.diasTrabajados,
        'Horas totales': Number(r.horasTotales.toFixed(2)),
        'Horas extra totales': Number(r.horasExtraTotales.toFixed(2)),
        Retardos: r.retardos,
      }));

    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasResumen), 'Resumen');
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasDetalle), 'Detalle');
    XLSX.writeFile(libro, nombreArchivo);

    mostrarMensajeReporte(`Reporte generado: ${etiquetaPeriodo}.`, false);
  } catch (error) {
    console.error('Error generando el reporte:', error);
    mostrarMensajeReporte('No se pudo generar el reporte. Intenta de nuevo.', true);
  } finally {
    boton.disabled = false;
    boton.textContent = 'Descargar Excel';
  }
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
