import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { useMemoryDb } from '../lib/db.js';
import { listItems, updateItems, addItem, deleteItem, readItemsFile } from '../lib/store.js';
import { parseItems } from '../lib/parse.js';
import { guessAisle, AISLES } from '../lib/aisles.js';
import { homeGroups, shoppingSections, urgentItems } from '../public/lists.js';
import { normalizeIsraeliNumber, urgentMessage, smsLink, splitList, listMessage } from '../public/sms.js';

process.env.ITEMS_FILE = new URL('./fixture-items.txt', import.meta.url).pathname;
before(() => useMemoryDb());

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const byName = (items, name) => items.find((i) => i.name === name);
const names = (items) => items.map((i) => i.name);

test('parser keeps file order and headings', () => {
  const items = parseItems('Fruit:\n- Apples\n* בננות\n\n## Dairy\n1. Milk\nCheese\n# a comment\n');
  assert.deepEqual(items.map((i) => [i.homeGroup, i.name]), [
    ['Fruit', 'Apples'], ['Fruit', 'בננות'], ['Dairy', 'Milk'], ['Dairy', 'Cheese'],
  ]);
  assert.ok(items.every((it, i) => i === 0 || it.homeOrder > items[i - 1].homeOrder));
});

test("parser reads Simcha's •Heading; style", () => {
  const items = parseItems('•Milk;\n🥛 1%\n\n•Egg\n\n•Tin Can;\nCrushed tomatoes\n\nToilet Paper\n•Other\nPita');
  assert.deepEqual(items.map((i) => [i.homeGroup, i.name, i.aisle]), [
    ['Milk', '🥛 1%', 'Dairy & Eggs'],
    ['Egg', 'Egg', 'Dairy & Eggs'],
    ['Tin Can', 'Crushed tomatoes', 'Canned Goods'],
    ['Tin Can', 'Toilet Paper', 'Canned Goods'],
    ['Other', 'Pita', 'Bread & Bakery'],
  ]);
});

test('real items.txt parses: 105 items, 17 groups', () => {
  const items = parseItems(fs.readFileSync(new URL('../items.txt', import.meta.url), 'utf8'));
  assert.equal(items.length, 105);
  assert.equal(new Set(items.map((i) => i.homeGroup)).size, 17);
});

test('aisle guesses', () => {
  assert.equal(guessAisle('Frozen peas'), 'Frozen Vegetables & Fruit');
  assert.equal(guessAisle('Canned tuna'), 'Canned Goods');
  assert.equal(guessAisle('Watermelon'), 'Fruit & Vegetables');
  assert.equal(guessAisle('Tivol schnitzel'), 'Meat, Chicken & Fish');
  assert.equal(guessAisle('חלב'), 'Dairy & Eggs');
  assert.equal(guessAisle('Something odd'), 'Other');
});

test('database is seeded from items.txt on first run', async () => {
  const items = await listItems();
  assert.deepEqual(names(items), names(parseItems(readItemsFile())));
});

test('ticking both boxes on one item, independently', async () => {
  const milk = byName(await listItems(), 'Milk');
  await updateItems(milk.id, { yellow: true });
  await updateItems(milk.id, { red: true });
  let m = byName(await listItems(), 'Milk');
  assert.equal(m.yellow, true);
  assert.equal(m.red, true);
  assert.ok(m.redAddedAt);
  await updateItems(milk.id, { yellow: false });
  m = byName(await listItems(), 'Milk');
  assert.equal(m.yellow, false);
  assert.equal(m.red, true, 'unticking yellow leaves red alone');
  await updateItems(milk.id, { red: false });
  m = byName(await listItems(), 'Milk');
  assert.equal(m.red, false);
  assert.equal(m.redAddedAt, null);
});

test('Item List order never changes when ticking', async () => {
  const before = names(homeGroups(await listItems()).flatMap((g) => g.items));
  const items = await listItems();
  await updateItems([items[5].id, items[0].id, items[20].id], { yellow: true });
  await updateItems([items[3].id, items[12].id], { red: true });
  await updateItems(items[5].id, { bought: true });
  const after = names(homeGroups(await listItems()).flatMap((g) => g.items));
  assert.deepEqual(after, before);
  await updateItems(items.map((i) => i.id), { yellow: false, red: false });
});

test('shopping list groups by aisle in walking order, empty aisles hidden', async () => {
  const items = await listItems();
  const pick = ['Canned tuna', 'Milk', 'Tomatoes', 'Frozen peas', 'Bread', 'Orange juice', 'Cornflakes', 'Chicken breast'];
  await updateItems(pick.map((n) => byName(items, n).id), { yellow: true });
  const sections = shoppingSections(await listItems(), AISLES);
  assert.deepEqual(sections.map((s) => s.aisle), [
    'Fruit & Vegetables', 'Drinks', 'Bread & Bakery', 'Meat, Chicken & Fish',
    'Frozen Vegetables & Fruit', 'Dairy & Eggs', 'Cereals', 'Canned Goods',
  ]);
  assert.equal(sections.flatMap((s) => s.items).length, pick.length);
});

