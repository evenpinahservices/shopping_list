// End-to-end check in a real browser: two "phones" sharing one fresh database.
//   npm run test:e2e
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const PORT = 3456;
const URL = `http://localhost:${PORT}`;
const server = spawn('node', ['scripts/dev-server.js'], {
  env: { ...process.env, PORT, LOCAL_DB_DIR: 'memory://', HOUSEHOLD_PASSCODE: 'test-pass', ITEMS_FILE: 'test/fixture-items.txt' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((r) => server.stdout.once('data', r));

const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'], // fake microphone (a beep)
});
const shots = process.env.SHOTS_DIR;
const step = (m) => console.log('✓', m);
try {
  const iphone = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
  const android = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
  for (const p of [iphone, android]) p.on('pageerror', (e) => { throw e; });

  const row = (p, name) => p.locator('#items-list .row', { has: p.locator('.label', { hasText: new RegExp(`^${name}$`) }) });
  const itemOrder = (p) => p.locator('#items-list .row .label').allTextContents();

  // Passcode
  await iphone.goto(URL);
  await iphone.fill('#passcode', 'wrong');
  await iphone.click('#lock-form button');
  await iphone.locator('#lock-error', { hasText: 'Wrong passcode' }).waitFor();
  await iphone.fill('#passcode', 'test-pass');
  await iphone.click('#lock-form button');
  await iphone.locator('#items-list .row').first().waitFor();
  step('passcode lock works');

  const original = await itemOrder(iphone);
  assert.ok(original.length > 10);

  // Tick both boxes on one item
  await row(iphone, 'Milk').locator('.box.yellow').click();
  await row(iphone, 'Milk').locator('.box.red').click();
  assert.equal(await row(iphone, 'Milk').locator('.box.yellow').isChecked(), true);
  assert.equal(await row(iphone, 'Milk').locator('.box.red').isChecked(), true);
  step('both boxes ticked on Milk');

  for (const n of ['Nappies', 'Bread']) await row(iphone, n).locator('.box.red').click();
  for (const n of ['Canned tuna', 'Tomatoes', 'Frozen peas', 'Orange juice', 'Cornflakes', 'Chicken breast', 'Bamba', 'Bread'])
    await row(iphone, n).locator('.box.yellow').click();
  assert.deepEqual(await itemOrder(iphone), original);
  step('Item List order unchanged after ticking');

  // Search
  await iphone.fill('#search', 'chick');
  assert.deepEqual(await itemOrder(iphone), ['Chicken breast', 'Chickpeas (can)']);
  await iphone.fill('#search', '');
  step('search filters');

  // Second phone sees it
  await android.goto(URL);
  await android.fill('#passcode', 'test-pass');
  await android.click('#lock-form button');
  await row(android, 'Milk').locator('.box.yellow:checked').waitFor();
  assert.equal(await android.textContent('#badge-shopping'), '9');
  assert.equal(await android.textContent('#badge-urgent'), '3');
  step('second phone sees the same ticks and badges');

  // Shopping list section order
  await android.click('.tabs [data-view=shopping]');
  const sections = await android.locator('#shopping-list .section h2 span:first-child').allTextContents();
  assert.deepEqual(sections, ['Fruit & Vegetables', 'Drinks', 'Bread & Bakery', 'Meat, Chicken & Fish',
    'Frozen Vegetables & Fruit', 'Dairy & Eggs', 'Cereals', 'Snacks & Sweets', 'Canned Goods']);
  step('shopping sections in walking order');
  if (shots) await android.screenshot({ path: `${shots}/shopping.png` });

  // Strike through in the trolley, then Finish shop
  for (const n of ['Milk', 'Tomatoes']) await android.locator('#shopping-list .row', { hasText: n }).click();
  assert.equal(await android.locator('#shopping-list .row.done').count(), 2);
  android.once('dialog', (d) => d.accept());
  await android.click('#finish-shop');
  await android.waitForFunction(() => document.querySelectorAll('#shopping-list .row').length === 7);
  assert.equal(await android.textContent('#badge-shopping'), '7');
  step('Finish shop removes only struck-through items');

  // iPhone picks it up via polling, Milk still urgent
  await iphone.waitForFunction(() => document.querySelector('#badge-shopping').textContent === '7', null, { timeout: 8000 });
  assert.equal(await row(iphone, 'Milk').locator('.box.yellow').isChecked(), false);
  assert.equal(await row(iphone, 'Milk').locator('.box.red').isChecked(), true);
  assert.deepEqual(await itemOrder(iphone), original);
  step('other phone syncs by polling; Milk still red; order unchanged');
  if (shots) await iphone.screenshot({ path: `${shots}/items.png` });

  // Urgent list order + Bought + SMS
  await iphone.click('.tabs [data-view=urgent]');
  const urgentNames = () => iphone.locator('#urgent-list .label').allTextContents();
  assert.deepEqual(await urgentNames(), ['Milk', 'Nappies', 'Bread']);
  step('urgent list oldest first');

  await iphone.fill('#sms-number', '12');
  await iphone.click('#sms-form button');
  await iphone.locator('#sms-error', { hasText: 'Enter a number' }).waitFor();
  await iphone.fill('#sms-number', '054-1234567');
  await iphone.click('#sms-form button');
  const iosLink = await iphone.evaluate(() => window.lastSmsLink);
  assert.equal(iosLink, 'sms:+972541234567&body=' + encodeURIComponent('Urgent shopping:\n- Milk\n- Nappies\n- Bread'));
  step(`iPhone SMS link: ${iosLink}`);
  if (shots) await iphone.screenshot({ path: `${shots}/urgent.png` });

  await iphone.locator('#urgent-list .row', { hasText: 'Nappies' }).locator('[data-unred]').click();
  await iphone.waitForFunction(() => document.querySelectorAll('#urgent-list .row').length === 2);
  assert.deepEqual(await urgentNames(), ['Milk', 'Bread']);
  step('Bought removes from urgent list');

  await iphone.reload();
  await iphone.click('.tabs [data-view=urgent]');
  assert.equal(await iphone.inputValue('#sms-number'), '054-1234567');
  step('last SMS number remembered; passcode remembered after reload');

  await android.click('.tabs [data-view=urgent]');
  await android.waitForFunction(() => document.querySelectorAll('#urgent-list .row').length === 2, null, { timeout: 8000 });
  await android.fill('#sms-number', '+972 54-123-4567');
  await android.click('#sms-form button');
  const androidLink = await android.evaluate(() => window.lastSmsLink);
  assert.ok(androidLink.startsWith('sms:+972541234567?body=Urgent'), androidLink);
  step(`Android SMS link: ${androidLink}`);

  // Edit mode: add, change aisle, delete
  await iphone.click('.tabs [data-view=items]');
  await iphone.click('#edit-toggle');
  await iphone.click('[data-add="Breakfast"]');
  await iphone.fill('#f-name', 'Granola');
  await iphone.click('#item-form button[type=submit]');
  await row(iphone, 'Granola').waitFor();
  const withGranola = await itemOrder(iphone);
  assert.equal(withGranola[withGranola.indexOf('Granola') - 1], 'יוגורט', 'added at end of its group');
  await row(iphone, 'Granola').locator('[data-edit]').click();
  await iphone.selectOption('#f-aisle', 'Pantry');
  await iphone.fill('#f-name', 'Granola bars');
  await iphone.click('#item-form button[type=submit]');
  await row(iphone, 'Granola bars').locator('.sub', { hasText: 'Pantry' }).waitFor();
  if (shots) await iphone.screenshot({ path: `${shots}/edit.png` });
  await row(iphone, 'Granola bars').locator('[data-edit]').click();
  iphone.once('dialog', (d) => d.accept());
  await iphone.click('#f-delete');
  await iphone.waitForFunction(() => ![...document.querySelectorAll('#items-list .label')].some((n) => n.textContent.startsWith('Granola')));
  await iphone.click('#edit-toggle');
  assert.deepEqual(await itemOrder(iphone), original);
  step('add / rename / change aisle / delete keep the order');

  // Categories: rename, move, new category, move item
  await iphone.click('#edit-toggle');
  await iphone.click('[data-group="Snacks"]');
  await iphone.fill('#g-name', 'Nosh');
  await iphone.click('#group-form button[type=submit]');
  await iphone.locator('[data-group="Nosh"]').waitFor();
  await iphone.click('[data-group="Nosh"]');
  await iphone.click('#g-up');
  await iphone.waitForFunction(() => [...document.querySelectorAll('#items-list .group h2')].map((h) => h.dataset.group).indexOf('Nosh') === 1);
  await iphone.click('#g-cancel');
  await iphone.click('[data-add=""]');
  await iphone.fill('#f-newgroup', 'Party');
  await iphone.fill('#f-name', 'Balloons');
  await iphone.click('#item-form button[type=submit]');
  await iphone.locator('[data-group="Party"]').waitFor();
  await row(iphone, 'Bamba').locator('[data-edit]').click();
  await iphone.selectOption('#f-group', 'Party');
  await iphone.click('#item-form button[type=submit]');
  await iphone.waitForFunction(() => {
    const party = [...document.querySelectorAll('#items-list .group')].find((g) => g.querySelector('h2')?.dataset.group === 'Party');
    return party && [...party.querySelectorAll('.label')].map((l) => l.textContent).join() === 'Balloons,Bamba';
  });
  await iphone.click('[data-group="Party"]');
  iphone.once('dialog', (d) => d.accept());
  await iphone.click('#g-delete');
  await iphone.locator('[data-group="Party"]').waitFor({ state: 'detached' });
  if (shots) await iphone.screenshot({ path: `${shots}/categories.png` });
  await iphone.click('#edit-toggle');
  step('categories: rename, move up, new category, move item, delete');

  // Voice feedback via the floating button: record -> stop -> edit words -> send
  await android.reload();
  await android.click('.tabs [data-view=items]');
  await android.click('#fab-record');
  await android.locator('#rec-overlay:not([hidden])').waitFor();
  await android.waitForFunction(() => document.querySelector('#rec-time').textContent === '0:02', null, { timeout: 8000 });
  if (shots) await android.screenshot({ path: `${shots}/recording.png` });
  await android.click('#rec-stop');
  await android.locator('#rec-review:not([hidden])').waitFor();
  await android.locator('#rec-improving').waitFor({ state: 'hidden', timeout: 8000 }); // no OpenAI key locally
  await android.fill('#rec-text', 'Please move milk to the dairy section');
  if (shots) await android.screenshot({ path: `${shots}/review.png` });
  await android.click('#rec-send');
  await android.locator('#rec-overlay.sent').waitFor();
  await android.locator('#rec-msg', { hasText: 'Thanks for the feedback' }).waitFor();
  if (shots) await android.screenshot({ path: `${shots}/sent.png` });
  await android.locator('#rec-overlay').waitFor({ state: 'hidden', timeout: 3000 }); // closes after ~2s
  await android.waitForTimeout(1500); // background upload
  const notes = await android.evaluate(async () =>
    (await (await fetch('/api/feedback', { headers: { 'x-passcode': localStorage.getItem('passcode') } })).json()).notes);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].text, 'Please move milk to the dairy section');
  assert.equal(notes[0].hasAudio, true);
  step('voice note: live overlay, stop, edit words, send (saved with audio + edited text)');

  // Cancel discards
  await android.click('#fab-record');
  await android.waitForFunction(() => document.querySelector('#rec-time').textContent === '0:01', null, { timeout: 8000 });
  await android.click('#rec-cancel');
  await android.locator('#rec-overlay').waitFor({ state: 'hidden' });
  step('cancel discards the recording');

  // Failed upload -> popup message
  await android.route('**/api/feedback', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 500, body: '{"error":"Server error"}' }) : r.continue()));
  await android.click('#fab-record');
  await android.waitForFunction(() => document.querySelector('#rec-time').textContent === '0:01', null, { timeout: 8000 });
  await android.click('#rec-stop');
  await android.locator('#rec-review:not([hidden])').waitFor();
  await android.fill('#rec-text', 'this one fails');
  await android.click('#rec-send');
  await android.locator('#toast.error', { hasText: 'didn’t send' }).waitFor({ timeout: 5000 });
  await android.unroute('**/api/feedback');
  step('failed upload shows a popup');

  // Voice list: one tap turns it into words and opens Messages with the list
  await android.route('**/api/feedback?transcribe=1', (r) => {
    assert.equal(r.request().postDataJSON().kind, 'list');
    return r.fulfill({ json: { text: 'Milk, eggs' } });
  });
  const recordList = async () => {
    await android.evaluate(() => (window.lastSmsLink = null));
    await android.click('#view-items [data-voice-list]');
    await android.waitForFunction(() => document.querySelector('#rec-time').textContent === '0:01', null, { timeout: 8000 });
  };
  await recordList();
  await android.click('#rec-cancel');
  await android.locator('#rec-overlay').waitFor({ state: 'hidden' });
  assert.equal(await android.evaluate(() => window.lastSmsLink), null, 'cancel opens nothing');
  await recordList();
  await android.click('#rec-send');
  await android.waitForFunction(() => window.lastSmsLink);
  const body = (t) => encodeURIComponent(`Shopping list:\n${t}`);
  assert.equal(await android.evaluate(() => window.lastSmsLink), `sms:+972541234567?body=${body('- Milk\n- Eggs')}`);
  if (shots) await android.screenshot({ path: `${shots}/voice-list-sent.png` });
  await android.fill('#rec-text', 'Milk, bread'); // still there to fix and tap again
  await android.evaluate(() => localStorage.removeItem('smsNumber'));
  await android.click('#rec-send');
  assert.equal(await android.evaluate(() => window.lastSmsLink), `sms:?body=${body('- Milk\n- Bread')}`);
  await android.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.visibilityState;
  });
  await android.locator('#rec-overlay').waitFor({ state: 'hidden' });
  await android.unroute('**/api/feedback?transcribe=1');
  step('voice list: cancel, opens Messages, retry, closes when Messages opens');

  // Add an item straight onto each list
  for (const [view, button, name] of [['items', '#add-item', 'Doritos'], ['shopping', '#add-shopping', 'Salsa'], ['urgent', '#add-urgent', 'Batteries']]) {
    await android.click(`.tabs [data-view=${view}]`);
    await android.click(button);
    assert.equal(await android.locator('#f-group').isVisible(), view !== 'urgent', 'Urgent only asks for a name');
    assert.equal(await android.locator('#f-aisle').isVisible(), view !== 'urgent');
    await android.fill('#f-name', name);
    await android.click('#item-form button[type=submit]');
    await android.locator(`#view-${view} .label`, { hasText: name }).waitFor();
    if (shots) await android.screenshot({ path: `${shots}/add-${view}.png` });
  }
  step('add a new item from Items, Shopping and Urgent');

  // Urgent add-ons stay off Items and Shopping
  assert.equal(await android.locator('#items-list .label', { hasText: 'Batteries' }).count(), 0);
  assert.equal(await android.locator('#shopping-list .label', { hasText: 'Batteries' }).count(), 0);
  await android.locator('#urgent-list .row', { hasText: 'Batteries' }).locator('[data-unred]').click();
  await android.locator('#urgent-list .row', { hasText: 'Batteries' }).waitFor({ state: 'detached' });
  step('urgent add-on is only on Urgent and disappears once bought');

  // iPhone 6s in Safari, normal and with Display Zoom on
  for (const [width, height] of [[375, 553], [320, 454]]) {
    const small = await (await browser.newContext({ ...devices['iPhone SE'], viewport: { width, height } })).newPage();
    small.on('pageerror', (e) => { throw e; });
    await small.goto(URL);
    await small.fill('#passcode', 'test-pass');
    await small.click('#lock-form button');
    await small.locator('#items-list .row').first().waitFor();
    const fits = async (what) => {
      const w = await small.evaluate(() => Math.max(document.documentElement.scrollWidth, window.innerWidth));
      assert.equal(w, width, `${what} is wider than the screen`);
    };
    const inView = (sel) => small.evaluate((q) => {
      const r = document.querySelector(q).getBoundingClientRect();
      return r.width > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth;
    }, sel);
    await small.click('#edit-toggle');
    await fits('Items');
    await small.evaluate(() => window.scrollTo(0, 600));
    assert.ok(await inView('#search'), 'search stays at the top while scrolling');
    await small.fill('#search', 'milk');
    await small.waitForFunction(() => window.scrollY === 0);
    for (const view of ['shopping', 'urgent']) {
      await small.click(`.tabs [data-view=${view}]`);
      await fits(view);
    }
    const tiny = await small.evaluate(() => [...document.querySelectorAll('input:not([type=checkbox]), select, textarea')]
      .filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id));
    assert.deepEqual(tiny, [], 'boxes under 16px make an iPhone zoom in');
    await small.click('#fab-record');
    await small.locator('#rec-stop:enabled').waitFor();
    assert.ok((await inView('#rec-cancel')) && (await inView('#rec-stop')), 'recording buttons are on screen');
    await small.click('#rec-cancel');
    await small.context().close();
  }
  step('iPhone 6s: nothing off the side, search frozen, buttons on screen');

  console.log('\nAll end-to-end checks passed.');
} finally {
  await browser.close();
  server.kill();
}
