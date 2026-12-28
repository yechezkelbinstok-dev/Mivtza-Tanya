/**
 * MIVTZA TANYA - paste this whole file into your Google Sheet:
 * Extensions > Apps Script, replace what is there, save, then run "setup".
 *
 * All credit calculations live in compute(). The Sheet and the website both use it,
 * so they always show the same numbers. No spreadsheet formulas are used, so
 * nothing breaks when a row is edited, sorted or added.
 */

var TESTS = 10;
var SHIURIM = 20;
var SHIUR_FIRST = 0.85;
var SHIUR_STEP = 0.2;
var SHIUR_MARK_BONUS = 5;
var PASS = 80;
var SESSION_HOURS = 12;

var METHODS = ['Per day', 'Per hour', 'Categories'];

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

/** Automatic deduction for a test that is lateMs late (already past the grace period). */
function lateDeduction(lateMs, settings, categories) {
  if (lateMs <= 0) return 0;
  var hours = lateMs / 3600000;
  var points = 0;
  if (settings.method === 'Categories') {
    var best = -1;
    categories.forEach(function (c) {
      if (hours > c.hours && c.hours > best) { best = c.hours; points = c.points; }
    });
  } else {
    points = Math.ceil(settings.method === 'Per hour' ? hours : hours / 24) * settings.points;
  }
  if (settings.max !== null) points = Math.min(points, settings.max);
  return round2(points);
}

function lateText(ms) {
  if (ms <= 0) return '';
  var minutes = Math.max(1, Math.round(ms / 60000));
  var d = Math.floor(minutes / 1440), h = Math.floor(minutes % 1440 / 60), m = minutes % 60;
  return [d ? d + 'd' : '', h ? h + 'h' : '', m ? m + 'm' : ''].filter(String).join(' ');
}

function computeBochur(b, data, now) {
  var marks = data.marks[b.id] || {};
  var attended = data.shiurim[b.id] || [];
  var warnings = [];
  var completed = 0, late = 0, testing = 0, finals = 0;

  var tests = data.tests.map(function (t) {
    var r = marks[t.n] || {};
    var hasMark = typeof r.mark === 'number';
    var due = t.due === null ? null : t.due + b.extraHours * 3600000;
    var out = {
      n: t.n, name: t.name, due: due,
      mark: hasMark ? r.mark : null,
      submitted: r.submitted || null,
      manual: r.manual || 0,
      override: typeof r.override === 'number' ? r.override : null,
      note: r.note || '',
      lateMs: 0, lateText: '', autoLate: 0, late: 0, bonus: 0, final: null,
      place: null, start: 0, credits: 0, status: 'Not submitted'
    };
    (r.problems || []).forEach(function (p) { warnings.push(t.name + ': ' + p); });

    var over = out.submitted && due !== null ? out.submitted - due : 0;
    if (over > data.settings.grace * 60000) {
      out.lateMs = over;
      out.lateText = lateText(over);
      out.autoLate = b.exempt ? 0 : lateDeduction(over, data.settings, data.categories);
      late++;
    }
    out.late = out.override !== null ? out.override : out.autoLate;
    out.bonus = SHIUR_MARK_BONUS * ((attended[t.n * 2 - 2] ? 1 : 0) + (attended[t.n * 2 - 1] ? 1 : 0));

    if (!hasMark) {
      if (out.submitted) out.status = 'Waiting for mark';
      else if (due !== null && due < now) out.status = 'Missed';
      return out;
    }
    if (!out.submitted) warnings.push(t.name + ': has a mark but no submission date, so lateness was not checked');
    if (r.mark > 0 && r.mark <= 1) warnings.push(t.name + ': mark is ' + r.mark + '. Type 85, not 85%');

    out.status = out.lateMs ? 'Late' : 'Submitted';
    out.final = round2(Math.max(0, Math.min(100, r.mark - out.late + out.manual + out.bonus)));
    out.start = startingCredits(out.final);
    out.credits = testCredits(out.final, completed);
    completed++;
    out.place = completed;
    testing += out.credits;
    finals += out.final;
    return out;
  });

  var done = 0, shiurTotal = 0, shiurim = [];
  for (var i = 0; i < SHIURIM; i++) {
    var yes = !!attended[i];
    var credits = yes ? shiurCredits(++done) : 0;
    shiurTotal += credits;
    shiurim.push({ n: i + 1, test: Math.floor(i / 2) + 1, done: yes, place: yes ? done : null, credits: credits });
  }

  // Projection: everything whose deadline has not passed gets completed, with tests
  // at his average final mark so far (100 if he has none yet).
  var likely = startingCredits(completed ? finals / completed : 100);
  var place = 0, projTesting = 0, projDone = 0, projShiurim = 0;
  tests.forEach(function (t) {
    var open = t.due === null || t.due >= now;
    if (t.final !== null) { projTesting += t.credits; place++; }
    else if (open || t.submitted) { projTesting += likely ? likely + place : 0; place++; }
    [t.n * 2 - 2, t.n * 2 - 1].forEach(function (k) {
      if (shiurim[k].done || open) projShiurim += shiurCredits(++projDone);
    });
  });

  return {
    id: b.id, name: b.name, number: b.number, active: b.active, exempt: b.exempt, extraHours: b.extraHours,
    tests: tests, shiurim: shiurim, warnings: warnings,
    testsDone: completed, shiurimDone: done, lateCount: late,
    testing: round2(testing), shiurCredits: round2(shiurTotal), combined: round2(testing + shiurTotal),
    projected: round2(projTesting + projShiurim), rank: null
  };
}

