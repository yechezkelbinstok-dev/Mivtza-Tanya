'use strict';
const $ = s => document.querySelector(s);
const main = $('#main');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const when = s => s ? new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';

let token = sessionStorage.getItem('tanya-token');
let code = sessionStorage.getItem('tanya-code');
let data = null;      // everything, for the administrator
let mine = null;      // one bochur's own page
let pending = {};     // unsaved changes, by key
let sort = 'combined';
let markView = 't1';
let busy = false;

const PAGES = { dashboard: ['Dashboard', dashboard], leaderboard: ['Leaderboard', leaderboardPage], marks: ['Marks', marksPage], shiurim: ['Shiurim', shiurimPage], bochurim: ['Bochurim', bochurimPage], settings: ['Settings', settingsPage], help: ['Help', helpPage] };

/* ---------- talking to the Sheet ---------- */

async function api(action, body) {
  let response, out;
  try {
    // text/plain avoids a browser pre-check that Apps Script cannot answer.
    response = await fetch(window.TANYA_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, ...body }) });
  } catch {
    throw new Error('Could not reach the Google Sheet. Check your internet connection and try again.');
  }
  try { out = JSON.parse(await response.text()); } catch {
    throw new Error('The Google Sheet did not answer properly. The script may need to be deployed again with access set to "Anyone".');
  }
  if (!out.ok) {
    if (out.signedOut) { token = null; sessionStorage.removeItem('tanya-token'); }
    throw Object.assign(new Error(out.error), { signedOut: out.signedOut });
  }
  return out;
}

let messageTimer;
function say(text, stay) {
  clearTimeout(messageTimer);
  $('#message').textContent = text;
  if (!stay) messageTimer = setTimeout(() => { $('#message').textContent = ''; }, 6000);
}

async function working(text, job) {
  if (busy) return;
  busy = true;
  document.querySelectorAll('button').forEach(b => { b.disabled = true; });
  main.inert = true;
  say(text, true);
  try { await job(); } catch (e) {
    say(e.message);
    if (e.signedOut && !Object.keys(pending).length) render();
    else if (e.signedOut) say('Your sign-in ran out. Sign in again in the box at the top; your unsaved changes are still here.', true), askAgain();
  } finally {
    busy = false;
    main.inert = false;
    document.querySelectorAll('button').forEach(b => { b.disabled = false; });
  }
}

async function save(changes, done) {
  await working('Saving…', async () => {
    data = (await api('save', { token, changes })).data;
    pending = {};
    render();
    say(done || 'Saved.');
  });
}

/* ---------- unsaved changes ---------- */

function track(el) {
  const original = el.dataset.was;
  const value = el.type === 'checkbox' ? String(el.checked) : el.value;
  const changed = value !== original;
  el.classList.toggle('changed', changed);
  if (changed) pending[el.dataset.key] = el.type === 'checkbox' ? el.checked : el.value;
  else delete pending[el.dataset.key];
  showSave();
}

function showSave() {
  const n = Object.keys(pending).length;
  $('#savebar').hidden = !n;
  $('#savecount').textContent = n + (n === 1 ? ' unsaved change' : ' unsaved changes');
}

/** Turns "mark|B001|3|manual" style keys into the changes the script expects. */
function changesFrom(p) {
  const groups = {};
  for (const [key, value] of Object.entries(p)) {
    const [type, id, n, field] = key.split('|');
    const g = type + '|' + id + '|' + n;
    if (type === 'mark') (groups[g] ??= { type, id, test: +n, fields: {} }).fields[field] = value;
    if (type === 'shiur') groups[g] = { type, id, shiur: +n, done: value };
    if (type === 'test') (groups[g] ??= { type, test: +n, fields: {} }).fields[field] = value;
    if (type === 'settings') (groups[g] ??= { type, fields: {} }).fields[field] = value;
    if (type === 'bochur') (groups[g] ??= { type, id, fields: {} }).fields[field] = value;
  }
  return Object.values(groups);
}

const mayLeave = () => !Object.keys(pending).length || confirm('Leave without saving your changes?');
addEventListener('beforeunload', e => { if (Object.keys(pending).length) e.preventDefault(); });
$('#save').onclick = () => {
  const invalid = main.querySelector('.changed:invalid');
  if (invalid) return invalid.reportValidity();
  save(changesFrom(pending));
};
$('#discard').onclick = () => { pending = {}; render(); };

