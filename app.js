'use strict';
/* Registro Escolar — asistencia y prácticas. Datos locales (localStorage), sin dependencias. */

const KEY = 'registro-escolar-v1';
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const TRIMESTRES = ['1er TRIMESTRE', '2do TRIMESTRE', '3er TRIMESTRE'];
const APROBADO = 51;

/* ---------- utilidades ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const pad2 = n => String(n).padStart(2, '0');

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function dateLabel(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return `${DIAS[dt.getDay()]},${pad2(d)} ${MESES[m - 1]}`;
}
function newCourse(extra) {
  return Object.assign({
    id: uid(), unidad: '', prof: '', area: '', grado: '', paralelo: '', nivel: '',
    trimestre: TRIMESTRES[0], anio: new Date().getFullYear(),
    students: [], dates: [], items: [], att: {}, grades: {}, obs: {}, hid: [], hideExtra: false
  }, extra || {});
}
function defaultDB() {
  const c = newCourse();
  return { v: 1, current: c.id, courses: [c], advance: false, tombstones: [] };
}
function normalizeDB(d) {
  if (!d || !Array.isArray(d.courses) || !d.courses.length) return defaultDB();
  d.courses = d.courses.map(c => { const k = Object.assign(newCourse(), c); sortItems(k); return k; });
  if (!d.courses.some(c => c.id === d.current)) d.current = d.courses[0].id;
  d.advance = false;   // al calificar, se queda en el estudiante (no baja al siguiente)
  d.settings = d.settings && typeof d.settings === 'object' ? d.settings : null;
  d.tombstones = Array.isArray(d.tombstones) ? d.tombstones : [];
  /* boletines subidos en versiones anteriores (guardados fuera del curso) → pasan al curso para sincronizarse */
  if (Array.isArray(d.boletines) && d.boletines.length) {
    d.boletines = d.boletines.filter(b => {
      const k = d.courses.find(c => courseKey(c) === courseKey(b) && (parseInt(c.trimestre, 10) || 0) === 3) || d.courses.find(c => courseKey(c) === courseKey(b));
      if (!k) return true;
      k.bol = Array.isArray(k.bol) ? k.bol : [];
      if (!k.bol.some(x => x.tri === b.tri)) { k.bol.push(b); k.updatedAt = Date.now(); }
      return false;
    });
  }
  return d;
}
/* ---------- pegar desde Excel (lógica pura) ---------- */
function normName(t) {
  return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}
function parsePaste(text) {
  const rows = String(text || '').replace(/\r/g, '').split('\n').map(l => l.split('\t').map(x => x.trim()));
  while (rows.length && rows[rows.length - 1].every(x => x === '')) rows.pop();
  return rows;
}
const nameLike = v => /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(v) && /\s/.test(v.trim()) && v.trim().length > 6;
function detectNameCol(rows) {
  const maxc = Math.min(3, Math.max(0, ...rows.map(r => r.length)));
  for (let k = 0; k < maxc; k++) {
    const vals = rows.map(r => r[k]).filter(v => v);
    if (vals.length >= 1 && vals.filter(nameLike).length / vals.length >= 0.6) return k;
  }
  return -1;
}
function isNumbering(rows, k) {
  const vals = rows.map(r => r[k]).filter(v => v !== undefined && v !== '');
  return vals.length >= 2 && vals.every((v, i) => /^\d{1,3}$/.test(v) && Number(v) === Number(vals[0]) + i);
}
function looksLikeHeader(rows) {
  if (rows.length < 2) return false;
  const first = rows[0].filter(x => x);
  if (!first.length) return false;
  if (first.some(x => /apellid|nombre|n[°º]/i.test(x))) return true;
  const isData = x => /^[\d.,]+$/.test(x) || /^[✓✔☑✅]/.test(x);
  return first.every(x => !isData(x)) && rows.slice(1).some(r => r.some(isData));
}
const PRESENT = ['✓', '✔', '✔️', '✅', '☑', '☑️', '1', 'si', 'sí', 's', 'true', 'p', 'presente', 'asistio', 'asistió'];
const LICENCIA = ['l', 'lic', 'licencia'], BANDA = ['b', 'banda'], FALTA = ['f', 'falta'], ATRASO = ['a', 'atraso', 'tarde'];
const ABSENT = ['0', 'n', 'no', 'false', '-', '–', 'ausente'];
function attMark(v) {
  const t = String(v || '').trim().toLowerCase();
  if (PRESENT.includes(t)) return true;
  if (LICENCIA.includes(t)) return 'L';
  if (BANDA.includes(t)) return 'B';
  if (FALTA.includes(t)) return 'F';
  if (ATRASO.includes(t)) return 'A';
  if (ABSENT.includes(t)) return false;
  return null;
}
/* Calcula qué se escribiría. kind: 'att' | 'prac'. o: {header, labels, clear, startSid, startCol} */
function planPaste(c, kind, rows, o) {
  const cols = kind === 'att' ? c.dates : c.items;
  let r = rows.slice();
  if (o.header) r = r.slice(1);
  const nameIdx = o.labels ? detectNameCol(r) : -1;
  const lead = !o.labels ? 0 : nameIdx >= 0 ? nameIdx + 1 : (isNumbering(r, 0) ? 1 : 0);
  const plan = { writes: [], rows: r.length, dataCols: 0, overflow: 0, unmatched: [], retired: 0, replaced: 0, unknown: 0, byName: false, matched: 0, students: 0 };
  plan.dataCols = Math.max(0, ...r.map(x => x.length - lead));
  const startCol = Math.max(0, cols.findIndex(x => x.id === o.startCol));
  plan.overflow = Math.max(0, plan.dataCols - (cols.length - startCol));
  // a qué estudiante corresponde cada fila
  let targets = [];
  if (nameIdx >= 0) {
    const byKey = new Map(), byTokens = new Map();
    c.students.forEach(s => {
      byKey.set(normName(s.name), s);
      byTokens.set(normName(s.name).split(' ').sort().join(' '), s);
    });
    targets = r.map(row => {
      const n = row[nameIdx]; if (!n) return null;
      const k = normName(n);
      return byKey.get(k) || byTokens.get(k.split(' ').sort().join(' ')) || { missing: n };
    });
    plan.matched = targets.filter(t => t && !t.missing).length;
    plan.byName = plan.matched > 0;
  }
  if (!plan.byName) {
    const si = Math.max(0, c.students.findIndex(x => x.id === o.startSid));
    targets = r.map((_, i) => c.students[si + i] || null);
  }
  const seen = new Set();
  r.forEach((row, i) => {
    const s = targets[i];
    if (s && s.missing) { plan.unmatched.push(s.missing); return; }
    if (!s) return;
    if (s.retirado) { plan.retired++; return; }
    seen.add(s.id);
    for (let j = 0; j < plan.dataCols; j++) {
      const col = cols[startCol + j]; if (!col) break;
      const raw = (row[lead + j] || '').trim();
      if (kind === 'prac') {
        const cur = c.grades[s.id] && c.grades[s.id][col.id];
        const has = cur !== undefined && cur !== '';
        if (raw === '') { if (o.clear && has) { plan.writes.push({ sid: s.id, col: col.id, v: '' }); plan.replaced++; } continue; }
        if (String(cur) === raw) continue;
        if (has) plan.replaced++;
        plan.writes.push({ sid: s.id, col: col.id, v: raw.slice(0, 12) });
      } else {
        const cur = (c.att[s.id] && c.att[s.id][col.id]) || false;
        let m = attMark(raw);
        if (raw === '') { if (!o.clear) continue; m = false; }
        if (m === null) { plan.unknown++; continue; }
        if (m === cur) continue;
        plan.writes.push({ sid: s.id, col: col.id, v: m });
      }
    }
  });
  plan.students = seen.size;
  return plan;
}

const attGlyph = v => v === true ? '✓' : (v || '');
const attClass = v => v === true ? 'on' : ({ L: 'lic', B: 'ban', F: 'fal', A: 'atr' }[v] || '');
const itemLabel = it => (it.tipo === 'inv' || it.tipo === 'eva' ? '' : '🖥️ ') + it.name;   // las prácticas llevan icono de computadora
function setAtt(c, sid, did, v) {
  c.att[sid] = c.att[sid] || {};
  if (v) c.att[sid][did] = v; else delete c.att[sid][did];
}

const isHid = (c, id) => (c.hid || []).includes(id);

function isNumeric(v) { return v !== '' && v != null && !isNaN(Number(v)); }

/* ---------- dimensiones de la valoración (Ser / Saber / Hacer + Autoevaluación y Extra) ---------- */
const DIMS = [{ id: 'ser', name: 'SER', w: 10 }, { id: 'saber', name: 'SABER', w: 45 }, { id: 'hacer', name: 'HACER', w: 40 }];
const DIM_ORDER = { ser: 0, saber: 1, hacer: 2 };
const DIRECT = [
  { id: '__auto', name: 'AUTOEVALUACIÓN', short: 'AUTO', band: 'auto', tipo: 'inv', quick: ['5', '4.5', '4', '3.5', '3', '2.5', '2', '1.5', '1', '0'] },
  { id: '__banda', name: 'BANDA-OLIMPIADAS', short: 'BANDA-OLIMP.', band: 'extra', tipo: 'inv', quick: ['100', '90', '80', '70', '60', '50', '40', '30', '20', '10', '0'] },
  { id: '__adic', name: 'ADICIONAL MAESTR@', short: 'ADICIONAL', band: 'extra', tipo: 'inv', quick: ['100', '90', '80', '70', '60', '50', '40', '30', '20', '10', '0'] }
];
for (const d of DIRECT) d.direct = true;
const itemDim = it => DIM_ORDER[it.dim] !== undefined ? it.dim : (it.tipo === 'inv' || it.tipo === 'eva' ? 'saber' : 'hacer');
/* Autoevaluación: 0–5 · Extra (banda-olimpiadas, adicional): 0–100 (el total final nunca pasa de 100) */
function clampG(id, v) {
  if (!isNumeric(v)) return v;
  const max = id === '__auto' ? 5 : (id === '__banda' || id === '__adic') ? 100 : null;
  return max !== null && Number(v) > max ? String(max) : v;
}
function sortItems(c) { c.items.forEach(it => { it.dim = itemDim(it); }); }   // asegura la dimensión de cada actividad
/* orden de las columnas en Notas: Investigaciones, Prácticas y Evaluaciones (respetando el orden dentro de cada tipo) */
const TIPO_ORDER = { inv: 0, prac: 1, eva: 2 };
const TIPO_NAME = { inv: 'Investigación', prac: 'Práctica', eva: 'Evaluación' };
/* Orden de columnas en Notas: por tipo (Investigación, Práctica, Evaluación) o, con c.byNum, por la numeración del nombre (de menor a mayor) */
const itemNum = it => { const m = /\d+/.exec(it.name || ''); return m ? parseInt(m[0], 10) : Infinity; };
const notasOrder = c => c.items.map((x, i) => [x, i]).sort((a, b) =>
  (c.byNum ? (itemNum(a[0]) === itemNum(b[0]) ? 0 : itemNum(a[0]) < itemNum(b[0]) ? -1 : 1) : 0) ||
  (TIPO_ORDER[a[0].tipo] ?? 1) - (TIPO_ORDER[b[0].tipo] ?? 1) || a[1] - b[1]).map(x => x[0]);
const dirCols = c => [...DIRECT.filter(d => d.band === 'extra' && !c.hideExtra), ...DIRECT.filter(d => d.band === 'auto')];   // Extra, luego Autoevaluación
const colById = (c, id) => c.items.find(x => x.id === id) || DIRECT.find(x => x.id === id);
const numG = (c, sid, id) => { const v = c.grades[sid] && c.grades[sid][id]; return isNumeric(v) ? Number(v) : null; };
const r0 = x => Math.round(+x.toFixed(9));
/* % de asistencia (igual que en tu Excel): atraso = media falta, falta = 1; presente, licencia y banda no descuentan */
function attPct(c, sid) {
  const m = c.att[sid] || {};
  let tot = 0, a = 0, f = 0;
  for (const d of c.dates) { const v = m[d.id]; if (!v) continue; tot++; if (v === 'A') a++; else if (v === 'F') f++; }
  if (!tot) return null;
  const p = r0(((tot - (a / 2 + f)) / tot) * 100);
  return p > 0 ? p : null;
}
/* puntos de una dimensión = promedio de sus notas (la asistencia es la primera nota del Ser) × peso */
function dimScore(c, sid, dim) {
  const vals = [];
  if (dim === 'ser') { const p = attPct(c, sid); if (p !== null) vals.push(p); }
  for (const it of c.items) if (itemDim(it) === dim) { const v = numG(c, sid, it.id); if (v !== null) vals.push(v); }
  if (!vals.length) return null;
  const w = DIMS.find(d => d.id === dim).w;
  return r0(vals.reduce((x, y) => x + y, 0) / vals.length * w / 100);
}
function calcResumen(c, sid) {
  const ser = dimScore(c, sid, 'ser'), saber = dimScore(c, sid, 'saber'), hacer = dimScore(c, sid, 'hacer');
  const auto = numG(c, sid, '__auto'), banda = numG(c, sid, '__banda'), adic = numG(c, sid, '__adic');
  const sum = (ser || 0) + (saber || 0) + (hacer || 0) + (auto || 0) + (banda || 0) + (adic || 0);
  let total = sum > 100 ? 100 : r0(sum);
  if (total === 0) total = null;
  return { ser, saber, hacer, auto, extra: banda === null && adic === null ? null : (banda || 0) + (adic || 0), total, ok: total === null ? null : total >= 50.5 };
}

/* cálculos (puros, reutilizados por la exportación) */
function attStats(c, sid) {
  const total = c.dates.length;
  let n = 0;
  for (const d of c.dates) if (c.att[sid] && c.att[sid][d.id]) n++;
  return { n, total, pct: total ? Math.round(n * 100 / total) : null };
}
function average(c, sid) {
  const vals = [];
  for (const it of c.items) {
    const v = c.grades[sid] && c.grades[sid][it.id];
    if (isNumeric(v)) vals.push(Number(v));
  }
  return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
}

