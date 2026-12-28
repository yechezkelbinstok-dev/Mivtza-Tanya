const test = require('node:test'), assert = require('node:assert/strict');
const fake = require('./fake-google');
const H = 3600000;

function start(names = ['Mendel', 'Levi']) {
  const g = fake(); g.setup(); assert.equal(g.storePassword('correct horse'), 'Password saved.');
  const token = g.post({ action: 'login', password: 'correct horse' }).token;
  const save = (...changes) => { const r = g.post({ action: 'save', token, changes }); assert.equal(r.error, undefined); return r.data; };
  const add = name => { const sh = g.ss.getSheetByName('Bochurim'); sh.getRange(sh.getLastRow() + 1, 2).setValue(name); g.onEdit({ range: sh.getRange(2, 2) }); };
  const active = (row, on) => { const sh = g.ss.getSheetByName('Bochurim'); sh.getRange(row, 3).setValue(on); g.onEdit({ range: sh.getRange(row, 3) }); return g.post({ action: 'load', token }).data; };
  names.forEach((name, i) => g.ss.getSheetByName('Bochurim').getRange(i + 2, 2).setValue(name)); g.refresh();
  const mark = (id, n, fields) => ({ type: 'mark', id, test: n, fields });
  return { g, token, save, mark, add, active };
}

test('credit tables from the specification', () => {
  const g = fake();
  for (let i = 0; i < 10; i++) assert.deepEqual([80, 90, 100].map(m => g.testCredits(m, i)), [7 + i, 8.5 + i, 10 + i]);
  assert.deepEqual([79.99, 89.99, 99.99].map(m => g.testCredits(m, 0)), [0, 7, 8.5]);
  const total = n => Math.round(100 * Array.from({ length: n }, (_, i) => g.shiurCredits(i + 1)).reduce((a, b) => a + b, 0)) / 100;
  assert.deepEqual([0, 5, 10, 15, 16, 18, 20].map(total), [0, 6.25, 17.5, 33.75, 37.6, 45.9, 55]);
});

test('missed tests do not advance the progression, failed ones do', () => {
  const { save, mark } = start();
  const b = save(mark('B001', 1, { mark: 100 }), mark('B001', 2, { mark: 50 }), mark('B001', 3, { mark: 85 }), mark('B001', 6, { mark: 95 })).bochurim[0];
  assert.deepEqual(b.tests.map(t => t.credits), [10, 0, 9, 0, 0, 11.5, 0, 0, 0, 0]);
  assert.deepEqual([b.testing, b.testsDone, b.tests[5].place], [30.5, 4, 4]);
});

test('a perfect record earns 145 + 55', () => {
  const { save, mark } = start(['A']);
  const all = Array.from({ length: 10 }, (_, i) => mark('B001', i + 1, { mark: 105 }));
  const b = save(...all, ...Array.from({ length: 20 }, (_, i) => ({ type: 'shiur', id: 'B001', shiur: i + 1, done: true }))).bochurim[0];
  assert.deepEqual([b.testing, b.shiurCredits, b.combined], [145, 55, 200]);
});

test('final mark: late, adjustment, Shiurim bonus, limits', () => {
  const { save, mark } = start();
  let d = save({ type: 'test', test: 1, fields: { due: '2026-11-10T21:00' } }, mark('B001', 1, { mark: 78, submitted: '2026-11-11T21:01', manual: -1 }),
    { type: 'shiur', id: 'B001', shiur: 1, done: true }, { type: 'shiur', id: 'B001', shiur: 2, done: true }, { type: 'shiur', id: 'B001', shiur: 3, done: true });
  let t = d.bochurim[0].tests[0];
  assert.deepEqual([t.lateText, t.autoLate, t.bonus, t.final, t.credits, t.status], ['1d 1m', 10, 10, 77, 0, 'Late']);
  assert.equal(d.bochurim[0].tests[1].bonus, 5);
  t = save(mark('B001', 1, { override: 0 })).bochurim[0].tests[0];
  assert.deepEqual([t.autoLate, t.late, t.final], [10, 0, 87]);
  save(mark('B001', 1, { override: '' }));
  assert.equal(save(mark('B001', 1, { mark: 5, manual: -50 })).bochurim[0].tests[0].final, 0);
  assert.equal(save(mark('B001', 1, { mark: 105, manual: '' })).bochurim[0].tests[0].final, 100);
});

test('late penalty: 5 a day up to 20, by default and when changed', () => {
  const { lateDeduction: d } = fake(), s = { points: 5, max: 20 };
  assert.deepEqual([0, 1, 24 * H, 24 * H + 1, 72 * H + 1, 999 * H].map(x => d(x, s)), [0, 5, 5, 10, 20, 20]);
  assert.equal(d(240 * H, { points: 5, max: null }), 50);
  const { save, mark } = start();
  const due = { type: 'test', test: 1, fields: { due: '2026-11-10T21:00' } };
  let r = save(due, mark('B001', 1, { mark: 90, submitted: '2026-11-10T21:00' }), mark('B002', 1, { mark: 90, submitted: '2026-11-30T21:00' }));
  assert.deepEqual(r.bochurim.map(b => b.tests[0].late), [0, 20]);
  r = save({ type: 'settings', fields: { points: 2, max: '' } });
  assert.deepEqual(r.bochurim.map(b => b.tests[0].late), [0, 40]);
});

