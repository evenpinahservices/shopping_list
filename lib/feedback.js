// Feedback notes (bugs / ideas), recorded as voice notes or typed in the app.
// status: 'new' -> 'reported' (copied into feedback/REPORT.md by the scheduled task) -> 'done' (fixed)
import { getQuery } from './db.js';
import { HttpError } from './http.js';

const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // ~10+ minutes of compressed speech; Vercel's body limit is 4.5MB
const COLS = `id, created_at AS "createdAt", author, device, text, transcript, transcribe_error AS "transcribeError",
  status, audio IS NOT NULL AS "hasAudio", audio_mime AS "audioMime"`;

let ready;
function ensureTable() {
  ready ??= (async () => {
    const q = await getQuery();
    await q(`CREATE TABLE IF NOT EXISTS feedback (
      id SERIAL PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      author TEXT,
      text TEXT,
      audio BYTEA,
      audio_mime TEXT,
      transcript TEXT,
      transcribe_error TEXT,
      status TEXT NOT NULL DEFAULT 'new',
      reported_at TIMESTAMPTZ,
      done_at TIMESTAMPTZ
    )`);
    await q(`ALTER TABLE feedback ADD COLUMN IF NOT EXISTS device TEXT`);
  })().catch((e) => {
    ready = undefined;
    throw e;
  });
  return ready;
}

export async function listFeedback(status) {
  await ensureTable();
  const q = await getQuery();
  if (status) return q(`SELECT ${COLS} FROM feedback WHERE status = $1 ORDER BY id`, [status]);
  return q(`SELECT ${COLS} FROM feedback ORDER BY id DESC LIMIT 50`);
}

const STATUSES = ['new', 'reported', 'done'];

// Used by the daily report task (-> 'reported') and when issues get fixed (-> 'done').
export async function setFeedbackStatus(ids, status) {
  await ensureTable();
  const q = await getQuery();
  if (!STATUSES.includes(status)) throw new HttpError(400, `status must be one of ${STATUSES.join(', ')}`);
  ids = [].concat(ids ?? []).map(Number).filter(Number.isInteger);
  if (!ids.length) throw new HttpError(400, 'No note ids given');
  return q(
    `UPDATE feedback SET status = $2,
       reported_at = CASE WHEN $2 = 'reported' THEN now() ELSE reported_at END,
       done_at = CASE WHEN $2 = 'done' THEN now() ELSE done_at END
     WHERE id = ANY($1::int[]) RETURNING ${COLS}`,
    [ids, status],
  );
}

export async function getAudio(id) {
  await ensureTable();
  const q = await getQuery();
  const [row] = await q(`SELECT audio, audio_mime AS mime FROM feedback WHERE id = $1`, [Number(id)]);
  if (!row?.audio) throw new HttpError(404, 'No audio');
  return { audio: Buffer.from(row.audio), mime: row.mime || 'application/octet-stream' };
}

function decodeAudio(audio) {
  const buf = Buffer.from(String(audio), 'base64');
  if (!buf.length) throw new HttpError(400, 'Empty recording');
  if (buf.length > MAX_AUDIO_BYTES) throw new HttpError(413, 'Recording is too long');
  return buf;
}

// Transcribe without saving (for the edit-before-send screen).
// kind 'list' = a spoken shopping list, anything else = feedback.
export async function transcribeOnly({ audio, mime, kind }, transcribe = transcribeAudio) {
  const buf = decodeAudio(audio);
  try {
    return { text: await transcribe(buf, String(mime || 'audio/webm'), kind) };
  } catch (e) {
    return { text: '', error: String(e.message || e).slice(0, 300) };
  }
}

// `transcript` may come from the client (already transcribed on the review screen),
// so the audio isn't sent to OpenAI twice. `text` is what the person typed or edited.
// Short, readable device label from the browser's User-Agent, e.g. "iPhone · Safari".
export function describeDevice(ua = '') {
  ua = String(ua);
  let device = 'Unknown device';
  if (/iPhone/.test(ua)) device = 'iPhone';
  else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile/.test(ua))) device = 'iPad';
  else if (/Android/.test(ua)) {
    const model = ua.match(/Android [\d.]+; (?:[a-z]{2}-[a-z]{2}; )?([^;)]+?)(?: Build|\))/i)?.[1]?.trim();
    device = model && model !== 'K' ? `Android · ${model}` : 'Android';
  } else if (/Macintosh/.test(ua)) device = 'Mac';
  else if (/Windows/.test(ua)) device = 'Windows';
  else if (/Linux/.test(ua)) device = 'Linux';
  const browser = /EdgA?\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [device, browser].filter(Boolean).join(' · ');
}

export async function addFeedback({ audio, mime, text, author, transcript: given, device }, transcribe = transcribeAudio) {
  await ensureTable();
  const q = await getQuery();
  text = String(text ?? '').trim().slice(0, 5000) || null;
  author = String(author ?? '').trim().slice(0, 60) || null;
  let buf = null;
  if (audio) {
    buf = decodeAudio(audio);
    mime = String(mime || 'audio/webm').slice(0, 100);
  }
  if (!buf && !text) throw new HttpError(400, 'Record a voice note or type something');

  let transcript = given === undefined ? null : String(given).trim().slice(0, 10000) || null;
  let transcribeError = null;
  if (buf && given === undefined) {
    try {
      transcript = await transcribe(buf, mime);
    } catch (e) {
      transcribeError = String(e.message || e).slice(0, 500);
    }
  }
  const [note] = await q(
    `INSERT INTO feedback (author, device, text, audio, audio_mime, transcript, transcribe_error)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLS}`,
    [author, device ? String(device).slice(0, 120) : null, text, buf, buf ? mime : null, transcript, transcribeError],
  );
  return note;
}

export async function deleteFeedback(id) {
  await ensureTable();
  const q = await getQuery();
  const rows = await q(`DELETE FROM feedback WHERE id = $1 RETURNING id`, [Number(id)]);
  if (!rows.length) throw new HttpError(404, 'Note not found');
}

// Speech-to-text via OpenAI (English and Hebrew). Needs OPENAI_API_KEY on the server.
// Without a key the note is still saved with its audio; the report says it wasn't transcribed.
const PROMPTS = {
  list: 'A family shopping list, items separated by commas. May be in English or Hebrew.',
  feedback: 'Feedback about a family shopping list app. May be in English or Hebrew.',
};

export async function transcribeAudio(buf, mime, kind) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('Not transcribed: OPENAI_API_KEY is not set');
  const ext = mime.includes('mp4') ? 'mp4' : mime.includes('ogg') ? 'ogg' : mime.includes('wav') ? 'wav' : 'webm';
  const form = new FormData();
  form.append('file', new Blob([buf], { type: mime.split(';')[0] }), `note.${ext}`);
  form.append('model', process.env.TRANSCRIBE_MODEL || 'whisper-1');
  form.append('prompt', PROMPTS[kind === 'list' ? 'list' : 'feedback']);
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Transcription failed (${res.status}): ${data.error?.message || 'unknown error'}`);
  return String(data.text || '').trim();
}