function compute(data, now) {
  var all = data.bochurim.map(function (b) { return computeBochur(b, data, now); });
  var active = all.filter(function (b) { return b.active; });
  active.forEach(function (b) {
    b.rank = 1 + active.filter(function (o) { return o.combined > b.combined; }).length;
  });
  function sum(f) { return round2(active.reduce(function (s, b) { return s + f(b); }, 0)); }
  var n = active.length;
  var rate = function (x, of) { return of ? Math.round(1000 * x / of) / 10 : 0; };
  return {
    bochurim: all,
    summary: {
      count: n,
      testing: sum(function (b) { return b.testing; }),
      shiurim: sum(function (b) { return b.shiurCredits; }),
      combined: sum(function (b) { return b.combined; }),
      projected: sum(function (b) { return b.projected; }),
      average: n ? round2(sum(function (b) { return b.combined; }) / n) : 0,
      highest: n ? Math.max.apply(null, active.map(function (b) { return b.combined; })) : 0,
      late: sum(function (b) { return b.lateCount; }),
      testRate: rate(sum(function (b) { return b.testsDone; }), n * TESTS),
      shiurRate: rate(sum(function (b) { return b.shiurimDone; }), n * SHIURIM),
      perTest: data.tests.map(function (t, i) {
        return {
          name: t.name,
          tests: rate(sum(function (b) { return b.tests[i].final !== null ? 1 : 0; }), n),
          shiurim: rate(sum(function (b) { return (b.shiurim[2 * i].done ? 1 : 0) + (b.shiurim[2 * i + 1].done ? 1 : 0); }), n * 2)
        };
      })
    }
  };
}

/* ------------------------------------------------------------------ */
/* The Sheet                                                           */
/* ------------------------------------------------------------------ */

var S = {
  help: 'Instructions', settings: 'Settings', categories: 'Late categories', tests: 'Tests',
  bochurim: 'Bochurim', marks: 'Marks', shiurim: 'Shiurim', board: 'Leaderboard'
};
var DATE_FORMAT = 'yyyy-mm-dd hh:mm';
var HEAD = {
  settings: ['Setting', 'Value', 'What it does'],
  categories: ['More than this many hours late', 'Points deducted'],
  tests: ['Test', 'Name', 'Due date and time'],
  bochurim: ['ID', 'Name', 'ID number (optional)', 'Active', 'Exempt from late penalties', 'Extra hours on every deadline',
    'Personal code', 'Testing credits', 'Shiurim credits', 'Combined credits', 'Rank'],
  marks: ['ID', 'Name', 'Test', 'Original mark', 'Submitted', 'Manual adjustment (+/-)', 'Set late deduction (blank = automatic)',
    'Note (bochur can see it)', 'Status', 'Late by', 'Automatic late deduction', 'Shiurim bonus', 'Final mark', 'Completed test #', 'Credits'],
  board: ['Rank', 'Name', 'Testing credits', 'Shiurim credits', 'Combined credits']
};
var SETTINGS = [
  ['Late method', 'Per day', 'Per day, Per hour or Categories (see the "Late categories" tab)'],
  ['Points deducted', 5, 'Points off for each day or hour late. Any part of a day or hour counts as a whole one'],
  ['Maximum deduction', 20, 'The most a late test can lose. Leave blank for no maximum'],
  ['Grace minutes', 0, 'A test this many minutes late or less still counts as on time'],
  ['Bochurim see leaderboard', 'Yes', 'Yes or No. Whether a bochur who enters his personal code also sees the leaderboard']
];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Mivtza Tanya')
    .addItem('Set admin password', 'setPassword')
    .addItem('Recalculate everything', 'refresh')
    .addItem('Set up / repair tabs', 'setup')
    .addToUi();
}