test('typing straight into the Sheet works, and sorting it is harmless', () => {
  const { g, token } = start([]);
  const bs = g.ss.getSheetByName('Bochurim'), ms = g.ss.getSheetByName('Marks');
  bs.getRange(2, 2).setValue('Zalman'); bs.getRange(3, 2).setValue('Yossi');
  g.onEdit({ range: bs.getRange(3, 2) });
  assert.equal(ms.getLastRow(), 21);
  const rows = ms.getRange(2, 1, 20, 15).getValues().reverse();
  ms.getRange(2, 1, 20, 15).setValues(rows);
  const at = rows.findIndex(r => r[0] === 'B002' && r[2] === 1) + 2;
  ms.getRange(at, 4).setValue(100); g.onEdit({ range: ms.getRange(at, 4) });
  assert.deepEqual(ms.getRange(at, 13, 1, 3).getValues()[0], [100, 1, 10]);
  assert.deepEqual(g.ss.getSheetByName('Leaderboard').getRange(2, 1, 2, 5).getValues(), [[1, 'Yossi', 10, 0, 10], [2, 'Zalman', 0, 0, 0]]);
  ms.getRange(at, 4).setValue('abc'); ms.getRange(at, 5).setValue('yesterday'); g.refresh();
  const b = g.post({ action: 'load', token }).data.bochurim[1];
  assert.equal(b.combined, 0); assert.equal(b.warnings.length, 2);
  const before = JSON.stringify(g.ss.getSheets().map(s => s.cells)); g.setup();
  assert.equal(JSON.stringify(g.ss.getSheets().map(s => s.cells)), before);
});

test('removing keeps records, ties share a rank, IDs are never reused', () => {
  const { g, token, save, mark, add, active } = start(['A', 'B', 'C']);
  let d = save(mark('B001', 1, { mark: 100 }), mark('B002', 1, { mark: 100 }), mark('B003', 1, { mark: 80 }));
  assert.deepEqual(d.bochurim.map(b => b.rank), [1, 1, 3]);
  d = active(2, false);
  assert.deepEqual([d.summary.count, d.bochurim[0].testing, d.bochurim[2].rank], [2, 10, 2]);
  g.ss.getSheetByName('Bochurim').getRange(4, 1, 1, 7).clearContent(); add('New');
  assert.equal(g.post({ action: 'load', token }).data.bochurim.at(-1).id, 'B004');
});

test('150 bochurim fit', () => {
  const { g } = start(Array.from({ length: 150 }, (_, i) => 'Bochur ' + i));
  assert.equal(g.ss.getSheetByName('Marks').getLastRow(), 1501);
});

test('access: changing or seeing everything needs the password; anybody can open one page by name', () => {
  const { g, token, save, active } = start();
  for (const t of [undefined, '', 'x', (Date.now() + 1e9) + '.abc', '1.' + token.split('.')[1]]) for (const action of ['load', 'save']) assert.equal(g.post({ action, token: t, changes: [] }).signedOut, true);
  assert.ok(Number(token.split('.')[0]) > Date.now() + 5 * 365 * 86400000, 'stays signed in');
  assert.deepEqual(g.post({ action: 'names' }).names, [{ id: 'B001', name: 'Mendel' }, { id: 'B002', name: 'Levi' }]);
  const p = g.post({ action: 'profile', id: 'B001' });
  assert.equal(p.profile.bochur.name, 'Mendel'); assert.equal(p.profile.board.length, 2);
  for (const id of ['', undefined, 'B999']) assert.equal(g.post({ action: 'profile', id }).ok, false);
  save({ type: 'settings', fields: { showBoard: false } });
  assert.equal(g.post({ action: 'profile', id: 'B001' }).profile.board, null);
  active(2, false);
  assert.equal(g.post({ action: 'profile', id: 'B001' }).ok, false); assert.equal(g.post({ action: 'names' }).names.length, 1);
  for (let i = 0; i < 20; i++) g.post({ action: 'login', password: 'nope' });
  assert.match(g.post({ action: 'login', password: 'correct horse' }).error, /Too many/);
  g.storePassword('another password');
  assert.equal(g.post({ action: 'load', token }).signedOut, true);
});

test('bad input saves nothing at all, and copied names cannot become formulas', () => {
  const { g, token, mark, add } = start();
  const bad = c => g.post({ action: 'save', token, changes: [mark('B001', 1, { mark: 90 }), c] });
  for (const c of [mark('B001', 2, { mark: 'abc' }), mark('B001', 2, { mark: 900 }), mark('B001', 11, { mark: 90 }), mark('B999', 1, { mark: 90 }), mark('B001', 2, { submitted: 'soon' }), { type: 'shiur', id: 'B001', shiur: 21, done: true }, { type: 'add', fields: { name: 'X' } }]) assert.equal(bad(c).ok, false);
  assert.equal(g.post({ action: 'load', token }).data.bochurim[0].testsDone, 0);
  add('+Zalman'); assert.equal(g.ss.getSheetByName('Leaderboard').getRange(2, 2, 3, 1).getValues().flat().includes('Zalman'), true);
});
