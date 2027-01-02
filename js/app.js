'use strict';
/* Oturma Planı — derleme gerektirmeyen tek sayfa uygulama */

const W = 1200, H = 800;
const KEY = 'oturma-plani-v1';
const PALETTE = ['#c0392b', '#2563eb', '#d97706', '#9333ea', '#0d9488', '#64748b', '#db2777', '#65a30d', '#0891b2', '#7c3aed'];
const STEPS = ['Masalar', 'Misafirler', 'Filtre', 'Yerleştir', 'Dışa aktar'];

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------- Durum ---------- */
function freshState() {
  const cats = ['Siyasetçi', 'Akademisyen', 'İş insanı', 'Sanatçı', 'Basın', 'Diğer']
    .map((name, i) => ({ id: uid(), name, color: PALETTE[i] }));
  return { v: 1, event: 'Etkinlik Oturma Planı', step: 1, stage: { x: 350, y: 20, w: 500, h: 70, label: 'SAHNE' }, tables: [], guests: [], cats, assign: {} };
}
function load() {
  try { return sanitizeState(JSON.parse(localStorage.getItem(KEY))); } catch { return null; }
}
let S;                                                     // assigned after SHAPES/MAXSEAT are defined
let saveT;
/* Undo: snapshots of the plan taken on every save; the open step is not part of a change. */
const undoStack = [];
let lastSnap;
const snap = () => JSON.stringify({ ...S, step: 0 });
function record() {
  const now = snap();
  if (now === lastSnap) return;
  undoStack.push(lastSnap); if (undoStack.length > 50) undoStack.shift();
  lastSnap = now; $('#undo').hidden = false;
}
function save() { record(); trackBackup(); clearTimeout(saveT); saveT = setTimeout(() => { saveT = 0; try { localStorage.setItem(KEY, JSON.stringify(S)); $('#saveWarn').hidden = true; } catch { $('#saveWarn').hidden = false; } }, 150); }

const F = { q: '', cats: new Set(), status: 'all' };      // filtre (kaydedilmez)
const UI = { shape: 'round', seats: 10, count: 1, sel: null, bulkErr: '', zoom: 1, pick: null, just: null, centre: null };
const MAXZOOM = 6;
const narrow = () => matchMedia('(max-width: 900px)').matches;

/* ---------- Yardımcılar ---------- */
const tbl = id => S.tables.find(t => t.id === id);
const guest = id => S.guests.find(g => g.id === id);
const cat = id => S.cats.find(c => c.id === id);
const catColor = g => (cat(g.cat) || {}).color || '#64748b';
const NO_CAT = 'Kategorisiz';
const catName = g => (cat(g.cat) || {}).name || NO_CAT;
const parseKey = k => { const [t, i] = k.split(':'); return { tid: t, idx: +i }; };
const sortedTables = () => [...S.tables].sort((a, b) => a.no - b.no);

function seatOfMap() { const m = {}; for (const [k, gid] of Object.entries(S.assign)) m[gid] = k; return m; }
function labelOfKey(k) { const { tid, idx } = parseKey(k); const t = tbl(tid); return t ? `Masa ${t.no}` + (idx >= 0 ? '' : '') : ''; }
function filled(t) { let n = 0; for (let i = 0; i < t.seats; i++) if (S.assign[t.id + ':' + i]) n++; return n; }
function initials(name) {
  const p = name.trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '?';
  return (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '')).toLocaleUpperCase('tr');
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2400); }

/* ---------- Geometri ---------- */
const SHAPES = { round: 'Yuvarlak', square: 'Kare', rect: 'Dikdörtgen', oval: 'Oval', half: 'Yarım ay', banquet: 'Ziyafet (uzun)' };
const MAXSEAT = 30, GAP = 8;
const rotPt = (p, r) => r === 90 ? { x: -p.y, y: p.x } : r === 180 ? { x: -p.x, y: -p.y } : r === 270 ? { x: p.y, y: -p.x } : p;

function geom(t) {
  const n = t.seats, rot = t.shape === 'round' ? 0 : (t.rot || 0); let seats = [], body, ext, label = { x: 0, y: 0 };
  const line = (k, fixed, len, horiz) => { for (let i = 0; i < k; i++) { const v = -len / 2 + (i + .5) * len / k; seats.push(horiz ? { x: v, y: fixed } : { x: fixed, y: v }); } };
  if (t.shape === 'round') {
    const r = Math.max(36, Math.round(n * 5.8 - 16)), R = r + 22;
    for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / n; seats.push({ x: Math.cos(a) * R, y: Math.sin(a) * R }); }
    body = { type: 'round', r }; ext = [-r, -r, r, r];
  } else if (t.shape === 'square') {
    const c = [0, 1, 2, 3].map(i => Math.floor(n / 4) + (i < n % 4 ? 1 : 0)), s = Math.max(64, Math.max(...c) * 40 + 16), o = s / 2 + 22;
    line(c[0], -o, s, true); line(c[2], o, s, true); line(c[1], o, s, false); line(c[3], -o, s, false);
    body = { type: 'rect', w: s, h: s }; ext = [-s / 2, -s / 2, s / 2, s / 2];
  } else if (t.shape === 'oval') {
    const b = 66, a = Math.sqrt(Math.max(0, 2 * Math.pow(38 * n / (2 * Math.PI), 2) - b * b)), rx = Math.max(70, Math.round(a - 22)), ry = 44;
    // Seats are spaced by distance along the edge: equal angles would crowd the ends of a long table.
    const A = rx + 22, B = ry + 22, step = 2 * Math.PI / 720, len = [0];
    for (let k = 1; k <= 720; k++) { const m = -Math.PI / 2 + (k - .5) * step; len.push(len[k - 1] + step * Math.hypot(A * Math.sin(m), B * Math.cos(m))); }
    for (let i = 0, k = 1; i < n; i++) {
      const d = i * len[720] / n; while (len[k] < d) k++;
      const an = -Math.PI / 2 + (k - (len[k] - d) / (len[k] - len[k - 1])) * step; seats.push({ x: A * Math.cos(an), y: B * Math.sin(an) });
    }
    body = { type: 'oval', rx, ry }; ext = [-rx, -ry, rx, ry];
  } else if (t.shape === 'half') {
    const r = Math.max(40, Math.round(38 * n / Math.PI) - 22), R = r + 22;
    for (let i = 0; i < n; i++) { const an = Math.PI + (i + .5) * Math.PI / n; seats.push({ x: R * Math.cos(an), y: R * Math.sin(an) }); }
    body = { type: 'half', r }; ext = [-r, -r, r, 0]; label = { x: 0, y: -r * .4 };
  } else {                                    // rect, banquet
    const ban = t.shape === 'banquet' && n >= 4, rest = ban ? n - 2 : n, top = Math.ceil(rest / 2), bot = rest - top;
    const L = Math.max(top, 1) * 40 + 20, Wd = 60, o = Wd / 2 + 22;
    line(top, -o, L, true); line(bot, o, L, true);
    if (ban) { seats.push({ x: -(L / 2 + 22), y: 0 }, { x: L / 2 + 22, y: 0 }); }
    body = { type: 'rect', w: L, h: Wd }; ext = [-L / 2, -Wd / 2, L / 2, Wd / 2];
  }
  seats = seats.map(p => rotPt(p, rot));
  label = rotPt(label, rot);
  const pts = [{ x: ext[0], y: ext[1] }, { x: ext[2], y: ext[1] }, { x: ext[0], y: ext[3] }, { x: ext[2], y: ext[3] }].map(p => rotPt(p, rot)).concat(seats.flatMap(p => [{ x: p.x - 17, y: p.y - 17 }, { x: p.x + 17, y: p.y + 17 }]));
  const b = { x0: Math.min(...pts.map(p => p.x)), y0: Math.min(...pts.map(p => p.y)), x1: Math.max(...pts.map(p => p.x)), y1: Math.max(...pts.map(p => p.y)) };
  return { seats, body, rot, label, b };
}
const boxOf = (t, x = t.x, y = t.y, g = geom(t)) => ({ x0: x + g.b.x0, y0: y + g.b.y0, x1: x + g.b.x1, y1: y + g.b.y1 });
const bbox = t => boxOf(t);
const stageBox = (s = S.stage, x = s.x, y = s.y) => ({ x0: x, y0: y, x1: x + s.w, y1: y + s.h });
const hit = (a, b) => a.x0 - GAP < b.x1 && a.x1 + GAP > b.x0 && a.y0 - GAP < b.y1 && a.y1 + GAP > b.y0;
const inWorld = b => b.x0 >= 6 && b.y0 >= 6 && b.x1 <= W - 6 && b.y1 <= H - 6;
function tableFits(t, x, y, g = geom(t)) {
  const b = boxOf(t, x, y, g);
  return inWorld(b) && !hit(b, stageBox()) && !S.tables.some(o => o !== t && hit(b, boxOf(o)));
}
function stageFits(x, y, s = S.stage) { const b = stageBox(s, x, y); return inWorld(b) && !S.tables.some(o => hit(b, boxOf(o))); }
function spotSearch(t, ox, oy, nearest) {       // nearest: ox,oy'a en yakın boş yer; değilse okuma sırasıyla ilk boş yer
  const g = geom(t), others = S.tables.filter(o => o !== t).map(o => boxOf(o)).concat([stageBox()]);
  let best = null, bd = Infinity;
  for (let y = 0; y <= H; y += 10) for (let x = 0; x <= W; x += 10) {
    const b = boxOf(t, x, y, g);
    if (!inWorld(b) || others.some(o => hit(b, o))) continue;
    if (!nearest) return { x, y };
    const d = (x - ox) ** 2 + (y - oy) ** 2; if (d < bd) { bd = d; best = { x, y }; }
  }
  return best;
}
const firstSpot = t => spotSearch(t, 0, 0, false);
const nearestSpot = (t, x, y) => spotSearch(t, x, y, true);