/* ---------- ZIP + XLSX (sin librerías) ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function makeZip(files, mime) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0, cdSize = 0;
  const now = new Date();
  const dd = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const tm = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, 0, true); lh.setUint16(10, tm, true); lh.setUint16(12, dd, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, tm, true); ch.setUint16(14, dd, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true); ch.setUint16(30, 0, true); ch.setUint16(32, 0, true);
    ch.setUint16(34, 0, true); ch.setUint16(36, 0, true); ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    cdSize += 46 + name.length;
    offset += 30 + name.length + data.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(4, 0, true); end.setUint16(6, 0, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true); end.setUint16(20, 0, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: mime });
}

const xmlEsc = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function colName(i) { // 0 -> A
  let s = '';
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s;
  return s;
}
/* estilos: 0 normal, 1 encabezado, 2 verde menta, 3 naranja, 4 borde centrado, 5 negrita, 6 encabezado vertical, 7 borde izq, 8 crema, 9 encabezado vertical gris */
const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="12"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF4E7D2E"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF9FF5D0"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE49EDD"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFDF3E1"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFD9D9D9"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFBDD7EE"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFE699"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF4B6B6"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF8CBAD"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFC7CE"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFB9B9B9"/></left><right style="thin"><color rgb="FFB9B9B9"/></right><top style="thin"><color rgb="FFB9B9B9"/></top><bottom style="thin"><color rgb="FFB9B9B9"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="15">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" textRotation="90"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" textRotation="90"/></xf>
<xf numFmtId="0" fontId="0" fillId="7" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="8" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="9" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="10" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="11" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function sheetXml(c, opts) {
  sortItems(c);
  const rows = [];
  const put = (r, col, val, style) => { rows[r] = rows[r] || { cells: [] }; rows[r].cells.push({ col, val, style }); };
  const H = 8, widths = { 0: 5, 1: 18, 2: 12, 3: 38 };
  put(1, 0, `${parseInt(c.trimestre, 10) || 1}º Trimestre`, 5);
  put(2, 0, `UNIDAD EDUCATIVA "${c.unidad}"`, 5);
  put(4, 0, 'Maestro(a):', 5); put(4, 3, c.prof, 0);
  put(5, 0, 'Área:', 5); put(5, 3, c.area, 0);
  put(6, 0, 'Gestión:', 5); put(6, 3, Number(c.anio) || c.anio, 0);
  put(7, 0, c.grado, 5); put(7, 3, c.paralelo, 5); put(7, 4, c.nivel, 0);
  rows[H] = { cells: [], ht: 105 };
  put(H, 0, 'N°', 1); put(H, 1, 'RUDE', 1); put(H, 2, 'C.I.', 1); put(H, 3, 'Estudiantes', 1);
  let col = 4;
  const dcol = [];
  c.dates.forEach((d, i) => { put(H, col, dateLabel(d.date), 6); dcol.push(col); widths[col++] = 5.5; });
  const L = [];   // columnas de cálculo: {col, k, ...}
  for (const d of DIMS) {
    put(2, col, `${d.name[0] + d.name.slice(1).toLowerCase()} ${d.w}`, 1);
    if (d.id === 'ser') { L.push({ col, k: 'att' }); put(H, col, 'ASISTENCIA', 6); widths[col++] = 7; }
    c.items.filter(it => itemDim(it) === d.id).forEach(it => { L.push({ col, k: 'item', it }); put(H, col, itemLabel(it), it.tipo === 'inv' ? 9 : 6); widths[col++] = 7; });
    L.push({ col, k: 'pts', dim: d.id }); put(H, col, `${d.w} Puntos`, 6); widths[col++] = 7;
  }
  put(2, col, 'AutoEvaluación 5Pts', 1); L.push({ col, k: 'dir', id: '__auto' }); put(H, col, 'Autoevaluación', 6); widths[col++] = 8;
  put(2, col, 'Extra', 1); L.push({ col, k: 'dir', id: '__banda' }); put(H, col, 'Banda-Olimpiadas', 6); widths[col++] = 8;
  L.push({ col, k: 'dir', id: '__adic' }); put(H, col, 'Adicional maestr@', 6); widths[col++] = 8;
  L.push({ col, k: 'tot' }); put(H, col, 'Promedio Trimestre', 6); widths[col++] = 10;
  L.push({ col, k: 'sit' }); put(H, col, 'Situación Trimestral', 1); widths[col++] = 15;
  L.push({ col, k: 'obs' }); put(H, col, 'OBSERVACIONES', 1); widths[col++] = 34;

  c.students.forEach((s, k) => {
    const r = H + 1 + k, ret = !!s.retirado;
    const sm = ret ? null : calcResumen(c, s.id);
    put(r, 0, k + 1, ret ? 3 : 4); put(r, 1, s.rude || '', ret ? 3 : 4); put(r, 2, s.ci || '', ret ? 3 : 4); put(r, 3, s.name, ret ? 3 : 7);
    c.dates.forEach((d, i) => {
      const v = !ret && c.att[s.id] && c.att[s.id][d.id];
      put(r, dcol[i], attGlyph(v), ret ? 3 : v === true ? 2 : ({ L: 10, B: 11, F: 12, A: 13 }[v] || 4));
    });
    const num = v => v === null || v === undefined ? '' : v;
    L.forEach(x => {
      if (x.k === 'att') { const p = ret ? null : attPct(c, s.id); put(r, x.col, num(p), ret ? 3 : 4); }
      else if (x.k === 'item' || x.k === 'dir') {
        const id = x.k === 'item' ? x.it.id : x.id;
        const v = c.grades[s.id] && c.grades[s.id][id];
        const has = !ret && v !== undefined && v !== '';
        put(r, x.col, has ? (isNumeric(v) ? Number(v) : v) : '', ret ? 3 : has ? 2 : 8);
      }
      else if (x.k === 'pts') put(r, x.col, ret ? '' : num(sm[x.dim]), ret ? 3 : 7);
      else if (x.k === 'tot') put(r, x.col, ret ? '' : num(sm.total), ret ? 3 : 4);
      else if (x.k === 'sit') put(r, x.col, ret ? 'RETIRADO' : sm.ok === null ? '' : sm.ok ? 'APROBADO' : 'REPROBADO', ret ? 3 : sm.ok === false ? 14 : sm.ok ? 2 : 4);
      else if (x.k === 'obs') put(r, x.col, (c.obs && c.obs[s.id]) || '', ret ? 3 : 7);
    });
  });

  let xml = '';
  rows.forEach((row, r) => {
    if (!row) return;
    const ht = row.ht ? ` ht="${row.ht}" customHeight="1"` : '';
    xml += `<row r="${r}"${ht}>`;
    row.cells.sort((a, b) => a.col - b.col).forEach(({ col, val, style }) => {
      const ref = colName(col) + r;
      if (typeof val === 'number') xml += `<c r="${ref}" s="${style}"><v>${val}</v></c>`;
      else if (val === '' || val == null) xml += `<c r="${ref}" s="${style}"/>`;
      else xml += `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(val)}</t></is></c>`;
    });
    xml += '</row>';
  });
  const cols = `<cols>${Object.keys(widths).map(Number).sort((a, b) => a - b).map(k => `<col min="${k + 1}" max="${k + 1}" width="${widths[k]}" customWidth="1"/>`).join('')}</cols>`;
  const pane = `<pane xSplit="4" ySplit="${H}" topLeftCell="E${H + 1}" activePane="bottomRight" state="frozen"/>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${xml}</sheetData></worksheet>`;
}
function triShort(t) { const m = /^(\d)/.exec(t || ''); return m ? m[1] + 'T' : (t || ''); }
function courseShort(c) {
  const left = [c.grado, c.paralelo].filter(Boolean).join('');
  const t = [left, c.nivel].filter(Boolean).join(' ');
  return [t || 'Curso sin nombre', triShort(c.trimestre)].filter(Boolean).join('-');
}
function sheetName(c) {
  const lvl = { primaria: 'Prim', secundaria: 'Sec' }[String(c.nivel || '').toLowerCase()] || c.nivel;
  return [c.grado, c.paralelo, lvl].filter(Boolean).join(' ') || 'Hoja';
}
/* Primaria 1°–6°, luego Secundaria 1°–6° (y dentro de cada grado: paralelo, trimestre, año, área) */
function courseCmp(a, b) {
  const key = c => {
    const nv = String(c.nivel || '').toLowerCase();
    const g = parseInt(c.grado, 10), t = parseInt(c.trimestre, 10);
    return [nv === 'primaria' ? 0 : nv === 'secundaria' ? 1 : 2, isNaN(g) ? 99 : g, String(c.paralelo || '~'), isNaN(t) ? 9 : t, Number(c.anio) || 0, String(c.area || '')];
  };
  const x = key(a), y = key(b);
  for (let i = 0; i < x.length; i++) {
    if (x[i] === y[i]) continue;
    return typeof x[i] === 'number' ? x[i] - y[i] : String(x[i]).localeCompare(String(y[i]), 'es');
  }
  return 0;
}
const sortedCourses = list => list.slice().sort(courseCmp);
function courseTitle(c) {
  const t = [c.area, [c.grado, c.paralelo].filter(Boolean).join(' ')].filter(Boolean).join(' ').trim();
  return t || 'Curso sin nombre';
}
function buildXlsx(courses, opts) {
  const used = new Set();
  const names = courses.map((c, i) => {
    let n = sheetName(c).replace(/[\[\]:*?\/\\]/g, '-').slice(0, 28) || 'Hoja';
    let base = n, k = 2;
    while (used.has(n.toLowerCase())) n = base.slice(0, 26) + ' ' + k++;
    used.add(n.toLowerCase());
    return n;
  });
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${courses.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${courses.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${courses.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: STYLES_XML },
    ...courses.map((c, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(c, opts) }))
  ];
  return makeZip(files, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

/* ---------- datos ---------- */
let db;
function load() {
  try { return normalizeDB(JSON.parse(localStorage.getItem(KEY))); } catch (e) { return defaultDB(); }
}
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { toast('No se pudo guardar: almacenamiento lleno'); }
  try { LF.queue(); } catch (e) { /* aún no inicializado */ }
}
/* save(): guarda en el dispositivo y marca el curso actual como modificado (se sube a la nube).
   save(null): solo guarda (p. ej. cambiar de curso). save(curso): marca ese curso. */
function save(course) {
  const c = course === undefined ? C() : course;
  if (c) c.updatedAt = Date.now();
  persist();
  if (c && typeof Sync !== 'undefined') Sync.queue();
}
const C = () => db.courses.find(c => c.id === db.current);

/* ---------- sincronización: lógica de fusión (pura) ---------- */
function isPristine(c) {   // curso vacío (los datos generales no cuentan)
  return !c.students.length && !c.dates.length && !c.items.length && !c.grado && !c.paralelo && !c.nivel;
}
/* Aplica los cursos recibidos de la nube. Gana la versión con updatedAt más reciente (por curso). */
function mergeRemote(d, docs) {
  let changed = false;
  const tomb = new Map((d.tombstones || []).map(t => [t.id, t.updatedAt || 0]));
  for (const r of docs) {
    const local = d.courses.find(c => c.id === r.id);
    const localTime = local ? (local.updatedAt || 0) : (tomb.get(r.id) || 0);
    if (!(r.updatedAt > localTime)) continue;
    if (r.deleted) {
      if (local) { d.courses = d.courses.filter(c => c.id !== r.id); changed = true; }
      continue;
    }
    let parsed;
    try { parsed = JSON.parse(r.data); } catch (e) { continue; }
    const c = Object.assign(newCourse(), parsed, { id: r.id, updatedAt: r.updatedAt });
    if (local) d.courses[d.courses.indexOf(local)] = c; else d.courses.push(c);
    changed = true;
  }
  if (changed) {
    // el curso vacío de fábrica sobra cuando llegan cursos reales de la nube
    if (d.courses.some(c => !(!c.updatedAt && isPristine(c)))) d.courses = d.courses.filter(c => c.updatedAt || !isPristine(c));
    if (!d.courses.length) { const n = newCourse(); d.courses = [n]; }
    if (!d.courses.some(c => c.id === d.current)) d.current = d.courses[0].id;
  }
  return changed;
}
/* Qué hay que subir: cursos nuevos o más recientes que la nube, y cursos eliminados. */
function pendingWrites(d, remote) {
  const out = [];
  for (const c of d.courses) {
    if (!c.updatedAt) { if (isPristine(c)) continue; c.updatedAt = Date.now(); }
    const r = remote[c.id];
    if (!r || c.updatedAt > r.updatedAt) out.push({ id: c.id, payload: { data: JSON.stringify(c), updatedAt: c.updatedAt, deleted: false } });
  }
  for (const t of d.tombstones || []) {
    const r = remote[t.id];
    if (!d.courses.some(c => c.id === t.id) && (!r || t.updatedAt > r.updatedAt)) out.push({ id: t.id, payload: { data: '', updatedAt: t.updatedAt, deleted: true } });
  }
  return out;
}

/* ---------- sincronización: conexión con Firebase (sync.js) ---------- */
const Sync = {
  tr: null, user: null, state: 'off', msg: '', ready: false, remote: {}, t: null, sent: {},
  set(state, msg) {
    this.state = state; this.msg = msg || '';
    const b = typeof document !== 'undefined' && document.getElementById('btnSync');
    if (b) { b.dataset.s = state; b.title = this.label(); }
  },
  label() {
    return ({
      off: 'Sincronización sin configurar', signedout: 'Sin iniciar sesión', connecting: 'Conectando…',
      ok: 'Sincronizado', syncing: 'Sincronizando…', offline: 'Sin conexión: se subirá al volver', error: 'Error de sincronización'
    })[this.state] || '';
  },
  async init() {
    const cfg = window.FIREBASE_CONFIG;
    if (!cfg || !cfg.apiKey || /^PEGA/.test(cfg.apiKey) || !cfg.projectId) { this.set('off'); return; }
    try {
      const m = await import('./sync.js');
      this.tr = m.createTransport(cfg);
    } catch (e) { this.set('error', 'No se pudo cargar Firebase. Abre la app una vez con internet.'); return; }
    this.set('signedout');
    this.tr.onAuth(user => {
      this.user = user; this.ready = false; this.remote = {}; this.sent = {};
      if (!user) { this.tr.unlisten(); this.set('signedout'); return; }
      this.set('connecting');
      this.tr.listen(user.uid, (docs, meta) => this.onRemote(docs, meta), err => this.set('error', err && err.message));
    });
  },
  onRemote(docs, meta) {
    this.remote = {};
    docs.forEach(r => { this.remote[r.id] = r; });
    if (mergeRemote(db, docs)) { persist(); render(); }
    this.ready = true;
    this.flush();
    if (meta && meta.pending) this.set('syncing');
    else if (meta && meta.fromCache && !navigator.onLine) this.set('offline');
    else this.set('ok');
  },
  queue() { clearTimeout(this.t); this.t = setTimeout(() => this.flush(), 600); },
  flush() {
    if (!this.tr || !this.user || !this.ready) return;
    const jobs = pendingWrites(db, this.remote);
    for (const j of jobs) {
      if (this.sent[j.id] === j.payload.updatedAt) continue;
      this.sent[j.id] = j.payload.updatedAt;
      this.set('syncing');
      this.tr.write(this.user.uid, j.id, j.payload).catch(e => { delete this.sent[j.id]; this.set('error', e && e.message); });
    }
    persist();
  },
  dialog() {
    const s = this.state, u = this.user;
    let body;
    if (s === 'off') body = `<p>La sincronización aún no está configurada. Edita el archivo <b>firebase-config.js</b> con los datos de tu proyecto Firebase (instrucciones en <b>SINCRONIZACION.md</b>) y vuelve a subir la app.</p>`;
    else if (!u) body = `<p>Inicia sesión con tu cuenta de Google para sincronizar este dispositivo. Usa la <b>misma cuenta</b> en el celular y en la computadora.</p>${s === 'error' ? `<p class="stat">${esc(this.msg)}</p>` : ''}<div class="actions"><button type="button" class="btn" id="si">Iniciar sesión con Google</button></div>`;
    else body = `<p>Cuenta: <b>${esc(u.email || u.displayName || '')}</b><br>Estado: <b>${esc(this.label())}</b></p>${s === 'error' ? `<p class="stat">${esc(this.msg)}</p>` : ''}<div class="actions"><button type="button" class="btn sec" id="now">Sincronizar ahora</button><button type="button" class="btn danger" id="so">Cerrar sesión</button></div>`;
    openDlg(`<h3>Sincronización</h3>${body}<div class="actions"><button type="button" class="btn sec" id="cx">Cerrar</button></div>`, f => {
      f.querySelector('#cx').onclick = closeDlg;
      const si = f.querySelector('#si');
      if (si) si.onclick = () => { closeDlg(); this.tr.signIn().catch(e => { this.set('error', e && e.message); toast('No se pudo iniciar sesión'); }); };
      const so = f.querySelector('#so');
      if (so) so.onclick = () => { closeDlg(); this.tr.signOut(); };
      const now = f.querySelector('#now');
      if (now) now.onclick = () => { this.sent = {}; this.flush(); closeDlg(); toast('Sincronizando…'); };
    });
  }
};

/* ---------- interfaz ---------- */
let tab = 'asistencia';
let activeSid = null;                       // estudiante que se está calificando / marcando
const QUICK = ['100', '95', '90', '85', '80', '75', '70', '65', '60', '55', '45', '40', '35'];   // notas rápidas del panel de calificación
const $ = s => document.querySelector(s);

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), 2400);
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function reserveSheet() {
  const d = $('#dlg');
  const on = d.open && d.classList.contains('sheet');
  document.body.classList.toggle('sheet-open', on);
  $('#main').style.paddingBottom = on ? d.offsetHeight + 'px' : '';
}
function openDlg(html, bind, onEnter, sheet) {
  const dlg = $('#dlg'), form = $('#dlgForm');
  if (dlg.open && dlg.classList.contains('sheet') !== !!sheet) dlg.close();
  dlg.classList.toggle('sheet', !!sheet);
  form.innerHTML = html;
  form.onsubmit = e => { e.preventDefault(); if (onEnter) onEnter(); };
  if (bind) bind(form);
  // el botón Guardar es de tipo submit: su clic ya ejecuta la acción, así que se evita que además se envíe el formulario (duplicaba registros)
  const ok = form.querySelector('#ok');
  if (ok && ok.onclick) { const h = ok.onclick; ok.onclick = e => { e.preventDefault(); h.call(ok, e); }; }
  if (!dlg.open) { if (sheet) dlg.show(); else dlg.showModal(); }
  if (sheet) reserveSheet();
}
const isSec = c => String(c.nivel || '').toLowerCase() === 'secundaria';
function courseSelectDialog() {
  const list = sortedCourses(db.courses);
  openDlg(`<h3>Elegir curso</h3>
    <div class="course-grid">${list.map(c => `<button type="button" class="course-btn ${isSec(c) ? 'sec' : 'prim'} ${c.id === db.current ? 'cur' : ''}" data-cid="${c.id}"><b>${esc(sheetName(c))}</b></button>`).join('')}</div>
    <div class="actions"><button type="button" class="btn sec" id="cx">Cerrar</button></div>`,
    f => {
      f.querySelector('#cx').onclick = closeDlg;
      f.querySelectorAll('[data-cid]').forEach(b => b.onclick = () => { db.current = b.dataset.cid; save(null); closeDlg(); activeSid = null; anchor = null; render(); });
    });
}
function closeDlg() { const d = $('#dlg'); if (d.open) d.close(); }

