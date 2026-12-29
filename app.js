'use strict';
const $ = s => document.querySelector(s);
const main = $('#main');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const signed = n => (n < 0 ? '− ' : '+ ') + num(Math.abs(n));
const credits = n => `${num(n)} ${n === 1 ? 'credit' : 'credits'}`;
const icon = name => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const ICONS = {
  home: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  leaderboard: '<path d="M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2"/><path d="M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2"/><path d="M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3"/><path d="M4 22h16"/><path d="M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z"/><path d="M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3"/>',
  marks: '<path d="M13 21h8"/><path d="m15 5 4 4"/><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
  shiurim: '<path d="M12 5v16"/><path d="M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z"/>',
  settings: '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  right: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  left: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>'
};

const PAGES = { home: ['Home', homePage], leaderboard: ['Leaderboard', leaderboardPage], marks: ['Marks', marksPage], shiurim: ['Shiurim', shiurimPage], settings: ['Settings', settingsPage] };
const phone = matchMedia('(max-width: 860px)');

let token = localStorage.getItem('tanya-token');
// What the Sheet said last, kept on this device so every page opens at once: names, each bochur's page, and everything for the administrator.
let copy = {};
try { copy = JSON.parse(localStorage.getItem('tanya-copy')) || {}; } catch { /* starts empty */ }
let data = token && copy.data || null;     // everything, for the administrator
let mine = null;       // the page of the bochur who was picked
const asked = new Set();                   // what was already checked with the Sheet on this visit
let failed = '';       // why the page could not load
let expired = false;   // signed out by the Sheet, so ask for the password
let busy = false;
let sort = 'combined';
let markView = null, shiurView = null;
const open = new Set();                    // rows with their details showing
let pending = JSON.parse(localStorage.getItem('tanya-unsaved') || '{}'); // unsaved changes, kept on this device
for (const key in pending) if (/\|(submitted|override|due|points|max)$/.test(key)) delete pending[key]; // from the old late system
let sending = [];                          // changes on their way to the Sheet, oldest first
let saves = 0;                             // how many times Save was pressed
let gently = false;                        // draw without disturbing what is being typed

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
function say(text, stay) {
  clearTimeout(messageTimer);
  $('#message').textContent = text;
  if (!stay) messageTimer = setTimeout(() => { $('#message').textContent = ''; }, text.length > 30 ? 7000 : 2500);
}

/** Runs one job at a time, with the bar at the top moving. Returns whether it worked. */
async function working(job) {
  if (busy) return false;
  busy = true;
  main.inert = true;
  $('#progress').hidden = false;
  $('#save').disabled = $('#discard').disabled = true;
  try { await job(); return true; } catch (e) {
    if (e.signedOut && token) signedOut();
    else return e.message;
  } finally {
    busy = false;
    main.inert = false;
    $('#progress').hidden = true;
    $('#save').disabled = $('#discard').disabled = false;
  }
}

function remember(key, value) {
  if (value) copy[key] = value; else delete copy[key];
  try { localStorage.setItem('tanya-copy', JSON.stringify(copy)); } catch { /* no room: the next visit just waits */ }
}

/** Gets the newest from the Sheet, once a visit. Whatever is already showing stays, and changes quietly. */
async function fetchLatest(key, get) {
  if (asked.has(key)) return;
  asked.add(key);
  const before = saves, showing = !!copy[key];
  if (!showing) $('#progress').hidden = false;
  try {
    const value = await get();
    // An answer from before the last save would bring back old marks.
    if (key !== 'data' || token && before === saves) {
      remember(key, value);
      if (key === 'data') data = value;
    }
  } catch (e) {
    asked.delete(key);
    if (e.signedOut && token) return signedOut();
    if (showing) return say(e.message); // the copy stays up, and the next page tries again
    failed = e.message;
  } finally {
    if (!sending.length) $('#progress').hidden = true;
  }
  if (showing) redraw(); else render();
}

function signedOut() { forget(); expired = true; render(); say('Please sign in again.'); }

function forget() {
  token = data = null;
  asked.delete('data');
  remember('data', null);
  localStorage.removeItem('tanya-token');
}

/* ---------- unsaved changes ---------- */

function keep() {
  // Changes stay on this device until the Sheet has them.
  const unsaved = Object.assign({}, ...sending, pending);
  if (Object.keys(unsaved).length) localStorage.setItem('tanya-unsaved', JSON.stringify(unsaved));
  else localStorage.removeItem('tanya-unsaved');
  const n = data ? Object.keys(pending).length : 0;
  $('#savebar').hidden = !n;
  $('#savecount').textContent = n + (n === 1 ? ' change' : ' changes');
}