function onEdit(e) {
  var name = e && e.range ? e.range.getSheet().getName() : '';
  if ([S.settings, S.categories, S.tests, S.bochurim, S.marks, S.shiurim].indexOf(name) >= 0) refresh();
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
  HEAD.shiurim = shiurimHead();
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
      sh.getRange(2, 1, SETTINGS.length, 3).setValues(SETTINGS);
      sh.setColumnWidth(1, 200); sh.setColumnWidth(3, 600);
      dropdown(sh.getRange(2, 2), METHODS);
      dropdown(sh.getRange(6, 2), ['Yes', 'No']);
    }
    if (key === 'categories') sh.getRange(2, 1, 3, 2).setValues([[0, 5], [24, 10], [72, 20]]);
    if (key === 'tests') {
      var list = [];
      for (var i = 1; i <= TESTS; i++) list.push([i, 'Test ' + i, '']);
      sh.getRange(2, 1, TESTS, 3).setValues(list);
      sh.getRange(2, 3, rows, 1).setNumberFormat(DATE_FORMAT);
      sh.setColumnWidth(3, 170);
    }
    if (key === 'bochurim') {
      sh.getRange(2, 1, rows, 3).setNumberFormat('@');
      sh.getRange(2, 7, rows, 1).setNumberFormat('@');
      sh.setColumnWidth(2, 200);
      computed(sh, 1, 1); computed(sh, 7, 5);
    }
    if (key === 'marks') {
      sh.getRange(2, 1, rows, 2).setNumberFormat('@');
      sh.getRange(2, 5, rows, 1).setNumberFormat(DATE_FORMAT);
      sh.setColumnWidth(2, 180); sh.setColumnWidth(5, 150); sh.setFrozenColumns(3);
      computed(sh, 1, 3); computed(sh, 9, 7);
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

function shiurimHead() {
  var head = ['ID', 'Name'];
  for (var i = 1; i <= SHIURIM; i++) head.push('Shiur ' + i + ' (Test ' + Math.ceil(i / 2) + ')');
  return head.concat(['Completed', 'Shiurim credits']);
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

function rowsOf(sh, columns) {
  var last = sh.getLastRow();
  return last < 2 ? [] : sh.getRange(2, 1, last - 1, columns).getValues();
}

function addRows(sh, rows, checkboxColumns) {
  if (!rows.length) return;
  var start = sh.getLastRow() + 1, short = start + rows.length - 1 - sh.getMaxRows();
  if (short > 0) sh.insertRowsAfter(sh.getMaxRows(), short);
  if (checkboxColumns) sh.getRange(start, checkboxColumns[0], rows.length, checkboxColumns[1]).insertCheckboxes();
  sh.getRange(start, 1, rows.length, rows[0].length).setValues(rows);
}

function text(v) { return v === null || v === undefined ? '' : String(v).trim(); }
function isDate(v) { return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime()); }
/** A number, null when blank, or undefined when it is something else. */
function number(v) {
  if (text(v) === '') return null;
  var n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace('%', '')) : NaN;
  return isFinite(n) ? n : undefined;
}

