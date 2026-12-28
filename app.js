'use strict';
const $ = s => document.querySelector(s);
const main = $('#main');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const signed = n => (n < 0 ? '−' : '+') + num(Math.abs(n));
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const when = s => s ? new Date(s).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';

const PAGES = { home: ['Leaderboard', boardPage], marks: ['Marks', marksPage], shiurim: ['Shiurim', shiurimPage], settings: ['Settings', settingsPage] };
const phone = matchMedia('(max-width: 960px)');

let token = localStorage.getItem('tanya-token');
let data = null;       // everything, for the administrator
let names = null;      // everybody's name, for the front page
let board = null;      // the leaderboard everybody sees, if it is switched on
let mine = null;       // the page of the bochur who was picked
let me = localStorage.getItem('tanya-me'); // the last name picked on this device
let failed = '';       // why the page could not load
let expired = false;   // signed out by the Sheet, so ask for the password
let busy = false;
let sort = 'combined';
let markView = null, shiurView = null;
const open = new Set();                    // rows with their details showing
let pending = JSON.parse(localStorage.getItem('tanya-unsaved') || '{}'); // unsaved changes, kept on this device

/* ---------- talking to the Sheet ---------- */

async function api(action, body) {
  let response, out;
  try {
    // text/plain avoids a browser pre-check that Apps Script cannot answer.
    response = await fetch(window.TANYA_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, ...body }) });
  } catch {
    throw new Error('Could not reach the Google Sheet. Check your internet connection.');
  }
  try { out = JSON.parse(await response.text()); } catch { throw new Error('The Google Sheet did not answer. Try again in a moment.'); }
  if (!out.ok) throw Object.assign(new Error(out.error), { signedOut: out.signedOut });
  return out;
}

let messageTimer;
function say(text) {
  clearTimeout(messageTimer);
  $('#message').textContent = text;
  messageTimer = setTimeout(() => { $('#message').textContent = ''; }, text.length > 30 ? 7000 : 2500);
}

/** Runs one job at a time, with the bar at the top moving. Returns whether it worked. */
async function working(job) {
  if (busy) return false;
  busy = true;
  main.inert = true;
  $('#progress').hidden = false;
  $('#save').disabled = $('#discard').disabled = true;
  try { await job(); return true; } catch (e) {
    if (e.signedOut && token) { forget(); expired = true; render(); say('Please sign in again.'); }
    else return e.message;
  } finally {
    busy = false;
    main.inert = false;
    $('#progress').hidden = true;
    $('#save').disabled = $('#discard').disabled = false;
  }
}

/** Loads what a page needs, then shows it. */
async function load(job) {
  failed = '';
  const result = await working(job);
  if (typeof result === 'string') failed = result;
  render();
}

function forget() {
  token = data = null;
  localStorage.removeItem('tanya-token');
}

/* ---------- unsaved changes ---------- */

function keep() {
  if (Object.keys(pending).length) localStorage.setItem('tanya-unsaved', JSON.stringify(pending));
  else localStorage.removeItem('tanya-unsaved');
  const n = data ? Object.keys(pending).length : 0;
  $('#savebar').hidden = !n;
  $('#savecount').textContent = n + (n === 1 ? ' change' : ' changes') + ' not saved';
}

function track(el) {
  const value = el.type === 'checkbox' ? el.checked : el.value;
  const changed = String(value) !== el.dataset.was;
  el.classList.toggle('changed', changed);
  el.classList.toggle('blank', value === '');
  el.classList.toggle('wrong', !el.validity.valid);
  if (changed && el.validity.valid) pending[el.dataset.key] = value;
  else delete pending[el.dataset.key];
  keep();
}

/** Turns "mark|B001|3|manual" style keys into the changes the script expects. */
function changesFrom(p) {
  const groups = {};
  for (const [key, value] of Object.entries(p)) {
    const [type, id, n, name] = key.split('|');
    const g = [type, id, n].join('|');
    if (type === 'shiur') groups[g] = { type, id, shiur: +n, done: value };
    else (groups[g] ??= { type, id, test: +n, fields: {} }).fields[name] = value;
  }
  return Object.values(groups);
}