function renderHeader() {
  const cur = db.courses.find(c => c.id === db.current);
  $('#courseSel').textContent = (cur ? courseShort(cur) : 'Curso') + ' ▾';
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
}

/* Vista dividida: Notas a la izquierda y Resumen (trimestral / anual) a la derecha, para comparar al instante */
let split = false;
try { split = localStorage.getItem('registro-split') === '1'; } catch (e) { /* sin almacenamiento */ }
const isSplit = () => split && (tab === 'practicas' || tab === 'resumen');
function toggleSplit() {
  split = !split;
  try { localStorage.setItem('registro-split', split ? '1' : '0'); } catch (e) { /* sin almacenamiento */ }
  if (split && tab !== 'practicas' && tab !== 'resumen') tab = 'practicas';
  render();
}
function render() {
  const main = $('#main');
  const saved = [...main.querySelectorAll('.grid-wrap, .list')].map(w => [w.scrollLeft, w.scrollTop]);
  renderHeader();
  const sp = $('#btnSplit'); if (sp) { sp.classList.toggle('on', isSplit()); sp.title = split ? 'Quitar vista dividida' : 'Ver Notas y Resumen lado a lado'; }
  if (isSplit()) main.innerHTML = `<div class="split"><div class="pane">${viewPracticas()}</div><div class="pane">${viewResumen()}</div></div>`;
  else if (tab === 'asistencia') main.innerHTML = viewAsistencia();
  else if (tab === 'practicas') main.innerHTML = viewPracticas();
  else if (tab === 'resumen') main.innerHTML = viewResumen();
  else main.innerHTML = viewEstudiantes();
  // el menú Acciones se muestra arriba, entre el curso y la sincronización
  const slot = $('#hdrAct'), sel = main.querySelector('select[data-actsel]');
  slot.innerHTML = '';
  if (sel) slot.appendChild(sel);
  main.querySelectorAll('.toolbar').forEach(tb => { if (!tb.children.length) tb.remove(); });
  main.querySelectorAll('.grid-wrap, .list').forEach((w, i) => { if (saved[i]) { w.scrollLeft = saved[i][0]; w.scrollTop = saved[i][1]; } });
  if (isSplit() && activeSid) {   // en el panel derecho, mantiene a la vista la fila del estudiante activo
    const w = main.querySelectorAll('.pane')[1].querySelector('.grid-wrap'), tr = w && w.querySelector('tr.active');
    if (tr) { const wr = w.getBoundingClientRect(), r = tr.getBoundingClientRect(); if (r.top < wr.top + 60) w.scrollTop -= wr.top + 60 - r.top; else if (r.bottom > wr.bottom) w.scrollTop += r.bottom - wr.bottom; }
  }
  if (anchor && activeSid && (tab === 'asistencia' || tab === 'practicas')) {
    const td = main.querySelector(`td[${tab === 'asistencia' ? 'data-a' : 'data-g'}="${activeSid}|${anchor.col}"]`);
    if (td) td.classList.add('cur');
  }
}

/* ---------- navegación con el teclado ---------- */
function scrollToCell() {
  const wrap = $('#main .grid-wrap'), td = $('#main td.cur');
  if (!wrap || !td) return;
  scrollToActive();
  const w = wrap.getBoundingClientRect(), r = td.getBoundingClientRect();
  const row = td.parentElement;
  const sticky = ((row.querySelector('.c-n') || {}).offsetWidth || 0) + ((row.querySelector('.c-name') || {}).offsetWidth || 0);
  if (r.left < w.left + sticky) wrap.scrollLeft -= w.left + sticky - r.left + 4;
  else if (r.right > w.right) wrap.scrollLeft += r.right - w.right + 4;
}
const gradeCols = c => [...notasOrder(c).filter(x => !isHid(c, x.id)), ...dirCols(c)];
function moveCursor(dx, dy) {
  const c = C(), rows = c.students.filter(x => !x.retirado);
  if (!rows.length) return;
  const clamp = (v, n) => Math.max(0, Math.min(n - 1, v));
  let ri = rows.findIndex(x => x.id === activeSid);
  if (tab === 'estudiantes' || tab === 'resumen') {
    activeSid = rows[clamp(ri < 0 ? 0 : ri + dy, rows.length)].id; render();
    const el = $('#main .stu.active') || $('#main tr.active'); if (el) el.scrollIntoView({ block: 'nearest' });
    return;
  }
  const cols = tab === 'asistencia' ? c.dates : gradeCols(c);
  if (!cols.length) return;
  let ci = cols.findIndex(x => x.id === (anchor && anchor.col));
  if (ri < 0 || ci < 0) { ri = Math.max(ri, 0); ci = Math.max(ci, 0); }
  else { ri = clamp(ri + dy, rows.length); ci = clamp(ci + dx, cols.length); }
  activeSid = rows[ri].id; anchor = { sid: activeSid, col: cols[ci].id };
  if (document.body.classList.contains('sheet-open')) { if (tab === 'practicas') gradeDialog(activeSid, anchor.col); else attChooser(activeSid, anchor.col); }
  else render();
  scrollToCell();
}
function onKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t.closest && t.closest('input, select, textarea, [contenteditable]')) return;
  if (!$('#menu').classList.contains('hidden')) return;
  const dlg = $('#dlg'), sheet = document.body.classList.contains('sheet-open');
  if (dlg.open && !sheet) return;
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (arrows[e.key]) { e.preventDefault(); moveCursor(...arrows[e.key]); return; }
  if (tab === 'estudiantes' || tab === 'resumen') return;
  const c = C();
  const col = anchor && (tab === 'asistencia' ? c.dates : gradeCols(c)).find(x => x.id === anchor.col);
  const s = c.students.find(x => x.id === activeSid);
  if (e.key === 'Escape' && sheet) { closeDlg(); return; }
  if (!col || !s || s.retirado) return;
  const k = e.key;
  if (tab === 'practicas') {
    if (k === 'Enter' || k === 'F2') { e.preventDefault(); startEdit(s.id, col.id); }
    else if (/^\d$/.test(k)) { e.preventDefault(); startEdit(s.id, col.id, k); }
    else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); if (c.grades[s.id]) delete c.grades[s.id][col.id]; save(); render(); scrollToCell(); }
  } else {
    const m = { f: 'F', l: 'L', a: 'A', b: 'B', ' ': true, p: true }[k.toLowerCase()];
    if (m !== undefined) { e.preventDefault(); setAtt(c, s.id, col.id, m); save(); render(); scrollToCell(); }
    else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); setAtt(c, s.id, col.id, ''); save(); render(); scrollToCell(); }
    else if (k === 'Enter') { e.preventDefault(); attChooser(s.id, col.id); }
  }
}

function scrollToActive() {
  const wrap = $('#main .grid-wrap'), tr = $('#main tr.active');
  if (!wrap || !tr) return;
  const w = wrap.getBoundingClientRect(), r = tr.getBoundingClientRect();
  const top = w.top + (wrap.querySelector('thead') ? wrap.querySelector('thead').offsetHeight : 0);
  if (r.top < top) wrap.scrollTop -= top - r.top + 4;
  else if (r.bottom > w.bottom) wrap.scrollTop += r.bottom - w.bottom + 4;
}
/* Separa "APELLIDOS NOMBRES": por defecto los 2 primeros apellidos (con partículas DE/LA/DEL…) y el resto son nombres.
   Si el nombre lleva una coma, manda la coma: "QUISPE, JUAN CARLOS". */
const PARTICLES = ['DE', 'DEL', 'LA', 'LAS', 'LOS', 'SAN', 'SANTA', 'VDA', 'Y'];
function splitName(full) {
  const t = String(full || '').replace(/^[^A-Za-zÁÉÍÓÚÑáéíóúñ]+/, '').trim();
  if (t.includes(',')) { const i = t.indexOf(','); return [t.slice(0, i).trim(), t.slice(i + 1).trim()]; }
  const w = t.split(/\s+/).filter(Boolean);
  if (w.length <= 1) return [t, ''];
  const group = i => { let j = i; while (j < w.length - 1 && PARTICLES.includes(w[j].toUpperCase())) j++; return j + 1; };
  const e1 = group(0);
  if (e1 >= w.length) return [w.join(' '), ''];
  const e2 = group(e1);
  const end = w.length - e2 >= 1 ? e2 : e1;
  return [w.slice(0, end).join(' '), w.slice(end).join(' ')];
}
function nameHtml(n, ret) {
  const [a, b] = splitName(n);
  const tag = ret ? ' <span class="rt">(R)</span>' : '';
  return b ? `<span class="ap">${esc(a)}</span> <span class="no">${esc(b)}${tag}</span>` : `<span class="ap">${esc(a)}${tag}</span>`;
}
function rowHead(c, s, k) {
  return `<td class="c-n" ${s.retirado ? '' : `data-sid="${s.id}"`}>${k + 1}</td><td class="c-name" ${s.retirado ? '' : `data-sid="${s.id}"`} title="${esc(s.name)}">${nameHtml(s.name, s.retirado)}</td>`;
}
function noStudents() {
  return `<div class="empty">Aún no hay estudiantes.<br><br><button class="btn" data-go="estudiantes">Agregar estudiantes</button></div>`;
}

const actMenu = opts => `<select class="actsel" data-actsel aria-label="Acciones"><option value="">Acciones ▾</option>${opts.filter(Boolean).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>`;
const colAct = id => (anchor && anchor.col === id && activeSid ? 'ca' : '');
function viewAsistencia() {
  const c = C();
  let h = `<div class="toolbar">${actMenu([['add-date', '+ Fecha'], ['paste-att', 'Pegar de Excel'], ['reorder-dates', 'Ordenar'], undoOpt('att')])}
    <span class="grow stat hint">${c.dates.length} fechas</span></div>`;
  if (!c.students.length) return h + noStudents();
  h += `<div class="grid-wrap"><table class="grid att-view"><thead><tr><th class="c-n corner">N°</th><th class="c-name corner">APELLIDOS Y NOMBRES</th>`;
  c.dates.forEach(d => { h += `<th class="col ${colAct(d.id)}" data-hd="${d.id}"><span>${esc(dateLabel(d.date))}</span></th>`; });
  h += `</tr></thead><tbody>`;
  c.students.forEach((s, k) => {
    const ret = s.retirado;
    h += `<tr class="${ret ? 'retirado' : s.id === activeSid ? 'active' : ''}">${rowHead(c, s, k)}`;
    c.dates.forEach(d => {
      const v = !ret && c.att[s.id] && c.att[s.id][d.id];
      h += `<td class="cell ${attClass(v)} ${colAct(d.id)}" ${ret ? '' : `data-a="${s.id}|${d.id}"`}>${esc(attGlyph(v))}</td>`;
    });
    h += `</tr>`;
  });
  return h + `</tbody></table></div>`;
}

