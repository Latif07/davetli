import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startApp } from './harness.mjs';

let app;
before(async () => { app = await startApp(); });
afterEach(() => app.closePages());
after(() => app.stop());

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

// A small plan with two tables and three guests.
const plan = (extra = {}) => ({
  v: 1, event: 'Deneme Gecesi', step: 4,
  stage: { x: 350, y: 20, w: 500, h: 70, label: 'SAHNE' },
  cats: [{ id: 'c1', name: 'Basın', color: '#2563eb' }, { id: 'c2', name: 'Diğer', color: '#c0392b' }],
  tables: [
    { id: 't1', no: 1, shape: 'round', seats: 6, rot: 0, x: 250, y: 350 },
    { id: 't2', no: 2, shape: 'rect', seats: 6, rot: 0, x: 750, y: 350 },
  ],
  guests: [
    { id: 'g1', name: 'Ada Örnek', title: 'Muhabir', cat: 'c1' },
    { id: 'g2', name: 'Bora Deneme', title: '', cat: 'c2' },
    { id: 'g3', name: 'Cem Sınama', title: 'Yazar', cat: '' },
  ],
  assign: { 't1:0': 'g1' },
  ...extra,
});

async function open(state, options = {}) {
  const page = await app.open({ storage: state, ...options });
  // The dialog's close event, which runs the action, is delivered after the click returns.
  page.accept = async () => {
    await page.click('#confirm [value="ok"]');
    await page.waitForTimeout(50);
  };
  return page;
}

const st = page => page.evaluate(() => S);
const assign = page => page.evaluate(() => S.assign);
const toast = page => page.textContent('#toast');
const stored = async page => {
  await page.waitForTimeout(250); // saving is debounced by 150 ms
  return page.evaluate(() => JSON.parse(localStorage.getItem('oturma-plani-v1')));
};
const go = (page, n) => page.click(`#stepper [data-n="${n}"]`);

// Screen position of a plan coordinate.
const onScreen = (page, x, y) => page.evaluate(([x, y]) => {
  const svg = document.querySelector('#plan'), p = svg.createSVGPoint();
  p.x = x; p.y = y;
  const q = p.matrixTransform(svg.getScreenCTM());
  return { x: q.x, y: q.y };
}, [x, y]);

const centre = async (page, selector) => {
  const b = await page.locator(selector).first().boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

async function dragFromTo(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

const seatDot = (page, key) => centre(page, `#plan [data-seat="${key}"] .dot`);

async function download(page, action) {
  const [file] = await Promise.all([page.waitForEvent('download'), action()]);
  return { name: file.suggestedFilename(), data: await readFile(await file.path()) };
}

/* ---------- Start and saving ---------- */

test('a first visit shows the welcome text, five steps and no undo', async () => {
  const page = await open();
  assert.match(await page.textContent('.welcome'), /oturma planı/);
  assert.deepEqual(await page.locator('#stepper .step').allTextContents(), ['1Masalar', '2Misafirler', '3Filtre', '4Yerleştir', '5Dışa aktar']);
  assert.ok(await page.locator('#undo').isHidden());
  assert.deepEqual(page.errors, []);
});

test('changes survive a reload', async () => {
  const page = await open();
  await page.fill('#eventName', 'Yıl Sonu Yemeği');
  await page.press('#eventName', 'Tab');
  await page.click('[data-act="addTables"]');
  await stored(page);
  await page.reload();
  assert.equal(await page.inputValue('#eventName'), 'Yıl Sonu Yemeği');
  assert.equal((await st(page)).tables.length, 1);
});

test('unreadable saved data starts a fresh plan', async () => {
  for (const bad of ['{nope', '{"tables":5}', 'null']) {
    const page = await open(bad);
    assert.equal((await st(page)).tables.length, 0, bad);
    assert.deepEqual(page.errors, []);
  }
});

test('a full or blocked storage shows a warning', async () => {
  const page = await open(undefined, {
    setup: p => p.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; }),
  });
  assert.ok(await page.locator('#saveWarn').isHidden());
  await page.click('[data-act="addTables"]');
  await page.waitForSelector('#saveWarn:not([hidden])');
});

test('stored data is rebuilt field by field: bad ids, numbers, colours and seats are refused', async () => {
  const page = await open();
  const out = await page.evaluate(() => sanitizeState({
    step: 99, event: { x: 1 },
    cats: [{ id: '__proto__', name: 5, color: 'red;}' }, null, { id: 'ok', name: 'A', color: '#ABCDEF' }],
    tables: [
      { id: 'a"><img src=x>', no: -4, shape: 'star', seats: 900, rot: 45, x: 'x', y: null },
      { id: 'ok', no: 2, shape: 'rect', seats: 4, rot: 90, x: 5000, y: -3 },
      { id: 'ok', shape: 'round' },
    ],
    guests: [{ id: 'g', name: '', title: 7, cat: 'ok' }, { id: 'h', name: 'H', cat: 'none' }, 'x'],
    assign: { 'ok:0': 'g', 'ok:1': 'g', 'ok:9': 'h', 'ok:x': 'h', 'zz:0': 'h', 'ok:2': 'nobody' },
    stage: { x: -9, y: 9999, w: 1, h: 1000, label: '<b>' },
  }));
  assert.equal(out.step, 5);
  assert.equal(out.event, 'Etkinlik Oturma Planı');
  assert.equal(out.cats.length, 2);
  assert.equal(out.cats[0].color, '#c0392b');
  assert.equal(out.cats[0].name, '5');
  assert.equal(out.cats[1].color, '#ABCDEF');
  const [a, b, c] = out.tables;
  assert.match(a.id, /^[a-z0-9]+$/);
  assert.deepEqual([a.no, a.shape, a.seats, a.rot, a.x, a.y], [1, 'round', 30, 0, 0, 0]);
  assert.deepEqual([b.no, b.seats, b.rot, b.x, b.y], [2, 4, 90, 1200, 0]);
  assert.notEqual(c.id, b.id);
  assert.deepEqual(out.guests.map(g => [g.name, g.title]), [['?', '7'], ['H', '']]);
  assert.equal(out.guests[1].cat, '');
  assert.deepEqual(Object.entries(out.assign), [[`${b.id}:0`, out.guests[0].id]]);
  assert.deepEqual(out.stage, { x: 0, y: 800, w: 100, h: 300, label: '<b>' });
  assert.equal(await page.evaluate(() => sanitizeState({ tables: [] }).cats.length), 6);
});

test('guest and table text is never run as HTML', async () => {
  const evil = '<img src=x onerror="window.pwned=1">';
  const page = await open(plan({ event: evil, guests: [{ id: 'g1', name: evil, title: evil, cat: '' }] }));
  for (const n of [1, 2, 3, 4, 5]) await go(page, n);
  assert.equal(await page.evaluate(() => window.pwned), undefined);
  assert.equal(await page.locator('#view img').count(), 0);
});

/* ---------- Step 1: tables and stage ---------- */