$('#save').onclick = async () => {
  const wrong = main.querySelector('.wrong');
  if (wrong) return wrong.reportValidity();
  const result = await working(async () => {
    data = (await api('save', { token, changes: changesFrom(pending) })).data;
    pending = {};
    render();
    say('Saved');
  });
  if (typeof result === 'string') say(result);
};
$('#discard').onclick = () => { pending = {}; render(); };

/** What a field should show: the unsaved change if there is one, or what is in the Sheet. */
function current(key, value) {
  if (String(pending[key]) === String(value)) delete pending[key];
  return key in pending ? pending[key] : value;
}
function field(key, value, attrs = '') {
  value = String(value ?? '');
  const now = current(key, value), look = (now === value ? '' : 'changed ') + (now === '' ? 'blank' : '');
  return `<input data-key="${esc(key)}" data-was="${esc(value)}" value="${esc(now)}" class="${look}" ${attrs}>`;
}
function tick(key, on, label) {
  const now = current(key, !!on);
  return `<input type="checkbox" data-key="${esc(key)}" data-was="${!!on}" ${now ? 'checked' : ''} ${now === !!on ? '' : 'class="changed"'} ${label ? `aria-label="${esc(label)}"` : ''}>`;
}
main.addEventListener('input', e => { if (e.target.dataset.key) track(e.target); });

/* ---------- moving around ---------- */

const lastName = b => b.name.split(' ').at(-1);
const byName = (a, b) => lastName(a).localeCompare(lastName(b)) || a.name.localeCompare(b.name);
const active = () => data.bochurim.filter(b => b.active).sort(byName);
const link = b => `<a href="#bochur/${esc(b.id)}">${esc(b.name)}</a>`;
const show = html => { main.innerHTML = `<div class="wrap">${html}</div>`; };
const head = (title, under = '', side = '') => `<div class="head"><div><h1>${title}</h1>${under ? `<p class="mute">${under}</p>` : ''}</div>${side}</div>`;

addEventListener('hashchange', () => { failed = ''; render(); scrollTo(0, 0); });
phone.addEventListener('change', () => render());

function render() {
  const [page, id] = location.hash.slice(1).split('/');
  const admin = !!(data && token);
  const at = page === 'bochur' || page === 'credits' || admin && PAGES[page] ? page : 'home';
  const tabs = admin ? Object.entries(PAGES).map(([k, [label]]) => [k, label]) : [['home', 'Leaderboard'], ['credits', 'How credits work']];
  $('#nav').innerHTML = tabs.map(([k, label]) => `<a href="#${k}" ${k === at ? 'aria-current="page"' : ''}>${label}</a>`).join('');
  $('#foot').innerHTML = admin ? '<a href="#credits">How credits work</a>' : '<a href="#admin">Administrator</a>';
  document.body.classList.remove('front');
  document.title = 'Mivtza Tanya';
  if (!window.TANYA_API) return wait('The website is not connected to a Google Sheet yet. See the README.');
  if (page === 'credits') creditsPage();
  else if (admin) {
    if (page === 'bochur') bochurPage(data.bochurim.find(b => b.id === id));
    else PAGES[at][1](id);
  } else if (token) {
    if (failed) wait(failed, loadData); else { wait(); if (!busy) loadData(); }
  } else if (expired || page === 'admin' || PAGES[page] && page !== 'home') signInPage();
  else if (page === 'bochur') {
    if (mine?.bochur.id === id) bochurPage(mine.bochur);
    else if (failed) wait(failed, () => load(() => openMine(id)));
    else { wait(); if (!busy) load(() => openMine(id)); }
  } else if (names) boardPage();
  else if (failed) wait(failed, () => load(loadFront));
  else { wait(); if (!busy) load(loadFront); }
  keep();
}

const loadData = () => load(async () => { data = (await api('load', { token })).data; });
async function openMine(id) {
  mine = null;
  mine = (await api('profile', { id })).profile;
  board = mine.board;
  localStorage.setItem('tanya-me', me = id);
}
/** The leaderboard comes along with any bochur's page, so ask for one together with the names. */
async function loadFront() {
  const one = id => api('profile', { id }).then(r => r.profile.board);
  const [list, first] = await Promise.all([api('names'), one(me || 'B001').catch(() => undefined)]);
  board = first === undefined && list.names.length ? await one(list.names[0].id) : first || null;
  names = list.names;
}

