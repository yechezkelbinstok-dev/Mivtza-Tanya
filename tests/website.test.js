// Drives the real website in a browser against the real script. Needs Playwright.
// SHOTS=/some/folder saves pictures.
const test = require('node:test'), assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const fake = require('./fake-google');
const root = path.join(__dirname, '..'), types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };

test('administrator and bochur, start to finish', async () => {
  const g = fake(); g.setup(); g.storePassword('correct horse');
  ['Sample Mendel Alef', 'Sample Levi Beis', '<b>Sample</b> Zalman Gimmel', 'Sample Yossi Daled', 'Menachem Mendel HaLevi Sampleberg', ...Array.from({ length: 23 }, (_, i) => `Sample Bochur ${String.fromCharCode(69 + i % 22)}${'abc'[i % 3]}mple`)]
    .forEach((n, i) => g.ss.getSheetByName('Bochurim').getRange(i + 2, 2).setValue(n));
  g.refresh();
  let expire = false;
  const server = http.createServer((q, r) => {
    if (q.method === 'POST') {
      let s = ''; q.on('data', d => { s += d; }); q.on('end', () => {
        const body = JSON.parse(s);
        if (expire && body.action === 'save') { expire = false; body.token = 'old'; }
        r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(g.post(body)));
      }); return;
    }
    const f = q.url === '/' ? '/index.html' : q.url.split('?')[0];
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
    const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()); });
    page.on('dialog', d => { errors.push('pop-up: ' + d.message()); d.dismiss(); });
    const shot = async n => { if (process.env.SHOTS) { await page.evaluate(() => { document.querySelector('#message').textContent = ''; return document.fonts.ready; }); await page.screenshot({ path: `${process.env.SHOTS}/${n}.png`, fullPage: true }); } };
    const said = t => page.waitForFunction(x => document.querySelector('#message').textContent.includes(x), t);
    const go = async h => { await page.click(`#nav a[href="#${h}"]`); await page.waitForSelector(`#nav a[href="#${h}"][aria-current]`); };
    const pressSave = async () => { await page.click('#save'); await page.waitForSelector('#savebar', { state: 'hidden' }); };
    const f = (id, n, name) => `[data-key="mark|${id}|${n}|${name}"]`;
    const line = (id, n) => page.locator(`.row:has(${f(id, n, 'mark')})`).evaluate(r => [r.querySelector('.sum').textContent, ...[...r.querySelectorAll('.res')].map(x => x.textContent)].join(' | '));

    // Anybody: pick a name.
    await page.goto(url); await page.waitForSelector('.stand tbody tr'); await shot('front-empty');
    assert.equal(await page.locator('#pick option').count(), 29); assert.equal(await page.locator('.stand tbody tr').count(), 28); assert.equal(await page.locator('td b:text-is("Sample")').count(), 0);
    await page.click('text=Administrator');
    await page.fill('[name=password]', 'wrong'); await page.click('#signin button'); await said('Wrong password'); await shot('signin');
    await page.fill('[name=password]', 'correct horse'); await page.click('#signin button');
    await page.waitForSelector('#nav a[href="#marks"]');

    await go('settings');
    await page.fill('[data-key="test||1|due"]', '2026-11-10T21:00'); await pressSave();
    await go('marks');
    await page.fill(f('B001', 1, 'mark'), '78'); await page.press(f('B001', 1, 'mark'), 'Enter');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.key), 'mark|B002|1|mark');
    assert.equal(await page.isVisible(f('B001', 1, 'override')), false);
    await page.fill(f('B001', 1, 'submitted'), '2026-11-11T20:00'); assert.equal(await page.isVisible(f('B001', 1, 'override')), true);
    await page.fill(f('B002', 1, 'mark'), '100');
    await page.fill(f('B002', 1, 'submitted'), '2026-11-12T20:00'); await page.fill(f('B002', 1, 'override'), '0');
    // Moving around, or reloading, never loses what was typed.
    await go('home'); await go('marks'); await page.reload(); await page.waitForSelector(f('B001', 1, 'mark'));
    assert.equal(await page.inputValue(f('B001', 1, 'mark')), '78'); assert.equal(await page.innerText('#savecount'), '5 changes not saved');
    // Nor does the password running out.
    expire = true; await page.click('#save'); await page.waitForSelector('#signin');
    await page.fill('[name=password]', 'correct horse'); await page.click('#signin button'); await page.waitForSelector(f('B001', 1, 'mark'));
    await pressSave();
    assert.match(await line('B001', 1), /−5 late\. Final 73, 0 credits \| 73 \| 0/);
    assert.equal(await line('B002', 1), 'Final 100, 10 credits | 100 | 10');

    await go('shiurim');
    await page.click('[data-all="1"]'); await page.check('[data-key="shiur|B001|2"]'); await page.check('[data-key="shiur|B001|3"]'); await pressSave(); await shot('shiurim');
    await page.click('.grid a:text("Sample Mendel Alef")'); await page.click('text=Edit his marks');
    for (const [n, m] of [[2, 92], [3, 60], [4, 97]]) await page.fill(f('B001', n, 'mark'), String(m));
    await pressSave();
    assert.match(await line('B001', 1), /−5 late, \+10 Shiurim\. Final 83, 7 credits/);
    assert.match(await line('B001', 4), /Final 97, 11\.5 credits/);
    await go('marks'); await page.click('.pick a[href="#marks/1"]');
    for (let i = 3; i <= 22; i++) await page.fill(f('B' + String(i).padStart(3, '0'), 1, 'mark'), String([108.33, 91.67, 87.5, 54.17, 100, 83][i % 6]));
    await page.fill(f('B005', 1, 'manual'), '0.83'); await page.fill(f('B005', 1, 'note'), 'Very nice work'); await shot('marks-open'); await pressSave(); await shot('marks');
    await page.click('.pick a[href="#marks/all"]'); await page.waitForSelector('td.low'); await shot('marks-all'); await page.click('.pick a[href="#marks/1"]');

    await go('home');
    // 7 + 9.5 + 0 + 11.5 = 28 testing; .85 + 1.05 + 1.25 = 3.15 Shiurim
    assert.match(await page.innerText('.stand tbody tr:first-child'), /1\s+Sample Mendel Alef\s+28\s+3\.15\s+31\.15/); await shot('board');
    await page.click('[data-sort=shiurCredits]'); assert.equal(await page.locator('th[aria-sort] [data-sort=shiurCredits]').count(), 1); await page.click('[data-sort=combined]');
    await go('settings'); await page.fill('[data-key="settings|||max"]', '15'); await pressSave();
    assert.equal(await page.inputValue('[data-key="settings|||max"]'), '15'); await shot('settings');
    await page.fill('[data-key="settings|||max"]', '10'); await page.click('#discard'); assert.equal(await page.inputValue('[data-key="settings|||max"]'), '15');

    const fits = async h => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), h + ' is too wide');
    for (const width of [961, 768, 360]) { await page.setViewportSize({ width, height: 800 }); for (const h of ['home', 'marks', 'shiurim', 'settings']) { await go(h); await fits(h + ' at ' + width); } }
    await page.setViewportSize({ width: 390, height: 800 });
    for (const h of ['home', 'marks', 'shiurim', 'settings']) { await go(h); await fits(h); await shot('phone-' + h); }
    await go('shiurim'); await page.click('.pick a[href="#shiurim/4"]'); await page.waitForSelector('[data-key="shiur|B002|4"]');
    await page.click('label:has([data-key="shiur|B002|4"])'); await pressSave();
    assert.equal(await page.isChecked('[data-key="shiur|B002|4"]'), true);

    // A new tab is already signed in, until signing out.
    const inNewTab = async selector => { const tab = await context.newPage(); await tab.goto(url); await tab.waitForSelector(selector, { timeout: 8000 }); await tab.close(); };
    await go('marks'); await page.click('.pick a[href="#marks/1"]'); await page.click('.row:has([data-key="mark|B001|1|mark"]) [data-more]');
    assert.equal(await page.isVisible('[data-key="mark|B001|1|note"]'), true); await page.fill('[data-key="mark|B002|1|mark"]', '99'); await fits('open marks'); await shot('phone-marks-open'); await page.click('#discard');
    await inNewTab('#nav a[href="#marks"]');
    await go('settings'); await page.click('#signout'); await page.waitForSelector('.front .stand a');
    await inNewTab('.front .stand a'); await fits('front'); await shot('phone-front');
    await page.click('text=How credits work'); await page.waitForSelector('h1:text("How credits work")'); await fits('credits'); await shot('phone-credits'); await page.goBack();
    await page.selectOption('#pick', { label: 'Sample Mendel Alef' }); await page.waitForSelector('h1:text("Sample Mendel Alef")');
    assert.equal(await page.locator('main input, a[href="#marks"], a:has-text("Edit his marks")').count(), 0);
    assert.match(await page.innerText('.log tbody tr:first-child'), /1\s+78\s+−5\s+\+10\s+83\s+7/);
    await fits('his page'); await shot('phone-bochur');
    await page.reload(); await page.waitForSelector('h1:text("Sample Mendel Alef")');
    await page.click('#nav a[href="#home"]'); await page.waitForSelector('.stand .me:has-text("Alef")');
    await page.setViewportSize({ width: 1200, height: 900 }); await shot('front'); await page.click('.stand a:has-text("Alef")'); await page.waitForSelector('.card20'); await shot('bochur');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); server.close(); }
});
