/* Consulta pública: busca el resumen publicado por el profesor usando el hash del código. */

const $ = id => document.getElementById(id);
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* Versión para red local (sin internet): lee datos.json del mismo servidor. */
async function loadData() {
  const r = await fetch('datos.json?t=' + Date.now(), { cache: 'no-store' });
  if (!r.ok) throw new Error('sin datos');
  return r.json();
}
/* SHA-256 en JavaScript puro: en http://192.168.x.x el navegador no ofrece crypto.subtle */
function sha256(str) {
  const K = [], H = [];
  const isP = n => { for (let i = 2, s = Math.sqrt(n); i <= s; i++) if (n % i === 0) return false; return true; };
  const fr = x => ((x - Math.floor(x)) * 4294967296) | 0;
  for (let n = 2, c = 0; c < 64; n++) if (isP(n)) { if (c < 8) H[c] = fr(Math.pow(n, 1 / 2)); K[c++] = fr(Math.pow(n, 1 / 3)); }
  const b = Array.from(new TextEncoder().encode(str)), l = b.length * 8;
  b.push(0x80); while (b.length % 64 !== 56) b.push(0);
  const hi = Math.floor(l / 4294967296), lo = l >>> 0;
  b.push(hi >>> 24, hi >>> 16 & 255, hi >>> 8 & 255, hi & 255, lo >>> 24, lo >>> 16 & 255, lo >>> 8 & 255, lo & 255);
  const rr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < b.length; i += 64) {
    const w = [];
    for (let t = 0; t < 16; t++) w[t] = (b[i + 4 * t] << 24) | (b[i + 4 * t + 1] << 16) | (b[i + 4 * t + 2] << 8) | b[i + 4 * t + 3];
    for (let t = 16; t < 64; t++) {
      const s0 = rr(w[t - 15], 7) ^ rr(w[t - 15], 18) ^ (w[t - 15] >>> 3), s1 = rr(w[t - 2], 17) ^ rr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
    }
    let [a, bb, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const T1 = (h + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & f) ^ (~e & g)) + K[t] + w[t]) | 0;
      const T2 = ((rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
      h = g; g = f; f = e; e = (d + T1) | 0; d = c; c = bb; bb = a; a = (T1 + T2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + bb) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  return H.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
async function hash(t) { return sha256(String(t).toUpperCase().replace(/\s+/g, '')); }

function resumen(r) {
  if (!r || !r.t) return '';
  const n = v => v === null || v === undefined || v === '' ? '–' : esc(v);
  const low = v => v !== null && v !== undefined && v < 51 ? 'low' : '';
  const cell = (t, v, cls) => `<div class="${cls || ''}"><small>${t}</small><b>${n(v)}</b></div>`;
  const sit = r.ok === true ? 'APROBADO' : r.ok === false ? 'REPROBADO' : 'INCOMPLETO';
  return `<h3>Promedio anual</h3><div class="rsm">${cell('1er<br>trim.', r.t[0], low(r.t[0]))}${cell('2do<br>trim.', r.t[1], low(r.t[1]))}${cell('3er<br>trim.', r.t[2], low(r.t[2]))}${cell('Promedio<br>anual', r.avg, r.avg === null ? '' : r.avg < 51 ? 'low' : 'fin')}</div>
    <div class="sitan ${r.ok === true ? 'ok' : r.ok === false ? 'no' : ''}">Situación anual: <b>${sit}</b></div>`;
}
function show(d) {
  /* sin nota, o con 1 o 20 puntos (excepto Evaluación), se considera pendiente */
  const pend = a => a.v === '' || (a.t !== 'eva' && ['1', '20'].includes(String(a.v).trim()));
  const counted = d.acts.filter(a => a.c);
  const done = counted.filter(a => !pend(a)), miss = counted.filter(pend);
  const row = a => {
    const falta = a.c && pend(a);
    const cls = falta ? 'miss' : '';
    const txt = falta ? 'Falta' : a.v !== '' ? esc(a.v) : 'Sin nota';
    return `<li class="${cls}"><span>${a.t === 'prac' ? '🖥️ ' : ''}${a.im ? `<button type="button" class="alink" data-im="${esc(a.im)}" data-n="${esc(a.n)}">${esc(a.n)}</button>` : esc(a.n)}</span><span class="v ${a.v !== '' && !falta ? 'ok' : 'nc'}">${txt}</span></li>`;
  };
  $('res').innerHTML = `<div class="card">
    <h2>${esc(d.name)}</h2>
    <div class="sub">${esc(d.curso)}${d.area ? ' · ' + esc(d.area) : ''}${d.prof ? ' · ' + esc(d.prof) : ''}</div>
    ${resumen(d.res)}
    <h3>Actividades${d.tri ? ' del ' + esc(String(d.tri).toLowerCase()) : ''}</h3>
    <div class="sum"><div class="s-ok"><b>${done.length}</b>Realizadas</div><div class="s-no"><b>${miss.length}</b>Faltantes</div></div>
    <ul>${counted.map(row).join('')}</ul>
    <button type="button" id="upd" class="upd">⟳ Actualizar</button>
    <div class="foot" id="ts"></div>
    <div class="msg" id="msg2" role="alert"></div>
  </div>`;
  $('res').hidden = false;
  $('upd').onclick = () => lookup(lastCode, true);
  document.querySelectorAll('.alink').forEach(b => b.onclick = () => openImg(b.dataset.im, b.dataset.n));
  $('ts').textContent = 'Consultado a las ' + new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
}

async function openImg(id, name) {
  $('imT').textContent = name; $('imB').innerHTML = '<div class="imload">Cargando…</div>'; $('imD').showModal();
  try {
    const d = await loadData(), src = d.imgs && d.imgs[id];
    $('imB').innerHTML = src ? '<img alt="">' : '<div class="imload">Imagen no disponible</div>';
    if (src) $('imB').firstChild.src = src;
  } catch (e) { $('imB').innerHTML = '<div class="imload">No se pudo cargar la imagen</div>'; }
}
$('imX').onclick = () => $('imD').close();
$('imD').addEventListener('click', e => { if (e.target === $('imD')) $('imD').close(); });
let lastCode = '';
async function lookup(code, refresh) {
  const msg = $(refresh ? 'msg2' : 'msg'), btn = refresh ? $('upd') : $('go'), label = btn.textContent;
  msg.textContent = '';
  if (!refresh) $('res').hidden = true;
  if (!code) { msg.textContent = 'Escribe tu código RUDE o C.I.'; return; }
  btn.disabled = true; btn.textContent = refresh ? 'Actualizando…' : 'Buscando…';
  try {
    const d = await loadData(), raw = d.docs && d.docs[await hash(code)];
    if (!raw) { if (refresh) $('res').hidden = true; $('msg').textContent = 'No se encontró ese código. Revisa que esté bien escrito.'; }
    else { lastCode = code; $('go').disabled = false; $('go').textContent = 'Consultar'; show(JSON.parse(raw)); return; }
  } catch (err) {
    msg.textContent = 'No se pudo consultar. Revisa que estés conectado a la red del colegio e inténtalo de nuevo.';
  }
  btn.disabled = false; btn.textContent = label;
}
$('f').addEventListener('submit', e => { e.preventDefault(); lookup($('code').value.trim(), false); });