function track(el) {
  const value = el.type === 'checkbox' ? el.checked : el.value;
  const changed = String(value) !== el.dataset.was;
  el.classList.toggle('changed', changed);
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

/** Saves in the background, so there is never a wait before typing the next thing. */
$('#save').onclick = () => {
  const wrong = main.querySelector('.wrong');
  if (wrong) return wrong.reportValidity();
  sending.push(pending);
  saves++;
  pending = {};
  redraw();
  if (sending.length === 1) send();
};
async function send() {
  $('#progress').hidden = false;
  say('Saving…', true);
  try {
    while (sending.length) {
      data = (await api('save', { token, changes: changesFrom(sending[0]) })).data;
      sending.shift();
      remember('data', data);
      redraw();
    }
    say('Saved');
  } catch (e) {
    pending = Object.assign({}, ...sending, pending);
    sending = [];
    if (e.signedOut) signedOut();
    else { redraw(); say('Not saved. ' + e.message); }
  }
  $('#progress').hidden = true;
}
$('#discard').onclick = () => { pending = {}; render(); };

/** What the Sheet has, or will have once the changes on their way arrive. */
const saved = (key, value) => Object.assign({ [key]: value }, ...sending)[key];
/** What a field should show: the unsaved change if there is one, or what is saved. */
function current(key, value) {
  if (String(pending[key]) === String(value)) delete pending[key];
  return key in pending ? pending[key] : value;
}
function field(key, value, attrs = '') {
  value = String(saved(key, value) ?? '');
  const now = String(current(key, value));
  return `<input data-key="${esc(key)}" data-was="${esc(value)}" value="${esc(now)}" ${now === value ? '' : 'class="changed"'} ${attrs}>`;
}
function tick(key, on, label) {
  on = !!saved(key, on);
  const now = current(key, on);
  return `<input type="checkbox" data-key="${esc(key)}" data-was="${on}" ${now ? 'checked' : ''} ${now === on ? '' : 'class="changed"'} ${label ? `aria-label="${esc(label)}"` : ''}>`;
}
main.addEventListener('input', e => { if (e.target.dataset.key) track(e.target); });

/* ---------- moving around ---------- */

const lastName = b => b.name.split(' ').at(-1);
const byName = (a, b) => lastName(a).localeCompare(lastName(b)) || a.name.localeCompare(b.name);
const active = () => data.bochurim.filter(b => b.active).sort(byName);
const link = b => `<a href="#bochur/${esc(b.id)}">${esc(b.name)}</a>`;

/** Puts a page on the screen. After saving, only what is different changes, so typing is never disturbed. */
function show(html) {
  if (!gently) { main.innerHTML = html; return; }
  const next = document.createElement('main');
  next.innerHTML = html;
  update(main, next);
}
function redraw() {
  gently = true;
  try { render(); } finally { gently = false; }
}
function update(old, next) {
  const a = [...old.childNodes], b = [...next.childNodes];
  b.forEach((n, i) => {
    const o = a[i];
    if (!o) return old.append(n);
    if (o.nodeName !== n.nodeName) return o.replaceWith(n);
    if (o.nodeType !== 1) { if (o.data !== n.data) o.data = n.data; return; }
    const input = o.nodeName === 'INPUT', typing = input && (o === document.activeElement && o.type !== 'checkbox' && o.value !== o.dataset.was || o.matches('.wrong'));
    for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
    for (const { name, value } of n.attributes) if (o.getAttribute(name) !== value && !(typing && name === 'value')) o.setAttribute(name, value);
    if (typing) track(o);
    else if (input) { if (o.value !== n.value) o.value = n.value; o.checked = n.checked; }
    update(o, n);
  });
  a.slice(b.length).forEach(o => o.remove());
}

addEventListener('hashchange', () => { failed = ''; render(); scrollTo(0, 0); });
phone.addEventListener('change', () => render());

// Six quick taps on Home, or on the title of the front page, open the chazan clock.
let taps = [];
document.addEventListener('click', e => {
  if (!e.target.closest('a[href="#home"], .title')) return;
  taps = [...taps.filter(t => Date.now() - t < 4000), Date.now()];
  if (taps.length === 6) { taps = []; location.href = 'chazan/'; }
});

function render() {
  const [page, id] = location.hash.slice(1).split('/');
  const admin = !!(data && token);
  document.body.classList.toggle('admin', admin);
  document.title = 'Mivtza Tanya';
  $('#nav').hidden = !admin;
  $('#top').hidden = false;
  if (!window.TANYA_API) return wait('The website is not connected to a Google Sheet yet. See the README.');
  if (admin) {
    const name = PAGES[page] || page === 'bochur' ? page : 'home';
    $('#nav').innerHTML = Object.entries(PAGES).map(([k, [label]]) => `<a href="#${k}" ${k === (name === 'bochur' ? 'leaderboard' : name) ? 'aria-current="page"' : ''}>${icon(k)}${label}</a>`).join('');
    if (name === 'bochur') bochurPage(data.bochurim.find(b => b.id === id));
    else PAGES[name][1](id);
    if (!gently) main.querySelector('.chips [aria-pressed=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    fetchLatest('data', () => everything(false));
  } else if (token) {
    if (failed) wait(failed); else { wait(); fetchLatest('data', () => everything(true)); }
  } else if (expired || page === 'admin' || PAGES[page] && page !== 'home') signInPage();
  else if (page === 'bochur') {
    mine = copy['bochur ' + id];
    if (mine) bochurPage(mine.bochur); else wait(failed);
    if (!failed) fetchLatest('bochur ' + id, async () => (await api('profile', { id })).profile);
  } else {
    if (copy.names) frontPage(copy.names); else wait(failed);
    if (!failed) fetchLatest('names', async () => (await api('names')).names);
  }
  keep();
}

/** Quick means the script's own copy, which is then checked against the Sheet in the background. */
async function everything(quick) {
  const answer = await api('load', { token, quick });
  if (answer.fromCopy) asked.delete('data');
  return answer.data;
}

function wait(problem) {
  show(`<div class="wait"><span lang="he" dir="rtl">מבצע תניא</span><p>${problem ? esc(problem) : 'Loading…'}</p>${problem ? '<button class="primary" id="again">Try again</button>' : ''}</div>`);
  if (problem) $('#again').onclick = () => { failed = ''; render(); };
}

/* ---------- front page and signing in ---------- */

function frontPage(names) {
  $('#top').hidden = true;
  const name = n => { const at = n.lastIndexOf(' ') + 1; return `${esc(n.slice(0, at))}<b>${esc(n.slice(at))}</b>`; };
  show(`<div class="cover title"><h1 lang="he" dir="rtl">מבצע תניא</h1><p>Mivtza Tanya</p></div>
    <h2>Choose your name</h2>
    <ul class="names">${[...names].sort(byName).map(b => `<li><a href="#bochur/${esc(b.id)}"><span>${name(b.name)}</span>${icon('right')}</a></li>`).join('')}</ul>
    <p class="foot"><a href="#admin">Administrator</a></p>`);
}

function signInPage() {
  show(`<form class="card narrow" id="signin"><h2>Administrator</h2>
    <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="primary">Sign in</button></form><p class="foot"><a href="#home" id="back">Back to the names</a></p>`);
  $('#back').onclick = () => { expired = false; };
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
    render();
  };
}

/* ---------- pieces used on several pages ---------- */

const head = (title, under = '', side = '') => `<div class="head"><div><h1>${title}</h1>${under ? `<p>${under}</p>` : ''}</div>${side}</div>`;

/** The two parts of a total, drawn to scale. */
function parts(b, of = b.combined) {
  const part = (c, v) => v ? `<i class="${c}" style="width:${v / of * 100}%"></i>` : '';
  return of ? part('t', b.testing) + part('s', b.shiurCredits) : '';
}
const total = b => `<p class="big">${num(b.combined)}</p><div class="split" aria-hidden="true">${parts(b)}</div>
  <div class="key"><span class="t">Tests <b>${num(b.testing)}</b></span><span class="s">Shiurim <b>${num(b.shiurCredits)}</b></span></div>`;
const rank = n => `<span class="rank r${n}">${n}</span>`;

function board(rows, me) {
  const list = [...rows].sort((a, b) => b[sort] - a[sort] || a.rank - b.rank || byName(a, b));
  const top = Math.max(...list.map(b => b.combined), 1);
  const bar = b => `<div class="bar" aria-hidden="true">${parts(b, top)}</div>`;
  return `<div class="card flush"><table class="board"><thead><tr><th><span class="vh">Rank</span></th><th>Name</th><th class="bars wide"><span class="vh">Chart</span></th><th class="n wide t2">Tests</th><th class="n wide s2">Shiurim</th><th class="n">Total</th></tr></thead><tbody>
    ${list.map(b => `<tr ${b.name === me ? 'class="me"' : ''}><td>${rank(b.rank)}</td><td>${b.id ? link(b) : `<span class="name">${esc(b.name)}</span>`}<div class="phone">${bar(b)}<span class="small muted key"><span class="t">Tests <b>${num(b.testing)}</b></span><span class="s">Shiurim <b>${num(b.shiurCredits)}</b></span></span></div></td><td class="bars wide">${bar(b)}</td><td class="n wide">${num(b.testing)}</td><td class="n wide">${num(b.shiurCredits)}</td><td class="n"><span class="total">${num(b.combined)}</span></td></tr>`).join('')}</tbody></table></div>`;
}
const sorter = () => `<div class="seg" role="group" aria-label="Sort by">${[['combined', 'Total'], ['testing', 'Tests'], ['shiurCredits', 'Shiurim']].map(([k, l]) => `<button data-sort="${k}" aria-pressed="${k === sort}">${l}</button>`).join('')}</div>`;

/** How a test's final mark and credits came out, in one line. Short leaves out the results themselves. */
function story(t, short) {
  if (t.final === null) return 'No mark yet';
  const sum = [num(t.mark)];
  if (t.manual) sum.push(`${signed(t.manual)} adjustment`);
  if (t.bonus) sum.push(`+ ${num(t.bonus)} Shiurim`);
  const line = [], capped = t.mark + t.manual + t.bonus > 100;
  if (sum.length > 1 || capped) line.push(sum.join(' ') + (capped ? ', the most is <b>100</b>' : short ? '' : ` = <b>${num(t.final)}</b>`));
  if (!t.credits) line.push(short ? 'Below 80' : 'Below 80, <b>0 credits</b>');
  else if (t.place > 1) line.push(`${num(t.start)} + ${t.place - 1} for earlier tests` + (short ? '' : ` = <b>${credits(t.credits)}</b>`));
  else if (!short) line.push(`<b>${credits(t.credits)}</b>`);
  return line.join('. ');
}

function rules() {
  return `<div class="card"><h2>How credits work</h2><dl class="rules">
    <div><dt>Tests</dt><dd>80 to 89 earns 7, 90 to 99 earns 8.5, and 100 earns 10. Each test done before it adds 1 more.</dd></div>
    <div><dt>Below 80</dt><dd>No credits, but it still counts as a test done, so the next ones are worth more. A missed test does not.</dd></div>
    <div><dt>Shiurim</dt><dd>The first earns 0.85, and each one after earns 0.2 more. All 20 earn 55.</dd></div>
    <div><dt>Shiurim help your mark</dt><dd>Each test has two Shiurim. Every one you do adds 5 points to that test, up to 100.</dd></div></dl></div>`;
}

/* ---------- pages ---------- */

function homePage() {
  const s = data.summary, people = active(), all = people.length;
  const count = f => people.reduce((n, b) => n + f(b), 0);
  const ranked = [...people].sort((a, b) => a.rank - b.rank || byName(a, b)), top = ranked.slice(0, 5);
  const tied = ranked.slice(5).filter(b => b.rank === top.at(-1).rank).length;
  const problems = people.flatMap(b => b.warnings.map(w => `${link(b)}: ${esc(w)}`));
  const meter = (c, n, of, what) => `<span class="${c}"><span class="small"><b style="display:inline">${n}</b> of ${of} ${what}</span><span class="meter" style="display:block"><i style="width:${of ? n / of * 100 : 0}%"></i></span></span>`;
  show(`${head('Home')}
    <div class="two"><section class="cover sum"><p class="muted">Credits earned so far</p>${total({ combined: s.combined, testing: s.testing, shiurCredits: s.shiurim })}</section>
      <section class="card"><h2>In the lead</h2><ol class="lead">${top.map(b => `<li>${rank(b.rank)}${link(b)}<b>${num(b.combined)}</b></li>`).join('')}</ol>
      <a class="more-link" href="#leaderboard">${tied ? `${tied} more tied, see everybody` : 'See everybody'} ${icon('right')}</a></section></div>
    <section class="card stats">
      <div><b>${num(s.average)}</b><small>Average per bochur</small></div>
      <div><b>${count(b => b.testsDone)} <small>of ${all * data.tests.length}</small></b><small>Tests done</small></div>
      <div><b>${count(b => b.shiurimDone)} <small>of ${all * data.tests.length * 2}</small></b><small>Shiurim done</small></div></section>
    ${problems.length ? `<section class="card"><h2>Typed wrong in the Sheet</h2>${problems.map(p => `<p>${p}</p>`).join('')}</section>` : ''}
    <section class="card flush steps"><h2>Test by test</h2>${data.tests.map((t, i) => `<a href="#marks/${t.n}"><b>${esc(t.name)}</b>
      ${meter('t', count(b => b.tests[i].final !== null), all, 'marks')}${meter('s', count(b => b.shiurim[2 * i].done + b.shiurim[2 * i + 1].done), all * 2, 'Shiurim')}</a>`).join('')}</section>`);
}

function leaderboardPage() { show(head('Leaderboard', '', sorter()) + board(active())); }
main.addEventListener('click', e => {
  const b = e.target.closest('[data-sort]');
  if (!b) return;
  sort = b.dataset.sort; render(); main.querySelector(`[data-sort=${sort}]`).focus();
});

/** One bochur and one test: his mark, with everything else tucked away until it is needed. */
function row(b, t, title) {
  const k = f => `mark|${b.id}|${t.n}|${f}`, id = `x${b.id}-${t.n}`;
  const shown = open.has(id) || k('manual') in pending || k('note') in pending;
  return `<div class="row ${shown ? 'open' : ''}" data-row="${id}">
    <div class="who">${title}<p>${story(t)}${t.note ? `. Note: ${esc(t.note)}` : ''}</p></div>
    <label class="mark"><span class="vh">Mark for ${esc(b.name)}, ${esc(t.name)}</span>${field(k('mark'), t.mark, 'type="number" min="0" max="200" step="any" inputmode="decimal" enterkeyhint="next" placeholder="Mark"')}</label>
    <button type="button" data-more aria-expanded="${shown}" aria-controls="${id}"><span>Adjust</span>${icon('down')}</button>
    <div class="extra" id="${id}">
      <label>Add or take off points${field(k('manual'), t.manual || '', 'type="number" min="-200" max="200" step="any" placeholder="+ or −"')}</label>
      <label>Note on his page${field(k('note'), t.note, 'maxlength="200"')}</label>
    </div></div>`;
}

function marksPage(view) {
  const people = active(), latest = Math.max(1, ...people.flatMap(b => b.tests.filter(t => t.final !== null).map(t => t.n)));
  const person = people.find(b => b.id === view);
  if (person) {
    show(head(esc(person.name), 'All his marks', `<a class="btn" href="#bochur/${esc(person.id)}">${icon('left')}His page</a>`)
      + `<div class="card flush">${person.tests.map(t => row(person, t, `<strong>${esc(t.name)}</strong>`)).join('')}</div>`);
    return;
  }
  markView = data.tests[view - 1] ? +view : markView || latest;
  const t = data.tests[markView - 1], done = people.filter(b => b.tests[markView - 1].final !== null).length;
  show(head('Marks', `${done} of ${people.length} in`)
    + `<div class="chips" role="group" aria-label="Test">${data.tests.map(x => `<button data-go="marks/${x.n}" aria-pressed="${x === t}">${esc(x.name)}</button>`).join('')}</div>
    <div class="card flush">${people.map(b => row(b, b.tests[markView - 1], link(b))).join('')}</div>`);
}
main.addEventListener('click', e => {
  const go = e.target.closest('[data-go]'), more = e.target.closest('[data-more]');
  if (go) location.hash = go.dataset.go;
  if (more) {
    const r = more.closest('.row'), on = r.classList.toggle('open');
    more.setAttribute('aria-expanded', on);
    if (on) open.add(r.dataset.row); else open.delete(r.dataset.row);
  }
});
// Enter goes to the next mark.
main.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target.closest('.mark')) return;
  const all = [...main.querySelectorAll('.mark input')];
  (all[all.indexOf(e.target) + 1] || e.target).focus();
});

