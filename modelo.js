/* Exporta asistencia y notas al modelo de registro (MODEL.xlsx): conserva formato, fórmulas y logo.
   Capacidad del modelo: 40 estudiantes · 15 fechas · Ser 5 · Saber 10 · Hacer 13 actividades. */
function buildModelo(c) {
  const TPL = typeof MODELO_TPL !== 'undefined' ? MODELO_TPL : require('./modelo-tpl.js');
  const esc = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const short = `${parseInt(c.grado, 10) || ''}${String(c.paralelo || '').toUpperCase()}${String(c.nivel || '').charAt(0).toUpperCase()}` || 'Registro';
  const warn = [];
  let sheet = TPL.find(f => f.n === 'xl/worksheets/sheet1.xml').t;
  const cell = (ref, v) => {
    const re = new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>[\\s\\S]*?</c>)`);
    const m = sheet.match(re); if (!m) return;
    const s = (m[1].match(/\ss="\d+"/) || [''])[0];
    let x;
    if (v === null || v === undefined || v === '') x = `<c r="${ref}"${s}/>`;
    else if (typeof v === 'number') x = `<c r="${ref}"${s}><v>${v}</v></c>`;
    else x = `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    sheet = sheet.replace(re, () => x);
  };
  const colName = n => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
  const colNum = L => L.split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
  const range = (a, b) => { const o = []; for (let i = colNum(a); i <= colNum(b); i++) o.push(colName(i)); return o; };
  const serial = iso => { const [y, m, d] = iso.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000); };
  const tri = parseInt(c.trimestre, 10) || 1;

  /* encabezado */
  cell('B1', `${tri}º Trimestre`);
  cell('B2', `UNIDAD EDUCATIVA\n "${c.unidad || ''}"`);
  cell('F4', c.prof || ''); cell('F5', c.area || '');
  cell('F6', Number(c.anio) || c.anio || '');
  cell('B7', `${parseInt(c.grado, 10) || c.grado || ''}°`); cell('E7', `"${String(c.paralelo || '').toUpperCase()}"`); cell('F7', c.nivel || '');
  sheet = sheet.replace(/(<c r="BL1"[^>]*t="s"[^>]*>)<v>\d+<\/v>/, (_, a) => a.replace(/ t="s"/, ' t="inlineStr"') + `<is><t xml:space="preserve">   Promedio ${tri}º Trimestre</t></is>`);

  /* columnas */
  const dateCols = range('G', 'U'), serCols = range('AD', 'AH'), sabCols = range('AJ', 'AS'), hacCols = range('AU', 'BG');
  const dates = c.dates.slice(0, dateCols.length);
  if (c.dates.length > dateCols.length) warn.push(`fechas (${c.dates.length}→${dateCols.length})`);
  dateCols.forEach((L, i) => cell(L + '4', dates[i] ? serial(dates[i].date) : ''));
  const by = { ser: [], saber: [], hacer: [] };
  notasOrder(c).forEach(it => by[itemDim(it)].push(it));
  const place = (list, cols, name, lim) => {
    if (list.length > cols.length) warn.push(`${name} (${list.length}→${cols.length})`);
    cols.forEach((L, i) => cell(L + '4', list[i] ? list[i].name : ''));
    return list.slice(0, cols.length);
  };
  const ser = place(by.ser, serCols, 'Ser'), sab = place(by.saber, sabCols, 'Saber'), hac = place(by.hacer, hacCols, 'Hacer');

  /* estudiantes (filas 9–48) */
  const st = c.students.slice(0, 40);
  if (c.students.length > 40) warn.push(`estudiantes (${c.students.length}→40)`);
  const val = v => (v === undefined || v === null || v === '' ? '' : isNumeric(v) ? Number(v) : String(v));
  for (let i = 0; i < 40; i++) {
    const r = 9 + i, s = st[i], g = s ? (c.grades[s.id] || {}) : {}, a = s ? (c.att[s.id] || {}) : {};
    cell('C' + r, s ? s.rude || '' : ''); cell('D' + r, s ? s.ci || '' : ''); cell('E' + r, s ? s.name : '');
    dateCols.forEach((L, k) => { const v = s && dates[k] ? a[dates[k].id] : null; cell(L + r, v === true ? '✓' : v || ''); });
    [[ser, serCols], [sab, sabCols], [hac, hacCols]].forEach(([list, cols]) => cols.forEach((L, k) => cell(L + r, s && list[k] ? val(g[list[k].id]) : '')));
    cell('BI' + r, s ? val(g.__auto) : ''); cell('BJ' + r, s ? val(g.__banda) : ''); cell('BK' + r, s ? val(g.__adic) : '');
    cell('BN' + r, s ? (s.retirado ? 'RETIRADO' : 'EFECTIVO') : '');
  }

  const files = TPL.map(f => {
    if (f.n === 'xl/worksheets/sheet1.xml') {
      /* fórmulas: quita los valores guardados; Excel recalcula al abrir */
      const out = sheet.replace(/(<c [^>]*?)( t="\w+")?(>\s*<f[^>]*?(?:\/>|>[\s\S]*?<\/f>))<v[^>]*?(?:\/>|>[\s\S]*?<\/v>)<\/c>/g, '$1$3</c>');
      return { name: f.n, data: out };
    }
    if (f.t !== undefined) {
      let t = f.t;
      if (f.n === 'xl/workbook.xml') t = t.replace(/<sheet name="1AS"/, `<sheet name="${esc(short)}"`).replace(/<calcPr[^>]*\/>/, '<calcPr calcId="191029" fullCalcOnLoad="1"/>');
      return { name: f.n, data: t };
    }
    const bin = atob(f.b), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return { name: f.n, data: u };
  });
  return { blob: makeZip(files, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'), warn };
}