/** Gives every named bochur an ID, a code, and his rows in Marks and Shiurim. */
function ensureRows() {
  var bs = sheet('bochurim'), ms = sheet('marks'), ss = sheet('shiurim');
  var people = rowsOf(bs, 7), marks = rowsOf(ms, 3), shiurim = rowsOf(ss, 1);
  var top = 0;
  // Old IDs still in Marks or Shiurim are never handed to somebody new.
  people.concat(marks, shiurim).forEach(function (r) {
    var m = /^B(\d+)$/.exec(text(r[0]));
    if (m) top = Math.max(top, Number(m[1]));
  });
  var ids = {}, codes = {}, list = [];
  people.forEach(function (r, i) {
    if (!text(r[1])) return;
    var id = text(r[0]), code = text(r[6]);
    if (!id || ids[id]) {
      id = 'B' + ('00' + (++top)).slice(-Math.max(3, String(top).length));
      bs.getRange(i + 2, 1).setValue(id);
    }
    if (!code || codes[code]) { code = newCode(); bs.getRange(i + 2, 7).setValue(code); }
    if (r[3] === '') bs.getRange(i + 2, 4).insertCheckboxes().setValue(true);
    if (r[4] === '') bs.getRange(i + 2, 5).insertCheckboxes().setValue(false);
    ids[id] = codes[code] = true;
    list.push({ id: id, name: safeText(r[1]) });
  });
  var have = {};
  marks.forEach(function (r) { have[text(r[0]) + '|' + r[2]] = true; });
  shiurim.forEach(function (r) { have[text(r[0])] = true; });
  var newMarks = [], newShiurim = [];
  list.forEach(function (b) {
    for (var t = 1; t <= TESTS; t++) if (!have[b.id + '|' + t]) newMarks.push([b.id, b.name, t]);
    if (!have[b.id]) {
      var row = [b.id, b.name];
      for (var i = 0; i < SHIURIM; i++) row.push(false);
      newShiurim.push(row);
    }
  });
  addRows(ms, newMarks);
  addRows(ss, newShiurim, [3, SHIURIM]);
}

function readAll() {
  var problems = [];
  var set = {};
  rowsOf(sheet('settings'), 2).forEach(function (r) { set[text(r[0])] = r[1]; });
  function setting(name, fallback) {
    var n = number(set[name]);
    if (n === undefined || n < 0) { problems.push('Settings: "' + name + '" is not a valid number'); return fallback; }
    return n === null ? fallback : n;
  }
  if (METHODS.indexOf(text(set['Late method'])) < 0) problems.push('Settings: "Late method" must be one of ' + METHODS.join(', '));
  var settings = {
    method: METHODS.indexOf(text(set['Late method'])) < 0 ? METHODS[0] : text(set['Late method']),
    points: setting('Points deducted', 0),
    max: setting('Maximum deduction', null),
    grace: setting('Grace minutes', 0),
    showBoard: text(set['Bochurim see leaderboard']).toLowerCase() === 'yes'
  };

  var categories = [];
  rowsOf(sheet('categories'), 2).forEach(function (r) {
    var h = number(r[0]), p = number(r[1]);
    if (h === null && p === null) return;
    if (h === null || p === null || h === undefined || p === undefined || h < 0 || p < 0) problems.push('Late categories: a row is incomplete or not a number');
    else categories.push({ hours: h, points: p });
  });

  var tests = [];
  var testRows = rowsOf(sheet('tests'), 3);
  for (var n = 1; n <= TESTS; n++) {
    var row = testRows.filter(function (r) { return Number(r[0]) === n; })[0] || [n, '', ''];
    var name = text(row[1]) || 'Test ' + n;
    if (text(row[2]) && !isDate(row[2])) problems.push(name + ': the due date is not a real date');
    tests.push({ n: n, name: name, due: isDate(row[2]) ? row[2].getTime() : null });
  }

  var bochurim = rowsOf(sheet('bochurim'), 7).filter(function (r) { return text(r[0]) && text(r[1]); }).map(function (r) {
    var extra = number(r[5]);
    if (extra === undefined || extra < 0) problems.push(text(r[1]) + ': extra hours is not a valid number');
    return {
      id: text(r[0]), name: text(r[1]), number: text(r[2]), active: r[3] !== false, exempt: r[4] === true,
      extraHours: extra > 0 ? extra : 0, code: text(r[6])
    };
  });

  var marks = {};
  rowsOf(sheet('marks'), 8).forEach(function (r) {
    var id = text(r[0]);
    if (!id) return;
    var rec = { problems: [], note: text(r[7]) };
    var mark = number(r[3]), manual = number(r[5]), override = number(r[6]);
    if (mark === undefined || mark < 0) rec.problems.push('the mark is not a valid number, so it was not counted'); else rec.mark = mark;
    if (manual === undefined) rec.problems.push('the manual adjustment is not a number, so it was ignored'); else rec.manual = manual;
    if (override === undefined || override < 0) rec.problems.push('the late deduction is not a valid number, so the automatic one was used'); else rec.override = override;
    if (isDate(r[4])) rec.submitted = r[4].getTime();
    else if (text(r[4])) rec.problems.push('the submission date is not a real date, so it was ignored');
    (marks[id] = marks[id] || {})[Number(r[2])] = rec;
  });

  var shiurim = {};
  rowsOf(sheet('shiurim'), SHIURIM + 2).forEach(function (r) {
    if (text(r[0])) shiurim[text(r[0])] = r.slice(2).map(function (v) { return v === true; });
  });
  return { settings: settings, categories: categories, tests: tests, bochurim: bochurim, marks: marks, shiurim: shiurim, problems: problems };
}