function shiurimPage(view) {
  const people = active(), latest = Math.max(1, ...people.flatMap(b => b.shiurim.filter(s => s.done).map(s => s.n)));
  const cols = people[0]?.shiurim.map(s => s.n) || [];
  const box = (b, n) => tick(`shiur|${b.id}|${n}`, b.shiurim[n - 1].done, `${b.name}, Shiur ${n}`);
  if (phone.matches) {
    shiurView = cols.includes(+view) ? +view : shiurView || latest;
    show(head('Shiurim', `${people.filter(b => b.shiurim[shiurView - 1].done).length} of ${people.length} did Shiur ${shiurView}. It goes with Test ${Math.ceil(shiurView / 2)}.`)
      + `<div class="chips" role="group" aria-label="Shiur">${cols.map(n => `<button data-go="shiurim/${n}" aria-pressed="${n === shiurView}">${n}</button>`).join('')}</div>
      <p style="margin-bottom:.8rem"><button data-all="${shiurView}">Tick everybody</button></p>
      <div class="card flush ticks">${people.map(b => `<label><span>${esc(b.name)}</span>${box(b, shiurView)}</label>`).join('')}</div>`);
    return;
  }
  const pair = n => n % 2 ? 'class="pair"' : '';
  show(head('Shiurim', 'Tick each Shiur he did. Press a number to tick everybody.') + `<div class="card flush"><div class="scroll"><table class="grid"><thead>
    <tr><th></th>${data.tests.map(t => `<th colspan="2" class="pair">${esc(t.name)}</th>`).join('')}<th></th></tr>
    <tr><th>Shiur</th>${cols.map(n => `<th ${pair(n)}><button data-all="${n}" aria-label="Tick everybody for Shiur ${n}">${n}</button></th>`).join('')}<th>Credits</th></tr></thead><tbody>
    ${people.map(b => `<tr><td>${link(b)}</td>${cols.map(n => `<td ${pair(n)}><label>${box(b, n)}</label></td>`).join('')}<td>${num(b.shiurCredits)}</td></tr>`).join('')}</tbody></table></div></div>`);
}
main.addEventListener('click', e => {
  const n = e.target.closest('[data-all]')?.dataset.all;
  if (!n) return;
  const boxes = [...main.querySelectorAll('[data-key^="shiur|"]')].filter(i => i.dataset.key.endsWith('|' + n));
  const on = boxes.some(i => !i.checked);
  boxes.forEach(i => { i.checked = on; track(i); });
});

