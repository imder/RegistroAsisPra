/* Libretas escolares en PDF (3 por hoja, tamaño oficio 216 × 330 mm vertical).
   Generador de PDF propio (fuentes Helvetica estándar, imágenes JPEG): no necesita internet ni librerías. */
const LIB = (typeof LIBRETA_IMG !== 'undefined') ? { img: LIBRETA_IMG, fw: LIBRETA_FW } : (() => { const m = require('./libreta-tpl.js'); return { img: m.LIBRETA_IMG, fw: m.LIBRETA_FW }; })();
const CP1252 = { 0x2013: 0x96, 0x2014: 0x97, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x20AC: 0x80 };
const pdfByte = ch => { const c = ch.charCodeAt(0); return c < 256 ? c : (CP1252[c] || 63); };
const pdfStr = s => { let o = ''; for (const ch of String(s)) { const b = pdfByte(ch); o += (b === 40 || b === 41 || b === 92) ? '\\' + String.fromCharCode(b) : String.fromCharCode(b); } return o; };
const f2 = n => (Math.round(n * 100) / 100).toString();

function pdfWidth(s, size, bold) {
  const T = bold ? LIB.fw.B : LIB.fw.R; let w = 0;
  for (const ch of String(s)) { const b = pdfByte(ch); w += (b >= 32 ? T[b - 32] : 556) || 556; }
  return w * size / 1000;
}

/* documento PDF mínimo: páginas con texto, líneas, rectángulos e imágenes JPEG */
function newPdf(W, H) {
  const pages = [], images = [];
  function page() {
    const ops = [], used = new Set();
    const col = c => (c || [0, 0, 0]).map(f2).join(' ');
    const p = {
      text(s, x, y, o = {}) {   // y = línea base, medida desde arriba
        const size = o.size || 8, w = pdfWidth(s, size, o.bold);
        const px = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
        ops.push(`BT /${o.bold ? 'F2' : 'F1'} ${f2(size)} Tf ${col(o.color)} rg ${f2(px)} ${f2(H - y)} Td (${pdfStr(s)}) Tj ET`);
        return w;
      },
      line(x1, y1, x2, y2, o = {}) {
        ops.push(`q ${f2(o.lw || 0.6)} w ${col(o.color)} RG ${o.dash ? `[${o.dash.join(' ')}] 0 d` : ''} ${f2(x1)} ${f2(H - y1)} m ${f2(x2)} ${f2(H - y2)} l S Q`);
      },
      rect(x, y, w, h, o = {}) { ops.push(`q ${f2(o.lw || 0.6)} w ${col(o.color)} RG ${f2(x)} ${f2(H - y - h)} ${f2(w)} ${f2(h)} re S Q`); },
      image(idx, x, y, w, h) { used.add(idx); ops.push(`q ${f2(w)} 0 0 ${f2(h)} ${f2(x)} ${f2(H - y - h)} cm /Im${idx} Do Q`); },
      ops, used,
    };
    pages.push(p); return p;
  }
  function addImage(b64, w, h) {
    const bin = atob(b64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    images.push({ data: u, w, h }); return images.length - 1;
  }
  function build() {
    const enc = new TextEncoder(), chunks = [], offs = [];
    let len = 0;
    const push = b => { const u = typeof b === 'string' ? Uint8Array.from(b, ch => ch.charCodeAt(0) & 255) : b; chunks.push(u); len += u.length; };
    const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n`); push(body); push('\nendobj\n'); };
    // 1 catálogo, 2 páginas, 3 y 4 fuentes, 5.. imágenes, luego páginas y contenidos
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const nImg = images.length, imgBase = 5, pageBase = imgBase + nImg;
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageBase + i * 2} 0 R`).join(' ')}] >>`);
    obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    images.forEach((im, i) => {
      offs[imgBase + i] = len;
      push(`${imgBase + i} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.data.length} >>\nstream\n`);
      push(im.data); push('\nendstream\nendobj\n');
    });
    pages.forEach((p, i) => {
      const pn = pageBase + i * 2, cn = pn + 1, content = p.ops.join('\n');
      const xo = [...p.used].map(k => `/Im${k} ${imgBase + k} 0 R`).join(' ');
      obj(pn, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f2(W)} ${f2(H)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${xo} >> >> /Contents ${cn} 0 R >>`);
      offs[cn] = len;
      push(`${cn} 0 obj\n<< /Length ${content.length} >>\nstream\n`); push(content); push('\nendstream\nendobj\n');
    });
    const total = pageBase + pages.length * 2, xref = len;
    push(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let n = 1; n < total; n++) push(String(offs[n]).padStart(10, '0') + ' 00000 n \n');
    push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(chunks, { type: 'application/pdf' });
  }
  return { page, addImage, build };
}

