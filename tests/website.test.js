// Drives the real website in a browser against the real script. Needs Playwright.
// SHOTS=/some/folder saves pictures.
const test = require('node:test'), assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const fake = require('./fake-google');
const root = path.join(__dirname, '..'), types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

test('administrator and bochur, start to finish', async () => {
  const g = fake(); g.setup(); g.storePassword('correct horse');
  ['Sample Mendel Alef', 'Sample Levi Beis', '<b>Sample</b> Zalman Gimmel', 'Sample Yossi Daled', 'Menachem Mendel HaLevi Sampleberg', ...Array.from({ length: 23 }, (_, i) => `Sample Bochur ${String.fromCharCode(69 + i % 22)}${'abc'[i % 3]}mple`)]
    .forEach((n, i) => g.ss.getSheetByName('Bochurim').getRange(i + 2, 2).setValue(n));
  g.refresh();
  let expire = false, slow = 0, slowLoad = 0, broken = false, offline = false;
  const server = http.createServer((q, r) => {
    if (q.method === 'POST') {
      let s = ''; q.on('data', d => { s += d; }); q.on('end', () => {
        const body = JSON.parse(s);
        if (expire && body.action === 'save') { expire = false; body.token = 'old'; }
        if (offline || broken && body.action === 'save') return r.destroy();
        r.setHeader('content-type', 'application/json'); setTimeout(() => r.end(JSON.stringify(g.post(body))), body.action === 'save' ? slow : body.quick ? 0 : slowLoad);
      }); return;
    }
    const f = q.url.split('?')[0].replace(/\/$/, '/index.html');
    if (f === '/config.js') { r.setHeader('content-type', 'text/javascript'); return r.end("window.TANYA_API='/api'"); }
    if (!fs.existsSync(root + f)) { r.statusCode = 404; return r.end(); }
    r.setHeader('content-type', types[path.extname(f)]); r.end(fs.readFileSync(root + f));
  }).listen(0);
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/404|ERR_EMPTY_RESPONSE|ERR_ABORTED/.test(m.text())) errors.push(m.text()); });
    page.on('dialog', d => { errors.push('pop-up: ' + d.message()); d.dismiss(); });
    const shot = async n => { if (process.env.SHOTS) { await page.evaluate(() => { document.querySelector('#message').textContent = ''; return document.fonts.ready; }); await page.screenshot({ path: `${process.env.SHOTS}/${n}.png`, fullPage: true }); } };
    const said = t => page.waitForFunction(x => document.querySelector('#message').textContent.includes(x), t);
    const go = async h => { await page.click(`#nav a[href="#${h}"]`); await page.waitForSelector(`#nav a[href="#${h}"][aria-current]`); };
    const pressSave = async () => { await page.click('#save'); await said('Saved'); assert.equal(await page.isVisible('#savebar'), false); };
    const f = (id, n, name) => `[data-key="mark|${id}|${n}|${name}"]`;
    const line = (id, n) => page.innerText(`.row:has(${f(id, n, 'mark')}) .who p`);
    const more = (id, n) => page.click(`.row:has(${f(id, n, 'mark')}) [data-more]`);

    // Anybody: pick a name.
    await page.goto(url); await page.waitForSelector('.names a'); await shot('front');
    assert.equal(await page.locator('.names a').count(), 28); assert.equal(await page.locator('.names b:text-is("Sample")').count(), 0);
    await page.click('text=Administrator');
    await page.fill('[name=password]', 'wrong'); await page.click('#signin button'); await said('Wrong password'); await shot('signin');
    await page.fill('[name=password]', 'correct horse'); await page.click('#signin button');
    await page.waitForSelector('text=Average per bochur');

    await go('marks');
    await page.fill(f('B001', 1, 'mark'), '78'); await page.press(f('B001', 1, 'mark'), 'Enter');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.key), 'mark|B002|1|mark');
    assert.equal(await page.isVisible(f('B001', 1, 'manual')), false);
    await more('B001', 1); await page.fill(f('B001', 1, 'manual'), '-5');
    await page.fill(f('B002', 1, 'mark'), '100');
    // Moving around, or reloading, never loses what was typed.
    await go('home'); await go('marks'); await page.reload(); await page.waitForSelector(f('B001', 1, 'mark'));
    assert.equal(await page.inputValue(f('B001', 1, 'mark')), '78'); assert.equal(await page.innerText('#savecount'), '3 changes');
    // Nor does the password running out, or the internet.
    broken = true; await page.click('#save'); await said('Not saved'); assert.equal(await page.innerText('#savecount'), '3 changes'); broken = false;
    expire = true; await page.click('#save'); await page.waitForSelector('#signin');
    await page.fill('[name=password]', 'correct horse'); await page.click('#signin button'); await page.waitForSelector(f('B001', 1, 'mark'));
    await pressSave();
    assert.match(await line('B001', 1), /78 − 5 adjustment = 73\. Below 80, 0 credits/);
    assert.equal(await line('B002', 1), '10 credits');

    // Saving never holds anything up: keep typing, save again, move around.
    slow = 700;
    await page.fill(f('B023', 1, 'mark'), '81'); await page.click('#save');
    assert.equal(await page.isVisible('#savebar'), false); assert.equal(await page.innerText('#message'), 'Saving…');
    await page.click(f('B024', 1, 'mark')); await page.keyboard.type('9');
    await page.waitForFunction(k => document.querySelector(k).closest('.row').querySelector('.who p').textContent === '7 credits', f('B023', 1, 'mark'));
    assert.equal(await page.evaluate(() => document.activeElement.dataset.key), 'mark|B024|1|mark');
    await page.keyboard.type('5'); assert.equal(await page.inputValue(f('B024', 1, 'mark')), '95');
    await page.click('#save'); await page.fill(f('B025', 1, 'mark'), '82'); await page.click('#save'); await page.fill(f('B023', 1, 'mark'), '');
    await go('home'); assert.equal(await page.innerText('#savecount'), '1 change'); await go('marks');
    assert.equal(await page.inputValue(f('B025', 1, 'mark')), '82');
    await said('Saved'); assert.equal(await line('B024', 1), '8.5 credits'); assert.equal(await line('B025', 1), '7 credits'); assert.equal(await line('B023', 1), '7 credits');
    assert.equal(await page.inputValue(f('B023', 1, 'mark')), ''); assert.equal(await page.innerText('#savecount'), '1 change');
    await page.fill(f('B024', 1, 'mark'), ''); await page.fill(f('B025', 1, 'mark'), ''); await pressSave(); assert.equal(await line('B023', 1), 'No mark yet');
    slow = 0;

    await go('shiurim');
    await page.click('[data-all="1"]'); await page.check('[data-key="shiur|B001|2"]'); await page.check('[data-key="shiur|B001|3"]'); await pressSave(); await shot('shiurim');
    await page.click('.grid a:text("Sample Mendel Alef")'); await page.click('text=Edit marks');
    for (const [n, m] of [[2, 92], [3, 60], [4, 97]]) await page.fill(f('B001', n, 'mark'), String(m));
    await pressSave();
    assert.match(await line('B001', 1), /78 − 5 adjustment \+ 10 Shiurim = 83\. 7 credits/);
    assert.match(await line('B001', 4), /8\.5 \+ 3 for earlier tests = 11\.5 credits/);
    await go('marks'); await page.click('[data-go="marks/1"]');
    for (let i = 3; i <= 22; i++) await page.fill(f('B' + String(i).padStart(3, '0'), 1, 'mark'), String([108.33, 91.67, 87.5, 54.17, 100, 83][i % 6]));
    await more('B005', 1); await page.fill(f('B005', 1, 'manual'), '0.83'); await page.fill(f('B005', 1, 'note'), 'Very nice work'); await shot('marks-open'); await pressSave(); await shot('marks');

    await go('leaderboard');
    // 7 + 9.5 + 0 + 11.5 = 28 testing; .85 + 1.05 + 1.25 = 3.15 Shiurim
    assert.match(await page.innerText('.board tbody tr:first-child'), /1\s+Sample Mendel Alef\s+28\s+3\.15\s+31\.15/);
    const w = await page.$$eval('.board tbody tr', r => r.map(x => [[...x.querySelectorAll('.bars i')].reduce((s, i) => s + parseFloat(i.style.width), 0), parseFloat(x.querySelector('.total').textContent)]));
    w.forEach(([share, v]) => assert.ok(Math.abs(share - v / w[0][1] * 100) < 0.01));
    await shot('leaderboard');
    await page.click('[data-sort=shiurCredits]'); assert.equal(await page.getAttribute('[data-sort=shiurCredits]', 'aria-pressed'), 'true'); await page.click('[data-sort=combined]');
    await go('home'); await shot('home');
    await go('settings'); const board = '[data-key="settings|||showBoard"]';
    await page.uncheck(board); await page.click('#discard'); assert.equal(await page.isChecked(board), true);
    await page.uncheck(board); await pressSave(); assert.equal(await page.isChecked(board), false); await page.check(board); await pressSave(); await shot('settings');
    assert.doesNotMatch(await page.innerText('body'), /late|due/i);

    const fits = async h => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, h + ' is too wide on a phone');
    await page.setViewportSize({ width: 390, height: 800 });
    for (const h of ['home', 'leaderboard', 'marks', 'shiurim', 'settings']) { await go(h); await fits(h); await shot('phone-' + h); }
    await go('shiurim'); await page.click('[data-go="shiurim/4"]'); await page.waitForSelector('[data-key="shiur|B002|4"]');
    await page.click('label:has([data-key="shiur|B002|4"])'); await pressSave();
    assert.equal(await page.isChecked('[data-key="shiur|B002|4"]'), true);

    // Pages open at once from this device's copy, however slow Google is, and then change quietly.
    const at = async (path, selector, most = 900) => { const t = Date.now(); await page.goto('about:blank'); await page.goto(url + path); await page.waitForSelector(selector); assert.ok(Date.now() - t < most, `${path} took ${Date.now() - t}ms`); };
    slowLoad = 1500;
    const sheetMark = (row, v) => { const ms = g.ss.getSheetByName('Marks'); ms.getRange(row, 4).setValue(v); g.onEdit({ range: ms.getRange(row, 4) }); };
    await at('#home', '.stats'); await at('#marks/1', f('B010', 1, 'mark'));
    sheetMark(2, 88); // B001, Test 1, typed in the Sheet
    await page.reload(); await page.waitForSelector(f('B010', 1, 'mark')); assert.match(await line('B001', 1), /^78 /);
    await page.locator(f('B010', 1, 'mark')).scrollIntoViewIfNeeded(); await page.fill(f('B010', 1, 'mark'), '7'); const y = await page.evaluate(() => scrollY);
    await page.waitForFunction(k => document.querySelector(k).closest('.row').querySelector('.who p').textContent.startsWith('88 '), f('B001', 1, 'mark'));
    assert.equal(await page.inputValue(f('B010', 1, 'mark')), '7'); assert.equal(await page.evaluate(() => scrollY), y, 'the page jumped');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.key), 'mark|B010|1|mark'); await page.click('#discard');
    sheetMark(2, 78);
    // An answer from before a save never brings the old mark back.
    await page.reload(); await page.waitForSelector(f('B001', 1, 'mark')); await page.fill(f('B001', 1, 'mark'), '79'); await pressSave();
    await page.waitForTimeout(1700); assert.equal(await page.inputValue(f('B001', 1, 'mark')), '79'); await page.fill(f('B001', 1, 'mark'), '78'); await pressSave();
    // No internet: the copy still shows. A damaged copy is thrown away.
    offline = true; await at('#home', '.stats'); await said('Could not reach'); await go('marks'); offline = false; slowLoad = 0;
    await page.evaluate(() => localStorage.setItem('tanya-copy', '{"data":{"x":1}}')); await page.reload(); await page.waitForSelector('.mark input');

    // A new tab is already signed in, until signing out.
    const inNewTab = async selector => { const tab = await context.newPage(); await tab.goto(url); await tab.waitForSelector(selector, { timeout: 8000 }); await tab.close(); };
    await inNewTab('#nav:visible');
    await go('marks'); for (let i = 0; i < 6; i++) await page.click('#nav a[href="#home"]'); await page.waitForSelector('#go:text("Start")'); await page.goBack(); await page.waitForSelector('#nav:visible');
    await go('settings'); await page.click('#signout'); await page.waitForSelector('.names a'); assert.equal(await page.evaluate(() => 'data' in JSON.parse(localStorage.getItem('tanya-copy'))), false);
    // Six quick taps on the title, which is Home here, open the chazan clock.
    const taps = async (selector, n) => { for (let i = 0; i < n; i++) await page.click(selector); };
    await taps('.title', 5); await page.waitForTimeout(300); assert.equal(await page.isVisible('.names a'), true); await taps('.title', 1); await page.waitForSelector('#go:text("Start")'); assert.match(page.url(), /\/chazan\/$/);
    await page.goBack(); await page.waitForSelector('.names a');
    await inNewTab('.names a'); await fits('front'); await shot('phone-front');
    await page.click('.names a:has-text("Alef")'); await page.waitForSelector('h1:text("Sample Mendel Alef")');
    assert.equal(await page.locator('#nav:visible, main input, a:has-text("Edit marks")').count(), 0);
    await fits('his page'); await shot('phone-bochur');
    await page.reload(); await page.waitForSelector('h1:text("Sample Mendel Alef")');
    await page.emulateMedia({ colorScheme: 'dark' }); await shot('phone-bochur-dark');
    await page.goBack(); await page.waitForSelector('.names a');
    slowLoad = 1500; await at('', '.names a'); await at('#bochur/B001', 'h1:text("Sample Mendel Alef")'); await page.click('text=All names'); await page.waitForSelector('.names a', { timeout: 300 }); slowLoad = 0;
    await page.setViewportSize({ width: 1200, height: 900 }); await page.click('.names a:has-text("Alef")'); await page.waitForSelector('.cover'); await shot('bochur-dark');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); server.close(); }
});