/** The same page for the bochur himself and for the administrator. */
function bochurPage(b) {
  if (!b) return wait('That name was not found.');
  const rows = data ? null : mine.board;
  show(`${data ? '' : `<p style="margin-bottom:.8rem"><a class="btn quiet" href="#home">${icon('left')}All names</a></p>`}
    <section class="cover"><div class="head" style="margin:0 0 1.4rem"><h1>${esc(b.name)}</h1>${data ? `<a class="btn" style="color:var(--text)" href="#marks/${esc(b.id)}">${icon('marks')}Edit marks</a>` : ''}</div>
      <p class="muted">Credits${b.rank ? `, number ${b.rank} on the leaderboard` : ''}</p>${total(b)}</section>
    <section class="card flush"><h2>Tests</h2><ul class="tests"><li class="cap"><span></span><span class="v">Mark</span><span class="v">Credits</span></li>
      ${b.tests.map(t => t.final === null ? `<li class="none"><span>${esc(t.name)}</span><span class="v" style="grid-column:2/-1">${story(t)}</span></li>`
        : `<li><div><strong>${esc(t.name)}</strong><p>${[story(t, true), esc(t.note)].filter(Boolean).join('<br>')}</p></div><span class="v">${num(t.final)}</span><span class="v ${t.credits ? 'cr' : 'muted'}">${num(t.credits)}</span></li>`).join('')}</ul></section>
    <section class="card"><h2>Shiurim</h2><div class="bubbles">${b.shiurim.map(s => `<div ${s.done ? 'class="done"' : ''}><b>${s.n}</b>${s.done ? `+${num(s.credits)}` : '<span aria-label="Not done">–</span>'}</div>`).join('')}</div></section>
    ${rows ? head('Leaderboard', '', sorter()) + board(rows, b.name) : ''}${data ? '' : rules()}`);
  if (!data) document.title = `${b.name} · Mivtza Tanya`;
}

function settingsPage() {
  show(`${head('Settings')}
    <section class="card"><label class="switch">Show the leaderboard on the bochurim's pages${tick('settings|||showBoard', data.settings.showBoard)}</label></section>
    ${rules()}
    <p><button id="signout">Sign out on this device</button></p>`);
  $('#signout').onclick = () => {
    if (sending.length) return say('Still saving. Try again in a moment.');
    if (Object.keys(pending).length) return say('Save or undo your changes first.');
    forget();
    location.hash = '#home';
    render();
  };
}

/* ---------- start ---------- */

try { render(); } catch { // the copy on this device is no good, so start without it
  copy = {}; data = null; asked.clear();
  localStorage.removeItem('tanya-copy');
  render();
}
