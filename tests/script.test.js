const test = require('node:test'), assert = require('node:assert/strict');
const fake = require('./fake-google');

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

test('final mark: adjustment, Shiurim bonus, limits', () => {
  const { save, mark } = start();
  const shiur = n => ({ type: 'shiur', id: 'B001', shiur: n, done: true });
  let d = save(mark('B001', 1, { mark: 78, manual: -11 }), shiur(1), shiur(2), shiur(3)), t = d.bochurim[0].tests[0];
  assert.deepEqual([t.bonus, t.final, t.credits], [10, 77, 0]);
  assert.equal(d.bochurim[0].tests[1].bonus, 5);
  t = save(mark('B001', 1, { manual: '' })).bochurim[0].tests[0];
  assert.deepEqual([t.manual, t.final, t.credits], [0, 88, 7]);
  assert.equal(save(mark('B001', 1, { mark: 5, manual: -50 })).bochurim[0].tests[0].final, 0);
  assert.equal(save(mark('B001', 1, { mark: 105, manual: '' })).bochurim[0].tests[0].final, 100);
  assert.equal(save(mark('B001', 1, { mark: '' })).bochurim[0].tests[0].final, null);
});

test('saving is quick: each tab is read once, before anything is written, and only changes are written', () => {
  const { g, save, mark } = start(Array.from({ length: 28 }, (_, i) => 'Bochur ' + i));
  g.trips.length = 0; save(mark('B007', 1, { mark: 85 }));
  const reads = g.trips.filter(t => t === 'read').length, writes = g.trips.length - reads;
  assert.equal(reads, 6); assert.equal(g.trips.lastIndexOf('read'), 5); assert.ok(writes <= 16, writes + ' writes');
  g.trips.length = 0; save(mark('B007', 1, { mark: 85 }));
  assert.equal(g.trips.length, 6);
});

test('the website opens from a copy, without touching the Sheet, and the copy is always up to date', () => {
  const { g, token, save, mark, add } = start(Array.from({ length: 28 }, (_, i) => 'Bochur מנחם ' + i));
  const quietly = body => { g.trips.length = 0; const r = g.post(body); assert.equal(g.trips.length, 0, body.action + ' opened the Sheet'); return r; };
  const same = () => assert.deepEqual(quietly({ action: 'load', token, quick: true }).data, g.post({ action: 'load', token }).data);
  save(...Array.from({ length: 280 }, (_, i) => mark('B' + String(i % 28 + 1).padStart(3, '0'), i % 10 + 1, { mark: 60 + i % 41, manual: i % 7 / 4, note: i % 9 ? '' : 'Very good ' + i })));
  assert.ok(g.props.copy, 'a full year fits'); same();
  assert.equal(quietly({ action: 'names' }).names.length, 28);
  assert.equal(quietly({ action: 'profile', id: 'B001' }).profile.board.length, 28);
  save(mark('B001', 1, { mark: 85, manual: '', note: '' })); same(); assert.equal(quietly({ action: 'profile', id: 'B001' }).profile.bochur.tests[0].mark, 85);
  const ms = g.ss.getSheetByName('Marks'); ms.getRange(2, 4).setValue(91); g.onEdit({ range: ms.getRange(2, 4) }); same();
  add('New'); assert.equal(quietly({ action: 'names' }).names.length, 29);
  // No copy, or a damaged one: the Sheet is read, and a new copy kept.
  for (const bad of [undefined, 'nonsense']) { if (bad) g.props.copy = bad; else delete g.props.copy; assert.equal(g.post({ action: 'names' }).names.length, 29); same(); }
  // Too much to keep still works.
  save(...Array.from({ length: 280 }, (_, i) => mark('B' + String(i % 28 + 1).padStart(3, '0'), i % 10 + 1, { note: require('crypto').randomBytes(90).toString('hex') })));
  assert.equal(g.props.copy, undefined); assert.equal(g.post({ action: 'names' }).names.length, 29);
  // Without the password the copy gives nothing more than a page anybody can open.
  assert.equal(g.post({ action: 'load', quick: true }).signedOut, true);
});

