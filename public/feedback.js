// Feedback: a floating mic button records a voice note with a live, voice-reactive overlay.
// If recording isn't possible, the same screen opens as a text box to type into.
// The same recorder also does the voice list (mode 'list'): speak, tap send, and the
// phone's Messages app opens with the list written, like the Urgent tab.
import { normalizeIsraeliNumber, smsLink, splitList, listMessage } from './sms.js';

const $ = (sel) => document.querySelector(sel);
const MAX_SECONDS = 180;
const BARS = 28;

const passcode = () => localStorage.getItem('passcode') || '';
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

async function api(method, body, query = '') {
  const res = await fetch(`/api/feedback${query}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-passcode': passcode() },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  // iPhone records mp4/aac; Chrome/Android record webm/opus.
  return ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((m) =>
    MediaRecorder.isTypeSupported(m),
  ) ?? '';
}

// ---------- Recording overlay ----------
// recording: live words under the bars  ->  stop  ->  review: edit the words  ->  send

const overlay = $('#rec-overlay');
const orb = overlay.querySelector('.rec-orb');
const wave = $('#rec-wave');
wave.innerHTML = '<i></i>'.repeat(BARS);
const bars = [...wave.children];
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

let mode = 'feedback'; // or 'list'
let attempt = 0; // bumps on every open/cancel, so a cancelled list is never sent
let rec = null; // active recording
let review = null; // { blob, mime, transcript, edited }
let speech = null; // live speech recognition
let liveFinal = '';
let liveInterim = '';

function setMsg(text) {
  $('#rec-msg').textContent = text;
}
function liveText() {
  return `${liveFinal} ${liveInterim}`.replace(/\s+/g, ' ').trim();
}

// Live words via the phone's own speech recognition (iPhone Safari, Android Chrome).
// If it isn't available the words still come from OpenAI after stopping.
function startLiveWords() {
  liveFinal = '';
  liveInterim = '';
  $('#rec-live').textContent = '';
  if (!SpeechRec) return;
  try {
    speech = new SpeechRec();
    speech.continuous = true;
    speech.interimResults = true;
    speech.lang = navigator.language || 'en-US';
    speech.onresult = (e) => {
      liveInterim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) liveFinal += ` ${t}`;
        else liveInterim += ` ${t}`;
      }
      $('#rec-live').textContent = liveText();
      if (liveText()) setMsg('');
    };
    speech.onend = () => {
      // Some phones stop listening after a pause; keep going while recording.
      if (rec && speech) try { speech.start(); } catch {}
    };
    speech.onerror = () => {};
    speech.start();
  } catch {
    speech = null;
  }
}
function stopLiveWords() {
  const s = speech;
  speech = null;
  try { s?.stop(); } catch {}
}

async function startRecording(newMode) {
  if (rec || review || !overlay.hidden) return;
  mode = newMode;
  attempt++;
  const list = mode === 'list';
  $('#rec-review-label').textContent = list
    ? 'Check the list, with a comma between items'
    : 'Check the words and fix anything before sending';
  overlay.className = 'rec-overlay';
  overlay.hidden = false;
  $('#rec-time').textContent = '0:00';
  setMsg(list ? 'Say your shopping list, then tap send' : 'Tell us what to fix or add');
  $('#rec-review').hidden = true;
  $('#rec-stop').hidden = list;
  $('#rec-stop').disabled = true;
  $('#rec-send').hidden = !list; // a list sends in one tap, no review step
  $('#rec-send').disabled = true;
  bars.forEach((b) => (b.style.height = '4px'));

  const mime = pickMime();
  if (!navigator.mediaDevices?.getUserMedia || mime === null) {
    openTypeOnly('Recording isn’t available on this phone. Type your note instead.');
    return;
  }
  // Created inside the tap (iPhone rule), before any await.
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = AC ? new AC() : null;
  startLiveWords();

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    ctx?.close();
    stopLiveWords();
    openTypeOnly('No microphone access. Type your note instead (or allow the microphone in Settings).');
    return;
  }
  if (overlay.hidden) {
    // Cancelled while the permission prompt was open.
    stream.getTracks().forEach((t) => t.stop());
    ctx?.close();
    stopLiveWords();
    return;
  }

  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  rec = { stream, recorder, chunks: [], ctx, startedAt: Date.now(), mime: recorder.mimeType || mime || 'audio/webm' };
  recorder.ondataavailable = (e) => e.data.size && rec?.chunks.push(e.data);
  recorder.start(250);
  $('#rec-stop').disabled = false;
  $('#rec-send').disabled = false;

  if (ctx) {
    ctx.resume?.();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.6;
    ctx.createMediaStreamSource(stream).connect(analyser);
    rec.analyser = analyser;
  }
  animate();
  rec.timer = setInterval(() => {
    const sec = (Date.now() - rec.startedAt) / 1000;
    $('#rec-time').textContent = fmt(sec);
    if (sec >= MAX_SECONDS) (mode === 'list' ? stopAndSendList : stopAndReview)();
  }, 200);
}

// Live animation: the orb and rings swell with the voice, and the bars scroll like WhatsApp.
function animate() {
  if (!rec) return;
  let level = 0;
  if (rec.analyser) {
    const data = new Uint8Array(rec.analyser.fftSize);
    rec.analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += ((v - 128) / 128) ** 2;
    level = Math.min(1, Math.sqrt(sum / data.length) * 4.5);
  } else {
    level = 0.25 + 0.2 * Math.sin(Date.now() / 180); // fallback pulse
  }
  orb.style.setProperty('--level', level.toFixed(3));
  rec.frame = (rec.frame || 0) + 1;
  if (rec.frame % 3 === 0) {
    for (let i = 0; i < BARS - 1; i++) bars[i].style.height = bars[i + 1].style.height;
    bars[BARS - 1].style.height = `${Math.max(4, Math.round(level * 46))}px`;
  }
  rec.raf = requestAnimationFrame(animate);
}

function stopStream() {
  if (!rec) return Promise.resolve(null);
  cancelAnimationFrame(rec.raf);
  clearInterval(rec.timer);
  const current = rec;
  rec = null;
  stopLiveWords();
  const done = new Promise((resolve) => {
    if (current.recorder.state === 'inactive') return resolve();
    current.recorder.onstop = () => resolve();
    current.recorder.stop();
  });
  return done.then(() => {
    current.stream.getTracks().forEach((t) => t.stop());
    current.ctx?.close();
    return { blob: new Blob(current.chunks, { type: current.mime }), mime: current.mime, seconds: (Date.now() - current.startedAt) / 1000 };
  });
}

function closeOverlay() {
  overlay.hidden = true;
  review = null;
  orb.style.setProperty('--level', 0);
}

async function cancelRecording() {
  attempt++;
  await stopStream();
  closeOverlay();
}

// Stop recording and show the words for editing. OpenAI's (more accurate) transcript
// replaces the live words when it arrives, unless the person has started editing.
async function stopAndReview() {
  if (!rec) return;
  const result = await stopStream();
  if (!result || result.seconds < 1 || !result.blob.size) {
    setMsg('That was too short. Try again.');
    setTimeout(closeOverlay, 1400);
    return;
  }
  const live = liveText();
  review = { ...result, transcript: live || null, edited: false };
  overlay.classList.add('review');
  orb.style.setProperty('--level', 0);
  $('#rec-live').textContent = '';
  $('#rec-stop').hidden = true;
  $('#rec-send').hidden = false;
  $('#rec-send').disabled = false;
  setMsg('');
  $('#rec-review').hidden = false;
  const box = $('#rec-text');
  box.value = live;
  $('#rec-improving').hidden = false;

  const mine = review;
  try {
    const { text } = await api('POST', { audio: await blobToBase64(result.blob), mime: result.mime }, '?transcribe=1');
    if (review !== mine) return; // cancelled or sent meanwhile
    if (text) {
      mine.transcript = text;
      if (!mine.edited) box.value = text;
    }
  } catch {
    /* keep the live words */
  } finally {
    if (review === mine) $('#rec-improving').hidden = true;
  }
}

// Voice list: stop, turn it into words, and open it in Messages.
async function stopAndSendList() {
  if (!rec) return;
  const mine = attempt;
  $('#rec-send').disabled = true;
  setMsg('Writing your list…');
  const live = liveText();
  const result = await stopStream();
  if (attempt !== mine) return;
  if (!result || result.seconds < 1 || !result.blob.size) {
    setMsg('That was too short. Try again.');
    setTimeout(() => attempt === mine && closeOverlay(), 1400);
    return;
  }
  let text = live;
  try {
    const body = { audio: await blobToBase64(result.blob), mime: result.mime, kind: 'list' };
    text = (await api('POST', body, '?transcribe=1')).text || live;
  } catch {
    /* keep the live words */
  }
  if (attempt !== mine) return;
  if (!text) return openTypeOnly('Couldn’t make out the words. Type the list instead.');
  sendList(text);
}

// Open Messages with the list written, to the number saved on the Urgent tab (if there
// isn't one she picks who to send it to). The words stay on screen until Messages opens,
// because some phones only allow opening it straight from a tap on send.
function sendList(text) {
  if (!splitList(text).length) return openTypeOnly('Type the list first.');
  openTypeOnly('Messages didn’t open? Tap send again.', text);
  $('#rec-text').blur();
  const number = normalizeIsraeliNumber(localStorage.getItem('smsNumber')) ?? '';
  const href = smsLink(number, listMessage(text));
  window.lastSmsLink = href; // handy for testing
  window.location.href = href;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && mode === 'list' && review) closeOverlay(); // Messages opened
});

// No recording possible: same screen, just a text box.
function openTypeOnly(message, text = '') {
  review = { blob: null, mime: null, transcript: null, edited: true };
  overlay.classList.add('review');
  $('#rec-stop').hidden = true;
  $('#rec-send').hidden = false;
  $('#rec-send').disabled = false;
  $('#rec-review').hidden = false;
  $('#rec-improving').hidden = true;
  $('#rec-text').value = text;
  $('#rec-live').textContent = '';
  setMsg(message);
  $('#rec-text').focus();
}

// Show the tick, close straight away, and upload in the background.
// If the upload fails, a message pops up for a few seconds.
function sendReview() {
  if (mode === 'list' && rec) return stopAndSendList();
  if (!review) return;
  const current = review;
  const text = $('#rec-text').value.trim();
  if (!current.blob && !text) {
    $('#rec-text').focus();
    return;
  }
  if (mode === 'list') return sendList(text);
  review = null;
  overlay.classList.add('sent');
  $('#rec-send').disabled = true;
  $('#rec-text').blur();
  setMsg('Thanks for the feedback! 💛');
  setTimeout(closeOverlay, 1800);
  upload(current, text);
}

async function upload(current, text) {
  try {
    const body = { text, author: localStorage.getItem('feedbackAuthor') || '' };
    if (current.blob) {
      Object.assign(body, { audio: await blobToBase64(current.blob), mime: current.mime, transcript: current.transcript ?? '' });
    }
    await api('POST', body);
  } catch (e) {
    popup(`Your note didn’t send (${e.message}). Please try again.`);
  }
}

let popupTimer;
function popup(message) {
  const t = $('#toast');
  t.textContent = message;
  t.classList.add('error');
  t.hidden = false;
  clearTimeout(popupTimer);
  popupTimer = setTimeout(() => {
    t.hidden = true;
    t.classList.remove('error');
  }, 4500);
}

$('#fab-record').addEventListener('click', () => startRecording('feedback'));
document.querySelectorAll('[data-voice-list]').forEach((b) => b.addEventListener('click', () => startRecording('list')));
$('#rec-cancel').addEventListener('click', cancelRecording);
$('#rec-stop').addEventListener('click', stopAndReview);
$('#rec-send').addEventListener('click', sendReview);
$('#rec-text').addEventListener('input', () => review && (review.edited = true));