function wait(problem, again) {
  show(`<div class="wait"><p>${problem ? esc(problem) : 'Loading…'}</p>${again ? '<button class="primary">Try again</button>' : ''}</div>`);
  if (again) main.querySelector('button').onclick = () => { failed = ''; again(); };
}

function signInPage() {
  show(`<form class="sign" id="signin"><h1>Administrator</h1>
    <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="primary">Sign in</button></form>`);
  $('#nav').onclick = $('.logo').onclick = () => { expired = false; };
  $('#signin').onsubmit = async e => {
    e.preventDefault();
    const password = e.target.password.value;
    const result = await working(async () => {
      token = (await api('login', { password })).token;
      localStorage.setItem('tanya-token', token);
    });
    if (typeof result === 'string') return say(result);
    expired = false;
    if (location.hash === '#admin') history.replaceState(null, '', '#home');
    loadData();
  };
}

/* ---------- pages everybody sees ---------- */

function standings(rows) {
  const list = [...rows].sort((a, b) => b[sort] - a[sort] || a.rank - b.rank || byName(a, b));
  const col = (k, label) => `<th ${k === sort ? 'aria-sort="descending"' : ''}><button data-sort="${k}">${label}</button></th>`;
  return `<table class="stand"><thead><tr><th><span class="vh">Place</span></th><th class="l">Name</th>${col('testing', 'Tests')}${col('shiurCredits', 'Shiurim')}${col('combined', 'Total')}</tr></thead><tbody>
    ${list.map(b => `<tr ${!data && b.id === me ? 'class="me"' : ''}><td>${b.rank}</td><td class="l">${link(b)}</td><td>${num(b.testing)}</td><td>${num(b.shiurCredits)}</td><td><b>${num(b.combined)}</b></td></tr>`).join('')}</tbody></table>`;
}

function boardPage() {
  if (data) {
    const wrong = data.problems.map(esc).concat(active().flatMap(b => b.warnings.map(w => `${link(b)}: ${esc(w)}`)));
    return show(head('Leaderboard') + wrong.map(w => `<p>Typed wrong in the Sheet: ${w}</p>`).join('') + standings(active()));
  }
  const list = [...names].sort(byName), rows = board?.map(b => ({ ...b, id: names.find(n => n.name === b.name)?.id }));
  document.body.classList.add('front');
  main.innerHTML = `<section class="band"><div class="wrap masthead"><h1><span lang="he" dir="rtl">מבצע תניא</span><small>Mivtza Tanya</small></h1>
      <label>See your marks and Shiurim<select id="pick"><option value="">Choose your name</option>${list.map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label></div></section>
    <div class="wrap">${rows ? standings(rows) : `<table class="stand"><tbody>${list.map(b => `<tr><td class="l" style="width:auto">${link(b)}</td></tr>`).join('')}</tbody></table>`}</div>`;
  $('#pick').onchange = e => { if (e.target.value) location.hash = 'bochur/' + e.target.value; };
}
main.addEventListener('click', e => {
  const b = e.target.closest('[data-sort]');
  if (!b) return;
  sort = b.dataset.sort; render(); main.querySelector(`[data-sort=${sort}]`).focus();
});