test('tables of every shape can be added; they do not overlap each other or the stage', async () => {
  const page = await open();
  for (const shape of ['round', 'square', 'rect', 'oval', 'half', 'banquet']) {
    await page.click(`[data-tile="${shape}"]`);
    assert.equal(await page.locator(`[data-tile="${shape}"].on`).count(), 1);
    await page.click('[data-act="addTables"]');
  }
  const state = await st(page);
  assert.deepEqual(state.tables.map(t => t.shape), ['round', 'square', 'rect', 'oval', 'half', 'banquet']);
  assert.deepEqual(state.tables.map(t => t.no), [1, 2, 3, 4, 5, 6]);
  const bad = await page.evaluate(() => S.tables.filter(t => !tableFits(t, t.x, t.y)).length);
  assert.equal(bad, 0);
});

// Seats whose centres are closer than 30 overlap (each is drawn with radius 16).
const crowded = (page, sizes) => page.evaluate(sizes => sizes.flatMap(([shape, n, rot]) => {
  const g = geom({ shape, seats: n, rot });
  if (g.seats.length !== n || g.seats.some(p => !Number.isFinite(p.x + p.y))) return [`${shape} ${n} ${rot}: wrong seats`];
  const min = Math.min(Infinity, ...g.seats.flatMap((a, i) => g.seats.slice(i + 1).map(b => Math.hypot(a.x - b.x, a.y - b.y))));
  return min < 30 ? [`${shape} ${n} ${rot}: ${min.toFixed(1)}`] : [];
}), sizes);

const sizes = (shapes, from, to) => shapes.flatMap(shape => Array.from({ length: to - from + 1 }, (_, i) => [0, 90, 180, 270].map(rot => [shape, from + i, rot])).flat());

test('every shape has one separate place per person for any party size', async () => {
  const page = await open();
  assert.deepEqual(await crowded(page, sizes(['round', 'square', 'rect', 'half', 'banquet'], 1, 30)), []);
  assert.deepEqual(await crowded(page, sizes(['oval'], 1, 13)), []);
});

test('seats of a large oval table do not overlap', async () => {
  const page = await open();
  assert.deepEqual(await crowded(page, sizes(['oval'], 14, 30)), []);
});

test('the seat and count boxes are used, and a full hall stops with a message', async () => {
  const page = await open();
  await page.fill('[data-f="seats"][data-chg="newopt"]', '8');
  await page.fill('[data-f="count"]', '50');
  await page.press('[data-f="count"]', 'Tab');
  await page.click('[data-act="addTables"]');
  const { tables } = await st(page);
  assert.ok(tables.length > 5 && tables.length < 50);
  assert.ok(tables.every(t => t.seats === 8));
  assert.equal(await toast(page), 'Planda boş yer kalmadı');
  await page.click('[data-act="addTables"]');
  assert.equal((await st(page)).tables.length, tables.length);
});

test('a shape tile dragged onto the plan adds a table there; outside the plan it does nothing', async () => {
  const page = await open();
  await dragFromTo(page, await centre(page, '[data-tile="square"]'), await onScreen(page, 600, 450));
  let { tables } = await st(page);
  assert.equal(tables.length, 1);
  assert.equal(tables[0].shape, 'square');
  assert.ok(Math.abs(tables[0].x - 600) <= 20 && Math.abs(tables[0].y - 450) <= 20);
  await dragFromTo(page, await centre(page, '[data-tile="oval"]'), { x: 5, y: 890 });
  assert.equal((await st(page)).tables.length, 1);
  assert.equal(await page.locator('.ghost-drag').count(), 0);
});

test('dragging onto a full plan says there is no room', async () => {
  const page = await open();
  await page.fill('[data-f="count"]', '50');
  await page.press('[data-f="count"]', 'Tab');
  await page.click('[data-act="addTables"]');
  const n = (await st(page)).tables.length;
  await dragFromTo(page, await centre(page, '[data-tile="round"]'), await onScreen(page, 600, 450));
  assert.equal((await st(page)).tables.length, n);
  assert.equal(await toast(page), 'Planda boş yer yok');
});

test('tables are moved by dragging but cannot be dropped on each other', async () => {
  const page = await open(plan({ step: 1 }));
  await dragFromTo(page, await onScreen(page, 250, 350), await onScreen(page, 250, 600));
  let t = (await st(page)).tables[0];
  assert.deepEqual([t.x, t.y], [250, 600]);
  await dragFromTo(page, await onScreen(page, 250, 600), await onScreen(page, 750, 350));
  const after = await st(page);
  assert.equal(await page.evaluate(() => S.tables.every(t => tableFits(t, t.x, t.y))), true);
  assert.notDeepEqual([after.tables[0].x, after.tables[0].y], [750, 350]);
});

test('the stage is movable but stays off the tables and inside the plan', async () => {
  const page = await open(plan({ step: 1 }));
  await dragFromTo(page, await onScreen(page, 600, 55), await onScreen(page, 600, 675));
  let { stage } = await st(page);
  assert.equal(stage.y, 640);
  await dragFromTo(page, await onScreen(page, 600, 675), await onScreen(page, 600, -500));
  ({ stage } = await st(page));
  assert.ok(stage.y >= 6);
});

test('stage size and text can be edited; a size that would cover tables is refused', async () => {
  const page = await open(plan({ step: 1 }));
  await page.fill('[data-chg="stage"][data-f="w"]', '400');
  await page.press('[data-chg="stage"][data-f="w"]', 'Tab');
  assert.equal((await st(page)).stage.w, 400);
  await page.fill('[data-chg="stage"][data-f="h"]', '300');
  await page.press('[data-chg="stage"][data-f="h"]', 'Tab');
  assert.equal((await st(page)).stage.h, 70);
  assert.equal(await toast(page), 'Sahne masalarla çakışıyor veya plana sığmıyor');
  await page.fill('[data-chg="stageLabel"]', 'PİST');
  await page.press('[data-chg="stageLabel"]', 'Tab');
  assert.equal((await stored(page)).stage.label, 'PİST');
});

test('table number, shape, seats and rotation can be edited; lost seats free their guests', async () => {
  const page = await open(plan({ step: 1, assign: { 't2:5': 'g1' } }));
  await page.fill('[data-f="no"][data-id="t2"]', '1');
  await page.press('[data-f="no"][data-id="t2"]', 'Tab');
  assert.equal(await page.locator('.trow.dup').count(), 2);
  await page.fill('[data-f="no"][data-id="t2"]', 'abc').catch(() => {});
  await page.fill('[data-f="no"][data-id="t2"]', '7');
  await page.press('[data-f="no"][data-id="t2"]', 'Tab');
  await page.click('[data-act="rot"][data-id="t2"]');
  assert.equal((await st(page)).tables[1].rot, 90);
  await page.selectOption('[data-f="shape"][data-id="t2"]', 'oval');
  assert.equal((await st(page)).tables[1].shape, 'oval');
  await page.fill('[data-f="seats"][data-id="t2"]', '3');
  await page.press('[data-f="seats"][data-id="t2"]', 'Tab');
  assert.deepEqual(await assign(page), {});
  assert.equal(await toast(page), '1 misafir yerleşimden çıkarıldı');
});