/** An input that remembers what it started as. */
function field(key, value, attrs = '') {
  return `<input data-key="${esc(key)}" data-was="${esc(value ?? '')}" value="${esc(value ?? '')}" ${attrs}>`;
}
function tick(key, on, label) {
  return `<input type="checkbox" data-key="${esc(key)}" data-was="${!!on}" ${on ? 'checked' : ''} ${label ? `aria-label="${esc(label)}"` : ''}>`;
}
main.addEventListener('input', e => { if (e.target.dataset.key) track(e.target); });

/* ---------- pages ---------- */

const active = () => data.bochurim.filter(b => b.active).sort((a, b) => a.name.localeCompare(b.name));
const personLink = b => `<a href="#bochur/${esc(b.id)}">${esc(b.name)}</a>`;

let lastHash = location.hash;
addEventListener('hashchange', () => {
  if (location.hash === lastHash) return;
  if (!mayLeave()) { history.replaceState(null, '', lastHash || '#dashboard'); return; }
  pending = {};
  lastHash = location.hash;
  render();
  scrollTo(0, 0);
});

function render() {
  showSave();
  const signedIn = !!(data && token) || !!mine;
  $('#signout').hidden = !signedIn;
  $('#nav').hidden = !(data && token);
  if (!window.TANYA_API) return notConnected();
  if (mine) return minePage();
  if (!token || !data) return signInPage();
  const [page, id] = location.hash.slice(1).split('/');
  const name = PAGES[page] || page === 'bochur' ? page : 'dashboard';
  $('#nav').innerHTML = Object.entries(PAGES).map(([k, [label]]) => `<a href="#${k}" ${k === (name === 'bochur' ? 'bochurim' : name) ? 'aria-current="page"' : ''}>${label}</a>`).join('');
  if (name === 'bochur') return bochurPage(id);
  PAGES[name][1]();
}

function notConnected() {
  main.innerHTML = `<div class="card narrow"><h1>Not connected yet</h1><p>The website is ready, but it does not know which Google Sheet to use. Follow the setup steps in the project's README, then add the web app URL to <code>config.js</code>.</p></div>`;
}

function signInPage() {
  main.innerHTML = `
    <form class="card narrow" id="codeform"><h1>See my credits</h1>
      <label>Personal code<input name="code" required autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
      <div class="actions"><button class="primary">Show my credits</button></div></form>
    <form class="card narrow" id="adminform"><h2>Administrator</h2>
      <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
      <div class="actions"><button>Sign in</button></div></form>`;
  $('#codeform').onsubmit = e => { e.preventDefault(); openMine(e.target.code.value); };
  $('#adminform').onsubmit = e => { e.preventDefault(); signIn(e.target.password.value); };
}

const signIn = password => working('Signing in…', async () => {
  token = (await api('login', { password })).token;
  sessionStorage.setItem('tanya-token', token);
  await loadData();
});

/** Signs in again without losing what was typed. */
function askAgain() {
  if ($('#again')) return;
  main.insertAdjacentHTML('afterbegin', `<form class="card notice" id="again"><label>Administrator password<input name="password" type="password" required autocomplete="current-password"></label><div class="actions"><button class="primary">Sign in and save</button></div></form>`);
  $('#again').onsubmit = async e => {
    e.preventDefault();
    const password = e.target.password.value;
    let ok = false;
    await working('Signing in…', async () => {
      token = (await api('login', { password })).token;
      sessionStorage.setItem('tanya-token', token);
      ok = true;
    });
    if (ok) save(changesFrom(pending));
  };
  scrollTo(0, 0);
}

async function loadData() {
  data = (await api('load', { token })).data;
  render();
  say('');
}

const openMine = value => working('Loading…', async () => {
  mine = (await api('profile', { code: value })).profile;
  code = value;
  sessionStorage.setItem('tanya-code', code);
  render();
  say('');
});

$('#signout').onclick = () => {
  if (!mayLeave()) return;
  sessionStorage.removeItem('tanya-token');
  sessionStorage.removeItem('tanya-code');
  token = code = data = mine = null;
  pending = {};
  history.replaceState(null, '', location.pathname);
  lastHash = '';
  render();
};

