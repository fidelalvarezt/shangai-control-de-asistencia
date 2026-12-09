// Reporte individual del colaborador, dentro de su perfil.
// Usa el mes que se ve en el calendario (diasDelMes, mesVisible y tecnicoInfo
// vienen de tecnico.js). Se puede ver, imprimir o bajar en PDF.

let reporteIndividual = null;

document.getElementById('btn-reporte-individual').addEventListener('click', () => {
  armarReporteIndividual();
  document.getElementById('seccion-reporte-individual').hidden = false;
  document.getElementById('seccion-reporte-individual').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
document.getElementById('btn-ind-cerrar').addEventListener('click', () => {
  document.getElementById('seccion-reporte-individual').hidden = true;
  reporteIndividual = null;
});
document.getElementById('btn-ind-imprimir').addEventListener('click', imprimirIndividual);
document.getElementById('btn-ind-pdf').addEventListener('click', descargarPdfIndividual);

// tecnico.js la llama cada vez que cambia el mes del calendario.
function alCambiarMes() {
  if (!document.getElementById('seccion-reporte-individual').hidden) armarReporteIndividual();
}

function textoHora(registro) {
  return registro ? formatoHora(registro.ts_servidor) : '';
}

function armarReporteIndividual() {
  if (!tecnicoInfo) return;
  const sucursal = sucursalesCache.find((s) => s.id === tecnicoInfo.sucursal_id);
  const nombreMes = mesVisible.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
  const totales = { asistencias: 0, laborables: 0, retardos: 0, faltas: 0, horas: 0, extra: 0, revisar: 0, vacaciones: 0, justificadas: 0 };
  const filas = [];
  const hoyClave = formatoFechaISOLocal(new Date());

  for (const [clave, info] of Object.entries(diasDelMes)) {
    const [a, m, d] = clave.split('-').map(Number);
    const fecha = new Date(a, m - 1, d);
    if (info.estado === 'falta') {
      totales.faltas += 1;
      totales.laborables += 1;
      filas.push({ fecha, falta: true, observaciones: 'Falta' });
      continue;
    }
    if (info.estado === 'vacaciones' || info.estado === 'justificada') {
      if (info.estado === 'vacaciones') totales.vacaciones += 1; else totales.justificadas += 1;
      filas.push({ fecha, ausencia: info.estado, observaciones: (info.ausencia && info.ausencia.motivo) || '' });
      continue;
    }
    if (!info.resumen) {
      if (info.estado === 'pendiente') totales.laborables += 1;
      continue;
    }
    const r = info.resumen;
    const notas = [];
    if (info.estado === 'retardo') { notas.push('Retardo'); totales.retardos += 1; }
    if (info.registros.some((x) => x.fuera_sucursal || (x.nota || '').includes('FUERA DE SUCURSAL'))) notas.push('Fuera de sucursal');
    if (info.registros.some((x) => x.sin_internet)) notas.push('Sin internet');
    for (const x of info.registros) {
      if (x.por_revisar) x.por_revisar.split(',').forEach((t) => notas.push(t.trim().replace('Ubicacion simulada', 'GPS falso').replace('Hora del celular no valida', 'Hora no válida')));
    }
    if (info.registros.some((x) => x.nota === NOTA_AGREGADO_ADMIN)) notas.push('Corregido por admin');
    if (!r.salida && clave < hoyClave) notas.push('Sin salida');
    if (info.revisar) totales.revisar += 1;
    totales.asistencias += 1;
    if (info.laboral !== false) totales.laborables += 1;
    totales.horas += r.horasTrabajadas || 0;
    totales.extra += r.horasExtra || 0;
    filas.push({
      fecha,
      entrada: textoHora(r.entrada),
      comida: r.inicioComida ? `${textoHora(r.inicioComida)} - ${r.finComida ? textoHora(r.finComida) : '…'}` : '',
      salida: textoHora(r.salida),
      horas: r.horasTrabajadas,
      retardo: info.estado === 'retardo',
      observaciones: [...new Set(notas)].join(', '),
    });
  }

  const puntualidad = totales.asistencias ? Math.round(((totales.asistencias - totales.retardos) / totales.asistencias) * 100) : null;
  const nombreArchivo = `reporte-${tecnicoInfo.nombre}-${formatoFechaISOLocal(mesVisible).slice(0, 7)}`
    .toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9-]+/g, '-');

  reporteIndividual = {
    nombre: tecnicoInfo.nombre,
    sucursal: sucursal ? sucursal.nombre : 'Sin sucursal',
    categoria: tecnicoInfo.categoria ? (ETIQUETAS_CATEGORIA[tecnicoInfo.categoria] || tecnicoInfo.categoria) : '',
    horario: configEmpresa && configEmpresa.hora_entrada ? `${configEmpresa.propio ? 'Horario propio ' : ''}${configEmpresa.hora_entrada.slice(0, 5)} a ${(configEmpresa.hora_salida || '').slice(0, 5)}` : '',
    mes: nombreMes.charAt(0).toUpperCase() + nombreMes.slice(1),
    generado: new Date(),
    totales,
    puntualidad,
    filas,
    archivo: nombreArchivo,
  };
  pintarHojaIndividual();
}