test('a table that grows moves to free space, or the change is undone when there is none', async () => {
  const page = await open(plan({ step: 1 }));
  await page.fill('[data-f="seats"][data-id="t1"]', '30');
  await page.press('[data-f="seats"][data-id="t1"]', 'Tab');
  assert.equal(await page.evaluate(() => S.tables.every(t => tableFits(t, t.x, t.y))), true);
  await page.fill('[data-f="count"]', '50');
  await page.press('[data-f="count"]', 'Tab');
  await page.click('[data-act="addTables"]');
  const small = (await st(page)).tables.find(t => t.seats === 6);
  await page.fill(`[data-f="seats"][data-id="${small.id}"]`, '30');
  await page.press(`[data-f="seats"][data-id="${small.id}"]`, 'Tab');
  assert.equal((await st(page)).tables.find(t => t.id === small.id).seats, 6);
  assert.equal(await toast(page), 'Bu değişiklik için planda yer yok');
});

test('deleting a table asks first and frees its guests', async () => {
  const page = await open(plan({ step: 1 }));
  await page.click('[data-act="delTable"][data-id="t1"]');
  assert.equal(await page.textContent('#confirmText'), 'Masa 1 silinsin mi? 1 misafir masadan çıkarılacak.');
  await page.click('#confirm [value=""]');
  assert.equal((await st(page)).tables.length, 2);
  await page.click('[data-act="delTable"][data-id="t1"]');
  await page.accept();
  const state = await st(page);
  assert.deepEqual(state.tables.map(t => t.id), ['t2']);
  assert.deepEqual(state.assign, {});
});

test('renumbering follows the position on the plan', async () => {
  const state = plan({ step: 1 });
  state.tables = [
    { id: 't1', no: 1, shape: 'round', seats: 4, rot: 0, x: 900, y: 600 },
    { id: 't2', no: 2, shape: 'round', seats: 4, rot: 0, x: 600, y: 300 },
    { id: 't3', no: 3, shape: 'round', seats: 4, rot: 0, x: 200, y: 300 },
  ];
  const page = await open(state);
  await page.click('[data-act="renumber"]');
  assert.deepEqual((await st(page)).tables.map(t => [t.id, t.no]), [['t1', 3], ['t2', 2], ['t3', 1]]);
});

test('hall templates fill an empty plan at once and ask before replacing one', async () => {
  const page = await open();
  await page.click('[data-act="template"][data-n="0"]');
  assert.equal((await st(page)).tables.length, 14);
  assert.equal(await toast(page), 'Düğün salonu hazır');
  for (let n = 1; n < 6; n++) {
    await page.click(`[data-act="template"][data-n="${n}"]`);
    assert.match(await page.textContent('#confirmText'), /Mevcut \d+ masa silinip/);
    assert.equal(await page.textContent('#confirm [value="ok"]'), 'Değiştir');
    await page.accept();
    assert.equal(await page.evaluate(() => S.tables.every(t => tableFits(t, t.x, t.y))), true, `template ${n} overlaps`);
  }
});

test('replacing a seated plan warns how many guests leave their seats but keeps the list', async () => {
  const page = await open(plan({ step: 1 }));
  await page.click('[data-act="template"][data-n="1"]');
  assert.match(await page.textContent('#confirmText'), /1 misafir masadan çıkarılacak; misafir listesi korunur/);
  await page.accept();
  const state = await st(page);
  assert.equal(state.guests.length, 3);
  assert.deepEqual(state.assign, {});
});

/* ---------- Zoom ---------- */

test('zoom buttons and ctrl+wheel change the zoom within limits; fit restores it', async () => {
  const page = await open(plan({ step: 1 }));
  const label = () => page.textContent('#zlabel');
  await page.click('[data-act="zoomIn"]');
  assert.equal(await label(), '125%');
  await page.click('[data-act="zoomOut"]');
  assert.equal(await label(), '100%');
  for (let i = 0; i < 12; i++) await page.click('[data-act="zoomIn"]');
  assert.equal(await label(), '600%');
  await page.click('[data-act="zoomFit"]');
  assert.equal(await label(), '100%');
  const wheel = (deltaY, ctrlKey) => page.evaluate(([deltaY, ctrlKey]) => {
    const w = document.querySelector('.canvasWrap'), r = w.getBoundingClientRect();
    const e = new WheelEvent('wheel', { deltaY, ctrlKey, clientX: r.x + 100, clientY: r.y + 100, bubbles: true, cancelable: true });
    w.dispatchEvent(e);
    return e.defaultPrevented;
  }, [deltaY, ctrlKey]);
  assert.equal(await wheel(-100, true), true);
  assert.equal(await label(), '110%');
  await wheel(100, true);
  assert.equal(await label(), '100%');
  assert.equal(await wheel(-100, false), false);
  assert.equal(await label(), '100%');
});

test('dragging the empty plan scrolls a zoomed view', async () => {
  const page = await open(plan({ step: 1 }));
  await page.click('[data-act="zoomIn"]');
  await page.click('[data-act="zoomIn"]');
  await page.click('[data-act="zoomIn"]');
  await dragFromTo(page, { x: 900, y: 600 }, { x: 800, y: 550 });
  assert.ok(await page.evaluate(() => document.querySelector('.canvasWrap').scrollLeft > 0));
});

/* ---------- Step 2: guests ---------- */

test('guests are added one by one, edited and deleted after a confirmation', async () => {
  const page = await open(plan({ step: 2, guests: [], assign: {} }));
  assert.equal(await page.textContent('.glcard .empty'), 'Liste boş.');
  await page.fill('#gName', '   ');
  await page.click('[data-submit="addGuest"] button');
  assert.equal((await st(page)).guests.length, 0);
  await page.fill('#gName', ' Deniz Örnek ');
  await page.fill('#gTitle', 'Dr.');
  await page.selectOption('#gCat', 'c2');
  await page.press('#gName', 'Enter');
  let [g] = (await st(page)).guests;
  assert.deepEqual([g.name, g.title, g.cat], ['Deniz Örnek', 'Dr.', 'c2']);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'gName');
  await page.fill('[data-chg="guest"][data-f="name"]', '');
  await page.press('[data-chg="guest"][data-f="name"]', 'Tab');
  await page.selectOption('[data-chg="guest"][data-f="cat"]', '');
  [g] = (await st(page)).guests;
  assert.deepEqual([g.name, g.cat], ['?', '']);
  await page.click('[data-act="delGuest"]');
  assert.equal(await page.textContent('#confirmText'), '“?” adlı misafir silinsin mi?');
  await page.accept();
  assert.equal((await st(page)).guests.length, 0);
});

test('deleting a seated guest also frees the seat', async () => {
  const page = await open(plan({ step: 2 }));
  assert.match(await page.textContent('.gt'), /Masa 1/);
  await page.click('[data-act="delGuest"][data-id="g1"]');
  await page.accept();
  assert.deepEqual(await assign(page), {});
});

test('pasted lines are added with their categories; new categories are created once', async () => {
  const page = await open(plan({ step: 2, guests: [], assign: {} }));
  await page.click('[data-act="bulkAdd"]');
  assert.equal(await page.textContent('.warn'), 'Eklenecek satır bulunamadı.');
  await page.fill('#bulk', 'Ad Soyad;Unvan;Kategori\nAyşe Örnek; Vekil; Siyasetçi\n\nAli Deneme;;siyasetçi\nVeli Sınama;"Rektör; Prof.";basın\n;unvan;x\n');
  await page.click('[data-act="bulkAdd"]');
  const state = await st(page);
  assert.equal(await toast(page), '3 misafir eklendi');
  assert.deepEqual(state.guests.map(g => g.name), ['Ayşe Örnek', 'Ali Deneme', 'Veli Sınama']);
  assert.equal(state.guests[2].title, 'Rektör; Prof.');
  assert.equal(state.guests[0].cat, state.guests[1].cat);
  assert.equal(state.guests[2].cat, 'c1');
  assert.equal(state.cats.length, 3);
});