function viewPracticas() {
  const c = C(); sortItems(c);
  const resN = c.students.filter(s => !s.retirado).map(s => calcResumen(c, s.id)), apN = resN.filter(r => r.ok === true).length, rpN = resN.filter(r => r.ok === false).length;
  let h = `<div class="toolbar">${actMenu([['add-item', '+ Actividad'], ['paste-prac', 'Pegar de Excel'], ['reorder-items', 'Ordenar'], ['toggle-order', c.byNum ? 'Orden por tipo de actividad' : 'Orden por numeración'], ['toggle-extra', c.hideExtra ? 'Mostrar Extra' : 'Ocultar Extra'], ['g-1-20', 'Cambiar notas 1 → 20'], ['g-20-1', 'Cambiar notas 20 → 1'], (c.hid || []).some(id => c.items.some(x => x.id === id)) ? ['show-hidden', `Actividades ocultas (${c.items.filter(x => isHid(c, x.id)).length})…`] : null, undoOpt('prac')])}
    <span class="grow stat hint">${c.items.length} actividades · <b class="ok-t">Aprobados: ${apN}</b> · <b class="no-t">Reprobados: ${rpN}</b></span></div>`;
  if (!c.students.length) return h + noStudents();
  const BAND = { ser: 'SER 10', inv: 'INVESTIGACIÓN', prac: 'PRÁCTICA', eva: 'EVAL.', auto: 'AUTO', extra: 'EXTRA', tot: 'TOTAL' };
  const cols = [{ k: 'att', band: 'ser' }];   // el % de asistencia es la primera nota del Ser
  notasOrder(c).forEach(it => { if (!isHid(c, it.id)) cols.push({ k: 'item', it, band: TIPO_ORDER[it.tipo] === undefined ? 'prac' : it.tipo }); });
  dirCols(c).forEach(d => cols.push({ k: 'dir', d, band: d.band }));
  cols.push({ k: 'tot', band: 'tot' });
  cols.push({ k: 'obs', band: '' });
  // fila superior: bandas por tipo de actividad
  let bands = '';
  for (let a = 0; a < cols.length;) { let b = a; while (b < cols.length && cols[b].band === cols[a].band) b++; bands += `<th class="band b-${cols[a].band || 'none'}" colspan="${b - a}">${BAND[cols[a].band] || ''}</th>`; a = b; }
  h += `<div class="grid-wrap"><table class="grid prac-view"><thead><tr class="bands"><th class="c-n corner" rowspan="2">N°</th><th class="c-name corner" rowspan="2">APELLIDOS Y NOMBRES</th>${bands}</tr><tr class="heads">`;
  cols.forEach(x => {
    if (x.k === 'att') h += `<th class="col attp"><span>ASISTENCIA %</span></th>`;
    else if (x.k === 'tot') h += `<th class="col totp"><span>PROMEDIO FINAL</span></th>`;
    else if (x.k === 'obs') h += `<th class="col obs"><span>OBSERVACIONES</span></th>`;
    else if (x.k === 'dir') h += `<th class="col dir ${x.d.id === '__auto' ? 'autoh' : ''} ${colAct(x.d.id)}"><span>${x.d.id === '__auto' ? 'Autoevaluación' : x.d.short}</span></th>`;
    else { const it = x.it; h += `<th class="col ${colAct(it.id)} ${it.tipo === 'inv' ? 'inv' : it.tipo === 'eva' ? 'eva' : 'prac'}" data-hi="${it.id}">${it.img ? `<img class="th-img" src="${it.img}" alt="">` : ''}<span>${it.tipo === 'inv' || it.tipo === 'eva' ? '' : '<i class="ic">🖥️</i> '}${esc(it.name)}</span></th>`; }
  });
  h += `</tr></thead><tbody>`;
  c.students.forEach((s, k) => {
    const ret = s.retirado;
    h += `<tr class="${ret ? 'retirado' : s.id === activeSid ? 'active' : ''}">${rowHead(c, s, k)}`;
    const gcell = (id, extra, cls) => {
      const v = c.grades[s.id] && c.grades[s.id][id];
      const has = !ret && v !== undefined && v !== '';
      const low = has && !extra && isNumeric(v) && Number(v) >= 1 && Number(v) <= 50;   // notas de 1 a 50: texto rojo
      return `<td class="cell ${has && !low ? 'on' : 'pend'} ${low ? 'low' : ''} ${extra} ${cls || ''} ${colAct(id)}" ${ret ? '' : `data-g="${s.id}|${id}"`}>${has ? esc(v) : ''}</td>`;
    };
    cols.forEach(x => {
      if (x.k === 'att') { const p = ret ? null : attPct(c, s.id); h += `<td class="attp">${p === null ? '' : p}</td>`; }
      else if (x.k === 'tot') { const t = ret ? null : calcResumen(c, s.id).total; h += `<td class="totp ${t !== null && t <= 50 ? 'low' : ''}">${t === null ? '' : t}</td>`; }
      else if (x.k === 'obs') h += `<td class="obs" ${ret ? '' : `data-obs="${s.id}"`}>${ret ? '' : esc((c.obs && c.obs[s.id]) || '')}</td>`;
      else if (x.k === 'dir') h += gcell(x.d.id, 'dir', x.d.id === '__auto' ? 'bold autoc' : '');
      else h += gcell(x.it.id, '', x.it.tipo === 'eva' ? 'bold evc' : '');
    });
    h += `</tr>`;
  });
  return h + `</tbody></table></div>`;
}

/* ---------- Resumen: puntos por dimensión, promedio final y situación ---------- */
/* ---------- promedio anual (lógica pura) ---------- */
const BOLSEP = '|';
function courseKey(k) {
  return [parseInt(k.grado, 10) || normName(k.grado), normName(k.paralelo), normName(k.nivel), String(k.anio || ''), normName(k.area)].join(BOLSEP);
}
function findBoletinRow(rows, s) {
  const code = x => String(x || '').trim();
  if (code(s.rude)) { const m = rows.find(r => code(r.r) && code(r.r) === code(s.rude)); if (m) return m; }
  const n = normName(s.name), tok = x => normName(x).split(' ').sort().join(' ');
  return rows.find(r => normName(r.n) === n) || rows.find(r => tok(r.n) === tok(s.name)) || null;
}
/* Notas trimestrales de cada estudiante: del propio curso, de otro curso (otro trimestre) o de un boletín subido */
function annualData(c, d) {
  const key = courseKey(c), curT = parseInt(c.trimestre, 10) || 0;
  const src = { 1: null, 2: null, 3: null };
  for (const k of d.courses) {
    const t = parseInt(k.trimestre, 10) || 0;
    if (t >= 1 && t <= 3 && !src[t] && (k === c || courseKey(k) === key) && !isPristine(k)) src[t] = { live: k };
  }
  for (const b of (c.bol || [])) if (b.tri >= 1 && b.tri <= 3 && !src[b.tri]) src[b.tri] = { bol: b };
  for (const b of (d.boletines || [])) if (b.tri >= 1 && b.tri <= 3 && !src[b.tri] && courseKey(b) === key) src[b.tri] = { bol: b };
  const rows = c.students.map(s => {
    const t = {};
    for (const T of [1, 2, 3]) {
      const sc = src[T];
      if (!sc) { t[T] = null; continue; }
      if (sc.live) {
        const st = sc.live === c ? s : sc.live.students.find(x => (x.rude && s.rude && x.rude === s.rude) || normName(x.name) === normName(s.name));
        t[T] = st && !st.retirado ? calcResumen(sc.live, st.id).total : null;
      } else { const m = findBoletinRow(sc.bol.rows, s); t[T] = m && !m.x ? m.t : null; }
    }
    const vals = [1, 2, 3].map(T => t[T]).filter(v => v !== null && v !== undefined);
    const avg = vals.length ? Math.round(vals.reduce((p, q) => p + q, 0) / vals.length) : null;
    const full = vals.length === 3;
    return { s, t, avg, full, ok: full ? avg >= 51 : null };
  });
  return { rows, src, curT };
}
/* estudiantes de un boletín que no se encontraron en el curso */
function unmatchedBoletin(c, b) { return b.rows.filter(r => !c.students.some(s => findBoletinRow([r], s))); }

let sumMode = 'tri';
function sumSwitch() {
  return `<div class="seg"><button type="button" class="${sumMode === 'tri' ? 'on' : ''}" data-act="sum-tri">Trimestre</button><button type="button" class="${sumMode === 'anual' ? 'on' : ''}" data-act="sum-anual">Promedio anual</button></div>`;
}
function viewAnual(c) {
  const A = annualData(c, db);
  const rows = A.rows;
  const ap = rows.filter(x => x.ok === true).length, rp = rows.filter(x => x.ok === false).length;
  const mine = (c.bol || []).concat((db.boletines || []).filter(b => courseKey(b) === courseKey(c)));
  const chips = [1, 2, 3].map(T => {
    const sc = A.src[T];
    if (!sc) return `<span class="chip miss">${T}T: falta</span>`;
    return sc.live ? `<span class="chip ok">${T}T: curso en la app</span>`
      : `<span class="chip ok">${T}T: boletín (${sc.bol.rows.length}) <button type="button" class="x" data-act="del-bol:${sc.bol.id}" title="Quitar">✕</button></span>`;
  }).join('');
  let h = `<div class="toolbar">${sumSwitch()}<span class="stat"><b class="ok-t">Aprobados: ${ap}</b> · <b class="no-t">Reprobados: ${rp}</b></span><span class="chips">${chips}</span><span class="grow"></span><button class="btn sec" data-act="upload-bol">Subir boletines (.xlsx)</button></div>`;
  if (mine.length === 0 && !rows.some(x => x.t[1] !== null || x.t[2] !== null)) h += `<div class="stat hint" style="padding:6px 12px">Sube los boletines del 1er y 2do trimestre (.xlsx) para calcular el promedio anual. El trimestre actual se toma de este curso.</div>`;
  h += `<div class="grid-wrap"><table class="grid sum-view"><thead><tr><th class="c-n corner">N°</th><th class="c-name corner">APELLIDOS Y NOMBRES</th>
    <th class="sumh b-ser">1er<br>TRIM.</th><th class="sumh b-saber">2do<br>TRIM.</th><th class="sumh b-hacer">3er<br>TRIM.</th><th class="sumh tot">PROMEDIO<br>ANUAL</th><th class="sumh sit">SITUACIÓN<br>ANUAL</th></tr></thead><tbody>`;
  rows.forEach(({ s, t, avg, full, ok }, k) => {
    const f = v => v === null || v === undefined ? '' : v, lowc = v => v !== null && v !== undefined && v < 51 ? ' low' : '';
    h += `<tr class="${s.retirado ? 'retirado' : s.id === activeSid ? 'active' : ''}">${rowHead(c, s, k)}`;
    if (s.retirado) h += `<td colspan="5" class="rt">RETIRADO</td>`;
    else h += `<td class="${lowc(t[1])}">${f(t[1])}</td><td class="${lowc(t[2])}">${f(t[2])}</td><td class="${lowc(t[3])}">${f(t[3])}</td>
      <td class="tot${lowc(avg)}">${f(avg)}${avg !== null && !full ? '<small>*</small>' : ''}</td>
      <td class="sit ${ok === null ? '' : ok ? 'ok' : 'no'}">${ok === null ? (avg === null ? '' : 'INCOMPLETO') : ok ? 'APROBADO' : 'REPROBADO'}</td>`;
    h += `</tr>`;
  });
  return h + `</tbody></table></div>`;
}
async function importBoletines(files) {
  const c = C(); let msg = [];
  c.bol = c.bol || [];
  for (const file of files) {
    try {
      const b = await Importer.parseBoletin(await file.arrayBuffer());
      if (b.tri < 1 || b.tri > 3) throw new Error('trimestre no válido');
      b.id = uid(); b.file = file.name;
      c.bol = c.bol.filter(x => x.tri !== b.tri);
      c.bol.push(b);
      db.boletines = (db.boletines || []).filter(x => !(x.tri === b.tri && courseKey(x) === courseKey(b)));
      const same = courseKey(b) === courseKey(c), un = same ? unmatchedBoletin(c, b).length : 0;
      msg.push(`${b.tri}T: ${b.rows.length} estudiantes` + (!same ? ' (de otro curso: ' + [b.grado + b.paralelo, b.nivel].join(' ') + ')' : un ? ` · ${un} sin coincidir` : ''));
    } catch (e) { msg.push(`${file.name}: ${e.message || e}`); }
  }
  save(c); render(); toast(msg.join(' · '));
}
function annualOf(c, s) {   // fila del promedio anual del estudiante, o null si el Resumen está oculto en la consulta
  if (db.pubResumen === false) return null;
  return annualData(c, db).rows.find(r => r.s.id === s.id) || null;
}
function viewResumen() {
  const c = C(); sortItems(c);
  if (!c.students.length) return noStudents();
  if (sumMode === 'anual') return viewAnual(c);
  const rows = c.students.map(s => ({ s, r: s.retirado ? null : calcResumen(c, s.id) }));
  const ap = rows.filter(x => x.r && x.r.ok === true).length, rp = rows.filter(x => x.r && x.r.ok === false).length;
  let h = `<div class="toolbar">${sumSwitch()}<span class="stat"><b class="ok-t">Aprobados: ${ap}</b> · <b class="no-t">Reprobados: ${rp}</b></span><span class="grow stat hint">Aprobado desde 51</span><button class="btn sec" data-act="export-boletin">Generar boletín (.xlsx)</button></div>`;
  h += `<div class="grid-wrap"><table class="grid sum-view"><thead><tr><th class="c-n corner">N°</th><th class="c-name corner">APELLIDOS Y NOMBRES</th>
    <th class="sumh b-ser">SER<br><small>10</small></th><th class="sumh b-saber">SABER<br><small>45</small></th><th class="sumh b-hacer">HACER<br><small>40</small></th>
    <th class="sumh b-auto">AUTO<br><small>5</small></th><th class="sumh b-extra">EXTRA</th><th class="sumh tot">PROMEDIO<br>FINAL</th><th class="sumh sit">SITUACIÓN<br>TRIMESTRAL</th></tr></thead><tbody>`;
  rows.forEach(({ s, r }, k) => {
    const ret = s.retirado, f = v => v === null || v === undefined ? '' : v;
    h += `<tr class="${ret ? 'retirado' : s.id === activeSid ? 'active' : ''}">${rowHead(c, s, k)}`;
    if (ret) h += `<td colspan="7" class="rt">RETIRADO</td>`;
    else h += `<td>${f(r.ser)}</td><td>${f(r.saber)}</td><td>${f(r.hacer)}</td><td>${f(r.auto)}</td><td>${f(r.extra)}</td><td class="tot ${r.total !== null && r.total <= 50 ? 'low' : ''}">${f(r.total)}</td>
      <td class="sit ${r.ok === null ? '' : r.ok ? 'ok' : 'no'}">${r.ok === null ? '' : r.ok ? 'APROBADO' : 'REPROBADO'}</td>`;
    h += `</tr>`;
  });
  return h + `</tbody></table></div>`;
}

function viewEstudiantes() {
  const c = C();
  let h = `<div class="toolbar"><button class="btn" data-act="add-student">+ Estudiante</button>
    <button class="btn sec" data-act="paste-students">Pegar lista</button><button class="btn sec" data-act="paste-codes">Pegar códigos RUDE / C.I.</button></div><div class="list">`;
  if (!c.students.length) h += `<div class="empty">Agrega estudiantes uno por uno, o usa <b>Pegar lista</b> para copiar la columna de nombres desde Excel o Word.</div>`;
  c.students.forEach((s, k) => {
    h += `<div class="stu ${s.retirado ? 'ret' : s.id === activeSid ? 'active' : ''}" ${s.retirado ? '' : `data-sid="${s.id}"`}><span class="n">${k + 1}</span><span class="nm">${esc(s.name)}${s.retirado ? ' <b>(R)</b>' : ''}${s.rude || s.ci ? '' : ' <small class="nocode">sin código</small>'}</span><button data-edit="${s.id}">Editar</button></div>`;
  });
  return h + `</div>`;
}

