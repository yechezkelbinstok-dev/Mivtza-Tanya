// The chazan clock, in a real browser with a pretend time of day. SHOTS=/some/folder saves pictures.
const test = require('node:test'), assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '../chazan'), types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const serve = () => http.createServer((q, r) => {
  const f = path.join(root, q.url.split('?')[0].replace(/^\/clock\//, '') || 'index.html');
  if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
  r.setHeader('content-type', types[path.extname(f)]); r.end(fs.readFileSync(f));
}).listen(0);
const PARTS = ['הודו', 'ברוך שאמר', 'אשרי', "הללוי-ה א'", "הללוי-ה ב'", "הללוי-ה ג'", "הללוי-ה ד'", "הללוי-ה ה'", "ברוך ה'", 'ויברך דוד', 'אז ישיר', 'ישתבח', 'ברכו', 'אהבת עולם', 'שמע', 'ויציב', 'תהלות לא-ל', 'עמידה', 'חזרת הש"ץ'];

async function open(t, options = {}) {
  const server = serve(), browser = await chromium.launch();
  t.after(async () => { await browser.close(); server.close(); });
  const context = await browser.newContext({ viewport: { width: 412, height: 840 }, deviceScaleFactor: 2, serviceWorkers: options.offline ? 'allow' : 'block' });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(5000);
  page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => { errors.push(d.message()); d.dismiss(); });
  if (!options.offline) await page.clock.install({ time: new Date('2026-12-29T07:30:00') });
  const url = `http://localhost:${server.address().port}/clock/`;
  await page.goto(url);
  if (!options.offline) await page.clock.pauseAt(new Date('2026-12-29T07:31:00'));
  const see = async () => [await page.innerText('#name'), await page.innerText('#left')];
  const pass = async s => { await page.clock.runFor(s * 1000); };
  const row = name => page.locator('#edit tbody tr').nth(PARTS.indexOf(name));
  const set = async (name, digits) => { await row(name).locator('.time input').click(); await page.keyboard.type(digits); await page.keyboard.press('Enter'); };
  const shot = async n => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/chazan-${n}.png` }); };
  return { server, context, page, errors, url, see, pass, row, set, shot };
}

test('runs through the parts, waits where it is told to, and finishes', async t => {
  const { page, errors, see, pass, row, set, shot } = await open(t);
  assert.deepEqual(await page.locator('#list .part span:first-child').allInnerTexts(), PARTS);
  assert.deepEqual(await see(), ['הודו', '2:30']); assert.equal(await page.innerText('#go'), 'Start'); await shot('start');
  await pass(30); assert.deepEqual(await see(), ['הודו', '2:30'], 'nothing runs before Start');

  // Times: typed, with the buttons, held down, skipped, and stopping after.
  await page.click('#change');
  await set('הודו', '100'); await row('ברוך שאמר').locator('[data-by="5"]').click(); await row('ברוך שאמר').locator('[data-by="-5"]').click({ clickCount: 3 });
  assert.equal(await row('ברוך שאמר').locator('.time input').inputValue(), '0:50');
  await row('אשרי').locator('input[type=checkbox]').check(); await set('אשרי', '90');
  assert.equal(await row('אשרי').locator('.time input').inputValue(), '1:30');
  await set("הללוי-ה א'", '0'); await shot('edit');
  await row('ישתבח').scrollIntoViewIfNeeded(); const plus = await row('ישתבח').locator('[data-by="5"]').boundingBox();
  await page.mouse.move(plus.x + 20, plus.y + 20); await page.mouse.down(); await pass(1); await page.mouse.up();
  const held = await row('ישתבח').locator('.time input').inputValue(); assert.ok(held >= '1:05' && held < '1:30', held);
  await page.click('#change');
  assert.match(await page.locator('#list li').nth(2).innerText(), /1:30, then stop/); assert.match(await page.locator('#list li').nth(3).innerText(), /skipped/);

  await page.click('#go'); await pass(10); assert.deepEqual(await see(), ['הודו', '0:50']); assert.equal(await page.innerText('#next'), 'הבא: ברוך שאמר'); await shot('running');
  await pass(50); assert.deepEqual(await see(), ['ברוך שאמר', '0:50'], 'the next part starts by itself');
  await pass(20); await page.click('#go'); await pass(100); assert.deepEqual(await see(), ['ברוך שאמר', '0:30'], 'paused'); assert.equal(await page.isVisible('#over'), true);
  await page.click('#go'); await pass(30); assert.deepEqual(await see(), ['אשרי', '1:30']);
  await pass(80); assert.equal(await page.getAttribute('#now', 'class'), 'last'); await shot('last');
  await pass(22); assert.deepEqual(await see(), ['אשרי', '+0:12'], 'it waits here'); assert.equal(await page.innerText('#go'), 'Start next'); await shot('waiting');
  await page.click('#go'); assert.deepEqual(await see(), ["הללוי-ה ב'", '1:00'], 'the skipped part is passed over');
  // Closing the page, or a locked phone, never loses the place: it has moved on when it comes back.
  await pass(5); await page.reload(); assert.deepEqual(await see(), ["הללוי-ה ב'", '0:55']);
  await page.clock.fastForward(100 * 1000); await pass(1); assert.deepEqual(await see(), ["הללוי-ה ג'", '0:04']);
  // Next, back, and pressing a part.
  await page.click('#skip'); assert.deepEqual(await see(), ["הללוי-ה ד'", '0:30']);
  await page.click('#back'); assert.deepEqual(await see(), ["הללוי-ה ג'", '0:50']);
  await page.click('#list button:has-text("עמידה")'); assert.deepEqual(await see(), ['עמידה', '6:00']); await pass(359); assert.deepEqual(await see(), ['עמידה', '0:01']);
  await pass(421); assert.equal((await see())[0], 'סיום'); assert.equal(await page.innerText('#go'), 'Start again'); await shot('done');
  await pass(60); await page.reload(); assert.equal((await see())[0], 'סיום');
  await page.click('#go'); assert.deepEqual(await see(), ['הודו', '1:00'], 'the changed times are kept');
  // Left running until the next day: a fresh start.
  await page.click('#go'); await page.clock.fastForward(20 * 3600e3); await page.reload(); assert.deepEqual(await see(), ['הודו', '1:00']); assert.equal(await page.innerText('#go'), 'Start');
  assert.deepEqual(errors, []);
});

test('fits every screen', async t => {
  const { page, shot } = await open(t);
  await page.click('#list button:has-text("תהלות")'); await page.click('#go'); await page.clock.runFor(3000);
  for (const [w, h] of [[320, 560], [360, 640], [412, 840], [840, 412], [1280, 720]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const editing of [false, true]) {
      if (editing) await page.click('#change');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight + 1), false, `${w}x${h} ${editing}`);
      if (!editing) for (const id of ['#name', '#left']) assert.ok(await page.evaluate(q => { const r = document.createRange(); r.selectNodeContents(document.querySelector(q)); const a = r.getBoundingClientRect(), b = document.querySelector('#now').getBoundingClientRect(); return a.left >= b.left && a.right <= b.right && a.top >= b.top - 1 && a.bottom <= b.bottom + 1; }, id), `${id} at ${w}x${h}`);
      await shot(`${w}${editing ? '-edit' : ''}`);
      if (editing) await page.click('#change');
    }
  }
});

test('works without internet once it was opened', async t => {
  const { page, context, errors, server, url, see } = await open(t, { offline: true });
  await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForFunction(async () => (await (await caches.open('chazan-clock')).keys()).length >= 4);
  await page.reload(); server.closeAllConnections(); server.close(); await context.setOffline(true);
  await page.goto(url + '?x'); assert.deepEqual(await see(), ['הודו', '2:30']);
  await page.click('#go'); await page.waitForFunction(() => document.querySelector('#left').textContent === '2:28');
  assert.deepEqual(errors, []);
});