test('the CSV reader handles commas, tabs, quotes and Windows line ends', async () => {
  const page = await open();
  const read = text => page.evaluate(t => parseCSV(t), text);
  assert.deepEqual(await read('a,b\r\n"c ""d""","e\nf"\r\n'), [['a', 'b'], ['c "d"', 'e\nf']]);
  assert.deepEqual(await read('a\tb\rc\td'), [['a', 'b'], ['c', 'd']]);
  assert.deepEqual(await read(''), []);
});

test('a CSV file with a byte order mark is imported', async () => {
  const page = await open(plan({ step: 2, guests: [], assign: {} }));
  await page.setInputFiles('[data-chg="csv"]', { name: 'liste.csv', mimeType: 'text/csv', buffer: Buffer.from('\uFEFFisim;unvan\nEce Örnek;Mimar\n') });
  await page.waitForFunction(() => S.guests.length === 1);
  assert.equal((await st(page)).guests[0].name, 'Ece Örnek');
  assert.equal(await toast(page), '1 misafir içe aktarıldı');
});

test('a header row starting with a capital "İsim" is not imported as a guest', async () => {
  const page = await open(plan({ step: 2, guests: [], assign: {} }));
  await page.fill('#bulk', 'İsim;Unvan\nEce Örnek;Mimar');
  await page.click('[data-act="bulkAdd"]');
  assert.deepEqual((await st(page)).guests.map(g => g.name), ['Ece Örnek']);
});

const importFile = async (page, buffer, count) => {
  await page.setInputFiles('[data-chg="csv"]', { name: 'liste.csv', mimeType: 'text/csv', buffer });
  await page.waitForFunction(n => S.guests.length === n, count);
  return page.evaluate(() => S.guests.map(g => [g.name, g.title, catName(g)]));
};

test('our own exported list can be read back: no seat numbers as names, no heading as a guest', async () => {
  const state = plan({ step: 5 });
  state.guests[1].name = '=HYPERLINK("x")';
  const page = await open(state);
  const before = await page.evaluate(() => S.guests.map(g => [g.name, g.title, catName(g)]));
  const file = await download(page, () => page.click('[data-act="exCsv"]'));
  await page.evaluate(() => { S.guests = []; S.assign = {}; S.step = 2; commit(); });
  const cats = await page.evaluate(() => S.cats.length);
  assert.deepEqual(await importFile(page, file.data, 3), before);
  assert.equal(await page.evaluate(() => S.cats.length), cats); // "Kategorisiz" does not become a category
});

test('lists from Turkish Excel (windows-1254, UTF-16) keep their letters', async () => {
  const empty = plan({ step: 2, guests: [], assign: {} });
  const page = await open(empty);
  const cp1254 = Buffer.from('Ad Soyad;Unvan\r\nI\u015f\u0131k \u011eurur;\u00d6\u011fretmen'.replace(/[ışğĞİŞ]/g, c => ({ ı: '\xfd', ş: '\xfe', ğ: '\xf0', Ğ: '\xd0', İ: '\xdd', Ş: '\xde' }[c])), 'latin1');
  assert.deepEqual(await importFile(page, cp1254, 1), [['Işık Ğurur', 'Öğretmen', 'Kategorisiz']]);
  const page2 = await open(empty);
  assert.deepEqual(await importFile(page2, Buffer.from('\uFEFFİsim\tUnvan\r\nŞule Örnek\tMimar', 'utf16le'), 1), [['Şule Örnek', 'Mimar', 'Kategorisiz']]);
});

test('columns are found by their headings; a list without headings keeps its order', async () => {
  const page = await open(plan({ step: 2, guests: [], assign: {} }));
  const read = text => page.evaluate(t => { S.guests = []; importRows(t); return S.guests.map(g => [g.name, g.title, catName(g)]); }, text);
  assert.deepEqual(await read('KATEGORİ;ADI;SOYADI;GÖREVİ\nBasın;Ece;Örnek;Mimar'), [['Ece Örnek', 'Mimar', 'Basın']]);
  assert.deepEqual(await read('Ad Soyad;Firma\nEce Örnek;Yapı Ltd'), [['Ece Örnek', 'Yapı Ltd', 'Kategorisiz']]);
  assert.deepEqual(await read('Ece Örnek;Mimar;Basın'), [['Ece Örnek', 'Mimar', 'Basın']]);
});

test('a change made in another tab is taken over and can be undone; half-typed text stays', async () => {
  const page = await open(plan({ step: 2 }));
  const other = await page.context().newPage();
  await other.goto(`${app.origin}/`);
  await page.fill('#bulk', 'yarım kalan');
  await other.evaluate(() => { S.guests.push({ id: 'yeni', name: 'Yeni Misafir', title: '', cat: '' }); S.step = 3; commit(); });
  await page.waitForFunction(() => S.guests.length === 4);
  assert.equal(await page.evaluate(() => S.step), 2);
  assert.equal(await page.inputValue('#bulk'), 'yarım kalan');
  assert.match(await toast(page), /başka sekmede değişti/);
  await page.evaluate(() => { S.event = 'İkinci'; commit(); });
  assert.deepEqual(await stored(page).then(s => [s.event, s.guests.length]), ['İkinci', 4]);
  await page.click('#undo'); await page.click('#undo');
  assert.equal(await page.evaluate(() => S.guests.length), 3);
});

test('a change being saved here is not replaced by the other tab; a broken copy is ignored', async () => {
  const page = await open(plan({ step: 2 }));
  const r = await page.evaluate(() => {
    const send = v => { localStorage.setItem(KEY, v); dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: v })); };
    send('{bozuk'); const broken = S.guests.length;
    S.event = 'Benim'; save(); send(JSON.stringify({ ...S, event: 'Öteki' }));
    return [broken, S.event];
  });
  assert.deepEqual(r, [3, 'Benim']);
});

/* ---------- Step 3: filter and categories ---------- */

test('search, category chips and status filter the list; clear resets', async () => {
  const page = await open(plan({ step: 3 }));
  const names = () => page.locator('#glist .nm').allTextContents();
  await page.fill('#fSearch', 'YAZAR');
  assert.deepEqual(await names(), ['Cem Sınama']);
  assert.equal(await page.textContent('#fcount'), '(1 / 3)');
  await page.fill('#fSearch', 'yok böyle biri');
  assert.equal(await page.textContent('#glist'), 'Filtreyle eşleşen misafir yok.');
  await page.fill('#fSearch', '');
  await page.click('[data-act="fcat"][data-id="c1"]');
  assert.deepEqual(await names(), ['Ada Örnek']);
  await page.click('[data-act="fcat"][data-id="_"]');
  assert.deepEqual(await names(), ['Ada Örnek', 'Cem Sınama']);
  await page.click('[data-act="fcat"][data-id="c1"]');
  assert.deepEqual(await names(), ['Cem Sınama']);
  await page.click('[data-act="fclear"]');
  await page.selectOption('[data-chg="fstatus"]', 'placed');
  assert.deepEqual(await names(), ['Ada Örnek']);
  await page.selectOption('[data-chg="fstatus"]', 'unplaced');
  assert.deepEqual(await names(), ['Bora Deneme', 'Cem Sınama']);
  await page.click('[data-act="fclear"]');
  assert.equal((await names()).length, 3);
});