/** The same page for the bochur himself and for the administrator. */
function bochurPage(b) {
  if (!b) return wait('That name was not found.');
  const taken = b.tests.filter(t => t.final !== null), late = taken.some(t => t.late), manual = taken.some(t => t.manual);
  const cols = 5 + late + manual, last = Math.max(0, ...b.tests.filter(t => t.status !== 'Not submitted').map(t => t.n));
  const short = t => esc(t.name.replace(/^Test /, '')), left = b.tests.slice(last);
  const rest = !left.length ? '' : !last ? 'No marks yet.' : left.length === 1 ? `Test ${left[0].n} has no mark yet.` : `Tests ${last + 1} to ${b.tests.length} have no marks yet.`;
  main.innerHTML = `<section class="band"><div class="wrap who"><div><h1>${esc(b.name)}</h1>${data ? `<p style="margin:.5rem 0 0"><a href="#marks/${esc(b.id)}">Edit his marks</a></p>` : ''}</div>
      <dl class="score">${b.rank ? `<div><dt>place</dt><dd>${nth(b.rank)}</dd></div>` : ''}<div><dt>${b.combined === 1 ? 'credit' : 'credits'}</dt><dd>${num(b.combined)}</dd></div></dl></div></section>
    <div class="wrap his"><section><h2>Tests</h2><table class="log"><thead><tr><th class="l">Test</th><th>Mark</th>${late ? '<th>Late</th>' : ''}${manual ? '<th>Adjusted</th>' : ''}<th>Shiurim</th><th>Final</th><th>Credits</th></tr></thead><tbody>
      ${b.tests.slice(0, last).map(t => t.final === null ? `<tr><td class="l">${short(t)}</td><td colspan="${cols - 1}" class="mute">${t.status === 'Not submitted' ? 'No mark yet' : esc(t.status)}</td></tr>`
        : `<tr><td class="l">${short(t)}</td><td>${num(t.mark)}</td>${late ? `<td>${t.late ? '−' + num(t.late) : ''}</td>` : ''}${manual ? `<td>${t.manual ? signed(t.manual) : ''}</td>` : ''}<td>${t.bonus ? '+' + num(t.bonus) : ''}</td><td class="final ${t.final < 80 ? 'low' : ''}">${num(t.final)}</td><td class="final">${num(t.credits)}</td></tr>`
          + (t.note ? `<tr class="note"><td></td><td colspan="${cols - 1}">${esc(t.note)}</td></tr>` : '')).join('')}${rest ? `<tr><td class="l mute" colspan="${cols}">${rest}</td></tr>` : ''}</tbody>
      <tfoot><tr><td class="l" colspan="${cols - 1}">Total from tests</td><td><b>${num(b.testing)}</b></td></tr></tfoot></table></section>
    <section><h2>Shiurim</h2><div class="card20">${b.shiurim.map(s => `<div ${s.done ? 'class="done"' : ''}><b>${s.n}</b>${s.done ? '+' + num(s.credits) : ''}</div>`).join('')}</div>
    <table class="log"><tfoot><tr><td class="l">Total from Shiurim</td><td><b>${num(b.shiurCredits)}</b></td></tr></tfoot></table></section></div>`;
  if (!data) document.title = `${b.name} · Mivtza Tanya`;
}