/* ---------- acciones ---------- */
function addDateDialog() {
  openDlg(`<h3>Nueva fecha de clase</h3>
    <label>Fecha<input type="date" id="dv" value="${todayISO()}"></label>
    <div class="actions"><button type="button" class="btn sec" id="cx">Cancelar</button><button class="btn" id="ok">Agregar</button></div>`,
    f => {
      f.querySelector('#cx').onclick = closeDlg;
      f.querySelector('#ok').onclick = doAdd;
    }, doAdd);
  function doAdd() {
    const v = $('#dv').value; if (!v) return;
    const c = C();
    if (c.dates.some(d => d.date === v)) { toast('Esa fecha ya existe'); return; }
    const nd = { id: uid(), date: v };
    c.dates.push(nd);
    c.students.forEach(st => { if (!st.retirado) (c.att[st.id] = c.att[st.id] || {})[nd.id] = true; });
    save(); closeDlg(); render();
  }
}
function editDateDialog(did) {
  const c = C(), d = c.dates.find(x => x.id === did); if (!d) return;
  openDlg(`<h3>${esc(dateLabel(d.date))}</h3>
    <label>Fecha<input type="date" id="dv" value="${d.date}"></label>
    <div class="actions"><button type="button" class="btn sec" id="all">Todos presentes</button><button type="button" class="btn sec" id="none">Limpiar</button></div>
    <div class="actions"><button type="button" class="btn danger" id="del">Eliminar fecha</button><button type="button" class="btn sec" id="cx">Cancelar</button><button class="btn" id="ok">Guardar</button></div>`,
    f => {
      f.querySelector('#cx').onclick = closeDlg;
      f.querySelector('#all').onclick = () => {
        c.students.forEach(s => { if (!s.retirado) { (c.att[s.id] = c.att[s.id] || {})[d.id] = true; } });
        save(); closeDlg(); render(); toast('Todos marcados como presentes');
      };
      f.querySelector('#none').onclick = () => {
        c.students.forEach(s => { if (c.att[s.id]) delete c.att[s.id][d.id]; });
        save(); closeDlg(); render();
      };
      f.querySelector('#del').onclick = () => {
        if (!confirm('¿Eliminar esta fecha y sus asistencias?')) return;
        c.dates = c.dates.filter(x => x.id !== d.id);
        Object.values(c.att).forEach(m => delete m[d.id]);
        save(); closeDlg(); render();
      };
      f.querySelector('#ok').onclick = doSave;
    }, doSave);
  function doSave() {
    const v = $('#dv').value; if (!v) return;
    if (c.dates.some(x => x.date === v && x.id !== d.id)) { toast('Esa fecha ya existe'); return; }
    d.date = v;
    save(); closeDlg(); render();
  }
}

function startObs(sid) {
  const td = $(`#main td[data-obs="${sid}"]`);
  if (!td) return;
  closeDlg();
  const c = C(), cur = (c.obs && c.obs[sid]) || '';
  td.innerHTML = `<textarea class="obs-in" rows="2" maxlength="300" placeholder="Observaciones"></textarea>`;
  const ta = td.firstChild; ta.value = cur;
  let done = false;
  const finish = cancel => {
    if (done) return; done = true;
    if (!cancel) {
      const v = ta.value.trim();
      if (v !== cur) { c.obs = c.obs || {}; if (v) c.obs[sid] = v; else delete c.obs[sid]; save(); }
    }
    render();
  };
  ta.onkeydown = e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(true); }
  };
  ta.onblur = () => finish();
  ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
}
function hiddenDialog() {
  const c = C();
  const list = c.items.filter(x => isHid(c, x.id));
  if (!list.length) { toast('No hay actividades ocultas'); return; }
  openDlg(`<h3>Actividades ocultas</h3>
    <div class="hid-list">${list.map(x => `<div class="hid-row"><span>${esc(itemLabel(x))}</span><button type="button" class="btn sec" data-show="${x.id}">Mostrar</button></div>`).join('')}</div>
    <div class="actions"><button type="button" class="btn sec" id="cx">Cerrar</button><button type="button" class="btn" id="all">Mostrar todas</button></div>`,
    f => {
      f.querySelector('#cx').onclick = closeDlg;
      f.querySelector('#all').onclick = () => { c.hid = []; save(); closeDlg(); render(); };
      f.querySelectorAll('[data-show]').forEach(b => b.onclick = () => {
        c.hid = (c.hid || []).filter(id => id !== b.dataset.show); save(); render();
        if (c.items.some(x => isHid(c, x.id))) hiddenDialog(); else closeDlg();
      });
    });
}
function readImage(file, max) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onerror = rej;
    fr.onload = () => {
      const im = new Image();
      im.onerror = rej;
      im.onload = () => {
        const k = Math.min(1, max / Math.max(im.width, im.height));
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(im.width * k)); cv.height = Math.max(1, Math.round(im.height * k));
        const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
        g.drawImage(im, 0, 0, cv.width, cv.height);
        res(cv.toDataURL('image/jpeg', 0.7));
      };
      im.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}
function imgView(iid) {
  const it = C().items.find(x => x.id === iid); if (!it || !it.img) return;
  openDlg(`<h3>${esc(it.name)}</h3><img class="img-big" src="${it.img}" alt="">
    <div class="actions"><button type="button" class="btn sec" id="ed">Editar actividad</button><button type="button" class="btn" id="cx">Cerrar</button></div>`,
    f => { f.querySelector('#cx').onclick = closeDlg; f.querySelector('#ed').onclick = () => { closeDlg(); itemDialog(iid); }; });
}
function itemDialog(iid) {
  const c = C(), it = iid ? c.items.find(x => x.id === iid) : null;
  const suggest = t => t === 'eva' ? 'EVALUACION' : `${t === 'inv' ? 'INVESTIGACION' : 'P'}${c.items.filter(x => x.tipo === t).length + 1}${t === 'inv' ? '' : '-'}`;
  const t0 = it ? it.tipo : 'prac';
  let img = (it && it.img) || '';
  openDlg(`<h3>${it ? 'Editar actividad' : 'Nueva actividad'}</h3>
    <label>Tipo<select id="it"><option value="prac" ${t0 === 'prac' ? 'selected' : ''}>Práctica</option><option value="inv" ${t0 === 'inv' ? 'selected' : ''}>Investigación</option><option value="eva" ${t0 === 'eva' ? 'selected' : ''}>Evaluación</option></select></label>
    <label>Dimensión<select id="idim">${DIMS.map(d => `<option value="${d.id}" ${(it ? itemDim(it) : 'hacer') === d.id ? 'selected' : ''}>${d.name[0] + d.name.slice(1).toLowerCase()} (${d.w} pts)</option>`).join('')}</select></label>
    <label>Nombre<input id="iv" value="${esc(it ? it.name : suggest(t0))}" maxlength="40" autocomplete="off"></label>
    <div class="img-edit"><span class="lbl">Imagen de la actividad (opcional)</span>
      <div class="img-row"><div class="img-prev" id="ip"></div>
        <div class="img-btns"><button type="button" class="btn sec" id="ipick">Elegir imagen</button><button type="button" class="btn sec" id="irm">Quitar</button></div></div>
      <input type="file" id="ifile" accept="image/*" hidden></div>
    ${it ? '<button type="button" class="btn sec" id="hide">Ocultar esta columna</button>' : ''}
    <div class="actions">${it ? '<button type="button" class="btn danger" id="del">Eliminar</button>' : ''}<button type="button" class="btn sec" id="cx">Cancelar</button><button class="btn" id="ok">Guardar</button></div>`,
    f => {
      f.querySelector('#cx').onclick = closeDlg;
      f.querySelector('#ok').onclick = doSave;
      const showImg = () => { f.querySelector('#ip').innerHTML = img ? `<img src="${img}" alt="">` : '<span>Sin imagen</span>'; f.querySelector('#irm').disabled = !img; };
      showImg();
      f.querySelector('#ipick').onclick = () => f.querySelector('#ifile').click();
      f.querySelector('#irm').onclick = () => { img = ''; showImg(); };
      f.querySelector('#ifile').onchange = async e => {
        const file = e.target.files[0]; e.target.value = ''; if (!file) return;
        try { img = await readImage(file, 240); showImg(); } catch (err) { toast('No se pudo leer la imagen'); }
      };
      if (!it) {   // al cambiar el tipo se actualiza el nombre sugerido, salvo que ya lo hayas escrito tú
        let last = suggest(t0);
        f.querySelector('#it').onchange = e => {
          const inp = f.querySelector('#iv');
          if (inp.value === last) { last = suggest(e.target.value); inp.value = last; }
          if (e.target.value === 'eva') f.querySelector('#idim').value = 'saber';
        };
      }
      const hb = f.querySelector('#hide');
      if (hb) hb.onclick = () => { c.hid = (c.hid || []).concat(it.id); save(); closeDlg(); render(); toast('Columna oculta · Acciones → Actividades ocultas'); };
      const del = f.querySelector('#del');
      if (del) del.onclick = () => {
        if (!confirm('¿Eliminar esta actividad y sus notas?')) return;
        c.items = c.items.filter(x => x.id !== it.id);
        Object.values(c.grades).forEach(m => delete m[it.id]);
        save(); closeDlg(); render();
      };
      setTimeout(() => { const i = f.querySelector('#iv'); i.focus(); i.select(); }, 50);
    }, doSave);
  function doSave() {
    const name = $('#iv').value.trim(); if (!name) return;
    const tp = $('#it').value;
    const dim = $('#idim').value;
    if (it) { it.name = name; it.tipo = tp; it.dim = dim; if (img) it.img = img; else delete it.img; }
    else c.items.push(img ? { id: uid(), name, tipo: tp, dim, img } : { id: uid(), name, tipo: tp, dim });
    sortItems(c);
    save(); closeDlg(); render();
  }
}

function gradeDialog(sid, iid) {
  const c = C(), s = c.students.find(x => x.id === sid), it = colById(c, iid);
  if (!s || !it) return;
  const cur = (c.grades[sid] && c.grades[sid][iid]) ?? '';
  activeSid = sid;
  render();
  openDlg(`<div class="gb-top"><span class="who">${c.students.indexOf(s) + 1} · ${esc(s.name)}</span><small>${esc(itemLabel(it))}</small>
      <label class="adv"><input type="checkbox" id="adv" ${db.advance ? 'checked' : ''}> Siguiente</label><button type="button" class="gb-x" id="cx" aria-label="Cerrar">✕</button></div>
    <div class="gb-row"><div class="quick gq">${(it.quick || QUICK).map(v => `<button type="button" data-v="${v}" class="${v === String(cur) ? 'sel' : ''}">${v}</button>`).join('')}</div>
    <button type="button" class="btn sec" id="clr" aria-label="Borrar nota">⌫</button></div>
    <div class="gb-hint">Para escribir otra nota: doble toque en la celda</div>`,
    f => {
      f.querySelector('#cx').onclick = closeDlg;
      f.querySelectorAll('.quick button').forEach(b => b.onclick = () => commit(b.dataset.v));
      f.querySelector('#clr').onclick = () => commit('');
    }, null, true);
  scrollToActive();
  function commit(v) {
    db.advance = $('#adv').checked;
    c.grades[sid] = c.grades[sid] || {};
    if (v === '') delete c.grades[sid][iid]; else c.grades[sid][iid] = clampG(iid, v);
    save(); render();
    if (db.advance) {
      const idx = c.students.findIndex(x => x.id === sid);
      const next = c.students.slice(idx + 1).find(x => !x.retirado);
      if (next) { gradeDialog(next.id, iid); return; }
      toast('Fin de la lista');
    }
    closeDlg();
  }
}

/* ---------- escribir la nota directamente en la celda (doble toque) ---------- */
let lastTap = { key: '', t: 0 };
let lastAtt = { key: '', t: 0, prev: undefined };
function startEdit(sid, iid, initial) {
  const td = $(`#main td[data-g="${sid}|${iid}"]`);
  if (!td) return;
  closeDlg();
  const c = C();
  activeSid = sid; anchor = { sid, col: iid };
  const cur = (c.grades[sid] && c.grades[sid][iid]) ?? '';
  td.innerHTML = `<input class="cell-in" value="${esc(initial !== undefined ? initial : cur)}" maxlength="8" autocomplete="off" enterkeyhint="next">`;
  const inp = td.firstChild;
  let done = false;
  const finish = (move) => {
    if (done) return; done = true;
    const v = clampG(iid, inp.value.trim());
    if (v !== String(cur)) {
      c.grades[sid] = c.grades[sid] || {};
      if (v === '') delete c.grades[sid][iid]; else c.grades[sid][iid] = v;
      save();
    }
    if (move) {
      const idx = c.students.findIndex(x => x.id === sid);
      const next = move > 0 ? c.students.slice(idx + 1).find(x => !x.retirado) : c.students.slice(0, idx).reverse().find(x => !x.retirado);
      if (next) { activeSid = next.id; anchor = { sid: next.id, col: iid }; render(); startEdit(next.id, iid); scrollToCell(); return; }
      if (move > 0) toast('Fin de la lista');
    }
    render(); scrollToCell();
  };
  inp.onkeydown = e => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); finish(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); finish(-1); }
    else if (e.key === 'Escape') { done = true; render(); }
  };
  inp.onblur = () => finish(false);
  inp.focus(); if (initial !== undefined) inp.setSelectionRange(inp.value.length, inp.value.length); else inp.select();
}

/* ---------- asistencia: elegir L / B con doble toque ---------- */
function attChooser(sid, did) {
  const c = C(), s = c.students.find(x => x.id === sid), d = c.dates.find(x => x.id === did);
  if (!s || !d) return;
  const cur = c.att[sid] && c.att[sid][did];
  activeSid = sid; render();
  const opts = [['F', 'F', 'Falta'], ['L', 'L', 'Licencia'], ['A', 'A', 'Atraso'], ['B', 'B', 'Banda'], ['✓', '✓', 'Presente'], ['', '⌫', 'Borrar']];
  openDlg(`<div class="gb-top"><span class="who">${c.students.indexOf(s) + 1} · ${esc(s.name)}</span><small>${esc(dateLabel(d.date))}</small><span class="grow"></span><button type="button" class="gb-x" id="cx" aria-label="Cerrar">✕</button></div>
    <div class="gb-row"><div class="quick att-q">${opts.map(([v, g, t]) => `<button type="button" data-v="${v}" class="${(v === '✓' ? cur === true : v === cur) ? 'sel' : ''}"><b>${g}</b><small>${t}</small></button>`).join('')}</div></div>`,
    f => {
      f.querySelector('#cx').onclick = closeDlg;
      f.querySelectorAll('.quick button').forEach(b => b.onclick = () => {
        const v = b.dataset.v;
        setAtt(c, sid, did, v === '✓' ? true : v);
        save(); render(); closeDlg();
      });
    }, null, true);
  scrollToActive();
}