test('categories can be added, renamed, recoloured and deleted', async () => {
  const page = await open(plan({ step: 3 }));
  await page.fill('#newCat', '   ');
  await page.press('#newCat', 'Enter');
  assert.equal((await st(page)).cats.length, 2);
  await page.fill('#newCat', 'Protokol');
  await page.press('#newCat', 'Enter');
  assert.equal((await st(page)).cats.at(-1).name, 'Protokol');
  await page.fill('[data-chg="catname"][data-id="c1"]', 'Medya');
  await page.press('[data-chg="catname"][data-id="c1"]', 'Tab');
  await page.fill('[data-chg="catname"][data-id="c2"]', '  ');
  await page.press('[data-chg="catname"][data-id="c2"]', 'Tab');
  await page.fill('[data-chg="catcolor"][data-id="c1"]', '#123456');
  let { cats } = await st(page);
  assert.deepEqual([cats[0].name, cats[0].color, cats[1].name], ['Medya', '#123456', 'Diğer']);
  await page.click('[data-act="delCat"][data-id="c1"]');
  assert.match(await page.textContent('#confirmText'), /“Medya” kategorisi silinsin mi\? 1 misafir kategorisiz kalacak/);
  await page.accept();
  const state = await st(page);
  assert.equal(state.guests[0].cat, '');
  assert.equal(state.cats.some(c => c.id === 'c1'), false);
});

/* ---------- Step 4: seating ---------- */

test('pick a guest, tap an empty seat, and the guest sits there', async () => {
  const page = await open(plan());
  await page.click('[data-gchip="g2"]');
  assert.match(await page.textContent('.pickbar'), /Bora Deneme için koltuğa dokunun/);
  await page.locator('#plan [data-seat="t2:1"]').click();
  assert.equal((await assign(page))['t2:1'], 'g2');
  assert.equal(await page.locator('.tbox h3').textContent(), 'Masa 2 · 1/6');
  assert.equal(await page.locator('.pickbar').count(), 0);
  assert.deepEqual(await page.locator('.stats b').allTextContents(), ['3', '2', '10']);
});

// n guests of one category, named after it
const crowd = (c, n) => Array.from({ length: n }, (_, i) => ({ id: `${c || 'x'}n${i}`, name: `${c || 'Tek'} ${i}`, title: '', cat: c }));
// Who sits where, as category counts per table: { t1: { c1: 2 } }
const tablesByCategory = page => page.evaluate(() => {
  const out = {};
  for (const [k, gid] of Object.entries(S.assign)) { const t = k.split(':')[0], c = guest(gid).cat || '-'; (out[t] ||= {})[c] = (out[t][c] || 0) + 1; }
  return out;
});

test('one tap seats each group at its own table, moves nobody, and is undone at once', async () => {
  const page = await open(plan({ guests: [...plan().guests.slice(0, 1), ...crowd('c2', 5), ...crowd('c1', 4)] }));
  const button = page.locator('[data-act="autoSeat"]');
  assert.equal(await button.textContent(), 'Yerleşmeyen 9 misafiri gruplarına göre oturt');
  await button.click();
  assert.deepEqual(await tablesByCategory(page), { t1: { c1: 5 }, t2: { c2: 5 } });
  assert.equal((await assign(page))['t1:0'], 'g1', 'the seated guest stays');
  assert.match(await toast(page), /9 misafir oturdu/);
  assert.equal(await button.count(), 0, 'nobody is left to seat');
  await page.click('#undo');
  assert.deepEqual(await assign(page), { 't1:0': 'g1' });
});

test('a group too large for a table is split over as few as possible; those without a seat are counted', async () => {
  const page = await open(plan({ assign: {}, guests: [...crowd('c1', 8), ...crowd('', 6)] }));
  await page.click('[data-act="autoSeat"]');
  assert.deepEqual(await tablesByCategory(page), { t1: { c1: 6 }, t2: { c1: 2, '-': 4 } });
  assert.equal(await toast(page), '12 misafir oturdu, 2 misafire yer kalmadı');
  const before = await assign(page);
  await page.click('[data-act="autoSeat"]');
  assert.equal(await toast(page), 'Boş koltuk kalmadı');
  assert.deepEqual(await assign(page), before);
});

test('a small group takes the tightest empty table; the filter limits who is seated', async () => {
  const tables = [{ id: 't1', no: 1, shape: 'round', seats: 10, rot: 0, x: 250, y: 350 }, { id: 't2', no: 2, shape: 'round', seats: 4, rot: 0, x: 750, y: 350 }];
  const page = await open(plan({ tables, assign: {}, guests: [...crowd('c1', 3), ...crowd('c2', 2)] }));
  await page.click('.chip[data-id="c1"]');
  assert.equal(await page.textContent('[data-act="autoSeat"]'), 'Listedeki 3 misafiri gruplarına göre oturt');
  await page.click('[data-act="autoSeat"]');
  assert.deepEqual(await tablesByCategory(page), { t2: { c1: 3 } });
  await page.fill('#fSearch', 'yok böyle biri');
  assert.equal(await page.locator('[data-act="autoSeat"]').count(), 0);
});

test('without tables there is no seating button', async () => {
  const page = await open(plan({ tables: [], assign: {} }));
  assert.equal(await page.locator('[data-act="autoSeat"]').count(), 0);
});

test('tapping an empty seat with nobody picked explains what to do', async () => {
  const page = await open(plan());
  await page.locator('#plan [data-seat="t2:0"]').click();
  assert.equal(await toast(page), 'Önce listeden bir misafir seçin');
});

test('a seated guest can be picked from the seat and swapped with another', async () => {
  const page = await open(plan({ assign: { 't1:0': 'g1', 't2:0': 'g2' } }));
  await page.locator('#plan [data-seat="t1:0"]').click();
  assert.match(await page.textContent('.pickbar'), /Ada Örnek/);
  await page.locator('#plan [data-seat="t2:0"]').click();
  assert.deepEqual(await assign(page), { 't1:0': 'g2', 't2:0': 'g1' });
});

test('seating an unplaced guest on a taken seat removes the sitting one', async () => {
  const page = await open(plan());
  await page.click('[data-gchip="g2"]');
  await page.locator('#plan [data-seat="t1:0"]').click();
  assert.deepEqual(await assign(page), { 't1:0': 'g2' });
  assert.equal(await toast(page), 'Ada Örnek masadan çıkarıldı');
});

test('a double tap on a taken seat removes the guest', async () => {
  const page = await open(plan());
  const p = await seatDot(page, 't1:0');
  await page.mouse.click(p.x, p.y);
  await page.mouse.click(p.x, p.y);
  assert.deepEqual(await assign(page), {});
  assert.equal(await toast(page), 'Ada Örnek masadan çıkarıldı');
});

