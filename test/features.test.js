import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { useMemoryDb } from '../lib/db.js';
import { listItems, renameGroup, moveGroup, deleteGroup, moveItemToGroup, addItem } from '../lib/store.js';
import { addFeedback, listFeedback, getAudio, deleteFeedback, transcribeAudio, setFeedbackStatus, transcribeOnly } from '../lib/feedback.js';
import { checkPasscode, hasReportToken } from '../lib/http.js';
import feedbackHandler from '../api/feedback.js';
import itemsHandler from '../api/items.js';
import { homeGroups } from '../public/lists.js';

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

async function call(handler, method, url, headers = {}) {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await handler({ method, url, headers, body: {} }, res);
  return { status: res.statusCode, body: JSON.parse(res.body || '{}') };
}

test('report token only unlocks reading/marking feedback', async () => {
  process.env.HOUSEHOLD_PASSCODE = 'secret';
  process.env.REPORT_TOKEN = 'rt-123';
  const t = { 'x-report-token': 'rt-123' };
  assert.ok(hasReportToken({ headers: t }));
  assert.equal((await call(feedbackHandler, 'GET', '/api/feedback?status=new', t)).status, 200);
  assert.equal((await call(feedbackHandler, 'GET', '/api/feedback', t)).status, 401, 'full list needs passcode');
  assert.equal((await call(feedbackHandler, 'DELETE', '/api/feedback?id=1', t)).status, 401);
  assert.equal((await call(itemsHandler, 'GET', '/api/items', t)).status, 401, 'shopping list needs passcode');
  assert.equal((await call(feedbackHandler, 'GET', '/api/feedback?status=new', { 'x-report-token': 'wrong' })).status, 401);
  delete process.env.REPORT_TOKEN;
  assert.equal((await call(feedbackHandler, 'GET', '/api/feedback?status=new', t)).status, 401, 'no token configured = off');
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