/* ---------- Hall templates ---------- */
const grid = (xs, ys, rot = 0) => ys.flatMap(y => xs.map(x => ({ x, y, rot })));
const TEMPLATES = [
  { name: 'Düğün salonu', shape: 'round', seats: 10, stage: { x: 400, w: 400 },
    tables: [...grid([110, 310, 890, 1090], [200, 420, 640]), ...grid([500, 700], [640])] },       // open middle = dance floor
  { name: 'Gala gecesi', shape: 'round', seats: 8, stage: { x: 350, w: 500 }, tables: grid([160, 380, 600, 820, 1040], [210, 420, 630]) },
  { name: 'Kır düğünü', shape: 'banquet', seats: 16, stage: { x: 400, w: 400 }, tables: grid([210, 600, 990], [230, 430, 630]) },
  { name: 'Nişan / Kına', shape: 'half', seats: 6, stage: { x: 350, w: 500 }, tables: grid([160, 380, 600, 820, 1040], [220, 400, 580], 180) },
  { name: 'U toplantı', shape: 'rect', seats: 6, stage: { x: 350, w: 500 },
    tables: [...grid([300, 900], [240, 410, 580], 90), ...grid([450, 600, 750], [710])] },
  { name: 'Sıralı ziyafet', shape: 'rect', seats: 10, stage: { x: 350, w: 500 }, tables: grid([220, 480, 720, 980], [220, 420, 620]) },
];
const templateTables = tp => [...tp.tables].sort((a, b) => a.y - b.y || a.x - b.x).map((p, i) => ({ id: uid(), no: i + 1, shape: tp.shape, seats: tp.seats, rot: p.rot, x: p.x, y: p.y }));
function applyTemplate(tp) {
  S.tables = templateTables(tp); S.assign = {};
  S.stage = { ...S.stage, y: 20, h: 70, ...tp.stage };
}
function templatePreview(tp) {
  let s = `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><rect x="${tp.stage.x}" y="20" width="${tp.stage.w}" height="70" rx="10" fill="#16365c"/>`;
  for (const t of templateTables(tp)) {
    const g = geom(t), b = g.body;
    const at = 'fill="#b08945"';
    s += `<g transform="translate(${t.x} ${t.y}) rotate(${g.rot})">` +
      (b.type === 'round' ? `<circle r="${b.r + 10}" ${at}/>` : b.type === 'half' ? `<path d="M ${-b.r - 14} 0 A ${b.r + 14} ${b.r + 14} 0 0 1 ${b.r + 14} 0 Z" ${at}/>` :
        `<rect x="${-b.w / 2}" y="${-b.h / 2}" width="${b.w}" height="${b.h}" rx="12" ${at}/>`) + '</g>';
  }
  return s + '</svg>';
}

/* ---------- Plan validation ---------- */
// Rebuilds a stored or imported plan field by field: ids, numbers, colors and shapes are
// whitelisted here; free text stays a string and is escaped when rendered.
function sanitizeState(d) {
  if (!d || !Array.isArray(d.tables)) return null;
  const base = freshState();
  const list = v => Array.isArray(v) ? v.filter(o => o && typeof o === 'object') : [];
  const str = (v, def = '') => typeof v === 'string' || typeof v === 'number' ? String(v) : def;
  const num = (v, def, lo, hi) => Number.isFinite(+v) && v !== null && v !== '' ? clamp(Math.round(+v), lo, hi) : def;
  const idMap = () => {
    const seen = new Map();
    const add = raw => {
      const ok = typeof raw === 'string' && /^[a-z0-9]{1,40}$/i.test(raw) && !(raw in {});
      const id = ok && !seen.has(raw) ? raw : uid();
      if (!seen.has(raw)) seen.set(raw, id);
      return id;
    };
    return { add, get: raw => seen.get(raw) };
  };
  const catIds = idMap(), tableIds = idMap(), guestIds = idMap();
  const cats = Array.isArray(d.cats) ? list(d.cats).map((c, i) => ({
    id: catIds.add(c.id), name: str(c.name, 'Kategori'),
    color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : PALETTE[i % PALETTE.length],
  })) : base.cats;
  const tables = list(d.tables).map((t, i) => ({
    id: tableIds.add(t.id), no: num(t.no, i + 1, 1, 99999),
    shape: Object.hasOwn(SHAPES, t.shape) ? t.shape : 'round', seats: num(t.seats, 10, 1, MAXSEAT),
    rot: [0, 90, 180, 270].includes(t.rot) ? t.rot : 0, x: num(t.x, 0, 0, W), y: num(t.y, 0, 0, H),
  }));
  const guests = list(d.guests).map(g => ({
    id: guestIds.add(g.id), name: str(g.name) || '?', title: str(g.title), cat: catIds.get(g.cat) || '',
  }));
  const assign = {}, placed = new Set();
  for (const [k, raw] of Object.entries(d.assign || {})) {
    const [rawTable, i] = k.split(':'), tid = tableIds.get(rawTable), gid = guestIds.get(raw);
    const t = tables.find(t => t.id === tid), idx = Number(i);
    if (!t || !gid || placed.has(gid) || !Number.isInteger(idx) || idx < 0 || idx >= t.seats) continue;
    assign[tid + ':' + idx] = gid; placed.add(gid);
  }
  const s = d.stage || {}, st = base.stage;
  const stage = {
    x: num(s.x, st.x, 0, W), y: num(s.y, st.y, 0, H), w: num(s.w, st.w, 100, 1500), h: num(s.h, st.h, 30, 300),
    label: str(s.label, st.label),
  };
  return { v: 1, event: str(d.event, base.event), step: num(d.step, 1, 1, 5), stage, tables, guests, cats, assign };
}
S = load() || freshState();
lastSnap = snap();

/* ---------- Backup reminder ---------- */
/* Kept under its own key, so the plan and the exported JSON keep their format. */
const BACKUP_KEY = 'oturma-plani-yedek-v1';
const DAY = 24 * 60 * 60 * 1000;
const BACKUP_AFTER_CHANGES = 10, BACKUP_AFTER = 3 * DAY, BACKUP_SNOOZE = 3 * DAY;
function hashPlan() {                                      // FNV-1a
  let h = 0x811c9dc5;
  for (const ch of snap()) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193);
  return h >>> 0;
}
function loadBackup() {
  try { const b = JSON.parse(localStorage.getItem(BACKUP_KEY)); if (b && typeof b === 'object') return b; } catch { }
  return null;
}
function storeBackup() { try { localStorage.setItem(BACKUP_KEY, JSON.stringify(backup)); } catch { } }   // #saveWarn already reports blocked storage
let backup = loadBackup();
if (!backup) {                                             // a plan made before the reminder starts ageing now
  backup = { saved: null, last: hashPlan(), changes: 0, since: S.guests.length ? Date.now() : 0, snooze: 0 };
  if (S.guests.length) storeBackup();
}
function trackBackup() {
  const h = hashPlan(); if (h === backup.last) return;
  backup.last = h;
  if (h === backup.saved || (!S.guests.length && !S.tables.length)) { backup.changes = 0; backup.since = 0; backup.snooze = 0; }
  else { backup.changes = (backup.changes || 0) + 1; backup.since ||= Date.now(); }
  storeBackup();
}
function markBackedUp() {
  const h = hashPlan();
  backup = { saved: h, last: h, changes: 0, since: 0, snooze: 0 }; storeBackup();
  $('#backupBar').hidden = true;
}
function backupDue() {
  if (!S.guests.length || Date.now() < backup.snooze || hashPlan() === backup.saved) return false;
  return backup.changes >= BACKUP_AFTER_CHANGES || (backup.since > 0 && Date.now() - backup.since >= BACKUP_AFTER);
}
// Shown only on load and on a step change, so the page never shifts under a finger mid-edit.
function showBackupBar() { $('#backupBar').hidden = !backupDue(); }

/* ---------- Filtre ---------- */
const filterOn = () => !!(F.q || F.cats.size || F.status !== 'all');
function matches(g) {
  if (F.q) { const q = F.q.toLocaleLowerCase('tr'); if (!(g.name + ' ' + g.title).toLocaleLowerCase('tr').includes(q)) return false; }
  if (F.cats.size && !F.cats.has(g.cat || '_')) return false;
  if (F.status !== 'all') { const placed = !!seatOfMap()[g.id]; if ((F.status === 'placed') !== placed) return false; }
  return true;
}