test('the pick can be cancelled by the button, Escape, the same chip or the empty plan', async () => {
  const page = await open(plan());
  const bar = () => page.locator('.pickbar').count();
  await page.click('[data-gchip="g2"]');
  await page.click('[data-act="unpick"]');
  assert.equal(await bar(), 0);
  await page.click('[data-gchip="g2"]');
  await page.keyboard.press('Escape');
  assert.equal(await bar(), 0);
  await page.click('[data-gchip="g2"]');
  await page.click('[data-gchip="g2"]');
  assert.equal(await bar(), 0);
  await page.click('[data-gchip="g2"]');
  const p = await onScreen(page, 1100, 700);
  await page.mouse.click(p.x, p.y);
  assert.equal(await bar(), 0);
});

test('a guest can be picked with the keyboard', async () => {
  const page = await open(plan());
  await page.focus('[data-gchip="g3"]');
  await page.keyboard.press('Enter');
  assert.equal(await page.getAttribute('[data-gchip="g3"]', 'aria-pressed'), 'true');
  await page.keyboard.press(' ');
  assert.equal(await page.getAttribute('[data-gchip="g3"]', 'aria-pressed'), 'false');
});

test('the table box lists seats, and unseats from the list or the pick bar', async () => {
  const page = await open(plan());
  const p = await onScreen(page, 250, 350);
  await page.mouse.click(p.x, p.y);
  assert.equal(await page.locator('.tbox h3').textContent(), 'Masa 1 · 1/6');
  await page.click('.sbtn[data-key="t1:0"]');
  await page.click('.pickbar [data-act="unassign"]');
  assert.deepEqual(await assign(page), {});
  await page.click('[data-gchip="g2"]');
  await page.click('.sbtn[data-key="t1:3"]');
  assert.equal((await assign(page))['t1:3'], 'g2');
  await page.click('.tbox [data-act="unassign"][data-id="g2"]');
  assert.deepEqual(await assign(page), {});
});

test('guests can be dragged from the list to a seat, between seats and off the plan', async () => {
  const page = await open(plan());
  await dragFromTo(page, await centre(page, '[data-gchip="g2"]'), await seatDot(page, 't2:2'));
  assert.equal((await assign(page))['t2:2'], 'g2');
  await dragFromTo(page, await seatDot(page, 't2:2'), await seatDot(page, 't2:4'));
  assert.equal((await assign(page))['t2:4'], 'g2');
  assert.equal((await assign(page))['t2:2'], undefined);
  await dragFromTo(page, await seatDot(page, 't2:4'), await seatDot(page, 't2:4'));
  await dragFromTo(page, await seatDot(page, 't2:4'), { x: 100, y: 880 });
  assert.equal((await assign(page))['t2:4'], undefined);
  assert.equal(await page.locator('.ghost-drag').count(), 0);
  assert.equal(await page.locator('.seat.hot').count(), 0);
});

test('a cancelled drag changes nothing', async () => {
  const page = await open(plan());
  const from = await seatDot(page, 't1:0');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 60, { steps: 5 });
  assert.equal(await page.locator('.ghost-drag').textContent(), 'Ada Örnek');
  await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true })));
  await page.mouse.up();
  assert.deepEqual(await assign(page), { 't1:0': 'g1' });
  assert.equal(await page.locator('.ghost-drag').count(), 0);
});

test('a filtered-out seated guest is dimmed on the plan', async () => {
  const page = await open(plan());
  await page.fill('#fSearch', 'bora');
  assert.equal(await page.getAttribute('#plan [data-seat="t1:0"]', 'opacity'), '.25');
});

test('on a phone the first tap zooms to the table, then seats are tappable', async () => {
  const page = await open(plan(), PHONE);
  const p = await seatDot(page, 't2:0');
  await page.touchscreen.tap(p.x, p.y);
  assert.equal(await page.locator('.tbox h3').textContent(), 'Masa 2 · 0/6');
  assert.ok(await page.evaluate(() => UI.zoom > 1));
  await page.click('[data-gchip="g2"]');
  await page.locator('#plan [data-seat="t2:0"]').scrollIntoViewIfNeeded();
  const q = await seatDot(page, 't2:0');
  await page.touchscreen.tap(q.x, q.y);
  assert.equal((await assign(page))['t2:0'], 'g2');
});

// Synthetic fingers: Playwright has no two-finger gesture of its own.
const finger = (page, type, id, x, y, selector = '.canvasWrap') => page.evaluate(([type, id, x, y, selector]) => {
  document.querySelector(selector).dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y, bubbles: true, cancelable: true }));
}, [type, id, x, y, selector]);

test('two fingers zoom the plan and a third is ignored', async () => {
  const page = await open(plan(), PHONE);
  await finger(page, 'pointerdown', 1, 100, 300);
  await finger(page, 'pointerdown', 2, 200, 300);
  await finger(page, 'pointerdown', 3, 250, 300);
  await finger(page, 'pointerup', 3, 250, 300);
  await finger(page, 'pointermove', 2, 300, 300);
  const zoomed = await page.evaluate(() => UI.zoom);
  assert.ok(zoomed > 1.5, `zoom ${zoomed}`);
  await finger(page, 'pointermove', 2, 301, 300);
  assert.equal(await page.evaluate(() => UI.zoom), zoomed);
  await finger(page, 'pointerup', 1, 100, 300);
  await finger(page, 'pointercancel', 2, 300, 300);
  await finger(page, 'pointermove', 2, 390, 300);
  assert.equal(await page.evaluate(() => UI.zoom), zoomed);
});

test('a second finger ends a table drag and keeps where the table got to', async () => {
  const page = await open(plan({ step: 1 }), PHONE);
  const a = await onScreen(page, 250, 350), b = await onScreen(page, 250, 600);
  await finger(page, 'pointerdown', 1, a.x, a.y, '#plan [data-table="t1"] .tb');
  await finger(page, 'pointermove', 1, b.x, b.y);
  await finger(page, 'pointerdown', 2, b.x + 80, b.y);
  await finger(page, 'pointerup', 1, b.x, b.y);
  const t = (await st(page)).tables[0];
  assert.deepEqual([t.x, t.y], [250, 600]);
});

/* ---------- Undo and reset ---------- */

test('undo steps back through changes with the button and Ctrl+Z', async () => {
  const page = await open();
  await page.click('[data-act="addTables"]');
  await page.click('[data-act="addTables"]');
  await page.click('#undo');
  assert.equal((await st(page)).tables.length, 1);
  assert.equal(await toast(page), 'Geri alındı');
  await page.locator('#view h3').first().click();
  await page.keyboard.press('Control+z');
  assert.equal((await st(page)).tables.length, 0);
  assert.ok(await page.locator('#undo').isHidden());
  await page.keyboard.press('Control+z');
  assert.equal((await st(page)).tables.length, 0);
});

test('Ctrl+Z inside a text box is left to the text box', async () => {
  const page = await open();
  await page.click('[data-act="addTables"]');
  await page.click('#eventName');
  await page.keyboard.press('Control+z');
  assert.equal((await st(page)).tables.length, 1);
});

