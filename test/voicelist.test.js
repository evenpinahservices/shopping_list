import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { splitList, listMessage, sendVoiceList } from '../lib/voicelist.js';

const ENV = { TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'secret', TWILIO_FROM: '+12295550100', SMS_TO: '+972541234567' };
beforeEach(() => Object.assign(process.env, ENV));

test('spoken list is split into items', () => {
  assert.deepEqual(splitList('Milk, eggs, and two pitas. Mac and cheese'), ['Milk', 'Eggs', 'Two pitas', 'Mac and cheese']);
  assert.deepEqual(splitList('1.5 litres of cola, 1,000 grams rice'), ['1.5 litres of cola', '1,000 grams rice']);
  assert.deepEqual(splitList('חלב, ביצים\nלחם'), ['חלב', 'ביצים', 'לחם']);
  assert.throws(() => listMessage(' , . '), /empty/);
  assert.throws(() => listMessage('x'.repeat(2000)), /too long/);
});

test('texts the list to the fixed number', async () => {
  let call;
  const res = await sendVoiceList({ text: 'milk, eggs', to: '+15550000000' }, async (url, opts) => {
    call = { url, opts };
    return new Response('{"sid":"SM1"}', { status: 201 });
  });
  assert.equal(res.message, 'Shopping list from Simcha:\n- Milk\n- Eggs');
  assert.match(call.url, /Accounts\/ACtest\/Messages\.json$/);
  assert.equal(call.opts.body.get('To'), ENV.SMS_TO, 'the app cannot choose who is texted');
  assert.equal(call.opts.body.get('Body'), res.message);
});

test('failures are reported, never shown as sent', async () => {
  const refused = async () => new Response('{"code":21408,"message":"no permission"}', { status: 400 });
  await assert.rejects(sendVoiceList({ text: 'milk' }, refused), /21408/);
  await assert.rejects(sendVoiceList({ text: 'milk' }, async () => { throw new Error('down'); }), /reach/);
  delete process.env.SMS_TO;
  await assert.rejects(sendVoiceList({ text: 'milk' }, refused), /set up/);
});
