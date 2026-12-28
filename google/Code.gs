/**
 * MIVTZA TANYA - paste this whole file into your Google Sheet:
 * Extensions > Apps Script, replace what is there, save, then run "setup".
 *
 * All credit calculations live in compute(). The Sheet and the website both use it,
 * so they always show the same numbers. No spreadsheet formulas are used, so
 * nothing breaks when a row is edited, sorted or added.
 *
 * The next line limits the script to this one Sheet.
 * @OnlyCurrentDoc
 */

var TESTS = 10;
var SHIURIM = 20;
var SHIUR_FIRST = 0.85;
var SHIUR_STEP = 0.2;
var SHIUR_MARK_BONUS = 5;
var PASS = 80;
var SESSION_HOURS = 24 * 3650; // Signed in until signing out. Changing the password signs every device out.

/* ------------------------------------------------------------------ */
/* Calculations: plain JavaScript, nothing Google-specific.            */
/* ------------------------------------------------------------------ */

function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }

/** Credits a mark starts from, before the progression is added. */
function startingCredits(mark) {
  var whole = Math.floor(round2(mark));
  if (whole >= 100) return 10;
  if (whole >= 90) return 8.5;
  if (whole >= PASS) return 7;
  return 0;
}

/** Credits for a test; previous = how many tests were completed before it. */
function testCredits(mark, previous) {
  var start = startingCredits(mark);
  return start === 0 ? 0 : start + previous;
}

/** Credits for the nth completed Shiur (n starts at 1). */
function shiurCredits(n) { return round2(SHIUR_FIRST + SHIUR_STEP * (n - 1)); }

function computeBochur(b, data) {
  var marks = data.marks[b.id] || {};
  var attended = data.shiurim[b.id] || [];
  var warnings = [];
  var completed = 0, testing = 0;

  var tests = data.tests.map(function (t) {
    var r = marks[t.n] || {};
    var out = {
      n: t.n, name: t.name, mark: typeof r.mark === 'number' ? r.mark : null, manual: r.manual || 0, note: r.note || '',
      bonus: SHIUR_MARK_BONUS * ((attended[t.n * 2 - 2] ? 1 : 0) + (attended[t.n * 2 - 1] ? 1 : 0)),
      final: null, place: null, start: 0, credits: 0
    };
    (r.problems || []).forEach(function (p) { warnings.push(t.name + ': ' + p); });
    if (out.mark === null) return out;
    if (r.mark > 0 && r.mark <= 1) warnings.push(t.name + ': mark is ' + r.mark + '. Type 85, not 85%');

    out.final = round2(Math.max(0, Math.min(100, r.mark + out.manual + out.bonus)));
    out.start = startingCredits(out.final);
    out.credits = testCredits(out.final, completed);
    completed++;
    out.place = completed;
    testing += out.credits;
    return out;
  });

  var done = 0, shiurTotal = 0, shiurim = [];
  for (var i = 0; i < SHIURIM; i++) {
    var yes = !!attended[i];
    var credits = yes ? shiurCredits(++done) : 0;
    shiurTotal += credits;
    shiurim.push({ n: i + 1, test: Math.floor(i / 2) + 1, done: yes, place: yes ? done : null, credits: credits });
  }

  return {
    id: b.id, name: b.name, active: b.active,
    tests: tests, shiurim: shiurim, warnings: warnings,
    testsDone: completed, shiurimDone: done,
    testing: round2(testing), shiurCredits: round2(shiurTotal), combined: round2(testing + shiurTotal),
    rank: null
  };
}

function compute(data) {
  var all = data.bochurim.map(function (b) { return computeBochur(b, data); });
  var active = all.filter(function (b) { return b.active; });
  active.forEach(function (b) {
    b.rank = 1 + active.filter(function (o) { return o.combined > b.combined; }).length;
  });
  function sum(f) { return round2(active.reduce(function (s, b) { return s + f(b); }, 0)); }
  var n = active.length, combined = sum(function (b) { return b.combined; });
  return {
    bochurim: all,
    summary: {
      count: n,
      testing: sum(function (b) { return b.testing; }),
      shiurim: sum(function (b) { return b.shiurCredits; }),
      combined: combined,
      average: n ? round2(combined / n) : 0
    }
  };
}

/* ------------------------------------------------------------------ */
/* The Sheet                                                           */
/* ------------------------------------------------------------------ */