/* ---------- ordenar columnas ---------- */
function reorderDialog(kind) {
  const c = C();
  let arr = kind === 'dates' ? c.dates : notasOrder(c);
  const label = x => kind === 'dates' ? dateLabel(x.date) : itemLabel(x) + ' · ' + (TIPO_NAME[x.tipo] || 'Práctica') + (isHid(c, x.id) ? ' (oculta)' : '');
  const sync = () => { if (kind !== 'items') return; c.items = arr.slice(); sortItems(c); arr = notasOrder(c); };
  let hl = -1;
  openDlg(`<h3>${kind === 'dates' ? 'Ordenar fechas' : 'Ordenar actividades'}</h3>
    <div class="stat">Mueve cada columna con las flechas: ⤒ al inicio · ▲ una antes · ▼ una después · ⤓ al final.</div>
    <div class="ro-list" id="rol"></div>
    <div class="actions">${kind === 'dates' ? '<button type="button" class="btn sec" id="rbd">Ordenar por fecha</button>' : ''}<button type="button" class="btn" id="cx">Listo</button></div>`,
    f => {
      f.querySelector('#cx').onclick = closeDlg;
      const bd = f.querySelector('#rbd');
      if (bd) bd.onclick = () => { arr.sort((a, b) => a.date.localeCompare(b.date)); hl = -1; save(); render(); draw(); toast('Ordenadas de la más antigua a la más reciente'); };
      f.querySelector('#rol').onclick = e => {
        const b = e.target.closest('button[data-m]'); if (!b) return;
        const i = Number(b.closest('.ro-row').dataset.i);
        const j = { top: 0, up: i - 1, down: i + 1, bot: arr.length - 1 }[b.dataset.m];
        if (j < 0 || j >= arr.length || j === i) return;
        const [x] = arr.splice(i, 1); arr.splice(j, 0, x);
        hl = j; sync(); if (kind === 'items') hl = arr.indexOf(x); save(); render(); draw();
      };
      draw();
    });
  function draw() {
    const box = $('#rol'), top = box.scrollTop;
    box.innerHTML = arr.map((x, i) => `<div class="ro-row ${i === hl ? 'hl' : ''} " data-i="${i}"><span class="ro-n">${i + 1}</span><span class="ro-t">${esc(label(x))}</span>
      <button type="button" data-m="top" ${i === 0 ? 'disabled' : ''}>⤒</button><button type="button" data-m="up" ${i === 0 ? 'disabled' : ''}>▲</button>
      <button type="button" data-m="down" ${i === arr.length - 1 ? 'disabled' : ''}>▼</button><button type="button" data-m="bot" ${i === arr.length - 1 ? 'disabled' : ''}>⤓</button></div>`).join('') || '<div class="stat">No hay columnas.</div>';
    box.scrollTop = top;
    const row = box.querySelector('.ro-row.hl'); if (row) row.scrollIntoView({ block: 'nearest' });
  }
}

/* ---------- pegar desde Excel ---------- */
let anchor = null;          // última celda tocada: punto de partida por defecto del pegado
let pasteUndo = null;
const undoOpt = kind => pasteUndo && pasteUndo.kind === kind && pasteUndo.cid === db.current ? ['undo-paste', '↶ Deshacer pegado'] : null;
const undoBtn = kind => pasteUndo && pasteUndo.kind === kind && pasteUndo.cid === db.current ? '<button class="btn sec" data-act="undo-paste">↶ Deshacer pegado</button>' : '';
function undoPaste() {
  const u = pasteUndo; if (!u) return;
  const c = db.courses.find(x => x.id === u.cid); if (!c) return;
  if (u.kind === 'att') c.att = JSON.parse(u.snap); else c.grades = JSON.parse(u.snap);
  pasteUndo = null; save(c); render(); toast('Pegado deshecho');
}
function pasteGridDialog(kind, initial) {
  const c = C(), cols = kind === 'att' ? c.dates : c.items;
  if (!c.students.length) { toast('Primero agrega a los estudiantes'); return; }
  if (!cols.length) { toast(kind === 'att' ? 'Primero crea las fechas con + Fecha' : 'Primero crea las actividades con + Actividad'); return; }
  const colLabel = x => kind === 'att' ? dateLabel(x.date) : itemLabel(x);
  const sid0 = anchor && c.students.some(s => s.id === anchor.sid) ? anchor.sid : c.students[0].id;
  const col0 = anchor && cols.some(x => x.id === anchor.col) ? anchor.col : cols[0].id;
  openDlg(`<h3>Pegar desde Excel</h3>
    <div class="stat">En Excel selecciona las celdas, cópialas (Ctrl+C) y pégalas en el cuadro.${kind === 'att' ? ' Reconoce ✓, 1, Sí, P como presente; F falta; L licencia; A atraso; B banda; y 0 como ausente.' : ''}</div>
    <textarea id="pt" class="pt" placeholder="Pega aquí…"></textarea>
    <div class="row"><label>Empezar en el estudiante<select id="ps">${c.students.map((s, i) => `<option value="${s.id}" ${s.id === sid0 ? 'selected' : ''}>${i + 1} · ${esc(s.name)}</option>`).join('')}</select></label>
    <label>Y en la columna<select id="pc">${cols.map(x => `<option value="${x.id}" ${x.id === col0 ? 'selected' : ''}>${esc(colLabel(x))}</option>`).join('')}</select></label></div>
    <label class="chk"><input type="checkbox" id="p_lab"> Lo copiado incluye N° y nombres (se usan para ubicar a cada estudiante)</label>
    <label class="chk"><input type="checkbox" id="p_hdr"> La primera fila son títulos (se ignora)</label>
    <label class="chk"><input type="checkbox" id="p_clr"> Las celdas vacías borran lo que ya existe</label>
    <div class="stat pv" id="pv"></div>
    <div class="actions"><button type="button" class="btn sec" id="cx">Cancelar</button><button class="btn" id="ok" disabled>Pegar</button></div>`,
    f => {
      const q = id => f.querySelector(id);
      let plan = null;
      const opts = () => ({ header: q('#p_hdr').checked, labels: q('#p_lab').checked, clear: q('#p_clr').checked, startSid: q('#ps').value, startCol: q('#pc').value });
      const refresh = () => {
        const rows = parsePaste(q('#pt').value);
        if (!rows.length) { q('#pv').textContent = ''; q('#ok').disabled = true; plan = null; return; }
        plan = planPaste(c, kind, rows, opts());
        const m = [];
        if (plan.writes.length) m.push(`Se actualizarán ${plan.writes.length} celdas de ${plan.students} estudiantes${plan.replaced ? ` (reemplaza ${plan.replaced} existentes)` : ''}.`);
        else m.push('No hay cambios que pegar con estas opciones.');
        if (plan.byName) m.push(`Ubicados por nombre: ${plan.matched} de ${plan.rows}.`);
        if (plan.unmatched.length) m.push(`Sin coincidencia: ${plan.unmatched.slice(0, 3).join(', ')}${plan.unmatched.length > 3 ? ` y ${plan.unmatched.length - 3} más` : ''}.`);
        if (plan.retired) m.push(`${plan.retired} filas de estudiantes retirados se omiten.`);
        if (plan.overflow) m.push(`⚠ Sobran ${plan.overflow} columnas: agrega más ${kind === 'att' ? 'fechas' : 'actividades'} o empieza en una columna anterior.`);
        if (plan.unknown) m.push(`${plan.unknown} valores no reconocidos se omitieron.`);
        if (!plan.byName && plan.rows + c.students.findIndex(s => s.id === q('#ps').value) > c.students.length) m.push('⚠ Hay más filas que estudiantes desde ese punto.');
        q('#pv').innerHTML = m.map(esc).join('<br>');
        q('#ok').disabled = !plan.writes.length;
      };
      q('#pt').addEventListener('input', () => {
        const rows = parsePaste(q('#pt').value);
        q('#p_hdr').checked = looksLikeHeader(rows);
        q('#p_lab').checked = detectNameCol(rows.slice(looksLikeHeader(rows) ? 1 : 0)) >= 0;
        refresh();
      });
      f.querySelectorAll('select,input[type=checkbox]').forEach(el => el.addEventListener('change', refresh));
      q('#cx').onclick = closeDlg;
      q('#ok').onclick = () => {
        if (!plan || !plan.writes.length) return;
        pasteUndo = { cid: c.id, kind, snap: JSON.stringify(kind === 'att' ? c.att : c.grades) };
        plan.writes.forEach(w => {
          if (kind === 'att') {
            c.att[w.sid] = c.att[w.sid] || {};
            if (w.v) c.att[w.sid][w.col] = w.v; else delete c.att[w.sid][w.col];
          } else {
            c.grades[w.sid] = c.grades[w.sid] || {};
            if (w.v === '') delete c.grades[w.sid][w.col]; else c.grades[w.sid][w.col] = w.v;
          }
        });
        save(); closeDlg(); render(); toast(`Pegado: ${plan.writes.length} celdas`);
      };
      if (initial) { q('#pt').value = initial; q('#pt').dispatchEvent(new Event('input')); }
      else setTimeout(() => q('#pt').focus(), 60);
    });
}

function studentDialog(sid) {
  const c = C(), s = sid ? c.students.find(x => x.id === sid) : null;
  openDlg(`<h3>${s ? 'Editar estudiante' : 'Nuevo estudiante'}</h3>
    <label>Apellidos y nombres<input id="sn" value="${esc(s ? s.name : '')}" maxlength="80" autocomplete="off"></label>
    <label>Código RUDE<input id="srude" value="${esc(s ? s.rude || '' : '')}" maxlength="30" inputmode="numeric" autocomplete="off"></label>
    <label>Carnet de identidad (C.I.)<input id="sci" value="${esc(s ? s.ci || '' : '')}" maxlength="20" autocomplete="off"></label>
    ${s ? `<label style="flex-direction:row;align-items:center;gap:8px;font-size:14px;color:#333"><input type="checkbox" id="sr" style="width:auto" ${s.retirado ? 'checked' : ''}> Retirado</label>` : ''}
    <div class="actions">${s ? '<button type="button" class="btn danger" id="del">Eliminar</button>' : ''}<button type="button" class="btn sec" id="cx">Cancelar</button><button class="btn" id="ok">Guardar</button></div>`,
    f => {
      f.querySelector('#cx').onclick = closeDlg;
      f.querySelector('#ok').onclick = doSave;
      const del = f.querySelector('#del');
      if (del) del.onclick = () => {
        if (!confirm('¿Eliminar este estudiante y todos sus registros? (Si solo dejó el curso, márcalo como Retirado)')) return;
        c.students = c.students.filter(x => x.id !== s.id);
        delete c.att[s.id]; delete c.grades[s.id];
        save(); closeDlg(); render();
      };
      setTimeout(() => f.querySelector('#sn').focus(), 50);
    }, doSave);
  function doSave() {
    const name = $('#sn').value.trim(); if (!name) return;
    const rude = $('#srude').value.trim(), ci = $('#sci').value.trim();
    if (s) { s.name = name; s.retirado = $('#sr').checked; s.rude = rude; s.ci = ci; }
    else c.students.push({ id: uid(), name, retirado: false, rude, ci });
    save(); closeDlg(); render();
  }
}

/* ---------- códigos RUDE / C.I. ---------- */
function planCodes(c, text) {
  const byName = {}; c.students.forEach(s => { byName[normName(s.name).split(' ').sort().join(' ')] = s; });
  const out = { ok: [], miss: [] };
  text.split(/\r?\n/).forEach(l => {
    const parts = l.split('\t').map(p => p.trim()).filter(Boolean); if (!parts.length) return;
    const nm = parts.find(p => /[A-Za-zÁÉÍÓÚÑáéíóúñ]{2}/.test(p));
    const codes = parts.filter(p => p !== nm && /\d/.test(p) && !/^\d{1,3}$/.test(p));
    if (!nm || !codes.length) return;
    const s = byName[normName(nm.replace(/^\d+[\.\)\-]?\s+/, '')).split(' ').sort().join(' ')];
    if (!s) { out.miss.push(nm); return; }
    const upd = {};
    codes.forEach(p => { const d = p.replace(/\D/g, ''); if (d.length >= 12) upd.rude = p.replace(/\s+/g, ''); else upd.ci = p.replace(/\s+/g, ' ').trim(); });
    out.ok.push([s, upd]);
  });
  return out;
}
function pasteCodesDialog() {
  openDlg(`<h3>Pegar códigos RUDE / C.I.</h3>
    <div class="stat">Pega desde Excel las columnas: <b>nombre</b>, <b>RUDE</b> y/o <b>C.I.</b> (una por estudiante, en cualquier orden). Se reconoce al estudiante por su nombre; un número de 12 o más dígitos se toma como RUDE y uno más corto como C.I.</div>
    <textarea id="pl" placeholder="APOMA CARMEN NAYELI&#9;81980001201501234&#9;9876543"></textarea>
    <div class="actions"><button type="button" class="btn sec" id="cx">Cancelar</button><button type="button" class="btn" id="ok">Asignar</button></div>`,
    f => {
      f.querySelector('#cx').onclick = closeDlg;
      f.querySelector('#ok').onclick = () => {
        const p = planCodes(C(), $('#pl').value);
        p.ok.forEach(([s, u]) => Object.assign(s, u));
        if (p.ok.length) save();
        closeDlg(); render();
        toast(`${p.ok.length} asignados` + (p.miss.length ? ` · sin coincidir: ${p.miss.slice(0, 3).join(', ')}${p.miss.length > 3 ? '…' : ''}` : ''));
      };
      setTimeout(() => f.querySelector('#pl').focus(), 50);
    });
}

/* ---------- consulta para estudiantes (publica un resumen por código) ---------- */
const normCode = t => String(t || '').toUpperCase().replace(/\s+/g, '');
async function codeHash(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normCode(t)));
  return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
}
function buildPublic(c, s, imgIds, withRes) {
  const acts = notasOrder(c).map(it => {
    const v = c.grades[s.id] && c.grades[s.id][it.id];
    return { n: it.name, t: it.tipo, v: v === undefined ? '' : String(v), c: true, im: (imgIds && imgIds[it.id]) || '' };
  });
  const missing = acts.filter(a => a.c && a.v === '').length;
  const out = { name: s.name, curso: courseShort(c), tri: c.trimestre || '', area: c.area || '', prof: c.prof || '', anio: c.anio || '', acts, missing };
  if (withRes) out.res = { t: [1, 2, 3].map(T => (withRes.t[T] === undefined ? null : withRes.t[T])), avg: withRes.full ? withRes.avg : null, ok: withRes.ok };   // promedio anual (solo si están los 3 trimestres)
  return out;
}
async function publishConsulta() {
  if (!Sync.tr || !Sync.user) { toast('Primero inicia sesión con Google (☁)'); return; }
  const docs = {}, imgs = {}, byCourse = {};
  let sinCodigo = 0;
  for (const c of sortedCourses(db.courses)) {
    const imgIds = {};
    for (const it of c.items) if (it.img) { const id = await codeHash(`${Sync.user.uid}|${c.id}|${it.id}`); imgIds[it.id] = id; imgs[id] = it.img; }
    byCourse[c.id] = imgIds;
  }
  for (const c of sortedCourses(db.courses)) for (const s of c.students) {
    if (s.retirado) continue;
    const codes = [s.rude, s.ci].filter(x => x && String(x).trim());
    if (!codes.length) { sinCodigo++; continue; }
    const data = JSON.stringify(buildPublic(c, s, byCourse[c.id], annualOf(c, s)));
    for (const code of codes) docs[await codeHash(code)] = data;
  }
  const stale = (db.pubIds || []).filter(id => !(id in docs));
  const staleImgs = (db.pubImgIds || []).filter(id => !(id in imgs));
  toast('Publicando…');
  try {
    await Sync.tr.publish(Sync.user.uid, docs, stale, imgs, staleImgs);
    db.pubIds = Object.keys(docs); db.pubImgIds = Object.keys(imgs); persist();
    toast(`Publicado: ${Object.keys(docs).length} códigos` + (sinCodigo ? ` · ${sinCodigo} estudiantes sin código` : ''));
  } catch (e) { toast('No se pudo publicar: ' + (e && e.message || e)); }
}