test('Finish shop clears only struck-through items', async () => {
  let items = await listItems();
  const [a, b] = ['Milk', 'Bread'].map((n) => byName(items, n));
  await updateItems([a.id, b.id], { bought: true });
  items = await listItems();
  const done = items.filter((i) => i.yellow && i.bought);
  await updateItems(done.map((i) => i.id), { yellow: false });
  items = await listItems();
  assert.equal(byName(items, 'Milk').yellow, false);
  assert.equal(byName(items, 'Milk').bought, false);
  assert.equal(byName(items, 'Tomatoes').yellow, true, 'not-bought items stay on the list');
  await updateItems(items.map((i) => i.id), { yellow: false });
});

test('urgent list is oldest first, and re-ticking keeps no stale time', async () => {
  const items = await listItems();
  for (const n of ['Nappies', 'Milk', 'Bread']) {
    await updateItems(byName(items, n).id, { red: true });
    await sleep(5); // real taps are seconds apart; avoid same-millisecond ties
  }
  // re-sending red:true must not move Nappies to the end
  await updateItems(byName(items, 'Nappies').id, { red: true });
  assert.deepEqual(names(urgentItems(await listItems())), ['Nappies', 'Milk', 'Bread']);
  await updateItems(byName(items, 'Milk').id, { red: false }); // "Bought"
  await sleep(5);
  await updateItems(byName(items, 'Milk').id, { red: true }); // urgent again later -> goes last
  assert.deepEqual(names(urgentItems(await listItems())), ['Nappies', 'Bread', 'Milk']);
});

test('add, rename, delete keep the order', async () => {
  const before = names(await listItems());
  const added = await addItem({ name: 'Granola', homeGroup: 'Breakfast' });
  assert.equal(added.aisle, 'Cereals');
  let after = names(await listItems());
  const expected = [...before];
  expected.splice(before.indexOf('יוגורט') + 1, 0, 'Granola'); // end of Breakfast group
  assert.deepEqual(after, expected);

  await updateItems(added.id, { name: 'Granola (big)', aisle: 'Pantry' });
  const g = byName(await listItems(), 'Granola (big)');
  assert.equal(g.aisle, 'Pantry');

  await deleteItem(added.id);
  assert.deepEqual(names(await listItems()), before);

  const n = await addItem({ name: 'Batteries', homeGroup: 'Bits & bobs' });
  assert.equal(names(await listItems()).at(-1), 'Batteries');
  assert.equal(n.aisle, 'Other');
  await deleteItem(n.id);
  await assert.rejects(updateItems(1, { aisle: 'Nowhere' }), /Unknown aisle/);
});

test('Israeli phone numbers', () => {
  for (const s of ['054-1234567', '0541234567', '+972 54-123-4567', '+972541234567', '972541234567', '00972-54-1234567', '+972 054 1234567']) {
    assert.equal(normalizeIsraeliNumber(s), '+972541234567', s);
  }
  for (const s of ['', '12345', '054-12345', '+44 7700 900123', 'abc']) assert.equal(normalizeIsraeliNumber(s), null, s);
});

test('SMS link format for iPhone and Android', () => {
  const body = urgentMessage([{ name: 'Milk' }, { name: 'Nappies' }]);
  assert.equal(body, 'Urgent shopping:\n- Milk\n- Nappies');
  const enc = 'Urgent%20shopping%3A%0A-%20Milk%0A-%20Nappies';
  assert.equal(smsLink('+972541234567', body, true), `sms:+972541234567&body=${enc}`);
  assert.equal(smsLink('+972541234567', body, false), `sms:+972541234567?body=${enc}`);
  assert.match(smsLink('+972541234567', urgentMessage([{ name: 'חלב' }]), false), /%D7%97%D7%9C%D7%91/);
});

test('voice list is split into items', () => {
  assert.deepEqual(splitList('Milk, eggs, and two pitas. Mac and cheese'), ['Milk', 'Eggs', 'Two pitas', 'Mac and cheese']);
  assert.deepEqual(splitList('1.5 litres of cola, 1,000 grams rice'), ['1.5 litres of cola', '1,000 grams rice']);
  assert.deepEqual(splitList('חלב, ביצים\nלחם'), ['חלב', 'ביצים', 'לחם']);
  assert.equal(listMessage('milk, eggs'), 'Shopping list:\n- Milk\n- Eggs');
});
