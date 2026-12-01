/* Genera el boletín trimestral (.xlsx) usando la plantilla original: conserva logos, gráficos, fórmulas y formato.
   Solo se reemplazan los datos del curso (encabezado y filas de estudiantes). */
function buildBoletin(c, all) {
  const TPL = typeof BOLETIN_TPL !== 'undefined' ? BOLETIN_TPL : require('./boletin-tpl.js');
  const esc = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const label = k => `${k.grado || ''}${k.paralelo || ''} ${k.nivel || ''}`.trim().toUpperCase();
  const short = `${parseInt(c.grado, 10) || ''}${String(c.paralelo || '').toUpperCase()}${String(c.nivel || '').charAt(0).toUpperCase()}` || 'Boletin';
  const MAX = 40;
  let sheet = TPL.find(f => f.n === 'xl/worksheets/sheet1.xml').t;

  /* reemplaza el contenido de una celda conservando su estilo */
  function setCell(ref, v) {
    const re = new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>[\\s\\S]*?</c>)`);
    const m = sheet.match(re);
    if (!m) return;
    const s = (m[1].match(/\ss="\d+"/) || [''])[0];
    let x;
    if (v === null || v === undefined || v === '') x = `<c r="${ref}"${s}/>`;
    else if (typeof v === 'number') x = `<c r="${ref}"${s}><v>${v}</v></c>`;
    else x = `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    sheet = sheet.replace(re, () => x);
  }
  /* fórmulas: se conserva la fórmula y se escribe un valor calculado */
  function setFormulaValue(ref, v) {
    const re = new RegExp(`(<c r="${ref}"[^>]*?)(?: t="\\w+")?(>\\s*<f[^>]*?(?:/>|>[\\s\\S]*?</f>))(?:<v[^>]*?(?:/>|>[\\s\\S]*?</v>))?</c>`);
    if (!re.test(sheet)) return;
    sheet = sheet.replace(re, (_, a, f) => typeof v === 'number'
      ? `${a}${f}<v>${v}</v></c>` : `${a} t="str"${f}<v xml:space="preserve">${esc(v)}</v></c>`);
  }

  /* encabezado */
  setCell('B1', `${parseInt(c.trimestre, 10) || 1}º Trimestre`);
  setCell('B3', c.unidad || '');
  setCell('D4', c.prof || '');
  setCell('D5', c.area || '');
  setCell('D6', label(c));
  setCell('B8', Number(c.anio) || c.anio || '');
  /* lista desplegable de cursos (A1:A50) */
  const labels = [...new Set(sortedCourses(all || [c]).map(label))].slice(0, 50);
  for (let i = 1; i <= 50; i++) setCell('A' + i, labels[i - 1] || '');

  /* estudiantes */
  const CHECK = '✔️', CROSS = '✖️';
  const lvl = v => (v >= 85 ? 'DP' : v >= 69 ? 'DO' : v >= 51 ? 'DA' : v >= 1 ? 'ED' : ' ');
  const st = c.students.slice(0, MAX);
  const totals = [];
  for (let i = 0; i < MAX; i++) {
    const r = 10 + i, s = st[i];
    if (s) {
      const q = calcResumen(c, s.id);
      const base = (q.ser || 0) + (q.saber || 0) + (q.hacer || 0) + (q.auto || 0);
      const ext = Math.max(0, Math.min(q.extra || 0, 100 - base));
      const tot = Math.round(base + ext);
      setCell('B' + r, i + 1); setCell('C' + r, s.rude || '');
      setCell('D' + r, s.name);
      setCell('F' + r, q.ser || 0); setCell('G' + r, q.saber || 0); setCell('H' + r, q.hacer || 0);
      setCell('I' + r, q.auto || 0); setCell('J' + r, ext);
      setCell('N' + r, s.retirado ? 'RETIRADO' : 'EFECTIVO');
      setFormulaValue('E' + r, s.retirado ? CROSS : CHECK);
      setFormulaValue('K' + r, tot);
      setFormulaValue('L' + r, lvl(tot));
      setFormulaValue('M' + r, tot === 0 ? '' : tot >= 51 ? 'Aprobado' : 'Reprobado');
      if (!s.retirado) totals.push(tot);
    } else {
      setCell('B' + r, i + 1); setCell('C' + r, ''); setCell('D' + r, 0); setCell('F' + r, '');
      ['G', 'H', 'I', 'J'].forEach(L => setCell(L + r, 0)); setCell('N' + r, 0);
      setFormulaValue('E' + r, ''); setFormulaValue('K' + r, 0); setFormulaValue('L' + r, ' '); setFormulaValue('M' + r, '');
    }
  }
  /* resumen estadístico (Q12:AA12 y promedio del curso) */
  const nIns = st.length, nRet = st.filter(s => s.retirado).length, nEf = nIns - nRet;
  const nAp = totals.filter(t => t >= 51).length, nRe = totals.filter(t => t < 51).length;
  const pc = (n, d) => (d ? 100 / d * n : 0);
  const stats = { Q: nIns, R: nRet, S: pc(nRet, nIns), T: nEf, U: pc(nEf, nIns), V: nAp, W: pc(nAp, nEf), X: nRe, Y: pc(nRe, nEf), Z: nAp, AA: nRe };
  for (const k in stats) setFormulaValue(k + '12', stats[k]);
  setFormulaValue('K50', totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : 0);
  setFormulaValue('E9', nEf);
  /* nada queda sin recalcular al abrir en Excel */
  const nm = n => n.replace(/'4CS'!/g, `'${short}'!`).replace(/name="4CS"/g, `name="${esc(short)}"`);

  const files = TPL.map(f => {
    if (f.n === 'xl/worksheets/sheet1.xml') return { name: f.n, data: sheet };
    if (f.t !== undefined) {
      let t = f.t;
      if (f.n === 'xl/workbook.xml') t = nm(t).replace(/<calcPr[^>]*\/>/, '<calcPr calcId="191029" fullCalcOnLoad="1"/>');
      else if (f.n.startsWith('xl/charts/chart') || f.n === 'docProps/app.xml') t = t.replace(/4CS/g, esc(short));
      return { name: f.n, data: t };
    }
    const bin = atob(f.b), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return { name: f.n, data: u };
  });
  return makeZip(files, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