var S = {
  help: 'Instructions', settings: 'Settings', tests: 'Tests',
  bochurim: 'Bochurim', marks: 'Marks', shiurim: 'Shiurim', board: 'Leaderboard'
};
var HEAD = {
  settings: ['Setting', 'Value', 'What it does'],
  tests: ['Test', 'Name'],
  bochurim: ['ID', 'Name', 'Active', 'Testing credits', 'Shiurim credits', 'Combined credits', 'Rank'],
  marks: ['ID', 'Name', 'Test', 'Original mark', 'Manual adjustment (+/-)', 'Note (shows on his page)',
    'Shiurim bonus', 'Final mark', 'Completed test #', 'Credits'],
  shiurim: ['ID', 'Name'].concat(shiurHeads(), ['Completed', 'Shiurim credits']),
  board: ['Rank', 'Name', 'Testing credits', 'Shiurim credits', 'Combined credits']
};
var SHOW_BOARD = 'Bochurim see leaderboard';

function shiurHeads() {
  var list = [];
  for (var i = 1; i <= SHIURIM; i++) list.push('Shiur ' + i + ' (Test ' + Math.ceil(i / 2) + ')');
  return list;
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Mivtza Tanya')
    .addItem('Set admin password', 'setPassword')
    .addItem('Recalculate everything', 'refresh')
    .addItem('Set up / repair tabs', 'setup')
    .addToUi();
}

function onEdit(e) {
  var name = e && e.range ? e.range.getSheet().getName() : '';
  if ([S.settings, S.tests, S.bochurim, S.marks, S.shiurim].indexOf(name) >= 0) refresh();
}

function book() { return SpreadsheetApp.getActiveSpreadsheet(); }

function sheet(key) {
  var sh = book().getSheetByName(S[key]);
  if (!sh) throw new Error('The "' + S[key] + '" tab is missing. In the Sheet, choose Mivtza Tanya > Set up / repair tabs.');
  return sh;
}

/** Creates any missing tab. Safe to run again: it never replaces existing data. */
function setup() {
  var ss = book();
  Object.keys(S).forEach(function (key) {
    if (ss.getSheetByName(S[key])) return;
    var sh = ss.insertSheet(S[key], ss.getSheets().length);
    if (key === 'help') {
      sh.getRange(1, 1, HELP.length, 1).setValues(HELP.map(function (l) { return [l]; })).setWrap(true);
      sh.setColumnWidth(1, 800);
      return;
    }
    var head = HEAD[key], rows = sh.getMaxRows() - 1;
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#17375e').setFontColor('#ffffff').setWrap(true);
    sh.setFrozenRows(1);
    if (key === 'settings') {
      sh.getRange(2, 1, 1, 3).setValues([[SHOW_BOARD, 'Yes', 'Yes or No. Whether the leaderboard shows on the bochurim\'s pages']]);
      sh.setColumnWidth(1, 200); sh.setColumnWidth(3, 600);
      dropdown(sh.getRange(2, 2), ['Yes', 'No']);
    }
    if (key === 'tests') {
      var list = [];
      for (var i = 1; i <= TESTS; i++) list.push([i, 'Test ' + i]);
      sh.getRange(2, 1, TESTS, 2).setValues(list);
    }
    if (key === 'bochurim') {
      sh.getRange(2, 1, rows, 2).setNumberFormat('@');
      sh.setColumnWidth(2, 200);
      computed(sh, 1, 1); computed(sh, 4, 4);
    }
    if (key === 'marks') {
      sh.getRange(2, 1, rows, 2).setNumberFormat('@');
      sh.setColumnWidth(2, 180); sh.setFrozenColumns(3);
      computed(sh, 1, 3); computed(sh, 7, 4);
    }
    if (key === 'shiurim') {
      sh.getRange(2, 1, rows, 2).setNumberFormat('@');
      sh.setColumnWidth(2, 180); sh.setFrozenColumns(2);
      computed(sh, 1, 2); computed(sh, SHIURIM + 3, 2);
    }
    if (key === 'board') { sh.setColumnWidth(2, 200); computed(sh, 1, 5); }
  });
  refresh();
}

function dropdown(range, list) {
  range.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build());
}

/** Shades calculated columns and warns anyone who tries to type in them. */
function computed(sh, col, count) {
  var range = sh.getRange(2, col, sh.getMaxRows() - 1, count);
  range.setBackground('#eef1f5');
  range.protect().setDescription('Filled in automatically').setWarningOnly(true);
}