/* ---------- Plan (SVG) ---------- */
function planSVG(o = {}) {
  const live = !!o.live, sm = seatOfMap(), st = S.stage;
  const vb = o.vb || [0, 0, W, H];
  const font = 'font-family="system-ui,Segoe UI,Arial,sans-serif"';
  const serif = 'font-family="Palatino Linotype,Palatino,Georgia,serif"';
  let s = live
    ? `<svg id="plan" viewBox="${vb.join(' ')}" xmlns="http://www.w3.org/2000/svg" style="width:${UI.zoom * 100}%">`
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}" width="${vb[2]}" height="${vb[3]}">` + `<rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="#f1f6fc"/>`;
  if (o.title) s += `<text x="${vb[0] + vb[2] / 2}" y="${vb[1] + 34}" text-anchor="middle" font-size="26" font-weight="700" fill="#16365c" ${serif}>${esc(o.title)}</text>`;
  s += `<g data-stage="1"><rect x="${st.x}" y="${st.y}" width="${st.w}" height="${st.h}" rx="10" fill="#16365c" stroke="#c9a45c" stroke-width="4"/>` +
    `<text x="${st.x + st.w / 2}" y="${st.y + st.h / 2 + 7}" text-anchor="middle" font-size="22" font-weight="700" letter-spacing="8" fill="#f6e3b4" ${serif}>${esc(st.label)}</text></g>`;
  for (const t of S.tables) {
    const g = geom(t), n = filled(t), sel = o.sel === t.id;
    s += `<g data-table="${t.id}" transform="translate(${t.x} ${t.y})">`;
    const stroke = sel ? '#1f6fb2' : '#b08945', sw = sel ? 6 : 3;
    const bd = g.body, at = `class="tb" fill="${sel ? '#e3f0fc' : '#fcfdff'}" stroke="${stroke}" stroke-width="${sw}"`;
    s += `<g transform="rotate(${g.rot})">` +
      (bd.type === 'round' ? `<circle r="${bd.r}" ${at}/>` :
        bd.type === 'oval' ? `<ellipse rx="${bd.rx}" ry="${bd.ry}" ${at}/>` :
        bd.type === 'half' ? `<path d="M ${-bd.r} 0 A ${bd.r} ${bd.r} 0 0 1 ${bd.r} 0 Z" ${at}/>` :
        `<rect x="${-bd.w / 2}" y="${-bd.h / 2}" width="${bd.w}" height="${bd.h}" rx="8" ${at}/>`) + `</g>`;
    const ly = g.label.y, two = o.mode === 4 || !live;
    s += `<text x="${g.label.x}" y="${ly + (two ? 2 : 8)}" text-anchor="middle" font-size="${t.no > 99 ? 20 : 26}" font-weight="700" fill="#16365c" ${serif}>${t.no}</text>`;
    if (two) s += `<text x="${g.label.x}" y="${ly + 20}" text-anchor="middle" font-size="12" fill="${n === t.seats ? '#3f7a46' : '#5c6b7c'}" ${font}>${n}/${t.seats}</text>`;
    g.seats.forEach((p, i) => {
      const gid = S.assign[t.id + ':' + i], gu = gid && guest(gid);
      const dim = gu && o.dim && filterOn() && !matches(gu);
      const key = t.id + ':' + i;
      const state = live ? (gu && gu.id === UI.pick ? ' picked' : '') + (key === UI.just ? ' just' : '') : '';
      const open = live && UI.pick && !gu;             // empty seats invite a tap while a guest is picked
      s += `<g class="seat${state}" data-seat="${key}"${dim ? ' opacity=".25"' : ''}>` +
        (gu ? `<title>${esc(gu.name)}${gu.title ? ' — ' + esc(gu.title) : ''}</title>` : '') +
        (live ? `<circle cx="${p.x}" cy="${p.y}" r="19" fill="transparent"/>` : '') +
        `<circle class="dot" cx="${p.x}" cy="${p.y}" r="16" fill="${gu ? catColor(gu) : open ? '#e9f0df' : '#fff'}" stroke="${gu ? '#fff' : open ? '#6f7f5c' : '#8ba0b6'}" stroke-width="2"${gu ? '' : ' stroke-dasharray="4 3"'}/>` +
        (gu ? `<text x="${p.x}" y="${p.y + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff" ${font}>${esc(initials(gu.name))}</text>` : '') + `</g>`;
    });
    s += `</g>`;
  }
  return s + '</svg>';
}
function contentBounds() {
  const st = S.stage; let x0 = st.x, y0 = st.y, x1 = st.x + st.w, y1 = st.y + st.h;
  for (const t of S.tables) { const b = bbox(t); x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1); }
  return [Math.floor(x0 - 30), Math.floor(y0 - 70), Math.ceil(x1 - x0 + 60), Math.ceil(y1 - y0 + 100)];
}

/* ---------- Ortak parçalar ---------- */
function filterBar() {
  const counts = {}; S.guests.forEach(g => { const k = g.cat || '_'; counts[k] = (counts[k] || 0) + 1; });
  const chip = (id, name, color) => `<button class="chip ${F.cats.has(id) ? 'on' : ''}" style="--c:${color}" data-act="fcat" data-id="${id}">${esc(name)}<b>${counts[id] || 0}</b></button>`;
  return `<div class="filters">
    <input id="fSearch" aria-label="Misafir ara" data-inp="search" placeholder="İsim veya unvan ara…" value="${esc(F.q)}">
    <div class="chips">${S.cats.filter(c => S.step !== 4 || counts[c.id] || F.cats.has(c.id)).map(c => chip(c.id, c.name, c.color)).join('')}${counts._ ? chip('_', 'Kategorisiz', '#64748b') : ''}</div>
    <div class="row"><select data-chg="fstatus" aria-label="Duruma göre göster"><option value="all"${F.status === 'all' ? ' selected' : ''}>Tüm misafirler</option><option value="unplaced"${F.status === 'unplaced' ? ' selected' : ''}>Yerleşmemiş</option><option value="placed"${F.status === 'placed' ? ' selected' : ''}>Yerleşmiş</option></select>
    ${filterOn() ? '<button class="btn ghost sm" data-act="fclear">Temizle</button>' : ''}</div></div>`;
}
function listHTML(draggable) {
  const sm = seatOfMap(), list = S.guests.filter(matches);
  if (!S.guests.length) return '<div class="empty">Henüz misafir yok. 2. adımdan ekleyin.</div>';
  if (!list.length) return '<div class="empty">Filtreyle eşleşen misafir yok.</div>';
  return list.map(g => {
    const k = sm[g.id], on = draggable && UI.pick === g.id;
    return `<div class="gchip ${k ? 'done' : ''}${on ? ' picked' : ''}" style="--c:${catColor(g)}" ${draggable ? `data-gchip="${g.id}" data-act="pick" role="button" tabindex="0" aria-pressed="${on}"` : ''}>
      <span class="av" aria-hidden="true">${esc(initials(g.name))}</span>
      <div class="grow"><div class="nm">${esc(g.name)}</div><div class="tt">${esc(g.title)}${g.title ? ' · ' : ''}${esc(catName(g))}</div></div>
      ${k ? `<span class="tag">${labelOfKey(k)}</span>` : ''}${draggable ? '<span class="grip" data-grip title="Sürükle" aria-hidden="true">⠿</span>' : ''}</div>`;
  }).join('');
}

/* ---------- Görünümler ---------- */
const PRIVACY = 'Misafir listeniz yalnızca bu tarayıcıda saklanır, sunucuya gönderilmez.';
const WELCOME = `<div class="welcome"><h2>Etkinliğinizin oturma planı</h2>
  <p>Masaları kurun, misafirleri ekleyip koltuklara yerleştirin, planı yazdırın. Başlamak için bir <b>hazır salon düzeni</b> seçin.</p>
  <p class="priv">${PRIVACY}</p></div>`;
