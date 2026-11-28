import crypto from 'node:crypto';
import { listItems, updateItems, addItem, deleteItem, HttpError } from '../lib/store.js';
import { AISLES } from '../lib/aisles.js';

// Single endpoint:
//   GET    /api/items            -> { items, aisles }
//   POST   /api/items            { name, homeGroup, aisle? }      -> { item }
//   PATCH  /api/items            { id | ids, yellow?, red?, bought?, name?, aisle? } -> { items }
//   DELETE /api/items?id=123     -> { ok }
// Every request needs header  x-passcode: <HOUSEHOLD_PASSCODE>
export default async function handler(req, res) {
  try {
    checkPasscode(req);
    const url = new URL(req.url, 'http://x');
    switch (req.method) {
      case 'GET':
        return send(res, 200, { items: await listItems(), aisles: AISLES });
      case 'POST':
        return send(res, 201, { item: await addItem(await readBody(req)) });
      case 'PATCH': {
        const { id, ids, ...patch } = await readBody(req);
        return send(res, 200, { items: await updateItems(ids ?? id, patch) });
      }
      case 'DELETE':
        await deleteItem(url.searchParams.get('id'));
        return send(res, 200, { ok: true });
      default:
        return send(res, 405, { error: 'Method not allowed' });
    }
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message });
    console.error(e);
    return send(res, 500, { error: 'Server error' });
  }
}

function checkPasscode(req) {
  const expected = process.env.HOUSEHOLD_PASSCODE;
  if (!expected) throw new HttpError(500, 'HOUSEHOLD_PASSCODE is not set on the server');
  const given = String(req.headers['x-passcode'] ?? '');
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  if (!crypto.timingSafeEqual(a, b)) throw new HttpError(401, 'Wrong passcode');
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body; // Vercel pre-parses JSON
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  let raw = '';
  for await (const chunk of req) raw += chunk;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}