/**
 * One tab, read in one go. Columns are found by their heading. Nothing is written until store(),
 * which writes only what changed. Trips to the Sheet are what makes saving slow, so keep them few.
 */
function openTab(key) {
  var sh = sheet(key), rows = sh.getDataRange().getValues(), head = rows.shift().map(text);
  var had = rows.length, changed = {}, checkboxes = [];
  HEAD[key].forEach(function (h) {
    if (head.indexOf(h) < 0) throw new Error('The "' + S[key] + '" tab is missing its "' + h + '" heading. Please put it back.');
  });
  return {
    each: function (visit) { rows.forEach(function (r, i) { visit(function (h) { return r[head.indexOf(h)]; }, i); }); },
    set: function (i, h, value, filledIn) {
      var c = head.indexOf(h);
      if (rows[i][c] === value) return;
      rows[i][c] = value;
      if (i >= had) return;
      changed[h] = changed[h] || { rows: [], filledIn: filledIn };
      changed[h].rows.push(i);
    },
    add: function (values) { rows.push(head.map(function (h) { return h in values ? values[h] : ''; })); },
    checkbox: function (i, h) { checkboxes.push([i, h]); },
    store: function () {
      function write(first, last, c, width) {
        sh.getRange(first + 2, c + 1, last - first + 1, width).setValues(rows.slice(first, last + 1).map(function (r) { return r.slice(c, c + width); }));
      }
      checkboxes.forEach(function (x) { sh.getRange(x[0] + 2, head.indexOf(x[1]) + 1).insertCheckboxes(); });
      Object.keys(changed).forEach(function (h) {
        var c = head.indexOf(h), list = changed[h].rows.sort(function (a, b) { return a - b; });
        // Columns people type in are written cell by cell, so nothing typed meanwhile is lost.
        if (changed[h].filledIn) write(list[0], list[list.length - 1], c, 1);
        else list.forEach(function (i) { write(i, i, c, 1); });
      });
      if (rows.length > had) {
        var short = rows.length + 1 - sh.getMaxRows();
        if (short > 0) sh.insertRowsAfter(sh.getMaxRows(), short);
        if (key === 'shiurim') sh.getRange(had + 2, head.indexOf(shiurHeads()[0]) + 1, rows.length - had, SHIURIM).insertCheckboxes();
        write(had, rows.length - 1, 0, head.length);
      }
    }
  };
}

function openBook() {
  var tabs = {};
  ['settings', 'tests', 'bochurim', 'marks', 'shiurim'].forEach(function (key) { tabs[key] = openTab(key); });
  return tabs;
}

function text(v) { return v === null || v === undefined ? '' : String(v).trim(); }
/** A number, null when blank, or undefined when it is something else. */
function number(v) {
  if (text(v) === '') return null;
  var n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace('%', '')) : NaN;
  return isFinite(n) ? n : undefined;
}

/** Gives every named bochur an ID and his rows in Marks and Shiurim. */
function ensureRows(tabs) {
  var top = 0, ids = {}, list = [], have = {};
  // Old IDs still in Marks or Shiurim are never handed to somebody new.
  ['bochurim', 'marks', 'shiurim'].forEach(function (key) {
    tabs[key].each(function (r) {
      var m = /^B(\d+)$/.exec(text(r('ID')));
      if (m) top = Math.max(top, Number(m[1]));
      if (key !== 'bochurim') have[text(r('ID')) + '|' + (key === 'marks' ? r('Test') : 'shiurim')] = true;
    });
  });
  tabs.bochurim.each(function (r, i) {
    if (!text(r('Name'))) return;
    var id = text(r('ID'));
    if (!id || ids[id]) {
      id = 'B' + ('00' + (++top)).slice(-Math.max(3, String(top).length));
      tabs.bochurim.set(i, 'ID', id);
    }
    if (r('Active') === '') { tabs.bochurim.checkbox(i, 'Active'); tabs.bochurim.set(i, 'Active', true); }
    ids[id] = true;
    list.push({ id: id, name: safeText(r('Name')) });
  });
  list.forEach(function (b) {
    for (var t = 1; t <= TESTS; t++) if (!have[b.id + '|' + t]) tabs.marks.add({ ID: b.id, Name: b.name, Test: t });
    if (have[b.id + '|shiurim']) return;
    var row = { ID: b.id, Name: b.name };
    shiurHeads().forEach(function (h) { row[h] = false; });
    tabs.shiurim.add(row);
  });
}