/* Consulta para red local (sin internet): paquete .zip con la página, los datos y el servidor para Windows */
async function buildConsultaLocalData() {
  const docs = {}, imgs = {};
  let sinCodigo = 0;
  for (const c of sortedCourses(db.courses)) {
    const ids = {};
    for (const it of c.items) if (it.img) { const id = c.id + '_' + it.id; ids[it.id] = id; imgs[id] = it.img; }
    for (const s of c.students) {
      if (s.retirado) continue;
      const codes = [s.rude, s.ci].filter(x => x && String(x).trim());
      if (!codes.length) { sinCodigo++; continue; }
      const data = JSON.stringify(buildPublic(c, s, ids, annualOf(c, s)));
      for (const code of codes) docs[await codeHash(code)] = data;
    }
  }
  return { docs, imgs, sinCodigo, json: JSON.stringify({ docs, imgs }) };
}
async function exportConsultaLocal() {
  const { docs, sinCodigo } = await buildConsultaLocalData();
  const names = ['consulta-local.html', 'consulta-local.js', 'iniciar-consulta.bat', 'iniciar-consulta.ps1', 'LEEME-red-local.txt'];
  try {
    const files = [];
    for (const n of names) {
      const r = await fetch(n, { cache: 'no-cache' });
      if (!r.ok) throw new Error(n);
      files.push({ name: n, data: new Uint8Array(await r.arrayBuffer()) });
    }
    files.push({ name: 'datos.json', data: (await buildConsultaLocalData()).json });
    download(makeZip(files, 'application/zip'), `consulta-red-local-${todayISO()}.zip`);
    toast(`Paquete listo: ${Object.keys(docs).length} códigos` + (sinCodigo ? ` · ${sinCodigo} estudiantes sin código` : ''));
  } catch (e) { toast('No se pudo preparar el paquete: ' + (e && e.message || e)); }
}