function creditsPage() {
  show(`${head('How credits work')}
    <h2>Tests</h2><p class="text">How many credits a test earns depends on your final mark and on how many tests you did before it.</p>
    <table class="worth"><thead><tr><th class="l">Final mark</th><th>80 to 89</th><th>90 to 99</th><th>100</th></tr></thead><tbody>
      ${[...Array(10).keys()].map(i => `<tr><td class="l">${nth(i + 1)} test you do</td>${[7, 8.5, 10].map(c => `<td>${c + i}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <p class="text" style="margin-top:.9rem">A test below 80 earns nothing, but it still counts as a test you did, so your next ones are worth more. A test you missed doesn't count.</p>
    <h2>Shiurim</h2><p class="text">The first Shiur earns 0.85 credits, and each one after it earns 0.2 more than the last. All 20 together earn 55.</p>
    <p class="text">Shiurim also raise your marks. Two Shiurim go with each test, and each one you do adds 5 points to it. A mark can't go over 100.</p>`);
}

/* ---------- pages for the administrator ---------- */

/** One bochur and one test. Wide screens show every field; phones show the mark, with the rest under "More". */
function row(b, t, title) {
  const k = f => `mark|${b.id}|${t.n}|${f}`, due = data.tests[t.n - 1].due || '', id = `x${b.id}-${t.n}`;
  const submitted = current(k('submitted'), t.submitted || '');
  const shown = open.has(id) || ['submitted', 'manual', 'override', 'note'].some(f => k(f) in pending);
  const late = due && submitted > due || t.override !== null || k('override') in pending, done = t.final !== null;
  const bits = [t.late && `−${num(t.late)} late`, t.manual && `${signed(t.manual)} adjusted`, t.bonus && `+${num(t.bonus)} Shiurim`].filter(Boolean).join(', ');
  return `<div class="row ${shown ? 'open' : ''} ${late ? 'late' : ''}" data-row="${id}" data-due="${due}">
    <div class="name">${title}<span class="sum">${done ? `${bits ? `${bits}. ` : ''}Final ${num(t.final)}, ${num(t.credits)} ${t.credits === 1 ? 'credit' : 'credits'}` : t.status === 'Not submitted' ? '' : esc(t.status)}</span></div>
    <label class="mark"><span class="vh">Mark for ${esc(b.name)}, ${esc(t.name)}</span>${field(k('mark'), t.mark, 'type="number" min="0" max="200" step="any" inputmode="decimal" enterkeyhint="next"')}</label>
    <button type="button" class="more" data-more aria-expanded="${shown}" aria-controls="${id}">${shown ? 'Less' : 'More'}</button>
    <div class="extra" id="${id}">
      <label class="full"><span>Handed in (only if late)</span>${field(k('submitted'), t.submitted, 'type="datetime-local" aria-label="Handed in"')}</label>
      <label class="lateonly n"><span>Late points off</span>${field(k('override'), t.override, `type="number" min="0" max="200" step="any" inputmode="decimal" aria-label="Late points off" placeholder="${t.lateMs ? num(t.autoLate) : 'Auto'}"`)}</label>
      <label class="n"><span>Adjust (+ or −)</span>${field(k('manual'), t.manual || '', 'type="number" min="-200" max="200" step="any" aria-label="Adjust"')}</label>
      <label class="full"><span>Note (he sees it)</span>${field(k('note'), t.note, 'maxlength="200" aria-label="Note"')}</label>
    </div>
    <div class="res r final">${done ? num(t.final) : ''}</div><div class="res r">${done ? num(t.credits) : `<span class="mute">${t.status === 'Not submitted' ? '' : esc(t.status)}</span>`}</div></div>`;
}
const book = (first, rows) => `<div class="book"><div class="cap"><span>${first}</span><span class="r">Mark</span><span>Handed in (only if late)</span><span class="r">Late points</span><span class="r">Adjust</span><span>Note (he sees it)</span><span class="r">Final</span><span class="r">Credits</span></div>${rows.join('')}</div>`;
const picker = (label, page, list, now, css = '') => `<div class="pick ${css}"><span>${label}</span>${list.map(([v, text]) => `<a href="#${page}/${v}" ${v === now ? 'aria-current="true"' : ''}>${text}</a>`).join('')}</div>`;

function marksPage(view) {
  const people = active(), person = people.find(b => b.id === view);
  if (person) return show(head(esc(person.name), `<a href="#bochur/${esc(person.id)}">See his page</a>`) + book('Test', person.tests.map(t => row(person, t, esc(t.name)))));
  const latest = Math.max(1, ...people.flatMap(b => b.tests.filter(t => t.final !== null).map(t => t.n)));
  markView = view === 'all' ? view : data.tests[view - 1] ? +view : markView || latest;
  const tests = picker('Test', 'marks', [...data.tests.map(t => [t.n, t.n]), ['all', 'All']], markView);
  if (markView === 'all') return show(head('Marks', 'Final marks for every test') + tests + `<div class="scroll"><table class="pin"><thead><tr><th class="l">Name</th>${data.tests.map(t => `<th>${t.n}</th>`).join('')}<th>Credits</th></tr></thead><tbody>
    ${people.map(b => `<tr><td class="l"><a href="#marks/${esc(b.id)}">${esc(b.name)}</a></td>${b.tests.map(t => `<td class="${t.final !== null && t.final < 80 ? 'low' : ''}">${t.final === null ? '' : num(t.final)}</td>`).join('')}<td><b>${num(b.testing)}</b></td></tr>`).join('')}</tbody></table></div>`);
  const t = data.tests[markView - 1], done = people.filter(b => b.tests[markView - 1].final !== null).length;
  show(head('Marks', `${esc(t.name)}: ${done} of ${people.length} marks in. ${t.due ? `It was due ${esc(when(t.due))}.`.replace('was', new Date(t.due) > new Date() ? 'is' : 'was') : 'It has no due date. <a href="#settings">Set one</a>'}`)
    + tests + book('Name', people.map(b => row(b, b.tests[markView - 1], link(b)))));
}
main.addEventListener('click', e => {
  const more = e.target.closest('[data-more]');
  if (!more) return;
  const r = more.closest('.row'), on = r.classList.toggle('open');
  more.setAttribute('aria-expanded', on);
  more.textContent = on ? 'Less' : 'More';
  if (on) open.add(r.dataset.row); else open.delete(r.dataset.row);
});
main.addEventListener('input', e => {
  if (!e.target.dataset.key?.endsWith('|submitted')) return;
  const r = e.target.closest('.row');
  r.classList.toggle('late', !!r.dataset.due && e.target.value > r.dataset.due);
});
// Enter goes to the next mark.
main.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target.closest('.mark')) return;
  const all = [...main.querySelectorAll('.mark input')];
  (all[all.indexOf(e.target) + 1] || e.target).focus();
});

