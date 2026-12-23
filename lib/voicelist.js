// Voice list: Simcha says a shopping list in the app and it's texted to Natanel via Twilio.
// Needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM and SMS_TO on the server.
// The recipient is fixed on the server, so the app can't be used to text anyone else.
import { HttpError } from './http.js';

const MAX_SMS = 1500; // Twilio refuses more than 1600 characters

// "Milk, eggs, and two pitas." -> ['Milk', 'Eggs', 'Two pitas']
// "and" on its own doesn't split, so "mac and cheese" and "salt and pepper" stay whole.
export function splitList(text) {
  return String(text ?? '')
    .split(/[\n;،]+|,(?!\d)|[.!?]+(?=\s|$)/)
    .map((s) => s.trim().replace(/^(?:[-•*]\s*|and\s+|וגם\s+)+/i, '').trim())
    .filter(Boolean)
    .map((s) => s[0].toUpperCase() + s.slice(1));
}

export function listMessage(text) {
  const lines = splitList(text).map((i) => `- ${i}`);
  if (!lines.length) throw new HttpError(400, 'The list is empty');
  const message = `Shopping list from Simcha:\n${lines.join('\n')}`;
  if (message.length > MAX_SMS) throw new HttpError(413, 'That list is too long for one text. Send it in two parts');
  return message;
}

export async function sendVoiceList({ text }, fetchFn = fetch) {
  const message = listMessage(text);
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_FROM: from, SMS_TO: to } = process.env;
  if (!sid || !token || !from || !to) throw new HttpError(503, 'Texting isn’t set up yet');

  let res;
  try {
    res = await fetchFn(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` },
      body: new URLSearchParams({ To: to, From: from, Body: message }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    console.error('Twilio request failed:', e.message);
    throw new HttpError(502, 'Couldn’t reach the texting service');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`Twilio error ${data.code ?? res.status}: ${data.message ?? ''}`);
    throw new HttpError(502, `The text was refused (Twilio error ${data.code ?? res.status})`);
  }
  return { message };
}