test('extra columns, such as the old late ones, are left alone', () => {
  const { g, token, save, mark } = start();
  save(mark('B001', 1, { mark: 90, manual: 2 }));
  // The Marks tab as it used to be: Submitted, Set late deduction, Status, Late by and Automatic late deduction were in between.
  const ms = g.ss.getSheetByName('Marks'), rows = ms.getDataRange().getValues();
  const old = rows.map((r, i) => [...r.slice(0, 4), i ? '' : 'Submitted', r[4], i ? '' : 'Set late deduction (blank = automatic)', r[5], ...['Status', 'Late by', 'Automatic late deduction'].map(h => i ? 'x' : h), ...r.slice(6)]);
  ms.getRange(1, 1, old.length, 15).setValues(old);
  const st = g.ss.getSheetByName('Settings'); st.getRange(3, 1, 1, 2).setValues([st.getRange(2, 1, 1, 2).getValues()[0]]); st.getRange(2, 1, 1, 2).setValues([['Points deducted', 5]]);
  let b = g.post({ action: 'load', token }).data; assert.equal(b.settings.showBoard, true);
  assert.deepEqual([b.bochurim[0].tests[0].final, b.bochurim[0].testing], [92, 8.5]);
  b = save(mark('B002', 1, { mark: 100, note: 'Good' })).bochurim[1]; assert.equal(b.testing, 10);
  assert.deepEqual(ms.getRange(12, 1, 1, 15).getValues()[0], ['B002', 'Levi', 1, 100, '', '', '', 'Good', 'x', 'x', 'x', 0, 100, 1, 10]);
  ms.getRange(1, 15).setValue('Something else');
  assert.match(g.post({ action: 'load', token }).error, /missing its "Credits" heading/);
});

test('typing straight into the Sheet works, and sorting it is harmless', () => {
  const { g, token } = start([]);
  const bs = g.ss.getSheetByName('Bochurim'), ms = g.ss.getSheetByName('Marks');
  bs.getRange(2, 2).setValue('Zalman'); bs.getRange(3, 2).setValue('Yossi');
  g.onEdit({ range: bs.getRange(3, 2) });
  assert.equal(ms.getLastRow(), 21);
  const rows = ms.getRange(2, 1, 20, 10).getValues().reverse();
  ms.getRange(2, 1, 20, 10).setValues(rows);
  const at = rows.findIndex(r => r[0] === 'B002' && r[2] === 1) + 2;
  ms.getRange(at, 4).setValue(100); g.onEdit({ range: ms.getRange(at, 4) });
  assert.deepEqual(ms.getRange(at, 8, 1, 3).getValues()[0], [100, 1, 10]);
  assert.deepEqual(g.ss.getSheetByName('Leaderboard').getRange(2, 1, 2, 5).getValues(), [[1, 'Yossi', 10, 0, 10], [2, 'Zalman', 0, 0, 0]]);
  ms.getRange(at, 4).setValue('abc'); ms.getRange(at, 5).setValue('two'); g.refresh();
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
  for (const c of [mark('B001', 2, { mark: 'abc' }), mark('B001', 2, { mark: 900 }), mark('B001', 11, { mark: 90 }), mark('B999', 1, { mark: 90 }), mark('B001', 2, { manual: 'two' }), { type: 'test', test: 1, fields: { due: '2026-11-10T21:00' } }, { type: 'shiur', id: 'B001', shiur: 21, done: true }, { type: 'add', fields: { name: 'X' } }]) assert.equal(bad(c).ok, false);
  assert.equal(g.post({ action: 'load', token }).data.bochurim[0].testsDone, 0);
  add('+Zalman'); assert.equal(g.ss.getSheetByName('Leaderboard').getRange(2, 2, 3, 1).getValues().flat().includes('Zalman'), true);
});