function dashboard() {
  const s = data.summary;
  const tile = (label, value) => `<div class="tile"><span>${label}</span><b>${value}</b></div>`;
  const warnings = data.problems.map(esc).concat(data.bochurim.filter(b => b.active).flatMap(b => b.warnings.map(w => `${personLink(b)}: ${esc(w)}`)));
  main.innerHTML = `<h1>Dashboard</h1>
    ${warnings.length ? `<div class="card notice"><h2>Please check</h2><ul>${warnings.slice(0, 12).map(w => `<li>${w}</li>`).join('')}</ul>${warnings.length > 12 ? `<p>And ${warnings.length - 12} more.</p>` : ''}</div>` : ''}
    <div class="tiles">
      ${tile('Bochurim', s.count)}${tile('Total credits', num(s.combined))}${tile('Testing credits', num(s.testing))}${tile('Shiurim credits', num(s.shiurim))}
      ${tile('Average per bochur', num(s.average))}${tile('Highest total', num(s.highest))}${tile('Tests completed', s.testRate + '%')}${tile('Shiurim completed', s.shiurRate + '%')}
      ${tile('Late tests', s.late)}${tile('Projected total', num(s.projected))}
    </div>
    <p class="muted small">Projected total assumes that every bochur completes everything whose deadline has not passed, with his average mark so far (100 if he has no marks yet).</p>
    <div class="card"><h2>Completion by test</h2><div class="scroll"><table><thead><tr><th>Test</th><th colspan="2">Tests completed</th><th colspan="2">Shiurim completed</th></tr></thead><tbody>
      ${s.perTest.map(t => `<tr><td>${esc(t.name)}</td>${[['t', t.tests], ['s', t.shiurim]].map(([c, v]) => `<td class="n">${v}%</td><td><div class="meter"><div class="${c}" style="width:${v}%"></div></div></td>`).join('')}</tr>`).join('')}
    </tbody></table></div></div>`;
}

function board(rows) {
  if (!rows.length) return '<div class="card">No bochurim yet.</div>';
  const list = [...rows].sort((a, b) => b[sort] - a[sort] || a.rank - b.rank || a.name.localeCompare(b.name));
  const top = Math.max(...list.map(b => b.combined), 1);
  const step = [1, 2, 5, 10, 20, 25, 50].find(x => top / x <= 5) || 100;
  const max = Math.ceil(top / step) * step;
  const ticks = Array.from({ length: max / step + 1 }, (_, i) => i * step);
  const segments = b => (b.testing ? `<div class="t" style="flex:${b.testing} 1 0"></div>` : '') + (b.shiurCredits ? `<div class="s" style="flex:${b.shiurCredits} 1 0"></div>` : '');
  const bar = b => `<div class="who">${esc(b.name)}</div><div class="plot" style="--step:${step / max * 100}%" tabindex="0" role="img" aria-label="${esc(b.name)}: ${num(b.testing)} testing, ${num(b.shiurCredits)} Shiurim, ${num(b.combined)} combined" data-tip="${esc(b.name)}\nTesting: ${num(b.testing)}\nShiurim: ${num(b.shiurCredits)}\nCombined: ${num(b.combined)}"><div class="stack" style="width:${b.combined / max * 100}%">${segments(b)}</div><b>${num(b.combined)}</b></div>`;
  return `<div class="card"><label style="max-width:240px;margin-bottom:1rem">Sort by<select id="sort"><option value="combined">Combined credits</option><option value="testing">Testing credits</option><option value="shiurCredits">Shiurim credits</option></select></label>
    <div class="legend"><span><i class="t"></i>Testing credits</span><span><i class="s"></i>Shiurim credits</span></div>
    <div class="chart">${list.map(bar).join('')}<div></div><div class="axis">${ticks.map(t => `<span style="left:${t / max * 100}%">${t}</span>`).join('')}</div></div></div>
    <div class="card scroll"><table><thead><tr><th class="n">Rank</th><th>Name</th><th class="n">Testing</th><th class="n">Shiurim</th><th class="n">Combined</th></tr></thead><tbody>
    ${list.map(b => `<tr><td class="n">${b.rank}</td><td>${b.id ? personLink(b) : esc(b.name)}</td><td class="n">${num(b.testing)}</td><td class="n">${num(b.shiurCredits)}</td><td class="n"><b>${num(b.combined)}</b></td></tr>`).join('')}</tbody></table>
    <p class="muted small" style="margin:.7rem 0 0">Rank is always by combined credits. Bochurim with equal totals share a rank.</p></div>`;
}
function wireBoard() {
  const s = $('#sort');
  if (s) { s.value = sort; s.onchange = () => { sort = s.value; render(); $('#sort').focus(); }; }
}
function leaderboardPage() { main.innerHTML = `<h1>Leaderboard</h1>${board(active())}`; wireBoard(); }