test('a new plan asks first, clears everything and can be undone', async () => {
  const page = await open(plan({ step: 5 }));
  await page.click('[data-act="reset"]');
  await page.click('#confirm [value=""]');
  assert.equal((await st(page)).guests.length, 3);
  await page.click('[data-act="reset"]');
  await page.accept();
  let state = await st(page);
  assert.deepEqual([state.guests.length, state.tables.length, state.step], [0, 0, 1]);
  await page.click('#undo');
  state = await st(page);
  assert.deepEqual([state.guests.length, state.tables.length], [3, 2]);
});

test('Escape closes a confirmation without doing it, even after an earlier yes', async () => {
  const page = await open(plan({ step: 1 }));
  await page.click('[data-act="delTable"][data-id="t1"]');
  await page.accept();
  await page.click('[data-act="delTable"][data-id="t2"]');
  await page.keyboard.press('Escape');
  assert.equal((await st(page)).tables.length, 1);
});

/* ---------- Step 5: export ---------- */

test('the export page counts the unseated and lists every table', async () => {
  const page = await open(plan({ step: 5 }));
  assert.equal(await page.textContent('.warn'), '2 misafir henüz bir masaya yerleşmedi. 11 boş koltuk var.');
  assert.equal(await page.locator('.tcard').count(), 2);
  assert.match(await page.locator('.tcard').first().textContent(), /Ada Örnek/);
  assert.match(await page.locator('.tcard').nth(1).textContent(), /Boş/);
});

test('the CSV export lists seats and unseated guests and defuses formulas', async () => {
  const state = plan({ step: 5 });
  state.guests[1].name = '=HYPERLINK("x")';
  state.guests[2].title = 'a;b "c"';
  const page = await open(state);
  const file = await download(page, () => page.click('[data-act="exCsv"]'));
  assert.equal(file.name, 'deneme-gecesi.csv');
  const lines = file.data.toString('utf8').split('\r\n');
  assert.equal(lines[0], '\uFEFFMasa No;Koltuk;Ad Soyad;Unvan;Kategori');
  assert.equal(lines[1], '1;1;Ada Örnek;Muhabir;Basın');
  assert.equal(lines[2], `Yerleşmedi;;"'=HYPERLINK(""x"")";;Diğer`);
  assert.equal(lines[3], 'Yerleşmedi;;Cem Sınama;"a;b ""c""";Kategorisiz');
});

test('a saved JSON plan can be loaded back', async () => {
  const page = await open(plan({ step: 5 }));
  const file = await download(page, () => page.click('[data-act="exJson"]'));
  assert.equal(file.name, 'deneme-gecesi.json');
  await page.click('[data-act="reset"]');
  await page.accept();
  await go(page, 5);
  await page.setInputFiles('[data-chg="jsonload"]', { name: 'p.json', mimeType: 'application/json', buffer: file.data });
  await page.waitForFunction(() => S.guests.length === 3);
  assert.equal(await toast(page), 'Plan yüklendi');
  assert.deepEqual(await assign(page), { 't1:0': 'g1' });
});

test('a wrong file is refused and the plan stays', async () => {
  const page = await open(plan({ step: 5 }));
  for (const bad of ['not json', '{"guests":1}', '{"guests":[],"tables":2}']) {
    await page.evaluate(() => { document.querySelector('#toast').textContent = ''; });
    await page.setInputFiles('[data-chg="jsonload"]', { name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(bad) });
    await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Geçersiz plan dosyası');
  }
  assert.equal((await st(page)).guests.length, 3);
});

test('the PNG export is a real image at twice the plan size', async () => {
  const page = await open(plan({ step: 5, event: '' }));
  const file = await download(page, () => page.click('[data-act="exPng"]'));
  assert.equal(file.name, 'oturma-plani.png');
  assert.equal(file.data.subarray(1, 4).toString(), 'PNG');
  const width = await page.evaluate(() => contentBounds()[2]);
  assert.equal(file.data.readUInt32BE(16), width * 2);
});

test('on a phone the plan picture opens the share sheet; a failed share downloads, a closed one does not', async () => {
  const page = await open(plan({ step: 5 }), { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 },
    setup: p => p.addInitScript(() => {
      window.shared = [];
      navigator.canShare = d => d.files[0].type === 'image/png';
      navigator.share = async d => { window.shared.push([d.files[0].name, d.files[0].size > 1000, d.title]); if (window.shareError) throw new DOMException('x', window.shareError); };
    }) });
  const button = page.locator('[data-act="exPng"]');
  assert.equal(await button.textContent(), 'Planı resim olarak paylaş');
  await button.click(); await page.waitForFunction(() => window.shared.length === 1);
  assert.deepEqual(await page.evaluate(() => window.shared[0]), ['deneme-gecesi.png', true, 'Deneme Gecesi']);
  let downloads = 0; page.on('download', () => downloads++);
  await page.evaluate(() => { window.shareError = 'AbortError'; });
  await button.click(); await page.waitForFunction(() => window.shared.length === 2); await page.waitForTimeout(300);
  assert.equal(downloads, 0);
  await page.evaluate(() => { window.shareError = 'NotAllowedError'; });
  const file = await download(page, () => button.click());
  assert.equal(file.name, 'deneme-gecesi.png');
});

test('a picture that cannot be drawn is reported', async () => {
  const page = await open(plan({ step: 5 }));
  await page.evaluate(() => {
    window.Image = class { set src(_) { setTimeout(() => this.onerror()); } };
  });
  await page.click('[data-act="exPng"]');
  await page.waitForFunction(() => document.querySelector('#toast').textContent === 'PNG oluşturulamadı');
});

test('printing prepares the plan, table lists and the unseated', async () => {
  const page = await open(plan({ step: 5 }), {
    setup: p => p.addInitScript(() => { window.printed = 0; window.print = () => { window.printed++; }; }),
  });
  await page.click('[data-act="exPrint"]');
  await page.waitForFunction(() => window.printed === 1);
  const area = await page.textContent('#printArea');
  assert.match(area, /Deneme Gecesi/);
  assert.match(area, /Yerleşmeyenler/);
  assert.match(area, /Bora Deneme, Cem Sınama/);
});

test('the door list has every guest in Turkish order with the table', async () => {
  const guests = ['Zeki Örnek', 'Çınar Örnek', 'Cem <b>Örnek</b>', 'İnci Örnek', 'Irmak Örnek'].map((name, i) => ({ id: 'g' + i, name, title: '', cat: '' }));
  const page = await open(plan({ step: 5, guests, assign: { 't2:0': 'g0', 't1:3': 'g1' } }), {
    setup: p => p.addInitScript(() => { window.printed = 0; window.print = () => { window.printed++; }; }),
  });
  await page.click('[data-act="exDoor"]');
  await page.waitForFunction(() => window.printed === 1);
  assert.deepEqual(await page.locator('#printArea .door li').evaluateAll(l => l.map(x => x.textContent)),
    ['Cem <b>Örnek</b>Masası yok', 'Çınar ÖrnekMasa 1', 'Irmak ÖrnekMasası yok', 'İnci ÖrnekMasası yok', 'Zeki ÖrnekMasa 2']);
});

test('a door list without guests is not printed', async () => {
  const page = await open(plan({ step: 5, guests: [], assign: {} }));
  await page.click('[data-act="exDoor"]');
  assert.equal(await toast(page), 'Henüz misafir yok');
});

