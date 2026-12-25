import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { useMemoryDb } from '../lib/db.js';
import { listItems, renameGroup, moveGroup, deleteGroup, moveItemToGroup, addItem, deleteItem, updateItems } from '../lib/store.js';
import { addFeedback, listFeedback, getAudio, deleteFeedback, transcribeAudio, setFeedbackStatus, transcribeOnly, describeDevice } from '../lib/feedback.js';
import { AISLES } from '../lib/aisles.js';
import { checkPasscode } from '../lib/http.js';
import { homeGroups, shoppingSections, urgentItems } from '../public/lists.js';

process.env.ITEMS_FILE = new URL('./fixture-items.txt', import.meta.url).pathname;
before(() => useMemoryDb());

const groupNames = async () => homeGroups(await listItems()).map((g) => g.name);
const namesIn = async (group) => (await listItems()).filter((i) => i.homeGroup === group).map((i) => i.name);

test('rename a category keeps its items and position', async () => {
  const before = await groupNames();
  const items = await namesIn('Snacks');
  await renameGroup('Snacks', 'Nosh 🍫');
  const after = await groupNames();
  assert.deepEqual(after, before.map((g) => (g === 'Snacks' ? 'Nosh 🍫' : g)));
  assert.deepEqual(await namesIn('Nosh 🍫'), items);
  await assert.rejects(renameGroup('Nosh 🍫', 'Drinks'), /already a category/);
  await renameGroup('Nosh 🍫', 'Snacks');
});

test('move a category up and down', async () => {
  const start = await groupNames(); // Breakfast, Lunch & Dinner, Snacks, Drinks, House
  const allBefore = (await listItems()).map((i) => i.name);
  await moveGroup('Drinks', 'up');
  assert.deepEqual(await groupNames(), ['Breakfast', 'Lunch & Dinner', 'Drinks', 'Snacks', 'House']);
  assert.deepEqual(await namesIn('Drinks'), ['Orange juice', 'Mineral water', 'קולה'], 'order inside kept');
  await moveGroup('Breakfast', 'up'); // already first: no change
  await moveGroup('Drinks', 'down');
  assert.deepEqual(await groupNames(), start);
  assert.deepEqual((await listItems()).map((i) => i.name), allBefore);
});

test('move an item to another category, and add a new category', async () => {
  const milk = (await listItems()).find((i) => i.name === 'Milk');
  await moveItemToGroup(milk.id, 'Drinks');
  assert.deepEqual((await namesIn('Drinks')).at(-1), 'Milk');
  await moveItemToGroup(milk.id, 'Breakfast');
  assert.equal((await namesIn('Breakfast')).at(-1), 'Milk');

  await addItem({ name: 'Batteries', homeGroup: 'Bits & bobs' });
  assert.equal((await groupNames()).at(-1), 'Bits & bobs');
  await deleteGroup('Bits & bobs');
  assert.ok(!(await groupNames()).includes('Bits & bobs'));
});

test('add a new item straight onto the shopping or urgent list', async () => {
  const doritos = await addItem({ name: 'Doritos', homeGroup: 'Snacks', yellow: true });
  assert.equal(doritos.yellow, true);
  assert.equal(doritos.red, false);
  assert.equal(doritos.redAddedAt, null);
  assert.equal((await namesIn('Snacks')).at(-1), 'Doritos', 'also kept on Items for next time');

  const nappies = await addItem({ name: 'Nappies', homeGroup: 'House', red: true });
  assert.equal(nappies.red, true);
  assert.equal(nappies.yellow, false);
  assert.ok(nappies.redAddedAt, 'urgent time is set so it sorts with the others');

  const plain = await addItem({ name: 'Foil', homeGroup: 'House' });
  assert.equal(plain.yellow, false);
  assert.equal(plain.red, false);
  await assert.rejects(addItem({ name: 'X', homeGroup: 'House', red: 'yes' }), /true or false/);

  for (const it of [doritos, nappies, plain]) await deleteItem(it.id);
});