function shiurimPage(view) {
  const people = active(), latest = Math.max(1, ...people.flatMap(b => b.shiurim.filter(s => s.done).map(s => s.n)));
  const cols = [...Array(data.tests.length * 2).keys()].map(i => i + 1);
  const box = (b, n) => tick(`shiur|${b.id}|${n}`, b.shiurim[n - 1].done, `${b.name}, Shiur ${n}`);
  if (phone.matches) {
    shiurView = cols.includes(+view) ? +view : shiurView || latest;
    return show(head('Shiurim', `${people.filter(b => b.shiurim[shiurView - 1].done).length} of ${people.length} did Shiur ${shiurView}. It goes with Test ${Math.ceil(shiurView / 2)}.`, `<button data-all="${shiurView}">Tick everybody</button>`)
      + picker('Shiur', 'shiurim', cols.map(n => [n, n]), shiurView, 'twenty') + `<div class="ticks">${people.map(b => `<label><span>${esc(b.name)}</span>${box(b, shiurView)}</label>`).join('')}</div>`);
  }
  const pair = n => n % 2 ? 'class="pair"' : '';
  show(head('Shiurim', 'Press a number to tick everybody.') + `<div class="scroll"><table class="grid pin"><thead>
    <tr><th></th>${data.tests.map(t => `<th colspan="2" class="pair">${esc(t.name)}</th>`).join('')}<th></th></tr>
    <tr><th>Name</th>${cols.map(n => `<th ${pair(n)}><button data-all="${n}" aria-label="Tick everybody for Shiur ${n}">${n}</button></th>`).join('')}<th>Credits</th></tr></thead><tbody>
    ${people.map(b => `<tr><td>${link(b)}</td>${cols.map(n => `<td ${pair(n)}><label>${box(b, n)}</label></td>`).join('')}<td><b>${num(b.shiurCredits)}</b></td></tr>`).join('')}</tbody></table></div>`);
}
main.addEventListener('click', e => {
  const n = e.target.closest('[data-all]')?.dataset.all;
  if (!n) return;
  const boxes = [...main.querySelectorAll('[data-key^="shiur|"]')].filter(i => i.dataset.key.endsWith('|' + n));
  const on = boxes.some(i => !i.checked);
  boxes.forEach(i => { i.checked = on; track(i); });
});

function settingsPage() {
  const s = data.settings, k = f => `settings|||${f}`;
  show(`${head('Settings')}
    <h2>Due dates</h2><div class="dues">${data.tests.map(t => `<label>${esc(t.name)}${field(`test||${t.n}|due`, t.due, 'type="datetime-local"')}</label>`).join('')}</div>
    <h2>Late tests</h2><div class="nums"><label>Points off for each day${field(k('points'), s.points, 'type="number" min="0" max="200" step="any" inputmode="decimal"')}</label>
      <label>The most to take off${field(k('max'), s.max, 'type="number" min="0" max="200" step="any" inputmode="decimal" placeholder="No limit"')}</label></div>
    <p class="mute" style="margin-top:.6rem">Part of a day counts as a whole day.</p>
    <h2>Leaderboard</h2><label class="check">${tick(k('showBoard'), s.showBoard)}Everybody can see it</label>
    <h2>This device</h2><p><button id="signout">Sign out</button></p>`);
  $('#signout').onclick = () => {
    if (Object.keys(pending).length) return say('Save or undo your changes first.');
    forget();
    location.hash = '#home';
    render();
  };
}

/* ---------- start ---------- */

render();