test('an empty plan can still be opened at every step', async () => {
  const page = await open();
  for (const n of [2, 3, 4, 5, 1]) await go(page, n);
  await go(page, 4);
  assert.match(await page.textContent('#glist'), /Henüz misafir yok/);
  await go(page, 5);
  assert.match(await page.textContent('.cardsGrid'), /Masa yok/);
  assert.deepEqual(page.errors, []);
});

/* ---------- Backup reminder ---------- */

const BACKUP = 'oturma-plani-yedek-v1';
const DAYS = 24 * 60 * 60 * 1000;
const bar = page => page.locator('#backupBar');
const backupState = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), BACKUP);
// A reminder record written before the first load; reloads keep what the app stored since.
const aged = (record, options = {}) => ({
  ...options,
  setup: p => p.addInitScript(([key, value]) => {
    if (!sessionStorage.getItem('aged')) { localStorage.setItem(key, value); sessionStorage.setItem('aged', '1'); }
  }, [BACKUP, JSON.stringify({ saved: null, last: 0, changes: 0, since: 0, snooze: 0, ...record })]),
});
const old = () => ({ since: Date.now() - 4 * DAYS });
const renameEvent = async (page, name) => {
  await page.fill('#eventName', name);
  await page.press('#eventName', 'Tab');
};

test('no backup reminder on an empty plan or a plan without guests', async () => {
  for (const state of [undefined, plan({ guests: [], assign: {} })]) {
    const page = await open(state, aged({ ...old(), changes: 50 }));
    await go(page, 2);
    assert.ok(await bar(page).isHidden());
  }
});

test('an existing plan is not nagged at once, but after some days', async () => {
  const page = await open(plan());
  assert.ok(await bar(page).isHidden());
  assert.ok((await backupState(page)).since > 0);
  await page.evaluate(days => { const now = Date.now(); Date.now = () => now + days; }, 4 * DAYS);
  await go(page, 5);
  assert.ok(await bar(page).isVisible());
});

test('many changes bring the reminder at the next step, not in the middle of editing', async () => {
  const page = await open(plan({ step: 5 }));
  for (let i = 0; i < 9; i++) await renameEvent(page, `Gece ${i}`);
  await go(page, 2);
  assert.ok(await bar(page).isHidden());
  await renameEvent(page, 'Onuncu');
  assert.ok(await bar(page).isHidden());
  await go(page, 3);
  assert.ok(await bar(page).isVisible());
});

test('the reminder button saves the same JSON and the reminder stays away', async () => {
  const page = await open(plan(), aged(old()));
  const file = await download(page, () => page.click('[data-act="backupNow"]'));
  assert.equal(file.name, 'deneme-gecesi.json');
  assert.deepEqual(JSON.parse(file.data.toString('utf8')), await st(page));
  assert.ok(await bar(page).isHidden());
  assert.equal(await toast(page), 'Yedek indirildi');
  await page.reload();
  await go(page, 5);
  assert.ok(await bar(page).isHidden());
  assert.deepEqual([(await backupState(page)).changes, (await backupState(page)).since], [0, 0]);
});

test('the export page button and loading a file both count as a backup', async () => {
  const page = await open(plan({ step: 5 }), aged(old()));
  const file = await download(page, () => page.click('[data-act="exJson"]'));
  assert.ok(await bar(page).isHidden());
  await renameEvent(page, 'Başka');
  await page.setInputFiles('[data-chg="jsonload"]', { name: 'p.json', mimeType: 'application/json', buffer: file.data });
  await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Plan yüklendi');
  const state = await backupState(page);
  assert.deepEqual([state.changes, state.since, state.saved === state.last], [0, 0, true]);
});

test('changes undone back to the exported plan are not reminded', async () => {
  const page = await open(plan({ step: 5 }));
  await download(page, () => page.click('[data-act="exJson"]'));
  await renameEvent(page, 'Geçici');
  await page.click('#undo');
  const state = await backupState(page);
  assert.deepEqual([state.changes, state.since], [0, 0]);
});

test('“Sonra” hides the reminder for some days', async () => {
  const page = await open(plan(), aged(old()));
  await page.click('[data-act="backupLater"]');
  assert.ok(await bar(page).isHidden());
  await page.reload();
  assert.ok(await bar(page).isHidden());
  await page.evaluate(days => { const now = Date.now(); Date.now = () => now + days; }, 4 * DAYS);
  await go(page, 2);
  assert.ok(await bar(page).isVisible());
});

test('a new plan removes the reminder and starts over', async () => {
  const page = await open(plan(), aged({ ...old(), snooze: 1 }));
  await go(page, 5);
  await page.click('[data-act="reset"]');
  await page.accept();
  assert.ok(await bar(page).isHidden());
  assert.equal((await backupState(page)).since, 0);
  assert.equal((await backupState(page)).snooze, 0);
});

test('an unreadable reminder record is replaced, and blocked storage does not break the button', async () => {
  const broken = await open(plan(), { setup: p => p.addInitScript(key => localStorage.setItem(key, '{nope'), BACKUP) });
  assert.ok((await backupState(broken)).since > 0);
  const page = await open(plan(), aged(old()));
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; });
  await download(page, () => page.click('[data-act="backupNow"]'));
  assert.ok(await bar(page).isHidden());
  assert.deepEqual([...broken.errors, ...page.errors], []);
});

test('on a phone the reminder has finger-sized buttons and fits the screen', async () => {
  for (const step of [1, 4, 5]) {
    const page = await open(plan({ step }), aged(old(), PHONE));
    for (const action of ['backupNow', 'backupLater']) {
      const box = await page.locator(`[data-act="${action}"]`).boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= 390, `${step} ${action}`);
    }
    assert.ok((await bar(page).boundingBox()).height <= 70);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390));
  }
});

test('comments: an empty one is refused, a failed one is kept, a sent one names the app', async () => {
  const page = await open();
  const sent = []; let status = 403;
  await page.route('https://firestore.googleapis.com/**', (r) => { sent.push(r.request().postDataJSON().writes[0].update.fields); return r.fulfill({ status, json: {}, headers: { 'access-control-allow-origin': '*' } }); });
  await go(page, 5); // the hall and seating steps fill the screen, so the button is on the other steps
  await page.click('[data-feedback]');
  await page.click('.lt-fb .fb-go');
  assert.match(await page.textContent('.lt-fb .fb-say'), /Önce/);
  assert.equal(sent.length, 0);
  await page.fill('.lt-fb textarea', 'Deneme yorumu');
  await page.click('.lt-fb .fb-go');
  await page.waitForSelector('.lt-fb .fb-say.bad');
  assert.equal(await page.inputValue('.lt-fb textarea'), 'Deneme yorumu'); // kept when sending fails
  status = 200;
  await page.click('.lt-fb .fb-go');
  await page.waitForSelector('.lt-fb .fb-say.good');
  assert.deepEqual([sent.at(-1).app.stringValue, sent.at(-1).text.stringValue], ['Davetli', 'Deneme yorumu']);
  await page.click('.lt-fb .fb-x');
  assert.equal(await page.locator('.lt-fb').count(), 0);
});