/* número a letras (0–100), como en la libreta: NOVENTA Y UN, NOVENTA Y TRES */
function numLetras(n) {
  if (n === null || n === undefined || isNaN(n)) return '';
  n = Math.round(n);
  const U = ['CERO', 'UNO', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE', 'DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISÉIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE', 'VEINTE', 'VEINTIÚN', 'VEINTIDÓS', 'VEINTITRÉS', 'VEINTICUATRO', 'VEINTICINCO', 'VEINTISÉIS', 'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE'];
  const D = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
  if (n >= 100) return 'CIEN';
  if (n < 30) return n === 21 ? 'VEINTIÚN' : U[n];
  const d = Math.floor(n / 10), u = n % 10;
  return u === 0 ? D[d] : D[d] + ' Y ' + (u === 1 ? 'UN' : U[u]);
}

/* una libreta: coordenadas de diseño en px (110 ppp, como el modelo) convertidas a puntos */
function drawLibreta(pg, oy, L, ids) {
  const M = 18, PW = 612, WW = PW - 2 * M, sx = WW / 901;
  const X = px => M + (px - 17) * sx, Y = py => oy + (py - 45) / 1.5278, S = px => px * sx, SY = px => px / 1.5278;
  const mid = PW / 2, K = [0.1, 0.1, 0.1];
  const T = (s, x, yc, size, o = {}) => pg.text(s, o.align ? x : X(x), Y(yc) + size * 0.35, { size, ...o, color: o.color || [0, 0, 0] });
  T('Libreta Escolar ' + L.areaTitulo, mid, 56, 8, { bold: true, align: 'center' });
  T(`Educación ${L.nivelTxt} Comunitaria ${L.nivelAp}`, mid, 70, 6.5, { bold: true, align: 'center' });
  pg.image(ids.escudo, X(62), Y(57), S(69), SY(51));
  T('ESTADO PLURINACIONAL DE BOLIVIA', X(99), 118, 5.2, { bold: true, align: 'center' });
  T('MINISTERIO DE EDUCACIÓN', X(99), 129, 5.2, { bold: true, align: 'center' });
  pg.image(ids.rangos, X(693), Y(54), S(117), SY(84));
  const info = (lab, val, x, yc) => { const w = T(lab, x, yc, 5.7, { bold: true }); T(val, X(x) + w + 3, yc, 5.7, { align: 'left' }); };
  info('Unidad Educativa:', L.unidad, 291, 100); info('Localidad:', L.localidad, 527, 100);
  info('Distrito Escolar:', L.distrito, 291, 115); info('Departamento:', L.departamento, 527, 115);
  info('Turno:', L.turno, 291, 129); info('Dependencia:', L.dependencia, 527, 129);
  /* marcos */
  const box = (a, b, c, d) => pg.rect(X(a), Y(b), S(c - a), SY(d - b));
  box(17, 143, 918, 172); box(17, 172, 918, 202);
  T('Apellidos y Nombres:', 25, 157, 6); T(L.nombre, 138, 157, 7, { bold: true });
  T('Gestion:', 516, 157, 6); T(String(L.anio), 565, 157, 9.4, { bold: true });
  T('Año de Escolaridad:', 668, 157, 6); T(L.escolaridad, 798, 157, 7, { bold: true });
  T('Evaluación (Ser, Saber, Hacer y Decidir)', mid, 187, 6, { bold: true, align: 'center' });
  box(17, 202, 918, 290);
  const v = (x, a, b) => pg.line(X(x), Y(a), X(x), Y(b)), h = (a, b, y) => pg.line(X(a), Y(y), X(b), Y(y));
  v(343, 202, 290); h(343, 918, 217); h(17, 918, 246);
  [465, 526, 587, 647].forEach(x => v(x, 217, 290)); v(751, 246, 290);
  const C = (s, x, yc, size, bold) => T(s, X(x), yc, size, { bold, align: 'center' });
  C('Campos de Saberes y', 180, 217, 6, true); C('Conocimientos', 180, 229, 6, true);
  C('Valoración Cuantitativa', 630, 210, 6, true);
  C('Áreas Curriculares', 404, 231, 6, true);
  [['1er', 495.5], ['2do', 556], ['3er', 617]].forEach(([a, x]) => { C(a, x, 225, 6, true); C('Trimestre', x, 237, 6, true); });
  C('Promedio Anual', 782, 231, 6, true);
  C(L.campo, 180, 268, 6.7, false); C(L.area, 404, 268, 6.7, false);
  [495.5, 556, 617].forEach((x, i) => { const t = L.t[i]; if (t !== null && t !== undefined) C(String(t), x, 268, 9.4, false); });
  if (L.avg !== null && L.avg !== undefined) { C(String(L.avg), 698, 268, 9.4, false); C(numLetras(L.avg), 835, 268, 6, true); }
  /* marca de agua */
  const mw = S(165), mh = mw * LIB.img.marca.h / LIB.img.marca.w, mx = mid - mw / 2, my = Y(300);
  pg.image(ids.marca, mx, my, mw, mh);
  const gt = 'GESTIÓN ' + L.anio, gs = mw / pdfWidth(gt, 1, true) * 0.96;
  pg.text(gt, mid, my + mh + gs * 0.9, { size: gs, bold: true, align: 'center', color: [0.86, 0.86, 0.86] });
  C('Firma Maestra/Maestro', 241, 428, 6, true); C('Sello Unidad Educativa', 751, 428, 6, true);
  const w = T('Fecha de impresión:', 51, 456, 5.7, { bold: true }); T(L.fecha, X(51) + w + 4, 456, 5.7, { align: 'left' });
}

/* courses: lista de cursos; cfg: datos de la unidad educativa; all: todos los cursos (para el promedio anual) */
function buildLibretas(courses, cfg, all) {
  const W = 612, H = 935.43, pitch = 300, block = 273;
  const top = (H - (2 * pitch + block)) / 2;
  const pdf = newPdf(W, H);
  const ids = { escudo: pdf.addImage(LIB.img.escudo.b, LIB.img.escudo.w, LIB.img.escudo.h), rangos: pdf.addImage(LIB.img.rangos.b, LIB.img.rangos.w, LIB.img.rangos.h), marca: pdf.addImage(LIB.img.marca.b, LIB.img.marca.w, LIB.img.marca.h) };
  const d = new Date(), p2 = n => String(n).padStart(2, '0');
  const hr = d.getHours() % 12 || 12;
  const fecha = `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)} ${p2(hr)}:${p2(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
  const list = [];
  for (const c of courses) {
    const A = annualData(c, { courses: all || courses, boletines: (typeof db !== 'undefined' && db.boletines) || [] });
    const sec = String(c.nivel || '').toLowerCase() === 'secundaria';
    for (const r of A.rows) {
      if (r.s.retirado) continue;
      list.push({
        nombre: r.s.name, anio: c.anio || '', escolaridad: `${c.grado || ''}${c.paralelo || ''} ${String(c.nivel || '').toUpperCase()}`.trim(),
        areaTitulo: titulo(cfg.area || c.area), area: (cfg.area || c.area || '').toUpperCase(), campo: cfg.campo,
        nivelTxt: sec ? 'Secundaria' : 'Primaria', nivelAp: sec ? 'Productiva' : 'Vocacional',
        unidad: `${cfg.sie ? cfg.sie + ' - ' : ''}${cfg.unidad || c.unidad || ''}`, localidad: cfg.localidad, distrito: cfg.distrito, departamento: cfg.departamento, turno: cfg.turno, dependencia: cfg.dependencia,
        t: [r.t[1], r.t[2], r.t[3]], avg: r.full ? r.avg : null, fecha,
      });
    }
  }
  function titulo(s) { s = String(s || '').toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); }
  return { list, pdf, ids, top, pitch, W, H, draw() {
    let pg;
    list.forEach((L, i) => {
      if (i % 3 === 0) pg = pdf.page();
      const k = i % 3, oy = top + k * pitch;
      drawLibreta(pg, oy, L, ids);
      if (k < 2 && i < list.length - 1) pg.line(18, oy + pitch - 13, W - 18, oy + pitch - 13, { dash: [3, 3], color: [0.6, 0.6, 0.6], lw: 0.4 });
    });
    return pdf.build();
  } };
}