/** Writes the calculated columns only, never the ones people type in. */
function writeResults(result) {
  var by = {};
  result.bochurim.forEach(function (b) { by[b.id] = b; });
  function fill(key, from, width, make) {
    var sh = sheet(key), rows = rowsOf(sh, 3);
    if (!rows.length) return;
    sh.getRange(2, from, rows.length, width).setValues(rows.map(function (r) {
      var b = by[text(r[0])], out = b ? make(b, r) : [];
      while (out.length < width) out.push('');
      return out;
    }));
  }
  function name(b) { return [safeText(b.name)]; }
  fill('bochurim', 8, 4, function (b) { return [b.testing, b.shiurCredits, b.combined, b.rank || '']; });
  fill('marks', 2, 1, name);
  fill('marks', 9, 7, function (b, r) {
    var t = b.tests[Number(r[2]) - 1];
    if (!t) return [];
    return t.final === null ? [t.status, t.lateText] : [t.status, t.lateText, t.autoLate, t.bonus, t.final, t.place, t.credits];
  });
  fill('shiurim', 2, 1, name);
  fill('shiurim', SHIURIM + 3, 2, function (b) { return [b.shiurimDone, b.shiurCredits]; });

  var board = sheet('board'), last = board.getLastRow();
  if (last > 1) board.getRange(2, 1, last - 1, 5).clearContent();
  addRows(board, leaderboard(result).map(function (b) { return [b.rank, safeText(b.name), b.testing, b.shiurCredits, b.combined]; }));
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

function recalculate() {
  ensureRows();
  SpreadsheetApp.flush();
  var data = readAll(), result = compute(data, Date.now());
  writeResults(result);
  return adminView(data, result);
}

function refresh() { locked(recalculate); }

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

/** 10 letters and digits, without lookalikes such as O and 0. */
function newCode() {
  var letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var random = Utilities.getUuid().slice(0, 13).replace('-', '') + Utilities.getUuid().slice(0, 13).replace('-', '');
  var code = '';
  for (var i = 0; i < 10; i++) code += letters[parseInt(random.substr(i * 2, 2), 16) % 32];
  return code;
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
    else if (req.action === 'profile') out = { profile: profile(req.code) };
    else {
      requireAdmin(req.token);
      if (req.action === 'load') out = { data: load() };
      else if (req.action === 'save') out = { data: save(req.changes) };
      else throw new Error('Unknown request.');
    }
    out.ok = true;
  } catch (err) {
    out = { ok: false, error: err.message, signedOut: !!err.signedOut };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function load() {
  var data = readAll();
  return adminView(data, compute(data, Date.now()));
}

function localTime(ms) { return ms === null ? '' : Utilities.formatDate(new Date(ms), book().getSpreadsheetTimeZone(), "yyyy-MM-dd'T'HH:mm"); }

function withLocalTimes(b) {
  b.tests.forEach(function (t) { t.submitted = localTime(t.submitted); t.due = localTime(t.due); });
  return b;
}

function adminView(data, result) {
  var codes = {};
  data.bochurim.forEach(function (b) { codes[b.id] = b.code; });
  result.bochurim.forEach(function (b) { b.code = codes[b.id]; withLocalTimes(b); });
  return {
    timeZone: book().getSpreadsheetTimeZone(), settings: data.settings, categories: data.categories, problems: data.problems,
    tests: data.tests.map(function (t) { return { n: t.n, name: t.name, due: localTime(t.due) }; }),
    bochurim: result.bochurim, summary: result.summary
  };
}

function profile(code) {
  code = text(code).toUpperCase().replace(/[\s-]/g, '');
  var data = readAll();
  var me = data.bochurim.filter(function (b) { return code && b.code === code && b.active; })[0];
  if (!me) throw new Error('That code was not found.');
  var result = compute(data, Date.now());
  var mine = withLocalTimes(result.bochurim.filter(function (b) { return b.id === me.id; })[0]);
  delete mine.warnings;
  delete mine.number;
  return { bochur: mine, board: data.settings.showBoard ? leaderboard(result) : null };
}

/* Checks for values coming from the website. */
function needNumber(v, label, min, max) {
  var n = number(v);
  if (n === null) return '';
  if (n === undefined || n < min || n > max) throw new Error(label + ' must be a number from ' + min + ' to ' + max + '.');
  return n;
}
function needDate(v, label) {
  if (text(v) === '') return '';
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v)) throw new Error(label + ' is not a valid date and time.');
  return Utilities.parseDate(v, book().getSpreadsheetTimeZone(), "yyyy-MM-dd'T'HH:mm");
}
/** Plain text that Sheets can never mistake for a formula. */
function safeText(v, max) {
  return text(v).replace(/^[=+\s]+/, '').slice(0, max || 200);
}
function needName(v) {
  var name = safeText(v, 100);
  if (!name) throw new Error('A name cannot be blank.');
  return name;
}