/* ---- Carpeta de consulta vinculada: datos.json se actualiza solo al cambiar notas (Chrome/Edge en PC) ---- */
const LF = {
  db() { return new Promise((ok, no) => { const r = indexedDB.open('registro-consulta', 1); r.onupgradeneeded = () => r.result.createObjectStore('h'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); },
  async get() { try { const d = await this.db(); return await new Promise(ok => { const q = d.transaction('h').objectStore('h').get('dir'); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); } catch (e) { return null; } },
  async set(h) { const d = await this.db(); return new Promise(ok => { const t = d.transaction('h', 'readwrite'); h ? t.objectStore('h').put(h, 'dir') : t.objectStore('h').delete('dir'); t.oncomplete = ok; }); },
  last: '', timer: 0, handle: null,
  async write(force) {
    const h = this.handle || (this.handle = await this.get());
    if (!h) return false;
    if ((await h.queryPermission({ mode: 'readwrite' })) !== 'granted') return false;
    const { json } = await buildConsultaLocalData();
    if (!force && json === this.last) return true;
    const w = await (await h.getFileHandle('datos.json', { create: true })).createWritable();
    await w.write(json); await w.close();
    this.last = json; return true;
  },
  queue() { if (!this.handle) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.write().catch(e => console.log('WERR', e.message)), 2500); },
  async init() {
    if (!window.showDirectoryPicker) return;
    this.handle = await this.get();
    if (!this.handle) return;
    if ((await this.handle.queryPermission({ mode: 'readwrite' })) === 'granted') this.write().catch(e => console.log('WERR', e.message));
    else document.addEventListener('click', async function once() {   // el navegador exige un toque para reactivar el permiso
      document.removeEventListener('click', once);
      try { if ((await LF.handle.requestPermission({ mode: 'readwrite' })) === 'granted') { await LF.write(true); toast('Consulta local: carpeta reactivada'); } } catch (e) {}
    });
  },
};
async function linkConsultaFolder() {
  if (!window.showDirectoryPicker) { toast('Esta función requiere Chrome o Edge en la computadora'); return; }
  try {
    if (LF.handle && confirm('Ya hay una carpeta vinculada.\nAceptar: elegir otra carpeta.\nCancelar: dejar de actualizar automáticamente.')) { /* elegir otra */ }
    else if (LF.handle) { await LF.set(null); LF.handle = null; toast('Carpeta desvinculada'); return; }
    const h = await showDirectoryPicker({ mode: 'readwrite', id: 'consulta-local' });
    await LF.set(h); LF.handle = h; LF.last = '';
    await LF.write(true);
    toast('Carpeta vinculada: datos.json se actualizará solo');
  } catch (e) { if (e && e.name !== 'AbortError') toast('No se pudo vincular: ' + (e.message || e)); }
}

function toggleConsultaResumen() {
  db.pubResumen = db.pubResumen === false;   // alterna (por defecto está visible)
  save(null);
  toast(db.pubResumen ? 'Resumen VISIBLE en la consulta. Si usas internet, vuelve a publicar.' : 'Resumen OCULTO en la consulta. Si usas internet, vuelve a publicar.');
  const b = document.querySelector('#menu [data-act="consulta-resumen"]');
  if (b) b.textContent = (db.pubResumen === false ? 'Consulta: mostrar Resumen' : 'Consulta: ocultar Resumen');
}

function pasteDialog() {
  openDlg(`<h3>Pegar lista de estudiantes</h3>
    <div class="stat">Un estudiante por línea. Si pegas desde Excel con números de lista (1, 2, 3…), se ignoran automáticamente.</div>
    <textarea id="pl" placeholder="APOMA CARMEN NAYELI&#10;ACARAPI MAMANI JOSE MANUEL&#10;…"></textarea>
    <div class="actions"><button type="button" class="btn sec" id="cx">Cancelar</button><button type="button" class="btn" id="ok">Agregar</button></div>`,
    f => {
      f.querySelector('#cx').onclick = closeDlg;
      f.querySelector('#ok').onclick = () => {
        const c = C();
        const lines = $('#pl').value.split(/\r?\n/).map(l => {
          const parts = l.split('\t').map(p => p.trim()).filter(Boolean);
          const withLetters = parts.filter(p => /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(p));
          return (withLetters.sort((a, b) => b.length - a.length)[0] || '').replace(/^\d+[\.\)\-]?\s+/, '').trim();
        }).filter(Boolean);
        lines.forEach(name => c.students.push({ id: uid(), name, retirado: false }));
        save(); closeDlg(); render(); toast(`${lines.length} estudiantes agregados`);
      };
      setTimeout(() => f.querySelector('#pl').focus(), 50);
    });
}

/* ---------- datos generales (unidad, profesor, área, año): una vez para todos los cursos ---------- */
function genDefaults() {
  const s = db.settings;
  if (s && (s.unidad || s.prof || s.area || s.anio)) return { unidad: s.unidad || '', prof: s.prof || '', area: s.area || '', anio: s.anio || new Date().getFullYear() };
  const c = db.courses.find(x => x.unidad || x.prof || x.area);
  return c ? { unidad: c.unidad, prof: c.prof, area: c.area, anio: c.anio } : { unidad: '', prof: '', area: '', anio: new Date().getFullYear() };
}
function generalDialog(first) {
  const g = genDefaults();
  if (first && !g.unidad && !g.area) { g.unidad = 'LOS ANDES MAÑANA'; g.area = 'COMPUTACION'; }
  const f = (id, label, v) => `<label>${label}<input id="${id}" value="${esc(v)}" autocomplete="off"></label>`;
  openDlg(`<h3>${first ? 'Configuración inicial' : 'Datos generales'}</h3>
    <div class="stat">Se aplican a todos tus cursos, los que ya tienes y los nuevos que crees.</div>
    ${f('g_unidad', 'Unidad', g.unidad)}${f('g_prof', 'Profesor(a)', g.prof)}${f('g_area', 'Área', g.area)}${f('g_anio', 'Año', g.anio)}
    <div class="actions"><button type="button" class="btn sec" id="cx">${first ? 'Después' : 'Cancelar'}</button><button class="btn" id="ok">Guardar</button></div>`,
    form => {
      form.querySelector('#cx').onclick = () => { if (first && !db.settings) { db.settings = { asked: true }; persist(); } closeDlg(); };
      form.querySelector('#ok').onclick = doSave;
    }, doSave);
  function doSave() {
    const v = { unidad: $('#g_unidad').value.trim(), prof: $('#g_prof').value.trim(), area: $('#g_area').value.trim(), anio: Number($('#g_anio').value) || g.anio };
    db.settings = v;
    const now = Date.now();
    db.courses.forEach(c => { Object.assign(c, v); if (!isPristine(c)) c.updatedAt = now; });
    save(null); Sync.queue(); closeDlg(); render(); toast('Datos generales guardados');
  }
}

function courseDialog(isNew) {
  const c = isNew ? newCourse(genDefaults()) : C();
  const sel = (id, label, opts, cur) => {
    const list = cur && !opts.includes(cur) ? [cur, ...opts] : opts;
    return `<label>${label}<select id="${id}"><option value="">—</option>${list.map(o => `<option ${o === cur ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  };
  const f = (id, label, v, ph) => `<label>${label}<input id="${id}" value="${esc(v)}" placeholder="${esc(ph || '')}" autocomplete="off"></label>`;
  openDlg(`<h3>${isNew ? 'Nuevo curso' : 'Datos del curso'}</h3>
    <div class="row">${sel('c_grado', 'Grado', ['1°', '2°', '3°', '4°', '5°', '6°'], c.grado)}${sel('c_par', 'Paralelo', ['A', 'B', 'C', 'D'], c.paralelo)}</div>
    ${sel('c_nivel', 'Nivel', ['Primaria', 'Secundaria'], c.nivel)}
    <label>Trimestre<select id="c_tri">${TRIMESTRES.map(t => `<option ${t === c.trimestre ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <div class="actions"><button type="button" class="btn sec" id="cx">Cancelar</button><button class="btn" id="ok">Guardar</button></div>`,
    form => {
      form.querySelector('#cx').onclick = closeDlg;
      form.querySelector('#ok').onclick = doSave;
    }, doSave);
  function doSave() {
    c.grado = $('#c_grado').value.trim(); c.paralelo = $('#c_par').value.trim(); c.nivel = $('#c_nivel').value.trim();
    c.trimestre = $('#c_tri').value;
    if (isNew) {
      db.courses = db.courses.filter(x => x.updatedAt || !isPristine(x));   // quita el curso vacío de fábrica
      db.courses.push(c); db.current = c.id;
    }
    save(); closeDlg(); render();
  }
}

/* ---------- importar una planilla de Excel (.xlsx) ---------- */
async function startImportXlsx(file) {
  let sheets;
  try {
    sheets = await Importer.parseWorkbook(await file.arrayBuffer(), { attMark, year: genDefaults().anio });
  } catch (e) { toast('No se pudo leer el archivo: ' + (e.message || e)); return; }
  if (!sheets.length) { toast('No encontré una planilla con la columna "APELLIDOS Y NOMBRES"'); return; }
  importDialog(sheets);
}
const TRI_FROM = n => TRIMESTRES[Math.min(2, Math.max(0, (parseInt(n, 10) || 1) - 1))];
function importDialog(sheets) {
  const g = genDefaults(), hasGeneral = !!(g.unidad || g.prof || g.area);
  const key = (i) => [i.grado, i.paralelo, i.nivel, TRI_FROM(i.trimestre), i.anio || g.anio].join('|');
  const existing = sh => db.courses.find(c => !isPristine(c) && [c.grado, c.paralelo, c.nivel, c.trimestre, c.anio].join('|') === key(sh.info));
  const title = sh => [courseShort(Object.assign(newCourse(), sh.info, { trimestre: TRI_FROM(sh.info.trimestre) }))].join('');
  const first = sheets[0].info;
  openDlg(`<h3>Importar desde Excel</h3>
    ${sheets.map((sh, i) => `<div class="imp-card"><b>${esc(title(sh))}</b> <span class="stat">(hoja ${esc(sh.sheet)})</span>
      <div class="stat">${sh.students.length} estudiantes (${sh.students.filter(x => x.retirado).length} retirados) · ${sh.dates.length} fechas · ${sh.items.length} actividades<br>${sh.att.length} marcas de asistencia · ${sh.grades.length} notas</div>
      ${sh.warnings.map(w => `<div class="stat">⚠ ${esc(w)}</div>`).join('')}
      ${existing(sh) ? `<label>Ya tienes este curso<select data-imp="${i}"><option value="new">Crear otro curso</option><option value="replace">Reemplazar el curso existente</option></select></label>` : ''}</div>`).join('')}
    <div class="stat">Datos del archivo: ${[first.unidad, first.prof, first.area, first.anio].filter(Boolean).map(esc).join(' · ') || 'sin datos generales'}</div>
    <label class="chk"><input type="checkbox" id="imp_gen" ${hasGeneral ? '' : 'checked'}> Usar estos datos (unidad, profesor, área, año) como Datos generales de toda la app</label>
    <div class="actions"><button type="button" class="btn sec" id="cx">Cancelar</button><button class="btn" id="ok">Importar</button></div>`,
    f => {
      f.querySelector('#cx').onclick = closeDlg;
      f.querySelector('#ok').onclick = () => {
        const useFile = f.querySelector('#imp_gen').checked || !hasGeneral;
        const now = Date.now();
        if (useFile && (first.unidad || first.prof || first.area)) {
          db.settings = { unidad: first.unidad, prof: first.prof, area: first.area, anio: first.anio || g.anio };
          db.courses.forEach(c => { Object.assign(c, db.settings); if (!isPristine(c)) c.updatedAt = now; });
        }
        const gen = db.settings && (db.settings.unidad || db.settings.area) ? genDefaults() : { unidad: first.unidad, prof: first.prof, area: first.area, anio: first.anio || g.anio };
        let last = null;
        sheets.forEach((sh, i) => {
          const mode = (f.querySelector(`select[data-imp="${i}"]`) || {}).value;
          const old = mode === 'replace' ? existing(sh) : null;
          const c = newCourse({ unidad: gen.unidad, prof: gen.prof, area: gen.area, anio: sh.info.anio || gen.anio, grado: sh.info.grado, paralelo: sh.info.paralelo, nivel: sh.info.nivel, trimestre: TRI_FROM(sh.info.trimestre) });
          c.students = sh.students.map(x => ({ id: uid(), name: x.name, retirado: x.retirado, rude: x.rude || '', ci: x.ci || '' }));
          c.dates = sh.dates.map(x => ({ id: uid(), date: x.date }));
          c.items = sh.items.map(x => ({ id: uid(), name: x.name, tipo: x.tipo, dim: x.dim }));
          sh.att.forEach(a => { (c.att[c.students[a.s].id] = c.att[c.students[a.s].id] || {})[c.dates[a.d].id] = a.v; });
          sh.grades.forEach(a => { (c.grades[c.students[a.s].id] = c.grades[c.students[a.s].id] || {})[c.items[a.i].id] = a.v; });
          (sh.direct || []).forEach(a => { (c.grades[c.students[a.s].id] = c.grades[c.students[a.s].id] || {})[a.k] = a.v; });
          sh.students.forEach((x, k) => { if (x.obs) c.obs[c.students[k].id] = x.obs; });
          sortItems(c);
          c.updatedAt = now;
          if (old) { c.id = old.id; db.courses[db.courses.indexOf(old)] = c; }
          else { db.courses = db.courses.filter(x => x.updatedAt || !isPristine(x)); db.courses.push(c); }
          last = c;
        });
        if (last) db.current = last.id;
        persist(); Sync.queue(); closeDlg(); render();
        toast(`Importado: ${sheets.length} ${sheets.length === 1 ? 'curso' : 'cursos'}`);
      };
    });
}

function doExportXlsx() {
  download(buildXlsx(sortedCourses(db.courses)), `registro-escolar-${todayISO()}.xlsx`);
  toast('Excel exportado (todos los cursos, una hoja por curso)');
}
function doExportBoletin() {
  const c = db.courses.find(x => x.id === db.current);
  if (!c) return toast('Primero crea un curso');
  if (c.students.length > 40) toast('El boletín admite 40 estudiantes: se exportan los primeros 40');
  const nm = [sheetName(c), c.area, c.trimestre].filter(Boolean).join(' ').replace(/[^\w\sáéíóúñÁÉÍÓÚÑ°-]/g, '').trim().replace(/\s+/g, '_');
  download(buildBoletin(c, db.courses), `Boletin_${nm || 'curso'}.xlsx`);
  toast('Boletín generado desde el Resumen');
}
function doExportModelo() {
  const c = db.courses.find(x => x.id === db.current);
  if (!c) return toast('Primero crea un curso');
  const { blob, warn } = buildModelo(c);
  const nm = [sheetName(c), c.area, c.trimestre].filter(Boolean).join(' ').replace(/[^\w\sáéíóúñÁÉÍÓÚÑ°-]/g, '').trim().replace(/\s+/g, '_');
  download(blob, `Registro_${nm || 'curso'}.xlsx`);
  toast(warn.length ? 'Registro generado. El modelo no admite todo: se recortó ' + warn.join(', ') : 'Registro generado en el modelo');
}
/* ---- Libretas (PDF, 3 por hoja oficio) ---- */
const LIB_DEF = { sie: '40730236', localidad: 'EL ALTO - CIUDAD EL ALTO', distrito: 'EL ALTO 1', departamento: 'LA PAZ', turno: 'MAÑANA', dependencia: 'FISCAL', campo: 'CIENCIA,TECNOLOGÍA Y PRODUCCIÓN', area: '' };
function libretaDialog() {
  const c = C(); if (!c) return toast('Primero crea un curso');
  const g = Object.assign({}, LIB_DEF, db.libreta || {});
  const f = (id, label, v, ph) => `<label>${label}<input id="${id}" value="${esc(v)}" placeholder="${esc(ph || '')}" autocomplete="off"></label>`;
  openDlg(`<h3>Libretas (PDF)</h3>
    <div class="row">${f('l_sie', 'Código SIE', g.sie)}${f('l_turno', 'Turno', g.turno)}</div>
    ${f('l_ue', 'Unidad educativa', g.unidad || c.unidad || '')}
    ${f('l_loc', 'Localidad', g.localidad)}
    <div class="row">${f('l_dis', 'Distrito escolar', g.distrito)}${f('l_dep', 'Departamento', g.departamento)}</div>
    ${f('l_dpd', 'Dependencia', g.dependencia)}
    ${f('l_campo', 'Campo de saberes y conocimientos', g.campo)}
    ${f('l_area', 'Área curricular (como se imprime)', g.area || (c.area || '').replace(/COMPUTACION/i, 'COMPUTACIÓN'), 'COMPUTACIÓN')}
    <label>Cursos<select id="l_cur"><option value="cur">Solo este curso (${esc(courseShort(c))})</option><option value="all">Todos los cursos (${db.courses.length})</option></select></label>
    <div class="stat hint" style="margin:4px 0 8px">Se usa el promedio anual y los trimestres. Hoja oficio vertical, 3 libretas por hoja.</div>
    <div class="actions"><button type="button" class="btn sec" id="cx">Cancelar</button><button class="btn" id="ok">Generar PDF</button></div>`,
    form => { form.querySelector('#cx').onclick = closeDlg; form.querySelector('#ok').onclick = go; }, go);
  function go() {
    const v = id => $('#' + id).value.trim();
    const cfg = { sie: v('l_sie'), turno: v('l_turno'), unidad: v('l_ue'), localidad: v('l_loc'), distrito: v('l_dis'), departamento: v('l_dep'), dependencia: v('l_dpd'), campo: v('l_campo'), area: v('l_area') };
    db.libreta = cfg; const all = $('#l_cur').value === 'all'; save(null); closeDlg();
    exportLibretas(all ? sortedCourses(db.courses) : [c], cfg);
  }
}
function exportLibretas(courses, cfg) {
  try {
    const B = buildLibretas(courses, cfg, db.courses);
    if (!B.list.length) return toast('No hay estudiantes para imprimir');
    const nm = courses.length === 1 ? [sheetName(courses[0]), courses[0].area].filter(Boolean).join(' ').replace(/[^\w\sáéíóúñÁÉÍÓÚÑ°-]/g, '').trim().replace(/\s+/g, '_') : 'todos_los_cursos';
    download(B.draw(), `Libretas_${nm}.pdf`);
    const inc = B.list.filter(x => x.avg === null).length;
    toast(`Libretas listas: ${B.list.length} estudiantes · ${Math.ceil(B.list.length / 3)} hojas` + (inc ? ` · ${inc} sin promedio anual (falta algún trimestre)` : ''));
  } catch (e) { toast('No se pudo generar el PDF: ' + (e && e.message || e)); }
}
function doExportJson() {
  download(new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' }), `copia-registro-${todayISO()}.json`);
  toast('Copia de seguridad descargada');
}
function doImportJson(file) {
  const r = new FileReader();
  r.onload = () => {
    try {
      const d = JSON.parse(r.result);
      if (!d || !Array.isArray(d.courses)) throw new Error('formato');
      if (!confirm('Esto reemplazará TODOS los datos actuales de este dispositivo. ¿Continuar?')) return;
      const oldIds = db.courses.map(c => c.id);
      const old = db.tombstones || [];
      db = normalizeDB(d);
      const now = Date.now();
      db.courses.forEach(c => { c.updatedAt = now; });
      oldIds.filter(id => !db.courses.some(c => c.id === id)).forEach(id => db.tombstones.push({ id, updatedAt: now }));
      old.forEach(t => { if (!db.tombstones.some(x => x.id === t.id) && !db.courses.some(c => c.id === t.id)) db.tombstones.push(t); });
      save(null); Sync.queue(); render(); toast('Copia restaurada');
    } catch (e) { toast('Archivo no válido'); }
  };
  r.readAsText(file);
}

function onMenu(act) {
  $('#menu').classList.add('hidden');
  if (act === 'general') generalDialog(false);
  else if (act === 'curso-datos') courseDialog(false);
  else if (act === 'curso-nuevo') courseDialog(true);
  else if (act === 'export-xlsx') doExportXlsx();
  else if (act === 'export-boletin') doExportBoletin();
  else if (act === 'export-modelo') doExportModelo();
  else if (act === 'export-libretas') libretaDialog();
  else if (act === 'export-json') doExportJson();
  else if (act === 'publish-consulta') publishConsulta();
  else if (act === 'consulta-local') exportConsultaLocal();
  else if (act === 'consulta-carpeta') linkConsultaFolder();
  else if (act === 'consulta-resumen') toggleConsultaResumen();
  else if (act === 'import-json') $('#fileJson').click();
  else if (act === 'import-xlsx') $('#fileXlsx').click();
  else if (act === 'curso-borrar') {
    if (db.courses.length === 1) {
      if (!confirm('Es el único curso. ¿Vaciar todos sus datos?')) return;
      db.tombstones.push({ id: db.current, updatedAt: Date.now() });
      const n = newCourse(); db.courses = [n]; db.current = n.id;
    } else {
      if (!confirm(`¿Eliminar el curso "${courseTitle(C())}" con todos sus datos?`)) return;
      db.tombstones.push({ id: db.current, updatedAt: Date.now() });
      db.courses = db.courses.filter(c => c.id !== db.current); db.current = db.courses[0].id;
    }
    save(null); Sync.queue(); render();
  }
}

/* cambia en todas las actividades las notas iguales a "de" por "a" (solo investigaciones y prácticas; no toca Evaluación, Autoevaluación ni Extra) */
function bulkGrade(from, to) {
  const c = C(), cells = [];
  c.students.forEach(s => { if (s.retirado) return; c.items.forEach(it => { if (it.tipo === 'eva') return; const v = c.grades[s.id] && c.grades[s.id][it.id]; if (isNumeric(v) && Number(v) === from) cells.push([s.id, it.id]); }); });
  if (!cells.length) { toast(`No hay notas de ${from} punto${from === 1 ? '' : 's'}`); return; }
  if (!confirm(`Se cambiarán ${cells.length} notas de ${from} a ${to} en este curso. ¿Continuar?`)) return;
  cells.forEach(([sid, iid]) => { c.grades[sid][iid] = String(to); });
  save(c); render(); toast(`${cells.length} notas cambiadas de ${from} a ${to}`);
}
function runAct(a) {
  if (a === 'sum-tri' || a === 'sum-anual') { sumMode = a === 'sum-anual' ? 'anual' : 'tri'; render(); return; }
  if (a === 'upload-bol') { $('#fileBol').click(); return; }
  if (a.startsWith('del-bol:')) { const id = a.slice(8); if (confirm('¿Quitar este boletín?')) { const c = C(); c.bol = (c.bol || []).filter(b => b.id !== id); db.boletines = (db.boletines || []).filter(b => b.id !== id); save(c); render(); } return; }
  if (a === 'g-1-20') bulkGrade(1, 20);
  else if (a === 'g-20-1') bulkGrade(20, 1);
  else if (a === 'toggle-order') { const c = C(); c.byNum = !c.byNum; save(c); render(); toast(c.byNum ? 'Orden por numeración de las actividades (menor a mayor)' : 'Orden por tipo: Investigación, Práctica, Evaluación'); }
  else if (a === 'toggle-extra') { const c = C(); c.hideExtra = !c.hideExtra; save(c); render(); }
  else if (a === 'add-date') addDateDialog();
  else if (a === 'paste-att') pasteGridDialog('att');
  else if (a === 'paste-prac') pasteGridDialog('prac');
  else if (a === 'reorder-dates') reorderDialog('dates');
  else if (a === 'reorder-items') reorderDialog('items');
  else if (a === 'undo-paste') undoPaste();
  else if (a === 'show-hidden') hiddenDialog();
  else if (a === 'add-item') itemDialog(null);
  else if (a === 'add-student') studentDialog(null);
  else if (a === 'export-boletin') doExportBoletin();
  else if (a === 'paste-students') pasteDialog();
  else if (a === 'paste-codes') pasteCodesDialog();
}
function init() {
  db = load();
  $("#courseSel").onclick = courseSelectDialog;
  $('#btnSync').onclick = () => Sync.dialog();
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
  const bs = $('#btnSplit'); bs.onclick = toggleSplit; bs.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSplit(); } };
  $('#btnMenu').onclick = e => { e.stopPropagation(); const b = document.querySelector('#menu [data-act="consulta-resumen"]'); if (b) b.textContent = db.pubResumen === false ? 'Consulta: mostrar Resumen' : 'Consulta: ocultar Resumen'; $('#menu').classList.toggle('hidden'); };
  document.addEventListener('click', e => { if (!e.target.closest('#menu')) $('#menu').classList.add('hidden'); });
  $('#menu').addEventListener('click', e => { const b = e.target.closest('button'); if (b) onMenu(b.dataset.act); });
  $('#fileBol').onchange = e => { if (e.target.files.length) importBoletines([...e.target.files]); e.target.value = ''; };
  $('#fileXlsx').onchange = e => { if (e.target.files[0]) startImportXlsx(e.target.files[0]); e.target.value = ''; };
  $('#fileJson').onchange = e => { if (e.target.files[0]) doImportJson(e.target.files[0]); e.target.value = ''; };

  const mainEl = $('#main');
  $('#dlg').addEventListener('close', () => { if (!$('#dlg').open) { mainEl.style.paddingBottom = ''; document.body.classList.remove('sheet-open'); } });
  document.addEventListener('paste', e => {
    const tg = e.target;
    if (tg && /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName)) return;
    if ($('#dlg').open || (tab !== 'asistencia' && tab !== 'practicas')) return;
    const text = (e.clipboardData && e.clipboardData.getData('text')) || '';
    if (!text.trim()) return;
    e.preventDefault();
    pasteGridDialog(tab === 'asistencia' ? 'att' : 'prac', text);
  });
  document.addEventListener('keydown', onKey);
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.matches && t.matches('select[data-actsel]')) { const a = t.value; t.value = ''; if (a) runAct(a); }
  });
  mainEl.addEventListener('click', e => {
    const t = e.target;
    let el;
    if (t.closest('.cell-in')) return;
    if ((el = t.closest('[data-edit]'))) { studentDialog(el.dataset.edit); return; }
    if ((el = t.closest('[data-obs]'))) { if (t.closest('textarea')) return; activeSid = el.dataset.obs; render(); startObs(activeSid); scrollToActive(); return; }
    if ((el = t.closest('[data-sid]'))) {
      closeDlg();
      activeSid = el.dataset.sid; anchor = { sid: activeSid, col: anchor && anchor.col };
      render(); return;
    }
    if ((el = t.closest('[data-a]'))) {
      const [sid, did] = el.dataset.a.split('|');
      activeSid = sid; anchor = { sid, col: did };
      attChooser(sid, did);
    } else if ((el = t.closest('[data-g]'))) {
      const [sid, iid] = el.dataset.g.split('|');
      anchor = { sid, col: iid };
      const now = Date.now(), key = el.dataset.g;
      if (lastTap.key === key && now - lastTap.t < 400) { lastTap = { key: '', t: 0 }; startEdit(sid, iid); }
      else { lastTap = { key, t: now }; gradeDialog(sid, iid); }
    } else if ((el = t.closest('[data-hd]'))) editDateDialog(el.dataset.hd);
    else if ((el = t.closest('.th-img'))) imgView(el.closest('[data-hi]').dataset.hi);
    else if ((el = t.closest('[data-hi]'))) itemDialog(el.dataset.hi);
    else if ((el = t.closest('[data-edit]'))) studentDialog(el.dataset.edit);
    else if ((el = t.closest('[data-go]'))) { tab = el.dataset.go; render(); }
    else if ((el = t.closest('[data-act]'))) {
      runAct(el.dataset.act);
    }
  });

  render();
  Sync.init();
  LF.init().catch(() => {});
  if (!db.settings && db.courses.every(isPristine)) setTimeout(() => generalDialog(true), 400);   // primera vez: pide los datos generales
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

if (typeof document !== 'undefined' && document.getElementById) init();
if (typeof module !== 'undefined') module.exports = { attPct, dimScore, calcResumen, sortItems, itemDim, DIMS, isHid, buildPublic, planCodes, sortedCourses, courseCmp, splitName, sheetName, itemLabel, parsePaste, planPaste, detectNameCol, looksLikeHeader, attMark, normName, courseShort, buildXlsx, newCourse, attStats, average, dateLabel, normalizeDB, annualData, courseKey, findBoletinRow, mergeRemote, pendingWrites, isPristine };