function peopleIn(tab) {
  var list = [];
  tab.each(function (r) { if (text(r('ID')) && text(r('Name'))) list.push({ id: text(r('ID')), name: text(r('Name')), active: r('Active') !== false }); });
  return list;
}

function readAll(tabs) {
  var set = {}, names = {}, tests = [], marks = {}, shiurim = {}, heads = shiurHeads();
  tabs.settings.each(function (r) { set[text(r('Setting'))] = r('Value'); });
  tabs.tests.each(function (r) { names[Number(r('Test'))] = text(r('Name')); });
  for (var n = 1; n <= TESTS; n++) tests.push({ n: n, name: names[n] || 'Test ' + n });

  tabs.marks.each(function (r) {
    var id = text(r('ID'));
    if (!id) return;
    if (!text(r('Original mark')) && !text(r('Manual adjustment (+/-)')) && !text(r('Note (shows on his page)'))) return;
    var rec = { problems: [], note: text(r('Note (shows on his page)')) };
    var mark = number(r('Original mark')), manual = number(r('Manual adjustment (+/-)'));
    if (mark === undefined || mark < 0) rec.problems.push('the mark is not a valid number, so it was not counted'); else rec.mark = mark;
    if (manual === undefined) rec.problems.push('the manual adjustment is not a number, so it was ignored'); else rec.manual = manual;
    (marks[id] = marks[id] || {})[Number(r('Test'))] = rec;
  });
  tabs.shiurim.each(function (r) {
    if (text(r('ID'))) shiurim[text(r('ID'))] = heads.map(function (h) { return r(h) === true; });
  });
  return {
    settings: { showBoard: text(set[SHOW_BOARD]).toLowerCase() === 'yes' },
    tests: tests, bochurim: peopleIn(tabs.bochurim), marks: marks, shiurim: shiurim
  };
}

/** Fills in the calculated columns only, never the ones people type in. */
function writeResults(tabs, result) {
  var by = {};
  result.bochurim.forEach(function (b) { by[b.id] = b; });
  function fill(key, make) {
    tabs[key].each(function (r, i) {
      var b = by[text(r('ID'))], out = make(b, r);
      Object.keys(out).forEach(function (h) { tabs[key].set(i, h, b && out[h] !== null && out[h] !== undefined ? out[h] : '', true); });
    });
  }
  fill('bochurim', function (b) {
    b = b || {};
    return { 'Testing credits': b.testing, 'Shiurim credits': b.shiurCredits, 'Combined credits': b.combined, 'Rank': b.rank };
  });
  fill('marks', function (b, r) {
    var t = b && b.tests[Number(r('Test')) - 1] || {}, done = typeof t.final === 'number';
    return { 'Name': b && safeText(b.name), 'Shiurim bonus': done ? t.bonus : '', 'Final mark': t.final, 'Completed test #': t.place, 'Credits': done ? t.credits : '' };
  });
  fill('shiurim', function (b) { return { 'Name': b && safeText(b.name), 'Completed': b && b.shiurimDone, 'Shiurim credits': b && b.shiurCredits }; });

  var board = openTab('board'), list = leaderboard(result), blank = {};
  var rows = list.map(function (b) { return { 'Rank': b.rank, 'Name': safeText(b.name), 'Testing credits': b.testing, 'Shiurim credits': b.shiurCredits, 'Combined credits': b.combined }; });
  HEAD.board.forEach(function (h) { blank[h] = ''; });
  board.each(function (r, i) { var row = rows[i] || blank; HEAD.board.forEach(function (h) { board.set(i, h, row[h], true); }); });
  var there = 0; board.each(function () { there++; });
  rows.slice(there).forEach(board.add);
  board.store();
}

function leaderboard(result) {
  return result.bochurim.filter(function (b) { return b.active; })
    .sort(function (a, b) { return a.rank - b.rank || a.name.localeCompare(b.name); })
    .map(function (b) { return { rank: b.rank, name: b.name, testing: b.testing, shiurCredits: b.shiurCredits, combined: b.combined }; });
}

function locked(work) {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(25000)) throw new Error('Somebody else is saving right now. Please try again in a moment.');
  try { return work(); } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}

/** Works everything out again and writes what changed. Returns what the administrator's website shows. */
function finish(tabs) {
  var data = readAll(tabs), result = compute(data);
  writeResults(tabs, result);
  Object.keys(tabs).forEach(function (key) { tabs[key].store(); });
  keepCopy(data);
  return adminView(data, result);
}