/** Checks every change first, then writes them all, so a mistake never saves half. */
function save(changes) {
  if (!Array.isArray(changes) || !changes.length) throw new Error('Nothing to save.');
  return locked(function () {
    ensureRows();
    SpreadsheetApp.flush();
    var rowIndex = { bochurim: {}, marks: {}, shiurim: {} };
    rowsOf(sheet('bochurim'), 1).forEach(function (r, i) { rowIndex.bochurim[text(r[0])] = i + 2; });
    rowsOf(sheet('marks'), 3).forEach(function (r, i) { rowIndex.marks[text(r[0]) + '|' + r[2]] = i + 2; });
    rowsOf(sheet('shiurim'), 1).forEach(function (r, i) { rowIndex.shiurim[text(r[0])] = i + 2; });
    var writes = [], people = [];
    function put(key, row, col, value) {
      if (!row) throw new Error('That record no longer exists. Please reload the page.');
      writes.push([key, row, col, value]);
    }
    function whole(v, max) {
      var n = Number(v);
      if (!(n >= 1 && n <= max && n % 1 === 0)) throw new Error('Unknown test or Shiur number.');
      return n;
    }
    changes.forEach(function (c) {
      var f = c.fields || {};
      function has(k) { return Object.prototype.hasOwnProperty.call(f, k); }
      if (c.type === 'add') {
        people.push(['', needName(f.name), safeText(f.number, 50)]);
      } else if (c.type === 'bochur') {
        var b = text(c.id) && rowIndex.bochurim[c.id];
        if (has('name')) put('bochurim', b, 2, needName(f.name));
        if (has('number')) put('bochurim', b, 3, safeText(f.number, 50));
        if (has('active')) put('bochurim', b, 4, f.active === true);
        if (has('exempt')) put('bochurim', b, 5, f.exempt === true);
        if (has('extraHours')) put('bochurim', b, 6, needNumber(f.extraHours, 'Extra hours', 0, 10000));
        if (f.newCode) put('bochurim', b, 7, newCode());
      } else if (c.type === 'mark') {
        var m = rowIndex.marks[c.id + '|' + whole(c.test, TESTS)];
        if (has('mark')) put('marks', m, 4, needNumber(f.mark, 'A mark', 0, 200));
        if (has('submitted')) put('marks', m, 5, needDate(f.submitted, 'The submission date'));
        if (has('manual')) put('marks', m, 6, needNumber(f.manual, 'A manual adjustment', -200, 200));
        if (has('override')) put('marks', m, 7, needNumber(f.override, 'A late deduction', 0, 200));
        if (has('note')) put('marks', m, 8, safeText(f.note));
      } else if (c.type === 'shiur') {
        put('shiurim', rowIndex.shiurim[c.id], 2 + whole(c.shiur, SHIURIM), c.done === true);
      } else if (c.type === 'test') {
        var t = whole(c.test, TESTS), rows = rowsOf(sheet('tests'), 1), tr = 0;
        rows.forEach(function (r, i) { if (Number(r[0]) === t && !tr) tr = i + 2; });
        if (has('name')) put('tests', tr, 2, needName(f.name));
        if (has('due')) put('tests', tr, 3, needDate(f.due, 'The due date'));
      } else if (c.type === 'settings') {
        var at = {};
        rowsOf(sheet('settings'), 1).forEach(function (r, i) { at[text(r[0])] = i + 2; });
        if (has('method')) {
          if (METHODS.indexOf(f.method) < 0) throw new Error('Unknown late method.');
          put('settings', at['Late method'], 2, f.method);
        }
        if (has('points')) put('settings', at['Points deducted'], 2, needNumber(f.points, 'Points deducted', 0, 200));
        if (has('max')) put('settings', at['Maximum deduction'], 2, needNumber(f.max, 'Maximum deduction', 0, 200));
        if (has('grace')) put('settings', at['Grace minutes'], 2, needNumber(f.grace, 'Grace minutes', 0, 100000));
        if (has('showBoard')) put('settings', at['Bochurim see leaderboard'], 2, f.showBoard ? 'Yes' : 'No');
      } else if (c.type === 'categories') {
        var list = (c.list || []).map(function (r) {
          var h = needNumber(r.hours, 'Hours late', 0, 100000), p = needNumber(r.points, 'Points deducted', 0, 200);
          if (h === '' || p === '') throw new Error('Each late category needs both hours and points.');
          return [h, p];
        });
        var old = rowsOf(sheet('categories'), 2).length;
        if (list.length > 50) throw new Error('Too many late categories.');
        for (var i = 0; i < Math.max(old, list.length); i++) {
          put('categories', i + 2, 1, list[i] ? list[i][0] : '');
          put('categories', i + 2, 2, list[i] ? list[i][1] : '');
        }
      } else throw new Error('Unknown change.');
    });
    writes.forEach(function (w) { sheet(w[0]).getRange(w[1], w[2]).setValue(w[3]); });
    addRows(sheet('bochurim'), people);
    SpreadsheetApp.flush();
    return recalculate();
  });
}

