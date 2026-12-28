// Drives the real website in a browser against the real script. Needs Playwright.
// SHOTS=/some/folder saves pictures.
const test = require('node:test'), assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const fake = require('./fake-google');
const root = path.join(__dirname, '..'), types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

test('administrator and bochur, start to finish', async () => {
  const g = fake(); g.setup(); g.storePassword('correct horse');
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
    page.on('dialog', d => d.accept());
    const shot = async n => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${n}.png`, fullPage: true }); };
    const said = t => page.waitForFunction(x => document.querySelector('#message').textContent.includes(x), t);
    const go = async h => { await page.click(`nav a[href="#${h}"]`); await page.waitForSelector(`nav a[href="#${h}"][aria-current]`); };
    const pressSave = async () => { await page.click('#save'); await page.waitForSelector('#savebar', { state: 'hidden' }); };

    await page.goto(url);
    await page.fill('[name=password]', 'wrong'); await page.click('text=Sign in'); await said('Wrong password');
    await page.fill('[name=password]', 'correct horse'); await page.click('text=Sign in');
    await page.waitForSelector('text=Average per bochur');
    await go('bochurim');
    await page.fill('[name=names]', 'Sample Mendel\nSample Levi\n<b>Sample</b> Zalman\nSample Yossi'); await page.click('#add button'); await said('Added 4');

    await go('settings');
    await page.fill('[data-key="test||1|due"]', '2026-11-10T21:00'); await pressSave();
    await go('marks');
    await page.fill('[data-key="mark|B001|1|mark"]', '78'); await page.fill('[data-key="mark|B001|1|submitted"]', '2026-11-11T20:00');
    await page.fill('[data-key="mark|B002|1|mark"]', '100'); await page.click('[data-key="mark|B002|1|submitted"] + button');
    await page.fill('[data-key="mark|B002|1|override"]', '0');
    expire = true; await page.click('#save'); await page.waitForSelector('#again');
    assert.equal(await page.inputValue('[data-key="mark|B001|1|mark"]'), '78');
    await page.fill('#again input', 'correct horse'); await page.click('#again button'); await said('Saved');
    assert.match(await page.innerText('.entry:has([data-key="mark|B001|1|mark"]) .sum'), /78 − 5 late = 73\. 1st completed test: 0 credits/);

    await go('shiurim');
    await page.click('[data-all="1"]'); await page.check('[data-key="shiur|B001|2"]'); await page.check('[data-key="shiur|B001|3"]'); await pressSave();
    await shot('shiurim');
    await go('marks');
    await page.selectOption('#view', 'bB001');
    for (const [n, m] of [[2, 92], [3, 60], [4, 97]]) await page.fill(`[data-key="mark|B001|${n}|mark"]`, String(m));
    await pressSave(); await shot('marks');
    assert.match(await page.innerText('.entry:nth-of-type(2) .sum'), /78 − 5 late \+ 10 Shiurim = 83\. 1st completed test: 7 credits/);
    assert.match(await page.innerText('.entry:nth-of-type(5) .sum'), /4th completed test: 8\.5 \+ 3 = 11\.5 credits/);

    await go('leaderboard');
    // 7 + 9.5 + 0 + 11.5 = 28 testing; .85 + 1.05 + 1.25 = 3.15 Shiurim
    assert.match(await page.innerText('tbody tr:first-child'), /1\s+Sample Mendel\s+28\s+3\.15\s+31\.15/);
    const w = await page.$$eval('.plot', p => p.map(x => [x.querySelector('.stack').getBoundingClientRect().width / x.getBoundingClientRect().width, x.querySelector('b').textContent]));
    w.forEach(([share, v]) => assert.ok(Math.abs(share - v / w[0][1] * w[0][0]) < 0.01));
    await page.selectOption('#sort', 'shiurCredits'); assert.equal(await page.inputValue('#sort'), 'shiurCredits'); await page.selectOption('#sort', 'combined');
    await page.hover('.plot'); assert.match(await page.innerText('#tip'), /Testing: 28/); await shot('leaderboard');
    assert.equal(await page.locator('td b:text("Sample")').count(), 0);
    await go('dashboard'); await shot('dashboard');
    await go('settings'); await page.fill('[data-key="settings|||max"]', '15'); await pressSave();
    assert.equal(await page.inputValue('[data-key="settings|||max"]'), '15'); await shot('settings');

    await page.setViewportSize({ width: 390, height: 800 });
    for (const h of ['dashboard', 'leaderboard', 'marks', 'shiurim', 'bochurim', 'settings', 'help']) {
      await go(h); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, h + ' is too wide on a phone');
    }
    await go('marks'); await shot('phone-marks');
    await go('bochurim'); const code = await page.innerText('tbody tr:has-text("Mendel") code');
    await page.click('text=Sample Mendel'); await page.waitForSelector('#recode');
    // A new tab is already signed in, until signing out.
    const inNewTab = async selector => { const tab = await context.newPage(); await tab.goto(url); await tab.waitForSelector(selector, { timeout: 8000 }); await tab.close(); };
    await inNewTab('#nav:visible');
    await page.click('#signout');
    await inNewTab('[name=password]:visible');
    await page.fill('[name=code]', code.toLowerCase()); await page.click('text=Show my credits');
    await page.waitForSelector('h1:text("Sample Mendel")');
    assert.equal(await page.locator('nav:visible, #recode').count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390);
    await page.emulateMedia({ colorScheme: 'dark' }); await shot('phone-bochur');
    await page.reload(); await page.waitForSelector('h1:text("Sample Mendel")');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); server.close(); }
});
