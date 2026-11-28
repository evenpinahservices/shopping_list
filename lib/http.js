// Small helpers shared by the API endpoints.
import crypto from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Every request needs the household passcode, as header  x-passcode: <code>
// (the app) or  Authorization: Bearer <code>  (scripts, e.g. the daily report task).
export function checkPasscode(req) {
  const expected = process.env.HOUSEHOLD_PASSCODE;
  if (!expected) throw new HttpError(500, 'HOUSEHOLD_PASSCODE is not set on the server');
  const bearer = String(req.headers.authorization ?? '').match(/^Bearer\s+(.+)$/i)?.[1];
  const given = String(req.headers['x-passcode'] ?? bearer ?? '');
  if (!given) throw new HttpError(401, 'No passcode sent');
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  if (!crypto.timingSafeEqual(a, b)) throw new HttpError(401, 'Wrong passcode');
}

export async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body; // Vercel pre-parses JSON
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  let raw = '';
  for await (const chunk of req) raw += chunk;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

export function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

// A limited key for the daily report task (REPORT_TOKEN), sent as header  x-report-token.
// It only unlocks what canUseReportToken(req, url) allows, never the shopping list.
export function hasReportToken(req) {
  const expected = process.env.REPORT_TOKEN;
  const given = String(req.headers['x-report-token'] ?? '');
  if (!expected || !given) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

// Wraps a handler with passcode check + error handling.
export function endpoint(fn, { canUseReportToken } = {}) {
  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (!(canUseReportToken?.(req, url) && hasReportToken(req))) checkPasscode(req);
      await fn(req, res, url);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      return send(res, 500, { error: 'Server error' });
    }
  };
}