var HELP = [
  'MIVTZA TANYA - HOW TO USE THIS SHEET',
  'You can enter everything on the website or here. Both use the same information.',
  'White columns are for typing. Grey columns fill in by themselves a few seconds after each change; please do not type in them.',
  '',
  'Bochurim: type a name in the next empty row. The ID, personal code and all his rows appear by themselves. To remove a bochur, untick Active; his records are kept.',
  'Tests: set each due date and time. A date typed without a time means the very start of that day (midnight).',
  'Marks: type the mark as a plain number, such as 85 (not 85%). Include the bonus question. Add the submission date and time.',
  'Manual adjustment: 3 adds three points, -3 takes three away.',
  'Set late deduction: leave blank for the automatic amount. Type 0 to forgive the lateness, or any number to use instead.',
  'Shiurim: tick each completed Shiur. His credits and his test bonus update by themselves.',
  'Settings: choose how late penalties work.',
  '',
  'FINAL MARK = original mark - late deduction + manual adjustment + 5 for each completed Shiur of that test, up to 100.',
  'TEST CREDITS = 7 (80-89), 8.5 (90-99) or 10 (100), plus 1 for each test completed before it. Tests go in test-number order.',
  'Below 80 earns no credits, but still counts as a completed test. A missed test does not.',
  'SHIURIM CREDITS = 0.85 for the first completed Shiur, and 0.2 more for each one after it. All 20 earn 55.',
  '',
  'Do not rename the tabs or move the columns. If a tab is deleted, choose Mivtza Tanya > Set up / repair tabs.',
  'Keep this Sheet private. It holds every personal code.'
];

if (typeof module !== 'undefined') module.exports = { compute: compute, shiurCredits: shiurCredits, testCredits: testCredits, lateDeduction: lateDeduction, startingCredits: startingCredits };