function pintarHojaIndividual() {
  const R = reporteIndividual;
  const e = escaparHtml;
  const t = R.totales;
  const fechaTexto = (f) => {
    const s = f.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  };

  // Calendario chiquito del mes
  const nombres = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  let cal = nombres.map((n) => `<div class="ri-cal-nombre">${n}</div>`).join('');
  const primerDia = (mesVisible.getDay() + 6) % 7;
  for (let i = 0; i < primerDia; i++) cal += '<div></div>';
  for (const [clave, info] of Object.entries(diasDelMes)) {
    cal += `<div class="ri-cal-dia estado-${info.estado}">${Number(clave.slice(8))}</div>`;
  }

  const filas = R.filas.map((f) => f.ausencia ? `
    <tr class="fila-${f.ausencia}">
      <td data-label="Día" class="celda-titulo">${e(fechaTexto(f.fecha))}</td>
      <td colspan="5" data-label="Asistencia"><span class="marca-${f.ausencia}">${f.ausencia === 'vacaciones' ? 'Vacaciones' : 'Falta justificada'}</span>${f.observaciones ? ' · ' + e(f.observaciones) : ''}</td>
    </tr>` : f.falta ? `
    <tr class="fila-falta">
      <td data-label="Día" class="celda-titulo">${e(fechaTexto(f.fecha))}</td>
      <td colspan="5" data-label="Asistencia"><span class="marca-falta">Falta</span></td>
    </tr>` : `
    <tr>
      <td data-label="Día" class="celda-titulo">${e(fechaTexto(f.fecha))}</td>
      <td data-label="Entrada">${e(f.entrada)}${f.retardo ? ' <span class="marca-retardo">R</span>' : ''}</td>
      <td data-label="Comida">${e(f.comida)}</td>
      <td data-label="Salida">${e(f.salida)}</td>
      <td data-label="Horas" class="num">${f.horas != null ? f.horas.toFixed(2) : ''}</td>
      <td data-label="Notas">${f.observaciones ? '<span class="marca-revisar">' + e(f.observaciones) + '</span>' : ''}</td>
    </tr>`).join('');

  document.getElementById('hoja-individual').innerHTML = `
    <header class="hoja-encabezado">
      <img src="/img/logo-completo.png" alt="Shangai Import" class="hoja-logo" />
      <div>
        <p class="ri-eyebrow">Reporte individual · ${e(R.mes)}</p>
        <h2>${e(R.nombre)}</h2>
        <p>${e([R.sucursal, R.categoria, R.horario].filter(Boolean).join(' · '))}</p>
        <p class="hoja-generado">Generado el ${e(R.generado.toLocaleString('es-MX'))}</p>
      </div>
    </header>

    <div class="ri-cuerpo">
      <div class="ri-kpis">
        <div class="ri-kpi"><strong>${t.asistencias}<small>/${t.laborables}</small></strong><span>Asistencias</span></div>
        <div class="ri-kpi ri-verde"><strong>${R.puntualidad != null ? R.puntualidad + '%' : '—'}</strong><span>Puntualidad</span></div>
        <div class="ri-kpi ri-amarillo"><strong>${t.retardos}</strong><span>Retardos</span></div>
        <div class="ri-kpi ri-rojo"><strong>${t.faltas}</strong><span>Faltas</span></div>
        <div class="ri-kpi"><strong>${t.horas.toFixed(1)}</strong><span>Horas</span></div>
        <div class="ri-kpi"><strong>${t.extra.toFixed(1)}</strong><span>Horas extra</span></div>
        ${t.justificadas ? `<div class="ri-kpi"><strong style="color:#6a3fb0">${t.justificadas}</strong><span>Justificadas</span></div>` : ''}
        ${t.vacaciones ? `<div class="ri-kpi"><strong style="color:#1d55a8">${t.vacaciones}</strong><span>Vacaciones</span></div>` : ''}
      </div>
      <div class="ri-cal">
        <div class="ri-cal-grid">${cal}</div>
        <div class="ri-leyenda"><span><i class="punto a-tiempo"></i>A tiempo</span><span><i class="punto retardo"></i>Retardo</span><span><i class="punto falta"></i>Falta</span><span><i class="punto vacaciones"></i>Vacaciones</span><span><i class="punto justificada"></i>Justificada</span></div>
      </div>
    </div>

    <h3>Detalle por día</h3>
    ${R.filas.length ? `
    <div class="tabla-scroll">
      <table class="tabla-reporte">
        <thead><tr><th>Día</th><th>Entrada</th><th>Comida</th><th>Salida</th><th>Horas</th><th>Notas</th></tr></thead>
        <tbody>${filas}</tbody>
      </table>
    </div>` : '<p class="historial-vacio">Sin registros en este mes.</p>'}
    <p class="hoja-nota">R = retardo. Falta = día laboral sin ninguna checada. Vacaciones y faltas justificadas no cuentan como falta.</p>

    <div class="ri-firmas">
      <div><span></span>Firma del colaborador</div>
      <div><span></span>Firma del encargado</div>
    </div>
  `;
}