const signed = n => (n < 0 ? '− ' : '+ ') + num(Math.abs(n));
const nth = n => n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n] || 'th'); // only ever 1 to 10

function sumLine(t) {
  if (t.final === null) return esc(t.status) + (t.lateText ? `, ${esc(t.lateText)} late` : '');
  const raw = t.mark - t.late + t.manual + t.bonus;
  const parts = [num(t.mark)];
  if (t.lateMs || t.late) parts.push(`− ${num(t.late)} late`);
  if (t.manual) parts.push(`${signed(t.manual)} adjustment`);
  if (t.bonus) parts.push(`+ ${t.bonus} Shiurim`);
  const limit = raw > 100 ? ' (highest is 100)' : raw < 0 ? ' (lowest is 0)' : '';
  const credits = t.credits ? `${t.place > 1 ? `${num(t.start)} + ${t.place - 1} = ` : ''}<b>${num(t.credits)} credits</b>` : '<b>0 credits</b> (below 80)';
  return `${parts.length > 1 || limit ? parts.join(' ') + ' = ' : 'Final mark '}<b>${num(t.final)}</b>${limit}. ${nth(t.place)} completed test: ${credits}`;
}

function entry(b, t, title) {
  const k = f => `mark|${b.id}|${t.n}|${f}`;
  return `<div class="card entry"><h2><span>${title}</span>${t.lateMs ? `<span class="badge bad">Late by ${esc(t.lateText)}</span>` : `<span class="badge">${esc(t.status)}</span>`}</h2>
    <div class="fields">
      <label>Mark (%)${field(k('mark'), t.mark, 'type="number" min="0" max="200" step="any" inputmode="decimal"')}</label>
      <div class="wide"><label for="${esc(k('submitted'))}">Submitted</label><div class="when">${field(k('submitted'), t.submitted, `type="datetime-local" id="${esc(k('submitted'))}"`)}<button type="button" data-now>Now</button></div></div>
      <label>Adjust (+/−)${field(k('manual'), t.manual || '', 'type="number" min="-200" max="200" step="any" placeholder="0"')}</label>
      <label>Late deduction${field(k('override'), t.override, `type="number" min="0" max="200" step="any" placeholder="Auto: ${t.autoLate}"`)}</label>
      <label class="wide">Note (he can see it)${field(k('note'), t.note, 'maxlength="200"')}</label>
    </div><p class="sum">${sumLine(t)}</p></div>`;
}