/**
 * Opening the Sheet takes Google a few seconds, so the script keeps a copy of what is in it for the website.
 * Every save and every edit in the Sheet renews the copy.
 */
function keepCopy(data) {
  var props = PropertiesService.getScriptProperties();
  try {
    props.setProperty('copy', Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(data))).getBytes()));
  } catch (e) {
    props.deleteProperty('copy'); // Too big to keep: the website reads the Sheet instead.
  }
}

function readCopy() {
  try {
    var zip = PropertiesService.getScriptProperties().getProperty('copy');
    return JSON.parse(Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(zip), 'application/x-gzip')).getDataAsString());
  } catch (e) {
    return readSheet();
  }
}

function readSheet() {
  return locked(function () { var data = readAll(openBook()); keepCopy(data); return data; });
}

function refresh() {
  locked(function () { var tabs = openBook(); ensureRows(tabs); finish(tabs); });
}

/* ------------------------------------------------------------------ */
/* Sign-in                                                             */
/* ------------------------------------------------------------------ */

function hex(bytes) { return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }

function hashPassword(password, salt) {
  var h = salt + password;
  for (var i = 0; i < 300; i++) h = hex(Utilities.computeHmacSha256Signature(h, salt + password));
  return h;
}

function setPassword() {
  var ui = SpreadsheetApp.getUi();
  var answer = ui.prompt('Admin password', 'Choose a password for the website (at least 10 characters). Changing it signs everybody out.', ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  ui.alert(storePassword(answer.getResponseText()));
}

function storePassword(password) {
  if (password.length < 10) return 'Not saved: please use at least 10 characters.';
  var salt = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperties({
    salt: salt, hash: hashPassword(password, salt), secret: Utilities.getUuid() + Utilities.getUuid()
  });
  return 'Password saved.';
}

function sign(expires, secret) { return hex(Utilities.computeHmacSha256Signature('admin|' + expires, secret)); }

function login(password) {
  var props = PropertiesService.getScriptProperties(), cache = CacheService.getScriptCache();
  if (!props.getProperty('hash')) throw new Error('No admin password yet. In the Sheet, choose Mivtza Tanya > Set admin password.');
  var fails = Number(cache.get('fails') || 0);
  if (fails >= 20) throw new Error('Too many wrong passwords. Please wait 10 minutes.');
  if (hashPassword(String(password || ''), props.getProperty('salt')) !== props.getProperty('hash')) {
    cache.put('fails', String(fails + 1), 600);
    throw new Error('Wrong password.');
  }
  var expires = Date.now() + SESSION_HOURS * 3600000;
  return expires + '.' + sign(expires, props.getProperty('secret'));
}

function requireAdmin(token) {
  var secret = PropertiesService.getScriptProperties().getProperty('secret');
  var parts = String(token || '').split('.');
  if (!secret || !(Number(parts[0]) > Date.now()) || parts[1] !== sign(parts[0], secret)) {
    var e = new Error('Please sign in again.');
    e.signedOut = true;
    throw e;
  }
}

/* ------------------------------------------------------------------ */
/* The website's connection                                            */
/* ------------------------------------------------------------------ */

function doGet() { return ContentService.createTextOutput('Mivtza Tanya is connected. Open the website to use it.'); }

function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents);
    if (req.action === 'login') out = { token: login(req.password) };
    else if (req.action === 'names') out = { names: names() };
    else if (req.action === 'profile') out = { profile: profile(req.id) };
    else {
      requireAdmin(req.token);
      if (req.action === 'load') out = { data: load(req.quick), fromCopy: !!req.quick };
      else if (req.action === 'save') out = { data: save(req.changes) };
      else throw new Error('Unknown request.');
    }
    out.ok = true;
  } catch (err) {
    out = { ok: false, error: err.message, signedOut: !!err.signedOut };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function load(quick) {
  var data = quick ? readCopy() : readSheet();
  return adminView(data, compute(data));
}

function adminView(data, result) {
  return { settings: data.settings, tests: data.tests, bochurim: result.bochurim, summary: result.summary };
}

/** Open to everybody: the names to choose from, and one bochur's own page. */
function names() {
  return readCopy().bochurim.filter(function (b) { return b.active; }).map(function (b) { return { id: b.id, name: b.name }; });
}

function profile(id) {
  var data = readCopy(), result = compute(data);
  var mine = result.bochurim.filter(function (b) { return b.id === id && b.active; })[0];
  if (!mine) throw new Error('That name was not found.');
  delete mine.warnings;
  return { bochur: mine, board: data.settings.showBoard ? leaderboard(result) : null };
}

/* Checks for values coming from the website. */
function needNumber(v, label, min, max) {
  var n = number(v);
  if (n === null) return '';
  if (n === undefined || n < min || n > max) throw new Error(label + ' must be a number from ' + min + ' to ' + max + '.');
  return n;
}
/** Plain text that Sheets can never mistake for a formula. */
function safeText(v, max) {
  return text(v).replace(/^[=+\s]+/, '').slice(0, max || 200);
}

/** Checks every change first, then writes them all, so a mistake never saves half. */
function save(changes) {
  if (!Array.isArray(changes) || !changes.length) throw new Error('Nothing to save.');
  return locked(function () {
    var tabs = openBook(), row = {}, heads = shiurHeads();
    ensureRows(tabs);
    tabs.marks.each(function (r, i) { row['marks|' + text(r('ID')) + '|' + r('Test')] = i; });
    tabs.shiurim.each(function (r, i) { row['shiurim|' + text(r('ID'))] = i; });
    tabs.settings.each(function (r, i) { row['settings|' + text(r('Setting'))] = i; });
    function put(key, id, heading, value) {
      var i = row[key + '|' + id];
      if (i === undefined) throw new Error('That record no longer exists. Please reload the page.');
      tabs[key].set(i, heading, value);
    }
    function whole(v, max) {
      var n = Number(v);
      if (!(n >= 1 && n <= max && n % 1 === 0)) throw new Error('Unknown test or Shiur number.');
      return n;
    }
    changes.forEach(function (c) {
      var f = c.fields || {};
      function has(k) { return Object.prototype.hasOwnProperty.call(f, k); }
      if (c.type === 'mark') {
        var m = c.id + '|' + whole(c.test, TESTS);
        if (has('mark')) put('marks', m, 'Original mark', needNumber(f.mark, 'A mark', 0, 200));
        if (has('manual')) put('marks', m, 'Manual adjustment (+/-)', needNumber(f.manual, 'A manual adjustment', -200, 200));
        if (has('note')) put('marks', m, 'Note (shows on his page)', safeText(f.note));
      } else if (c.type === 'shiur') {
        put('shiurim', c.id, heads[whole(c.shiur, SHIURIM) - 1], c.done === true);
      } else if (c.type === 'settings') {
        if (has('showBoard')) put('settings', SHOW_BOARD, 'Value', f.showBoard ? 'Yes' : 'No');
      } else throw new Error('Unknown change.');
    });
    return finish(tabs);
  });
}

var HELP = [
  'MIVTZA TANYA - HOW TO USE THIS SHEET',
  'You can enter everything on the website or here. Both use the same information.',
  'White columns are for typing. Grey columns fill in by themselves a few seconds after each change; please do not type in them.',
  '',
  'Bochurim: type a name in the next empty row. His ID and all his rows appear by themselves. To remove a bochur, untick Active; his records are kept.',
  'Marks: type the mark as a plain number, such as 85 (not 85%). Include the bonus question.',
  'Manual adjustment: 3 adds three points, -3 takes three away. Use it for anything special, such as a test handed in late.',
  'Shiurim: tick each completed Shiur. His credits and his test bonus update by themselves.',
  'Settings: whether the bochurim see the leaderboard.',
  '',
  'FINAL MARK = original mark + manual adjustment + 5 for each completed Shiur of that test, up to 100.',
  'TEST CREDITS = 7 (80-89), 8.5 (90-99) or 10 (100), plus 1 for each test completed before it. Tests go in test-number order.',
  'Below 80 earns no credits, but still counts as a completed test. A missed test does not.',
  'SHIURIM CREDITS = 0.85 for the first completed Shiur, and 0.2 more for each one after it. All 20 earn 55.',
  '',
  'Do not rename the tabs or move the columns. If a tab is deleted, choose Mivtza Tanya > Set up / repair tabs.',
  'Keep this Sheet private. Anybody who can edit it can change marks.'
];

if (typeof module !== 'undefined') module.exports = { compute: compute, shiurCredits: shiurCredits, testCredits: testCredits, startingCredits: startingCredits };