function imprimirIndividual() {
  if (!reporteIndividual) return;
  if (esAppNativa()) { descargarPdfIndividual(); return; }
  document.body.classList.add('imprimiendo-individual');
  window.print();
  setTimeout(() => document.body.classList.remove('imprimiendo-individual'), 500);
}

function construirPdfIndividual() {
  const R = reporteIndividual;
  const t = R.totales;
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
  const ancho = doc.internal.pageSize.getWidth();
  const alto = doc.internal.pageSize.getHeight();

  // Encabezado negro con franja amarilla
  doc.setFillColor(28, 28, 28);
  doc.rect(0, 0, ancho, 26, 'F');
  doc.setFillColor(255, 194, 14);
  doc.rect(0, 26, ancho, 1.5, 'F');
  doc.setTextColor(255, 194, 14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(`REPORTE INDIVIDUAL · ${R.mes.toUpperCase()}`, 14, 8);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text(R.nombre, 14, 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(['Shangai Import', R.sucursal, R.categoria, R.horario].filter(Boolean).join(' · '), 14, 22);
  doc.setTextColor(120, 120, 120);
  doc.setFontSize(8);
  doc.text(`Generado el ${R.generado.toLocaleString('es-MX')}`, ancho - 14, 33, { align: 'right' });

  // Tarjetas de resumen
  const kpis = [
    [`${t.asistencias}/${t.laborables}`, 'Asistencias', [28, 28, 28]],
    [R.puntualidad != null ? R.puntualidad + '%' : '—', 'Puntualidad', [21, 122, 61]],
    [String(t.retardos), 'Retardos', [160, 110, 0]],
    [String(t.faltas), 'Faltas', [215, 25, 31]],
    [t.horas.toFixed(1), 'Horas', [28, 28, 28]],
    [t.extra.toFixed(1), 'Horas extra', [28, 28, 28]],
  ];
  if (t.justificadas) kpis.push([String(t.justificadas), 'Justificadas', [106, 63, 176]]);
  if (t.vacaciones) kpis.push([String(t.vacaciones), 'Vacaciones', [29, 85, 168]]);
  const hueco = 3;
  const anchoKpi = (ancho - 28 - hueco * (kpis.length - 1)) / kpis.length;
  kpis.forEach(([valor, etiqueta, color], i) => {
    const x = 14 + i * (anchoKpi + hueco);
    doc.setDrawColor(225, 225, 225);
    doc.setFillColor(250, 250, 250);
    doc.roundedRect(x, 37, anchoKpi, 18, 2, 2, 'FD');
    doc.setTextColor(...color);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(valor, x + anchoKpi / 2, 46, { align: 'center' });
    doc.setTextColor(120, 120, 120);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(etiqueta.toUpperCase(), x + anchoKpi / 2, 51.5, { align: 'center' });
  });

  // Calendario del mes
  const colores = {
    'a-tiempo': [[227, 244, 234], [21, 122, 61]],
    retardo: [[255, 241, 196], [138, 98, 0]],
    falta: [[253, 227, 227], [215, 25, 31]],
    vacaciones: [[226, 236, 251], [29, 85, 168]],
    justificada: [[239, 231, 250], [106, 63, 176]],
  };
  const celda = 8.5;
  const xCal = 14;
  let yCal = 63;
  doc.setTextColor(28, 28, 28);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(R.mes, xCal, 61);
  doc.setFontSize(7);
  doc.setTextColor(150, 150, 150);
  ['L', 'M', 'M', 'J', 'V', 'S', 'D'].forEach((n, i) => doc.text(n, xCal + i * celda + celda / 2, yCal + 3, { align: 'center' }));
  yCal += 5;
  let pos = (mesVisible.getDay() + 6) % 7;
  let fila = 0;
  for (const [clave, info] of Object.entries(diasDelMes)) {
    const x = xCal + pos * celda;
    const y = yCal + fila * celda;
    const c = colores[info.estado];
    if (c) {
      doc.setFillColor(...c[0]);
      doc.roundedRect(x + 0.6, y + 0.6, celda - 1.2, celda - 1.2, 1.5, 1.5, 'F');
      doc.setTextColor(...c[1]);
      doc.setFont('helvetica', 'bold');
    } else {
      doc.setTextColor(190, 190, 190);
      doc.setFont('helvetica', 'normal');
    }
    doc.setFontSize(8);
    doc.text(String(Number(clave.slice(8))), x + celda / 2, y + celda / 2 + 1.3, { align: 'center' });
    pos += 1;
    if (pos === 7) { pos = 0; fila += 1; }
  }
  const finCal = yCal + (fila + (pos ? 1 : 0)) * celda;

  // Leyenda junto al calendario
  const xLey = xCal + 7 * celda + 10;
  [['A tiempo', 'a-tiempo'], ['Retardo', 'retardo'], ['Falta', 'falta'], ['Vacaciones', 'vacaciones'], ['Justificada', 'justificada']].forEach(([txt, est], i) => {
    doc.setFillColor(...colores[est][0]);
    doc.roundedRect(xLey, 70 + i * 7, 4, 4, 1, 1, 'F');
    doc.setTextColor(80, 80, 80);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(txt, xLey + 6, 73.2 + i * 7);
  });

  // Detalle por dia
  let y = finCal + 8;
  doc.setTextColor(28, 28, 28);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Detalle por día', 14, y);
  const fechaTexto = (f) => f.toLocaleDateString('es-MX', { weekday: 'short', day: '2-digit', month: '2-digit' });
  doc.autoTable({
    theme: 'grid',
    startY: y + 2,
    styles: { fontSize: 8.5, cellPadding: 1.8, lineColor: [225, 225, 225] },
    headStyles: { fillColor: [215, 25, 31], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 248, 248] },
    margin: { left: 14, right: 14 },
    head: [['Día', 'Entrada', 'Comida', 'Salida', 'Horas', 'Notas']],
    body: R.filas.map((f) => f.ausencia
      ? [fechaTexto(f.fecha), { content: (f.ausencia === 'vacaciones' ? 'Vacaciones' : 'Falta justificada') + (f.observaciones ? ' · ' + f.observaciones : ''), colSpan: 5, styles: f.ausencia === 'vacaciones' ? { textColor: [29, 85, 168], fontStyle: 'bold', fillColor: [238, 244, 253] } : { textColor: [106, 63, 176], fontStyle: 'bold', fillColor: [245, 240, 252] } }]
      : f.falta
      ? [fechaTexto(f.fecha), { content: 'Falta', colSpan: 5, styles: { textColor: [215, 25, 31], fontStyle: 'bold', fillColor: [253, 236, 236] } }]
      : [fechaTexto(f.fecha), f.entrada + (f.retardo ? '  (R)' : ''), f.comida, f.salida, f.horas != null ? f.horas.toFixed(2) : '', f.observaciones]),
    didParseCell: (datos) => {
      if (datos.section === 'body' && datos.column.index === 1 && String(datos.cell.raw).includes('(R)')) {
        datos.cell.styles.textColor = [180, 110, 0];
        datos.cell.styles.fontStyle = 'bold';
      }
      if (datos.section === 'body' && datos.column.index === 5 && datos.cell.raw && typeof datos.cell.raw === 'string') {
        datos.cell.styles.textColor = [150, 90, 0];
      }
    },
  });

  // Firmas
  y = doc.lastAutoTable.finalY + 24;
  if (y > alto - 20) { doc.addPage(); y = 40; }
  doc.setDrawColor(120, 120, 120);
  doc.line(24, y, 90, y);
  doc.line(ancho - 90, y, ancho - 24, y);
  doc.setTextColor(110, 110, 110);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Firma del colaborador', 57, y + 5, { align: 'center' });
  doc.text('Firma del encargado', ancho - 57, y + 5, { align: 'center' });

  const paginas = doc.internal.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(140, 140, 140);
    doc.text('(R) = retardo. Falta = día laboral sin checadas. Vacaciones y justificadas no cuentan como falta.', 14, alto - 8);
    doc.text(`Página ${i} de ${paginas}`, ancho - 14, alto - 8, { align: 'right' });
  }
  return doc;
}

async function descargarPdfIndividual() {
  if (!reporteIndividual) return;
  const boton = document.getElementById('btn-ind-pdf');
  boton.disabled = true;
  try {
    const doc = construirPdfIndividual();
    const nombre = `${reporteIndividual.archivo}.pdf`;
    const archivos = pluginNativo('Filesystem');
    const compartir = pluginNativo('Share');
    if (archivos && compartir) {
      const base64 = doc.output('datauristring').split(',')[1];
      const resultado = await archivos.writeFile({ path: nombre, data: base64, directory: 'CACHE' });
      await compartir.share({ title: nombre, url: resultado.uri, dialogTitle: 'Abrir o compartir el reporte' });
    } else {
      doc.save(nombre);
    }
  } catch (error) {
    console.error('Error al crear el PDF:', error);
    alert('No se pudo crear el PDF. Intenta de nuevo.');
  } finally {
    boton.disabled = false;
  }
}