function marksPage() {
  const people = active();
  if (!people.length) { main.innerHTML = '<h1>Marks</h1><div class="card">Add bochurim first, on the <a href="#bochurim">Bochurim</a> page.</div>'; return; }
  const person = data.bochurim.find(b => 'b' + b.id === markView && b.active);
  if (!person && markView[0] === 'b') markView = 't1';
  const n = person ? 0 : +markView.slice(1);
  const test = data.tests[n - 1];
  main.innerHTML = `<h1>Marks</h1><div class="card"><label>Show<select id="view"><optgroup label="One test, everybody">${data.tests.map(t => `<option value="t${t.n}">${esc(t.name)}</option>`).join('')}</optgroup><optgroup label="One bochur, all tests">${people.map(b => `<option value="b${esc(b.id)}">${esc(b.name)}</option>`).join('')}</optgroup></select></label>
    <p class="muted small" style="margin:.7rem 0 0">${test ? (test.due ? `Due ${esc(when(test.due))}. ` : 'No due date set, so nothing counts as late. ') : ''}Include the bonus question in the mark. Leave the late deduction blank for the automatic amount, or type 0 to forgive it.</p></div>
    ${person ? person.tests.map(t => entry(person, t, esc(t.name))).join('') : people.map(b => entry(b, b.tests[n - 1], personLink(b))).join('')}`;
  $('#view').value = markView;
  $('#view').onchange = e => {
    if (!mayLeave()) { e.target.value = markView; return; }
    pending = {};
    markView = e.target.value;
    render();
  };
}
main.addEventListener('click', e => {
  if (!('now' in e.target.dataset)) return;
  const input = e.target.previousElementSibling;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: data.timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  input.value = `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  track(input);
});

function shiurimPage() {
  const people = active();
  if (!people.length) { main.innerHTML = '<h1>Shiurim</h1><div class="card">Add bochurim first, on the <a href="#bochurim">Bochurim</a> page.</div>'; return; }
  const cols = Array.from({ length: data.tests.length * 2 }, (_, i) => i + 1);
  const pair = n => n % 2 ? 'class="pair"' : '';
  main.innerHTML = `<h1>Shiurim</h1><p class="muted">Tick each completed Shiur, then save. "All" ticks everybody for that Shiur.</p><div class="card scroll"><table class="grid"><thead>
    <tr><th></th>${data.tests.map(t => `<th colspan="2" class="pair">${esc(t.name)}</th>`).join('')}<th></th></tr>
    <tr><th>Shiur</th>${cols.map(n => `<th ${pair(n)}>${n}<br><button type="button" data-all="${n}" aria-label="Tick everybody for Shiur ${n}">All</button></th>`).join('')}<th>Credits</th></tr></thead><tbody>
    ${people.map(b => `<tr><td>${personLink(b)}</td>${b.shiurim.map(s => `<td ${pair(s.n)}><label>${tick(`shiur|${b.id}|${s.n}`, s.done, `${b.name}, Shiur ${s.n}`)}</label></td>`).join('')}<td>${num(b.shiurCredits)}</td></tr>`).join('')}</tbody></table></div>`;
  main.querySelectorAll('[data-all]').forEach(btn => btn.onclick = () => {
    const boxes = [...main.querySelectorAll('.grid input')].filter(i => i.dataset.key.endsWith('|' + btn.dataset.all));
    const on = boxes.some(i => !i.checked);
    boxes.forEach(i => { i.checked = on; track(i); });
  });
}

function bochurimPage() {
  const rows = [...data.bochurim].sort((a, b) => b.active - a.active || a.name.localeCompare(b.name));
  main.innerHTML = `<h1>Bochurim</h1>
    <form class="card" id="add"><h2>Add bochurim</h2><label>Names, one on each line<textarea name="names" rows="3" required></textarea></label><div class="actions"><button class="primary">Add</button></div></form>
    <div class="card scroll"><table><thead><tr><th>Name</th><th>Personal code</th><th class="n">Tests</th><th class="n">Shiurim</th><th class="n">Combined</th></tr></thead><tbody>
    ${rows.map(b => `<tr><td>${personLink(b)}${b.active ? '' : ' <span class="badge">Removed</span>'}</td><td><code>${esc(b.code)}</code></td><td class="n">${b.testsDone}</td><td class="n">${b.shiurimDone}</td><td class="n">${num(b.combined)}</td></tr>`).join('') || '<tr><td colspan="5">Nobody yet.</td></tr>'}</tbody></table>
    <p class="muted small" style="margin:.7rem 0 0">Each bochur uses his personal code to see his own page. Only give it to him.</p></div>`;
  $('#add').onsubmit = e => {
    e.preventDefault();
    const names = e.target.names.value.split('\n').map(x => x.trim()).filter(Boolean);
    const taken = names.filter((n, i) => names.indexOf(n) !== i || data.bochurim.some(b => b.name.toLowerCase() === n.toLowerCase()));
    if (!names.length || taken.length && !confirm(`Already on the list: ${[...new Set(taken)].join(', ')}. Add anyway?`)) return;
    save(names.map(name => ({ type: 'add', fields: { name } })), `Added ${names.length}.`);
  };
}

function breakdown(b) {
  return `<div class="tiles">${[['Combined credits', b.combined], ['Testing credits', b.testing], ['Shiurim credits', b.shiurCredits], ['Projected total', b.projected]].map(([l, v]) => `<div class="tile"><span>${l}</span><b>${num(v)}</b></div>`).join('')}${b.rank ? `<div class="tile"><span>Rank</span><b>${b.rank}</b></div>` : ''}</div>
    <div class="card scroll"><h2>Tests</h2><table><thead><tr><th>Test</th><th>Status</th><th>Submitted</th><th class="n">Mark</th><th class="n">Late</th><th class="n">Adjusted</th><th class="n">Shiurim</th><th class="n">Final</th><th class="n">Credits</th></tr></thead><tbody>
    ${b.tests.map(t => `<tr><td>${esc(t.name)}</td><td>${esc(t.status)}${t.lateText ? `<br><span class="small muted">${esc(t.lateText)}</span>` : ''}</td><td>${esc(when(t.submitted)) || '–'}</td>${t.final === null ? '<td class="n">–</td>'.repeat(6) : `<td class="n">${num(t.mark)}</td><td class="n">${t.late ? '−' + num(t.late) : 0}</td><td class="n">${t.manual ? signed(t.manual).replace(' ', '') : 0}</td><td class="n">+${t.bonus}</td><td class="n"><b>${num(t.final)}</b></td><td class="n"><b>${num(t.credits)}</b></td>`}</tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="8">Total testing credits</td><td class="n">${num(b.testing)}</td></tr></tfoot></table></div>
    ${b.testsDone ? `<div class="card"><h2>How the test credits were worked out</h2>${b.tests.filter(t => t.final !== null).map(t => `<p><b>${esc(t.name)}</b><br>${sumLine(t)}${t.note ? `<br><span class="muted">Note: ${esc(t.note)}</span>` : ''}</p>`).join('')}</div>` : ''}
    <div class="card"><h2>Shiurim</h2><div class="shiurlist">${b.shiurim.map(s => `<div>${s.done ? '✓' : '–'} Shiur ${s.n}<br><span class="small muted">Test ${s.test}${s.done ? '' : ', not completed'}</span>${s.done ? `<br><b>${num(s.credits)}</b> credits` : ''}</div>`).join('')}</div>
    <p style="margin:.8rem 0 0"><b>${b.shiurimDone} completed: ${num(b.shiurCredits)} credits.</b> The first is worth 0.85, and each one after is worth 0.2 more.</p></div>`;
}

function bochurPage(id) {
  const b = data.bochurim.find(x => x.id === id);
  if (!b) { main.innerHTML = '<div class="card">That bochur was not found.</div>'; return; }
  const k = f => `bochur|${b.id}||${f}`;
  main.innerHTML = `<h1>${esc(b.name)}${b.active ? '' : ' (removed)'}</h1>
    ${b.warnings.length ? `<div class="card notice"><h2>Please check</h2><ul>${b.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
    <div class="actions" style="margin-bottom:1rem"><button id="edit">Edit marks</button><button id="recode">New personal code</button><button id="toggle">${b.active ? 'Remove' : 'Bring back'}</button></div>
    ${breakdown(b)}
    <div class="card"><h2>Details</h2><div class="fields"><label>Name${field(k('name'), b.name, 'required maxlength="100"')}</label><label>ID number (optional)${field(k('number'), b.number)}</label><label>Extra hours on every deadline${field(k('extraHours'), b.extraHours || '', 'type="number" min="0" step="any" placeholder="0"')}</label><label class="check">${tick(k('exempt'), b.exempt)}No automatic late penalties</label></div><p style="margin:.8rem 0 0">Personal code: <code>${esc(b.code)}</code></p></div>`;
  $('#edit').hidden = !b.active;
  $('#edit').onclick = () => { markView = 'b' + b.id; location.hash = '#marks'; };
  const act = (question, fields, done) => { if (mayLeave() && confirm(question)) save([{ type: 'bochur', id: b.id, fields }], done); };
  $('#recode').onclick = () => act(`Give ${b.name} a new code? His old one will stop working.`, { newCode: true }, 'New code made.');
  $('#toggle').onclick = () => b.active ? act(`Remove ${b.name}? His records are kept, and you can bring him back.`, { active: false }, 'Removed.') : act(`Bring back ${b.name}?`, { active: true }, 'Brought back.');
}

function minePage() {
  main.innerHTML = `<h1>${esc(mine.bochur.name)}</h1>${breakdown(mine.bochur)}${mine.board ? `<h1>Leaderboard</h1>${board(mine.board)}` : ''}`;
  wireBoard();
}

function settingsPage() {
  const s = data.settings, k = f => `settings|||${f}`;
  main.innerHTML = `<h1>Settings</h1>
    <div class="card"><h2>Tests and deadlines</h2><div class="scroll"><table><tbody>${data.tests.map(t => `<tr><td><label>Test ${t.n} name${field(`test||${t.n}|name`, t.name, 'required maxlength="100" style="min-width:130px"')}</label></td><td><label>Due${field(`test||${t.n}|due`, t.due, 'type="datetime-local"')}</label></td></tr>`).join('')}</tbody></table></div><p class="muted small" style="margin:.7rem 0 0">Times are in the Sheet's time zone: ${esc(data.timeZone)}.</p></div>
    <div class="card"><h2>Late penalties</h2><div class="fields">
      <label>How to deduct<select data-key="${k('method')}" data-was="${esc(s.method)}">${['Per day', 'Per hour', 'Categories'].map(m => `<option ${m === s.method ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
      <label>Points for each day or hour${field(k('points'), s.points, 'type="number" min="0" max="200" step="any"')}</label>
      <label>Maximum deduction (blank for none)${field(k('max'), s.max, 'type="number" min="0" max="200" step="any"')}</label>
      <label>Grace period in minutes${field(k('grace'), s.grace, 'type="number" min="0" step="1"')}</label></div>
      <p class="muted small" style="margin:.7rem 0 0">Any part of a day or hour counts as a whole one.</p></div>
    <form class="card" id="cats"><h2>Late categories</h2><p class="muted small">Used only when "How to deduct" is set to Categories. The longest time that he passed is the one that counts.</p><div id="catrows"></div><div class="actions"><button type="button" id="addcat">Add a category</button><button class="primary">Save categories</button></div></form>
    <div class="card"><label class="check">${tick(k('showBoard'), s.showBoard)}Bochurim can see the leaderboard with their personal code</label></div>`;
  const row = c => { $('#catrows').insertAdjacentHTML('beforeend', `<div class="fields" style="margin-bottom:.6rem"><label>More than this many hours late<input name="hours" type="number" min="0" step="any" required value="${c.hours ?? ''}"></label><label>Points deducted<input name="points" type="number" min="0" max="200" step="any" required value="${c.points ?? ''}"></label><button type="button" data-drop>Remove</button></div>`); };
  data.categories.forEach(row);
  $('#addcat').onclick = () => row({});
  $('#catrows').onclick = e => { if ('drop' in e.target.dataset) e.target.parentElement.remove(); };
  $('#cats').onsubmit = e => {
    e.preventDefault();
    const list = [...$('#catrows').children].map(d => ({ hours: d.querySelector('[name=hours]').value, points: d.querySelector('[name=points]').value }));
    save(changesFrom(pending).concat({ type: 'categories', list }));
  };
}

function helpPage() {
  main.innerHTML = `<h1>Help</h1><div class="card"><h2>What to enter</h2>
    <p><b>Bochurim:</b> add names once. Each bochur gets a personal code for seeing his own page.</p>
    <p><b>Settings:</b> set each test's due date and choose the late penalty.</p>
    <p><b>Marks:</b> pick a test, then type each mark with its bonus question included, and when it was handed in.</p>
    <p><b>Shiurim:</b> tick what each bochur completed.</p>
    <p>Everything else is calculated when you press Save. You can also type in the Google Sheet. Reload this page to see changes made there.</p></div>
    <div class="card"><h2>How credits work</h2>
    <p><b>Final mark:</b> the mark, minus any late deduction, plus or minus your adjustment, plus 5 for each completed Shiur of that test. The highest is 100.</p>
    <p><b>Test credits:</b> 80–89 starts at 7, 90–99 at 8.5, and 100 at 10. Each test completed before it adds 1. Tests are counted in test-number order.</p>
    <p><b>Below 80:</b> earns nothing, but counts as completed, so later tests are worth more. A missed test does not count.</p>
    <p><b>Shiurim credits:</b> the first is 0.85, and each one after is worth 0.2 more. All 20 earn 55.</p></div>`;
}

/* ---------- chart details on hover, touch or keyboard ---------- */

const tip = $('#tip');
function showTip(el) {
  tip.textContent = el.dataset.tip;
  tip.hidden = false;
  const r = el.getBoundingClientRect();
  tip.style.left = Math.max(8, Math.min(r.left + 20, innerWidth - tip.offsetWidth - 8)) + 'px';
  tip.style.top = (r.top > tip.offsetHeight + 8 ? r.top - tip.offsetHeight - 4 : r.bottom + 4) + 'px';
}
for (const type of ['pointerover', 'focusin']) main.addEventListener(type, e => { const el = e.target.closest('[data-tip]'); if (el) showTip(el); else tip.hidden = true; });
for (const type of ['pointerleave', 'focusout']) main.addEventListener(type, () => { tip.hidden = true; });
addEventListener('scroll', () => { tip.hidden = true; }, { passive: true });

/* ---------- start ---------- */

render();
if (window.TANYA_API && token) working('Loading…', loadData);
else if (window.TANYA_API && code) openMine(code);