function view1() {
  const dups = {}; S.tables.forEach(t => dups[t.no] = (dups[t.no] || 0) + 1);
  const rows = sortedTables().map(t => `<div class="trow ${dups[t.no] > 1 ? 'dup' : ''}">
    <input class="no" type="number" min="1" value="${t.no}" data-chg="tbl" data-f="no" data-id="${t.id}" title="Masa numarası">
    <select data-chg="tbl" data-f="shape" data-id="${t.id}">${shapeOptions(t.shape)}</select>
    <input type="number" min="1" max="${MAXSEAT}" value="${t.seats}" data-chg="tbl" data-f="seats" data-id="${t.id}" title="Kişi sayısı">
    ${t.shape !== 'round' ?`<button class="x" data-act="rot" data-id="${t.id}" title="Döndür">↻</button>` : '<span></span>'}
    <button class="x" data-act="delTable" data-id="${t.id}" title="Sil">×</button></div>`).join('');
  const total = S.tables.reduce((a, t) => a + t.seats, 0);
  return `<div class="split"><aside class="side">
    <section class="card"><h3>Hazır salon düzenleri</h3>
      <div class="templates">${TEMPLATES.map((tp, i) => `<button class="tpl" data-act="template" data-n="${i}">${templatePreview(tp)}<b>${tp.name}</b><span>${tp.tables.length} masa · ${tp.tables.length * tp.seats} kişi</span></button>`).join('')}</div></section>
    <section class="card"><h3>Masa ekle</h3>
      <div class="tiles">${Object.keys(SHAPES).map(k => `<div class="tile ${UI.shape === k ? 'on' : ''}" data-tile="${k}" title="Seç veya plana sürükle">${shapeIcon(k)}<span>${SHAPES[k]}</span></div>`).join('')}</div>
      <p class="hint" style="margin:6px 0 10px">Şekli seçip ekleyin; fareyle plana da sürükleyebilirsiniz.</p>
      <div class="row"><label>Kişi<input type="number" min="1" max="${MAXSEAT}" value="${UI.seats}" data-chg="newopt" data-f="seats"></label>
      <label>Adet<input type="number" min="1" max="50" value="${UI.count}" data-chg="newopt" data-f="count"></label></div>
      <button class="btn wide" data-act="addTables">${SHAPES[UI.shape]} masa ekle</button></section>
    <section class="card"><h3>Masalar · ${S.tables.length} masa · ${total} kişilik</h3>
      ${S.tables.length ? `<button class="btn ghost sm" data-act="renumber">Konuma göre yeniden numarala</button><div class="tlist">${rows}</div>` : '<div class="empty">Henüz masa yok. Hazır bir düzenle başlayabilirsiniz.</div>'}</section>
    <section class="card"><h3>Sahne</h3>
      <div class="row"><label>Genişlik<input type="number" min="100" max="1500" value="${S.stage.w}" data-chg="stage" data-f="w"></label>
      <label>Yükseklik<input type="number" min="30" max="300" value="${S.stage.h}" data-chg="stage" data-f="h"></label></div>
      <label class="fld">Yazı<input value="${esc(S.stage.label)}" data-chg="stageLabel"></label></section>
  </aside><div class="stagecol">${zoomBar('Salon planı')}<div class="canvasWrap"><div class="planbox">${planSVG({ live: true, mode: 1 })}</div></div>${S.tables.length || S.guests.length ? '' : WELCOME}
  <p class="hint">Masaları ve sahneyi sürükleyerek yerleştirin; masalar üst üste binemez. Yuvarlak dışındaki masalar ↻ ile döner.</p></div></div>`;
}

const shapeOptions = sel => Object.keys(SHAPES).map(k => `<option value="${k}"${k === sel ? ' selected' : ''}>${SHAPES[k]}</option>`).join('');
function shapeIcon(k) {
  const a = 'fill="#fcfdff" stroke="#b08945" stroke-width="2"', d = (x, y) => `<circle cx="${x}" cy="${y}" r="3.5" fill="#2c5580"/>`;
  const body = {
    round: `<circle cx="28" cy="20" r="11" ${a}/>${d(28, 5)}${d(43, 20)}${d(28, 35)}${d(13, 20)}`,
    square: `<rect x="18" y="10" width="20" height="20" rx="3" ${a}/>${d(28, 5)}${d(28, 35)}${d(13, 20)}${d(43, 20)}`,
    rect: `<rect x="12" y="13" width="32" height="14" rx="3" ${a}/>${d(20, 8)}${d(36, 8)}${d(20, 32)}${d(36, 32)}`,
    oval: `<ellipse cx="28" cy="20" rx="16" ry="9" ${a}/>${d(28, 7)}${d(46, 20)}${d(28, 33)}${d(10, 20)}`,
    half: `<path d="M 14 28 A 14 14 0 0 1 42 28 Z" ${a}/>${d(11, 20)}${d(28, 9)}${d(45, 20)}`,
    banquet: `<rect x="10" y="14" width="36" height="12" rx="3" ${a}/>${d(18, 9)}${d(28, 9)}${d(38, 9)}${d(18, 31)}${d(28, 31)}${d(38, 31)}${d(4, 20)}${d(52, 20)}`,
  }[k];
  return `<svg viewBox="0 0 56 40" width="56" height="40">${body}</svg>`;
}
function zoomBar(title) {
  return `<div class="zoombar"><em>${title}${narrow() ? '<small>İki parmakla yakınlaştırın</small>' : ''}</em><button class="x" data-act="zoomOut" title="Uzaklaştır" aria-label="Uzaklaştır">−</button><span id="zlabel">${Math.round(UI.zoom * 100)}%</span><button class="x" data-act="zoomIn" title="Yakınlaştır" aria-label="Yakınlaştır">+</button><button class="btn ghost sm" data-act="zoomFit">Sığdır</button></div>`;
}