test('an item typed on Urgent stays only on Urgent, and is gone once bought', async () => {
  const before = await groupNames();
  const it = await addItem({ name: 'Birthday candles', urgentOnly: true });
  assert.equal(it.urgentOnly, true);
  const items = await listItems();
  assert.deepEqual(urgentItems(items).map((i) => i.name), ['Birthday candles']);
  assert.deepEqual(await groupNames(), before, 'no category on Items');
  assert.ok(!homeGroups(items).some((g) => g.items.some((i) => i.id === it.id)));
  assert.ok(!shoppingSections(items, AISLES).some((s) => s.items.some((i) => i.id === it.id)));

  await moveGroup(before[1], 'up'); // category changes leave it alone
  await moveGroup(before[1], 'down');
  assert.deepEqual(await groupNames(), before);
  const milk = items.find((i) => i.name === 'Milk');
  await updateItems([it.id, milk.id], { red: false });
  const after = await listItems();
  assert.ok(!after.some((i) => i.id === it.id), 'deleted once bought');
  assert.ok(after.some((i) => i.id === milk.id), 'normal items are kept');
});

test('feedback: voice note is stored and transcribed', async () => {
  const audio = Buffer.from('fake audio bytes').toString('base64');
  const note = await addFeedback({ audio, mime: 'audio/mp4', author: 'Simcha' }, async (buf, mime) => {
    assert.equal(buf.toString(), 'fake audio bytes');
    assert.equal(mime, 'audio/mp4');
    return 'The milk should be in dairy';
  });
  assert.equal(note.transcript, 'The milk should be in dairy');
  assert.equal(note.status, 'new');
  assert.equal(note.hasAudio, true);
  const { audio: back, mime } = await getAudio(note.id);
  assert.equal(back.toString(), 'fake audio bytes');
  assert.equal(mime, 'audio/mp4');
});

test('feedback: transcription failure still saves the note', async () => {
  delete process.env.OPENAI_API_KEY;
  const note = await addFeedback({ audio: Buffer.from('x').toString('base64'), mime: 'audio/webm' }, transcribeAudio);
  assert.equal(note.transcript, null);
  assert.match(note.transcribeError, /OPENAI_API_KEY/);
  const typed = await addFeedback({ text: 'Add a dark mode' });
  assert.equal(typed.hasAudio, false);
  await assert.rejects(addFeedback({}), /Record a voice note or type/);
  const list = await listFeedback();
  assert.equal(list[0].text, 'Add a dark mode', 'newest first');
  await deleteFeedback(typed.id);
  assert.equal((await listFeedback()).length, 2);
});

test('feedback: status changes for the report task', async () => {
  const fresh = await listFeedback('new');
  assert.ok(fresh.length >= 1);
  const updated = await setFeedbackStatus(fresh.map((n) => n.id), 'reported');
  assert.ok(updated.every((n) => n.status === 'reported'));
  assert.equal((await listFeedback('new')).length, 0);
  await assert.rejects(setFeedbackStatus([1], 'lost'), /status must be/);
});

test('passcode accepted as x-passcode or Bearer token', () => {
  process.env.HOUSEHOLD_PASSCODE = 'secret';
  checkPasscode({ headers: { 'x-passcode': 'secret' } });
  checkPasscode({ headers: { authorization: 'Bearer secret' } });
  assert.throws(() => checkPasscode({ headers: { authorization: 'Bearer nope' } }), /Wrong passcode/);
  assert.throws(() => checkPasscode({ headers: {} }), /No passcode sent/);
});

test('feedback: transcribe-only, then save edited text without transcribing again', async () => {
  const audio = Buffer.from('voice').toString('base64');
  const { text } = await transcribeOnly({ audio, mime: 'audio/mp4' }, async () => 'move milk to dairy');
  assert.equal(text, 'move milk to dairy');
  const failed = await transcribeOnly({ audio, mime: 'audio/mp4' }, async () => { throw new Error('boom'); });
  assert.equal(failed.text, '');
  let calls = 0;
  const note = await addFeedback(
    { audio, mime: 'audio/mp4', transcript: text, text: 'Move milk to the dairy section please' },
    async () => { calls++; return 'x'; },
  );
  assert.equal(calls, 0, 'not transcribed twice');
  assert.equal(note.transcript, 'move milk to dairy');
  assert.equal(note.text, 'Move milk to the dairy section please');
});

test('device label from User-Agent', () => {
  assert.equal(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'), 'iPhone · Safari');
  assert.equal(describeDevice('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36'), 'Android · Pixel 7 · Chrome');
  assert.equal(describeDevice('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36'), 'Android · Chrome');
  assert.equal(describeDevice(''), 'Unknown device');
});