function guestRows() {
  const sm = seatOfMap();
  return S.guests.map((g, i) => `<tr><td class="n">${i + 1}</td>
    <td><input value="${esc(g.name)}" aria-label="Ad Soyad" data-chg="guest" data-f="name" data-id="${g.id}"></td>
    <td><input value="${esc(g.title)}" placeholder="Unvan" aria-label="Unvan" data-chg="guest" data-f="title" data-id="${g.id}"></td>
    <td><select data-chg="guest" data-f="cat" data-id="${g.id}">${catOptions(g.cat)}</select></td>
    <td>${sm[g.id] ? `<span class="tag">${labelOfKey(sm[g.id])}</span>` : ''}</td>
    <td><button class="x" data-act="delGuest" data-id="${g.id}" title="Sil">×</button></td></tr>`).join('');
}
const catOptions = sel => `<option value="">Kategorisiz</option>` + S.cats.map(c => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(c.name)}</option>`).join('');

function view2() {
  return `<div class="page"><div class="cols${S.guests.length ? ' guests-first' : ''}">
    <div class="stack">
    <form class="card" data-submit="addGuest"><h3>Misafir ekle</h3><p class="hint" style="margin-top:0">${PRIVACY}</p>
      <label class="fld">Ad Soyad<input id="gName" required autocomplete="off"></label>
      <div class="pair"><label class="fld">Unvan<input id="gTitle" autocomplete="off"></label>
      <label class="fld">Kategori<select id="gCat">${catOptions('')}</select></label></div>
      <button class="btn wide">Ekle</button></form>
    <section class="card"><h3>Toplu ekle</h3>
      <p class="hint" style="margin-top:0">Her satıra bir misafir: <b>Ad Soyad; Unvan; Kategori</b> (Excel'den yapıştırabilirsiniz).</p>
      <textarea id="bulk" placeholder="Ayşe Yılmaz; Milletvekili; Siyasetçi&#10;Prof. Dr. Ali Kaya; Rektör; Akademisyen"></textarea>
      ${UI.bulkErr ? `<div class="warn">${esc(UI.bulkErr)}</div>` : ''}
      <div class="btns" style="margin-top:8px"><button class="btn" data-act="bulkAdd">Listeye ekle</button>
      <label class="btn ghost" style="cursor:pointer">CSV içe aktar<input type="file" accept=".csv,.txt" data-chg="csv" hidden></label></div></section>
    </div>
    <section class="card glcard"><h3>Misafirler (${S.guests.length})</h3>
      ${S.guests.length ? `<table class="gt"><thead><tr><th></th><th>Ad Soyad</th><th>Unvan</th><th>Kategori</th><th>Masa</th><th></th></tr></thead><tbody>${guestRows()}</tbody></table>` : '<div class="empty">Liste boş.</div>'}
    </section></div></div>`;
}

function view3() {
  const counts = {}; S.guests.forEach(g => counts[g.cat] = (counts[g.cat] || 0) + 1);
  const cats = S.cats.map(c => `<div class="catrow"><input type="color" value="${c.color}" data-chg="catcolor" data-id="${c.id}">
    <input value="${esc(c.name)}" data-chg="catname" data-id="${c.id}"><span class="tag">${counts[c.id] || 0}</span>
    <button class="x" data-act="delCat" data-id="${c.id}" title="Sil">×</button></div>`).join('');
  return `<div class="page"><div class="cols">
    <div class="stack">
    <section class="card"><h3>Filtrele</h3>${filterBar()}</section>
    <section class="card"><h3>Kategoriler</h3>${cats}
      <form class="row" data-submit="addCat"><input id="newCat" placeholder="Yeni kategori" required><button class="btn sm">Ekle</button></form></section>
    </div>
    <section class="card"><h3>Sonuç <span id="fcount">(${S.guests.filter(matches).length} / ${S.guests.length})</span></h3>
      <div class="glist" id="glist" style="max-height:none">${listHTML(false)}</div></section></div></div>`;
}

function view4() {
  const sm = seatOfMap(), placed = Object.keys(sm).length, seatsTotal = S.tables.reduce((a, t) => a + t.seats, 0);
  const st = tbl(UI.sel), picked = guest(UI.pick);
  let box = '';
  if (st) {
    const occ = [], seats = [];
    for (let i = 0; i < st.seats; i++) {
      const key = st.id + ':' + i, gu = guest(S.assign[key]);
      if (gu) occ.push(gu);
      seats.push(`<button class="sbtn${gu ? ' full' : ''}${gu && gu.id === UI.pick ? ' picked' : ''}" data-act="seat" data-key="${key}" ${gu ? `style="--c:${catColor(gu)}"` : ''} aria-label="Koltuk ${i + 1}: ${gu ? esc(gu.name) : 'boş'}">${gu ? esc(initials(gu.name)) : i + 1}</button>`);
    }
    box = `<section class="card tbox"><h3>Masa ${st.no} · ${occ.length}/${st.seats}</h3><div class="seatgrid">${seats.join('')}</div>${occ.length ? '<ol>' + occ.map(g => `<li><span>${esc(g.name)}</span> <button class="x" data-act="unassign" data-id="${g.id}" title="Masadan çıkar" aria-label="${esc(g.name)} masadan çıkar">×</button></li>`).join('') + '</ol>' : ''}</section>`;
  }
  const bar = picked ? `<div class="pickbar" role="status"><span><b>${esc(picked.name)}</b> için koltuğa dokunun</span>
    ${sm[picked.id] ? `<button class="btn sm" data-act="unassign" data-id="${picked.id}">Kaldır</button>` : ''}<button class="btn sm" data-act="zoomFit">Sığdır</button><button class="btn sm" data-act="unpick">Vazgeç</button></div>` : '';
  return `<div class="split"><aside class="side">
    ${box}<section class="card"><h3>Misafirler</h3>${filterBar()}</section>
    <div id="autoSeat">${autoButton()}</div>
    <div class="glist" id="glist">${listHTML(true)}</div>
    <div class="stats"><div><b>${S.guests.length}</b><span>Misafir</span></div><div><b>${placed}</b><span>Yerleşen</span></div><div><b>${seatsTotal - placed}</b><span>Boş koltuk</span></div></div>
  </aside><div class="stagecol">${bar || zoomBar(st ? 'Masa ' + st.no : `${placed}/${S.guests.length} yerleşti`)}<div class="canvasWrap"><div class="planbox" id="planWrap">${planSVG({ live: true, mode: 4, sel: UI.sel, dim: true })}</div></div>
  <p class="hint">Misafire, sonra bir koltuğa tıklayın (ya da sürükleyin). Masadan çıkarmak için koltuğa çift tıklayın veya plan dışına sürükleyin.</p></div></div>`;
}

function view5() {
  const sm = seatOfMap(), un = S.guests.filter(g => !sm[g.id]);
  const empty = S.tables.reduce((a, t) => a + t.seats - filled(t), 0);
  const cards = sortedTables().map(t => {
    const items = []; for (let i = 0; i < t.seats; i++) { const gu = guest(S.assign[t.id + ':' + i]); if (gu) items.push(gu); }
    return `<div class="tcard"><h4>Masa ${t.no}<small>${items.length}/${t.seats}</small></h4>${items.length ? '<ol>' + items.map(g => `<li>${esc(g.name)}${g.title ? ` <small>${esc(g.title)}</small>` : ''}</li>`).join('') + '</ol>' : '<small>Boş</small>'}</div>`;
  }).join('');
  return `<div class="page">
    ${un.length ? `<div class="warn">${un.length} misafir henüz bir masaya yerleşmedi. ${empty} boş koltuk var.</div>` : ''}
    <section class="card"><h3>Dışa aktar</h3><div class="btns">
      <button class="btn" data-act="exPng">${canSharePicture() ? "Planı resim olarak paylaş" : "Plan görseli (PNG)"}</button>
      <button class="btn" data-act="exPrint">Yazdır / PDF</button>
      <button class="btn" data-act="exDoor">Kapı listesi (ada göre)</button>
      <button class="btn ghost" data-act="exCsv">Liste (CSV / Excel)</button>
      <button class="btn ghost" data-act="exJson">Planı kaydet (JSON)</button>
      <label class="btn ghost" style="cursor:pointer">Plan yükle (JSON)<input type="file" accept=".json" data-chg="jsonload" hidden></label>
      <button class="btn ghost danger" data-act="reset">Yeni plan</button></div>
      <p class="hint" style="margin-bottom:0">PDF için "Yazdır" penceresinde hedef olarak “PDF olarak kaydet”i seçin.</p></section>
    <section class="card"><h3>Plan önizleme</h3>${planSVG({ live: false, vb: contentBounds(), title: S.event }).replace('<svg ', '<svg style="width:100%;height:auto;border:1px solid var(--line);border-radius:12px" ')}</section>
    <section class="card"><h3>Masa listesi</h3><div class="cardsGrid">${cards || '<div class="empty">Masa yok.</div>'}</div></section></div>`;
}

/* ---------- Render ---------- */
function render() {
  const ae = document.activeElement, id = ae && ae.id, pos = ae && ae.selectionStart;
  const sd = $('.side'), ss = sd ? sd.scrollTop : 0, ws = window.scrollY;
  const cw = $('.canvasWrap'), cl = cw ? cw.scrollLeft : 0, ct = cw ? cw.scrollTop : 0;
  if (UI.pick && !guest(UI.pick)) UI.pick = null;
  if (!S.guests.length) $('#backupBar').hidden = true;
  document.body.classList.toggle('fit', S.step === 1 || S.step === 4);
  $('#stepper').innerHTML = STEPS.map((n, i) => `<button class="step ${S.step === i + 1 ? 'on' : ''}" data-act="step" data-n="${i + 1}"${S.step === i + 1 ? ' aria-current="step"' : ''}><i>${i + 1}</i>${n}</button>`).join('');
  $('#view').innerHTML = [null, view1, view2, view3, view4, view5][S.step]();
  const ev = $('#eventName'); if (document.activeElement !== ev) ev.value = S.event;
  if ($('.side')) $('.side').scrollTop = ss; window.scrollTo(0, ws);
  const w = $('.canvasWrap'); if (w) { w.scrollLeft = cl; w.scrollTop = ct; }
  UI.just = null;
  if (UI.centre) { centreOn(tbl(UI.centre)); UI.centre = null; }
  if (id) { const el = document.getElementById(id); if (el && el !== ev) { el.focus(); try { el.setSelectionRange(pos, pos); } catch { } } }
}
// Zooms so that the table's seats are finger-sized and scrolls it to the middle of the plan.
function centreOn(t) {
  const w = $('.canvasWrap'), svg = $('#plan'); if (!t || !w || !svg) return;
  const b = bbox(t), fit = Math.min(w.clientWidth / (b.x1 - b.x0), w.clientHeight / (b.y1 - b.y0));
  setZoom(clamp(fit, 1.3, 1.6) * W / w.clientWidth);
  const scale = svg.getBoundingClientRect().width / W;
  w.scrollLeft = (b.x0 + b.x1) / 2 * scale - w.clientWidth / 2;
  w.scrollTop = (b.y0 + b.y1) / 2 * scale - w.clientHeight / 2;
}
// True when seats on screen are too small to hit with a finger.
const seatsTiny = () => narrow() && $('#plan').getBoundingClientRect().width / W < 1.15;
function selectTable(id) {
  UI.sel = id;
  if (id && seatsTiny()) UI.centre = id;
  render();
  if (id && $('.side')) $('.side').scrollTop = 0;
}
let lastTap = { key: null, at: 0 };
function tapSeat(key) {
  const occ = S.assign[key], tid = parseKey(key).tid, now = Date.now();
  const again = lastTap.key === key && now - lastTap.at < 450;
  lastTap = { key, at: now };
  if (again && occ) { delete S.assign[key]; UI.pick = null; lastTap.key = null; toast(guest(occ).name + ' masadan çıkarıldı'); commit(); return; }
  if (UI.pick && UI.pick !== occ) { const gid = UI.pick; UI.pick = null; place(gid, key); return; }
  UI.pick = occ && UI.pick !== occ ? occ : null;
  UI.sel = tid;
  if (!occ) toast('Önce listeden bir misafir seçin');
  render();
}
function commit() { save(); render(); }

/* ---------- Eylemler ---------- */
function newTable() {
  return { id: uid(), no: Math.max(0, ...S.tables.map(t => t.no)) + 1, shape: UI.shape, seats: clamp(+UI.seats || 1, 1, MAXSEAT), rot: 0, x: 0, y: 0 };
}
function addTables() {
  const n = clamp(+UI.count || 1, 1, 50); let added = 0;
  for (let i = 0; i < n; i++) {
    const t = newTable(), p = firstSpot(t);
    if (!p) { toast('Planda boş yer kalmadı'); break; }
    Object.assign(t, p); S.tables.push(t); added++;
  }
  if (added) commit();
}
function addTableAt(x, y) {
  const t = newTable(), p = nearestSpot(t, Math.round(x / 10) * 10, Math.round(y / 10) * 10);
  if (!p) { toast('Planda boş yer yok'); return; }
  Object.assign(t, p); S.tables.push(t); UI.sel = null; commit();
}
// Şekil/kişi/dönüş değişince çakışma olursa en yakın boş yere kaydırır, yer yoksa geri alır
function reshape(t, mutate) {
  const old = { shape: t.shape, seats: t.seats, rot: t.rot, x: t.x, y: t.y };
  mutate();
  if (!tableFits(t, t.x, t.y)) {
    const p = nearestSpot(t, t.x, t.y);
    if (p) { t.x = p.x; t.y = p.y; } else { Object.assign(t, old); toast('Bu değişiklik için planda yer yok'); return; }
  }
  const r = trimSeats(t); if (r) toast(r + ' misafir yerleşimden çıkarıldı');
}
const setZoom = (z, ax, ay) => {
  const wrap = $('.canvasWrap'), svg = $('#plan'); if (!wrap || !svg) return;
  const old = UI.zoom; UI.zoom = clamp(Math.round(z * 100) / 100, .3, MAXZOOM);
  const r = wrap.getBoundingClientRect(), px = (ax ?? r.left + r.width / 2) - r.left, py = (ay ?? r.top + r.height / 2) - r.top;
  const fx = (wrap.scrollLeft + px) / old, fy = (wrap.scrollTop + py) / old;
  svg.style.width = UI.zoom * 100 + '%';
  wrap.scrollLeft = fx * UI.zoom - px; wrap.scrollTop = fy * UI.zoom - py;
  const l = $('#zlabel'); if (l) l.textContent = Math.round(UI.zoom * 100) + '%';
};
function trimSeats(t) { let r = 0; for (const k of Object.keys(S.assign)) { const p = parseKey(k); if (p.tid === t.id && p.idx >= t.seats) { delete S.assign[k]; r++; } } return r; }
function category(name) {
  name = name.trim(); if (!name) return '';
  let c = S.cats.find(c => c.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'));
  if (!c) { c = { id: uid(), name, color: PALETTE[S.cats.length % PALETTE.length] }; S.cats.push(c); }
  return c.id;
}
function parseCSV(text) {
  const first = text.split(/\r?\n/).find(l => l.trim()) || '';
  const d = [';', '\t', ','].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === d) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  row.push(cell); rows.push(row);
  return rows.map(r => r.map(c => c.trim())).filter(r => r.some(Boolean));
}
/* Columns are found by their headings, so our own exported list (Masa No; Koltuk; Ad Soyad; …) can be read back.
   Without a heading row the order is name; title; category. */
const HEADS = {
  name: ['ad', 'ad soyad', 'ad soyadı', 'adı soyadı', 'adı', 'isim', 'isim soyisim', 'misafir', 'name'],
  last: ['soyad', 'soyadı', 'soyisim', 'surname'],
  title: ['unvan', 'ünvan', 'unvanı', 'ünvanı', 'görev', 'görevi', 'title'],
  cat: ['kategori', 'grup', 'category'],
};
function columnsOf(row) {
  const cells = row.map(c => c.toLocaleLowerCase('tr').replace(/\s+/g, ' '));
  const at = key => cells.findIndex(c => HEADS[key].includes(c) || HEADS[key].includes(c.replace(/ı/g, 'i')));
  const col = { name: at('name'), last: at('last'), title: at('title'), cat: at('cat') };
  const known = Object.values(col).filter(i => i >= 0).length;
  if (col.name < 0 || (col.name > 0 && known < 2)) return null;      // a guest, not a heading
  return col.name === 0 && known === 1 ? { name: 0, last: -1, title: 1, cat: 2 } : col;
}
function importRows(text) {
  let rows = parseCSV(text);
  const head = rows.length ? columnsOf(rows[0]) : null, col = head || { name: 0, last: -1, title: 1, cat: 2 };
  if (head) rows = rows.slice(1);
  const plain = v => (v || '').replace(/^'(?=\s*[=+\-@＝＋－＠])/, '');     // the mark our export puts before a formula
  let n = 0;
  for (const r of rows) {
    const name = [plain(r[col.name]), plain(r[col.last])].filter(Boolean).join(' '); if (!name) continue;
    const c = plain(r[col.cat]);
    S.guests.push({ id: uid(), name, title: plain(r[col.title]), cat: c === NO_CAT ? '' : category(c) }); n++;
  }
  return n;
}
/* Excel on Turkish Windows saves "CSV" as windows-1254 and "Unicode text" as UTF-16. */
function decodeText(buffer) {
  const b = new Uint8Array(buffer);
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1254').decode(b); }
}

function askConfirm(message, onOk, okLabel = 'Sil') {
  const d = $('#confirm');
  $('#confirm [value="ok"]').textContent = okLabel;
  $('#confirmText').textContent = message;
  d.returnValue = '';                                       // Esc keeps the previous value otherwise
  d.addEventListener('close', () => { if (d.returnValue === 'ok') onOk(); }, { once: true });
  d.showModal();
}

const act = {
  undo() {
    const prev = undoStack.pop(); if (!prev) return;
    S = Object.assign(sanitizeState(JSON.parse(prev)), { step: S.step });
    UI.sel = UI.pick = null; lastSnap = snap(); $('#undo').hidden = !undoStack.length;
    commit(); toast('Geri alındı');
  },
  step(el) { S.step = +el.dataset.n; UI.zoom = 1; UI.pick = null; save(); showBackupBar(); render(); window.scrollTo(0, 0); if ($('.side')) $('.side').scrollTop = 0; },
  template(el) {
    const tp = TEMPLATES[+el.dataset.n];
    const apply = () => { applyTemplate(tp); UI.zoom = 1; UI.sel = null; commit(); toast(tp.name + ' hazır'); };
    if (!S.tables.length) return apply();
    const n = Object.keys(S.assign).length;
    askConfirm(`Mevcut ${S.tables.length} masa silinip “${tp.name}” düzeni kurulsun mu?` + (n ? ` ${n} misafir masadan çıkarılacak; misafir listesi korunur.` : ''), apply, 'Değiştir');
  },
  pick(el) {
    if (Date.now() - dragEnded < 60) return;               // click that trails a drag
    UI.pick = UI.pick === el.dataset.gchip ? null : el.dataset.gchip;
    const side = $('.side').scrollTop; render(); $('.side').scrollTop = side;
  },
  unpick() { UI.pick = null; render(); },
  seat(el) { tapSeat(el.dataset.key); },
  autoSeat,
  addTables,
  delTable(el) {
    const t = tbl(el.dataset.id), n = filled(t);
    askConfirm(`Masa ${t.no} silinsin mi?` + (n ? ` ${n} misafir masadan çıkarılacak.` : ''), () => {
      for (const k of Object.keys(S.assign)) if (parseKey(k).tid === t.id) delete S.assign[k];
      S.tables = S.tables.filter(x => x !== t); commit();
    });
  },
  rot(el) { const t = tbl(el.dataset.id); reshape(t, () => { t.rot = ((t.rot || 0) + 90) % 360; }); commit(); },
  zoomIn() { setZoom(UI.zoom * 1.25); },
  zoomOut() { setZoom(UI.zoom / 1.25); },
  zoomFit() { setZoom(1); const w = $('.canvasWrap'); if (w) { w.scrollLeft = 0; w.scrollTop = 0; } },
  renumber() { const rows = [...S.tables].sort((a, b) => Math.round(a.y / 120) - Math.round(b.y / 120) || a.x - b.x); rows.forEach((t, i) => t.no = i + 1); commit(); },
  bulkAdd() { const v = $('#bulk').value; const n = importRows(v); UI.bulkErr = n ? '' : 'Eklenecek satır bulunamadı.'; if (n) toast(n + ' misafir eklendi'); commit(); },
  delGuest(el) {
    const id = el.dataset.id;
    askConfirm(`“${guest(id).name}” adlı misafir silinsin mi?`, () => {
      for (const [k, g] of Object.entries(S.assign)) if (g === id) delete S.assign[k];
      S.guests = S.guests.filter(g => g.id !== id); commit();
    });
  },
  delCat(el) {
    const id = el.dataset.id, n = S.guests.filter(g => g.cat === id).length;
    askConfirm(`“${cat(id).name}” kategorisi silinsin mi?` + (n ? ` ${n} misafir kategorisiz kalacak.` : ''), () => {
      S.guests.forEach(g => { if (g.cat === id) g.cat = ''; });
      S.cats = S.cats.filter(c => c.id !== id); F.cats.delete(id); commit();
    });
  },
  fcat(el) { const id = el.dataset.id; F.cats.has(id) ? F.cats.delete(id) : F.cats.add(id); render(); },
  fclear() { F.q = ''; F.cats.clear(); F.status = 'all'; render(); },
  unassign(el) { const k = seatOfMap()[el.dataset.id]; if (k) delete S.assign[k]; UI.pick = null; commit(); },
  exPng: exportPng, exPrint: exportPrint, exDoor: exportDoorList, exCsv: exportCsv, exJson: exportJson,
  backupNow() { exportJson(); toast('Yedek indirildi'); },
  backupLater() { backup.snooze = Date.now() + BACKUP_SNOOZE; storeBackup(); $('#backupBar').hidden = true; },
  reset() { askConfirm('Tüm plan (masalar ve misafirler) silinsin mi?', () => { S = freshState(); S.step = 1; UI.sel = UI.pick = null; UI.zoom = 1; commit(); }); },
};
const chg = {
  event(el) { S.event = el.value; save(); },
  stage(el) {
    const f = el.dataset.f, st = S.stage, v = clamp(+el.value || st[f], f === 'w' ? 100 : 30, f === 'w' ? W : 300);
    if (stageFits(st.x, st.y, { ...st, [f]: v })) st[f] = v; else toast('Sahne masalarla çakışıyor veya plana sığmıyor');
    commit();
  },
  stageLabel(el) { S.stage.label = el.value; save(); },
  newopt(el) { UI[el.dataset.f] = el.dataset.f === 'shape' ? el.value : +el.value; },
  tbl(el) {
    const t = tbl(el.dataset.id), f = el.dataset.f;
    if (f === 'no') t.no = Math.max(1, parseInt(el.value) || t.no);
    else if (f === 'shape') reshape(t, () => { t.shape = el.value; });
    else if (f === 'seats') reshape(t, () => { t.seats = clamp(parseInt(el.value) || t.seats, 1, MAXSEAT); });
    commit();
  },
  guest(el) { const g = guest(el.dataset.id), f = el.dataset.f; g[f] = f === 'cat' ? el.value : el.value.trim(); if (f === 'name' && !g.name) g.name = '?'; save(); if (f === 'cat') render(); },
  catname(el) { const c = cat(el.dataset.id); c.name = el.value.trim() || c.name; commit(); },
  catcolor(el) { cat(el.dataset.id).color = el.value; save(); },
  fstatus(el) { F.status = el.value; render(); },
  csv(el) { const f = el.files[0]; if (!f) return; f.arrayBuffer().then(b => { const n = importRows(decodeText(b)); toast(n + ' misafir içe aktarıldı'); commit(); }); },
  jsonload(el) {
    const f = el.files[0]; if (!f) return;
    f.text().then(t => { try { const d = JSON.parse(t); if (!d || !Array.isArray(d.guests)) throw 0; const next = sanitizeState(d); if (!next) throw 0; S = Object.assign(next, { step: 5 }); UI.sel = null; commit(); markBackedUp(); toast('Plan yüklendi'); } catch { toast('Geçersiz plan dosyası'); } });
  },
};
const submit = {
  addGuest() {
    const name = $('#gName').value.trim(); if (!name) return;
    S.guests.push({ id: uid(), name, title: $('#gTitle').value.trim(), cat: $('#gCat').value }); commit(); $('#gName').focus();
  },
  addCat() { const n = $('#newCat').value; if (n.trim()) { category(n); commit(); } },
};

document.addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (a && act[a.dataset.act]) act[a.dataset.act](a, e); });
document.addEventListener('change', e => { const a = e.target.closest('[data-chg]'); if (a && chg[a.dataset.chg]) chg[a.dataset.chg](a, e); });
document.addEventListener('submit', e => { const f = e.target.closest('[data-submit]'); if (f) { e.preventDefault(); submit[f.dataset.submit](); } });
document.addEventListener('input', e => {
  if (e.target.dataset.inp !== 'search') return;
  F.q = e.target.value; refreshResults();
});
function refreshResults() {
  const gl = $('#glist'); if (gl) gl.innerHTML = listHTML(S.step === 4);
  const as = $('#autoSeat'); if (as) as.innerHTML = autoButton();
  const fc = $('#fcount'); if (fc) fc.textContent = `(${S.guests.filter(matches).length} / ${S.guests.length})`;
  const pw = $('#planWrap'); if (pw) pw.innerHTML = planSVG({ live: true, mode: 4, sel: UI.sel, dim: true });
}
document.addEventListener('wheel', e => {
  if (!(e.ctrlKey || e.metaKey) || !$('#plan') || !e.target.closest('.canvasWrap')) return;
  e.preventDefault(); setZoom(UI.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX, e.clientY);
}, { passive: false });
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !e.target.closest('input,textarea,dialog')) { e.preventDefault(); act.undo(); return; }
  if (e.key === 'Escape' && UI.pick) { UI.pick = null; render(); return; }
  const chip = e.target.closest?.('[data-gchip]');
  if (chip && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); act.pick(chip); $(`[data-gchip="${chip.dataset.gchip}"]`)?.focus(); }
});

/* ---------- Sürükle-bırak ---------- */
function svgPoint(e) { const svg = $('#plan'), p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); }
let drag = null, dragEnded = 0;

/* Two-finger zoom on the plan; a second finger cancels any one-finger drag. */
const touches = new Map();
let pinch = 0;
const spread = () => { const [a, b] = [...touches.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
function touchEnd(e) { touches.delete(e.pointerId); if (touches.size < 2) pinch = 0; }
document.addEventListener('pointerup', touchEnd);
document.addEventListener('pointercancel', touchEnd);

document.addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch') {
    if (e.isPrimary) touches.clear();
    if (e.target.closest('.canvasWrap')) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) {
      if (drag && drag.kind === 'move') commit();
      drag = null; pinch = spread().d; e.preventDefault(); return;
    }
    if (touches.size > 2) return;
  }
  if (e.button !== 0) return;
  const plan = $('#plan');
  const tile = S.step === 1 && e.target.closest('[data-tile]');
  if (tile) { drag = { kind: 'tile', shape: tile.dataset.tile, sx: e.clientX, sy: e.clientY }; e.preventDefault(); return; }
  if (S.step === 1 && plan && plan.contains(e.target)) {
    const tg = e.target.closest('[data-table]'), sg = e.target.closest('[data-stage]');
    if (!tg && !sg) { drag = panFrom(e); e.preventDefault(); return; }
    const obj = tg ? tbl(tg.dataset.table) : S.stage, p = svgPoint(e);
    drag = { kind: 'move', obj, el: tg || sg, dx: p.x - obj.x, dy: p.y - obj.y, isStage: !tg, g: tg ? geom(obj) : null };
    e.preventDefault(); return;
  }
  if (S.step === 4) {
    const chip = e.target.closest('[data-gchip]'), inPlan = plan && plan.contains(e.target), seat = inPlan ? e.target.closest('[data-seat]') : null;
    // On touch the list must stay scrollable, so only the grip starts a drag; a tap arrives as a click.
    if (chip) { if (e.pointerType === 'mouse' || e.target.closest('[data-grip]')) drag = { kind: 'guest', gid: chip.dataset.gchip, from: null, sx: e.clientX, sy: e.clientY }; }
    else if (seat && S.assign[seat.dataset.seat]) drag = { kind: 'guest', gid: S.assign[seat.dataset.seat], from: seat.dataset.seat, sx: e.clientX, sy: e.clientY };
    else if (inPlan) drag = panFrom(e, seat && seat.dataset.seat, e.target.closest('[data-table]')?.dataset.table);
    if (drag) e.preventDefault();
  }
});
function panFrom(e, seat, table) {
  const w = $('.canvasWrap');
  return { kind: 'pan', seat, table, sx: e.clientX, sy: e.clientY, left: w.scrollLeft, top: w.scrollTop };
}
document.addEventListener('pointermove', e => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && touches.size === 2) {
    const s = spread();
    if (Math.abs(s.d - pinch) > 4) { setZoom(UI.zoom * s.d / pinch, s.x, s.y); pinch = s.d; }
    return;
  }
  if (!drag) return;
  if (drag.kind === 'pan') {
    if (!drag.started && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 8) return;
    drag.started = true;
    const w = $('.canvasWrap'); w.scrollLeft = drag.left - (e.clientX - drag.sx); w.scrollTop = drag.top - (e.clientY - drag.sy);
    return;
  }
  if (drag.kind === 'move') {
    const p = svgPoint(e), o = drag.obj, nx = Math.round((p.x - drag.dx) / 10) * 10, ny = Math.round((p.y - drag.dy) / 10) * 10;
    const fits = drag.isStage ? (x, y) => stageFits(x, y) : (x, y) => tableFits(o, x, y, drag.g);
    // Çakışma varsa engellenen eksende dur, serbest eksende kay
    const pos = [[nx, ny], [nx, o.y], [o.x, ny]].find(([x, y]) => fits(x, y));
    drag.el.classList.toggle('blocked', !pos || pos[0] !== nx || pos[1] !== ny);
    if (!pos) return;
    o.x = pos[0]; o.y = pos[1];
    if (drag.isStage) { drag.el.firstElementChild.setAttribute('x', o.x); drag.el.firstElementChild.setAttribute('y', o.y); drag.el.lastElementChild.setAttribute('x', o.x + o.w / 2); drag.el.lastElementChild.setAttribute('y', o.y + o.h / 2 + 7); }
    else drag.el.setAttribute('transform', `translate(${o.x} ${o.y})`);
    return;
  }
  if (drag.kind === 'tile') {
    if (!drag.started && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
    if (!drag.started) { drag.started = true; drag.ghost = document.createElement('div'); drag.ghost.className = 'ghost-drag'; drag.ghost.textContent = SHAPES[drag.shape] + ' masa'; document.body.appendChild(drag.ghost); }
    drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px';
    return;
  }
  if (!drag.started && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
  if (!drag.started) { drag.started = true; drag.ghost = document.createElement('div'); drag.ghost.className = 'ghost-drag'; drag.ghost.style.borderLeftColor = catColor(guest(drag.gid)); drag.ghost.textContent = guest(drag.gid).name; document.body.appendChild(drag.ghost); }
  drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px';
  document.querySelectorAll('.seat.hot').forEach(n => n.classList.remove('hot'));
  const s = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-seat]'); if (s) s.classList.add('hot');
});
function endDrag(e, cancel) {
  if (!drag) return; const d = drag; drag = null;
  if (d.kind === 'move') { commit(); return; }
  if (d.kind === 'pan') {
    if (cancel || d.started || S.step !== 4) return;
    // An unzoomed phone plan first zooms to the table; seats become tappable after that.
    if (d.table && seatsTiny()) return selectTable(d.table);
    if (d.seat) return tapSeat(d.seat);
    UI.pick = null; selectTable(d.table || null);
    return;
  }
  if (d.kind === 'tile') {
    if (d.ghost) d.ghost.remove();
    if (cancel) return;
    if (!d.started) { UI.shape = d.shape; render(); return; }           // tıklama: şekli seç
    const plan = $('#plan'), r = plan && plan.getBoundingClientRect();
    if (r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
      UI.shape = d.shape; const p = svgPoint(e); addTableAt(p.x, p.y);
    }
    return;
  }
  document.querySelectorAll('.seat.hot').forEach(n => n.classList.remove('hot'));
  if (d.ghost) d.ghost.remove();
  if (cancel) return;
  if (!d.started) {
    if (d.from) { const tid = parseKey(d.from).tid; if (seatsTiny()) selectTable(tid); else tapSeat(d.from); }
    return;                                              // a chip tap is handled by the click event
  }
  dragEnded = Date.now();
  const el = document.elementFromPoint(e.clientX, e.clientY), seat = el?.closest('[data-seat]');
  if (seat) place(d.gid, seat.dataset.seat);
  else if (d.from && !el?.closest('#plan')) { delete S.assign[d.from]; commit(); }
}
document.addEventListener('pointerup', e => endDrag(e, false));
document.addEventListener('pointercancel', e => endDrag(e, true));

function place(gid, key) {
  const prev = seatOfMap()[gid], occ = S.assign[key];
  if (occ === gid) return;
  if (prev) delete S.assign[prev];
  if (occ) { if (prev) S.assign[prev] = occ; else toast(guest(occ).name + ' masadan çıkarıldı'); }
  S.assign[key] = gid; UI.sel = parseKey(key).tid; UI.pick = null; UI.just = key; commit();
}

// Seats the listed guests who have no seat yet, each category together; nobody already seated moves.
const waiting = () => { const sm = seatOfMap(); return S.guests.filter(g => !sm[g.id] && matches(g)); };
function seatGroup(group) {
  let left = group.slice();
  const categoryId = group[0].cat;
  while (left.length) {
    const tables = sortedTables().map(t => {
      const seats = [...Array(t.seats).keys()], there = seats.map(i => guest(S.assign[t.id + ':' + i])).filter(Boolean);
      const own = there.filter(g => g.cat === categoryId).length, free = t.seats - there.length;
      return { t, free, own, strangers: there.length - own, fits: free >= left.length };
    }).filter(x => x.free);
    if (!tables.length) break;
    // Where the whole rest fits: beside their own people, then away from other groups, then the tightest table.
    // Where it does not: beside their own people, then the table with the most room.
    tables.sort((a, b) => b.fits - a.fits || b.own - a.own || (a.fits ? a.strangers - b.strangers || a.free - b.free : b.free - a.free));
    const { t } = tables[0];
    for (let i = 0; i < t.seats && left.length; i++) if (!S.assign[t.id + ':' + i]) S.assign[t.id + ':' + i] = left.shift().id;
  }
  return left.length;
}
function autoSeat() {
  const list = waiting(), groups = new Map();
  list.filter(g => cat(g.cat)).forEach(g => groups.set(g.cat, [...(groups.get(g.cat) || []), g]));
  let left = 0;
  for (const group of [...groups.values()].sort((a, b) => b.length - a.length)) left += seatGroup(group);
  for (const g of list.filter(g => !cat(g.cat))) left += seatGroup([g]);   // no category: no group to keep together
  const seated = list.length - left;
  UI.pick = null;
  if (!seated) { toast('Boş koltuk kalmadı'); return; }
  commit();
  toast(left ? `${seated} misafir oturdu, ${left} misafire yer kalmadı` : `${seated} misafir oturdu. Beğenmezseniz yukarıdaki ↶ geri alır`);
}
function autoButton() {
  const n = waiting().length;
  return n && S.tables.length ? `<button class="btn wide" data-act="autoSeat">${filterOn() ? 'Listedeki' : 'Yerleşmeyen'} ${n} misafiri gruplarına göre oturt</button>` : '';
}

/* ---------- Dışa aktarma ---------- */
function download(name, data, type) {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name }); document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const fname = ext => (S.event || 'oturma-plani').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() + '.' + ext;
// A phone opens its share sheet (WhatsApp, gallery); a computer or a browser without file sharing downloads the picture
const pngFile = data => new File([data], fname('png'), { type: 'image/png' });
const canSharePicture = () => matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [pngFile('')] });
async function savePicture(blob) {
  if (!blob) return toast('PNG oluşturulamadı');
  const file = pngFile(blob);
  if (canSharePicture()) {
    try { await navigator.share({ files: [file], title: S.event || 'Oturma planı' }); return; }
    catch (e) { if (e.name === 'AbortError') return; }      // closed on purpose; any other failure falls back to the download
  }
  download(file.name, blob);
}
function exportPng() {
  const vb = contentBounds(), svg = planSVG({ live: false, vb, title: S.event }), k = 2;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = vb[2] * k; c.height = vb[3] * k;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    c.toBlob(b => savePicture(b), 'image/png');
  };
  img.onerror = () => toast('PNG oluşturulamadı');
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
function exportCsv() {
  const q = v => {
    v = String(v ?? '');
    if (/^\s*[=+\-@＝＋－＠]|^[\t\r\n]/.test(v)) v = "'" + v;      // spreadsheets must not run it as a formula
    return /[;,\t"\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  };
  const lines = [['Masa No', 'Koltuk', 'Ad Soyad', 'Unvan', 'Kategori']];
  for (const t of sortedTables()) for (let i = 0; i < t.seats; i++) { const g = guest(S.assign[t.id + ':' + i]); if (g) lines.push([t.no, i + 1, g.name, g.title, catName(g)]); }
  const sm = seatOfMap();
  S.guests.filter(g => !sm[g.id]).forEach(g => lines.push(['Yerleşmedi', '', g.name, g.title, catName(g)]));
  download(fname('csv'), '﻿' + lines.map(r => r.map(q).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
}
function exportJson() { download(fname('json'), JSON.stringify(S, null, 1), 'application/json'); markBackedUp(); }
function exportPrint() {
  const sm = seatOfMap();
  const cards = sortedTables().map(t => {
    const items = []; for (let i = 0; i < t.seats; i++) { const g = guest(S.assign[t.id + ':' + i]); if (g) items.push(g); }
    return `<div class="tcard"><h4>Masa ${t.no}<small>${items.length}/${t.seats}</small></h4><ol>${items.map(g => `<li>${esc(g.name)}${g.title ? ` <small>${esc(g.title)}</small>` : ''}</li>`).join('')}</ol></div>`;
  }).join('');
  const un = S.guests.filter(g => !sm[g.id]);
  $('#printArea').innerHTML = `<div class="pbreak"><h1>${esc(S.event)}</h1>${planSVG({ live: false, vb: contentBounds() })}</div>
    <h2>Masa listesi</h2><div class="cardsGrid">${cards}</div>
    ${un.length ? `<h2 style="margin-top:14px">Yerleşmeyenler</h2><p>${un.map(g => esc(g.name)).join(', ')}</p>` : ''}`;
  setTimeout(() => window.print(), 50);
}

/* For whoever welcomes the guests: names in alphabetical order, each with its table number. */
function exportDoorList() {
  if (!S.guests.length) return toast('Henüz misafir yok');
  const sm = seatOfMap(), no = Object.fromEntries(S.tables.map(t => [t.id, t.no]));
  const rows = [...S.guests].sort((a, b) => a.name.localeCompare(b.name, 'tr')).map(g => {
    const key = sm[g.id];
    return `<li><span>${esc(g.name)}${g.title ? ` <small>${esc(g.title)}</small>` : ''}</span><b>${key ? `Masa ${no[parseKey(key).tid]}` : 'Masası yok'}</b></li>`;
  }).join('');
  $('#printArea').innerHTML = `<h1>${esc(S.event)}</h1><h2>Kapı listesi: ${S.guests.length} misafir</h2><ul class="door">${rows}</ul>`;
  setTimeout(() => window.print(), 50);
}

/* ---------- The same plan open in two tabs ---------- */
/* The newest saved plan is taken over, so an old tab cannot write its old copy over it. It can be undone like any change. */
function adoptSaved() {
  if (saveT) return;                                       // a change made here is being saved right now
  const next = load(); if (!next) return;
  const old = S; S = Object.assign(next, { step: S.step });
  if (snap() === lastSnap) { S = old; return; }
  record();
  if (!tbl(UI.sel)) UI.sel = null;
  const typed = [...document.querySelectorAll('#view input[id], #view textarea[id]')].filter(el => el.value !== el.defaultValue).map(el => [el.id, el.value]);
  render();
  for (const [id, value] of typed) { const el = document.getElementById(id); if (el) el.value = value; }
  toast('Plan başka sekmede değişti, burada da güncellendi');
}
window.addEventListener('storage', e => {
  if (e.key === BACKUP_KEY) backup = loadBackup() || backup;
  if (e.key === KEY) adoptSaved();
});
window.addEventListener('pageshow', e => { if (e.persisted) { backup = loadBackup() || backup; adoptSaved(); } });   // back to a page the browser kept asleep

showBackupBar();
render();
