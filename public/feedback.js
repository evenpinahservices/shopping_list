// Feedback: a floating mic button records a voice note with a live, voice-reactive overlay.
// "Type instead" opens a sheet for typed notes and the list of sent notes.
const $ = (sel) => document.querySelector(sel);
const MAX_SECONDS = 180;
const BARS = 28;
const STATUS = { new: 'New', reported: 'In report', done: 'Done ✓' };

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

const overlay = $('#rec-overlay');
const orb = overlay.querySelector('.rec-orb');
const wave = $('#rec-wave');
wave.innerHTML = '<i></i>'.repeat(BARS);
const bars = [...wave.children];

let rec = null; // { stream, recorder, chunks, ctx, analyser, startedAt, raf, timer, mime }

function setMsg(text) {
  $('#rec-msg').textContent = text;
}

async function startRecording() {
  if (rec) return;
  overlay.className = 'rec-overlay';
  overlay.hidden = false;
  $('#rec-time').textContent = '0:00';
  setMsg('Tell us what to fix or add');
  $('#rec-send').disabled = true;
  bars.forEach((b) => (b.style.height = '4px'));

  const mime = pickMime();
  if (!navigator.mediaDevices?.getUserMedia || mime === null) {
    setMsg('Recording isn’t supported here. Tap “Type instead”.');
    return;
  }
  // The AudioContext must be created inside the tap (iPhone rule), before any await.
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = AC ? new AC() : null;

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    ctx?.close();
    setMsg('Microphone access was refused. Allow it in Settings, or tap “Type instead”.');
    return;
  }
  if (overlay.hidden) {
    // Cancelled while the permission prompt was open.
    stream.getTracks().forEach((t) => t.stop());
    ctx?.close();
    return;
  }

  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  rec = { stream, recorder, chunks: [], ctx, startedAt: Date.now(), mime: recorder.mimeType || mime || 'audio/webm' };
  recorder.ondataavailable = (e) => e.data.size && rec?.chunks.push(e.data);
  recorder.start(250);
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
    if (sec >= MAX_SECONDS) sendRecording();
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
    // shift bars left, newest on the right
    for (let i = 0; i < BARS - 1; i++) bars[i].style.height = bars[i + 1].style.height;
    bars[BARS - 1].style.height = `${Math.max(4, Math.round(level * 46))}px`;
  }
  rec.raf = requestAnimationFrame(animate);
}

function stopStream() {
  if (!rec) return null;
  cancelAnimationFrame(rec.raf);
  clearInterval(rec.timer);
  const done = new Promise((resolve) => {
    if (rec.recorder.state === 'inactive') return resolve();
    rec.recorder.onstop = () => resolve();
    rec.recorder.stop();
  });
  const current = rec;
  rec = null;
  return done.then(() => {
    current.stream.getTracks().forEach((t) => t.stop());
    current.ctx?.close();
    return { blob: new Blob(current.chunks, { type: current.mime }), mime: current.mime, seconds: (Date.now() - current.startedAt) / 1000 };
  });
}

function closeOverlay() {
  overlay.hidden = true;
  orb.style.setProperty('--level', 0);
}

async function cancelRecording() {
  await stopStream();
  closeOverlay();
}

async function sendRecording() {
  if (!rec) return;
  const result = await stopStream();
  if (result.seconds < 1 || !result.blob.size) {
    setMsg('That was too short. Hold on and try again.');
    setTimeout(closeOverlay, 1400);
    return;
  }
  overlay.classList.add('sending');
  $('#rec-send').disabled = true;
  setMsg('Sending…');
  try {
    const { note } = await api('POST', {
      audio: await blobToBase64(result.blob),
      mime: result.mime,
      author: localStorage.getItem('feedbackAuthor') || '',
    });
    overlay.classList.remove('sending');
    overlay.classList.add('sent');
    setMsg(note.transcript ? `Sent ✓ “${note.transcript.slice(0, 120)}${note.transcript.length > 120 ? '…' : ''}”` : 'Sent ✓ Thank you!');
    setTimeout(closeOverlay, note.transcript ? 2600 : 1500);
  } catch (e) {
    overlay.classList.remove('sending');
    setMsg(`Couldn’t send: ${e.message}`);
    setTimeout(closeOverlay, 2600);
  }
}

$('#fab-record').addEventListener('click', startRecording);
$('#rec-cancel').addEventListener('click', cancelRecording);
$('#rec-send').addEventListener('click', sendRecording);
$('#rec-type').addEventListener('click', async () => {
  await cancelRecording();
  openSheet();
});

// ---------- Typed notes + history sheet ----------

const dlg = $('#feedback-dialog');

function openSheet() {
  $('#fb-text').value = '';
  $('#fb-error').textContent = '';
  $('#fb-author').value = localStorage.getItem('feedbackAuthor') || '';
  dlg.showModal();
  loadNotes();
}

async function loadNotes() {
  try {
    const { notes } = await api('GET');
    $('#fb-notes').innerHTML = notes.length
      ? notes
          .map((n) => {
            const when = new Date(n.createdAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
            const body =
              [n.transcript, n.text].filter(Boolean).map((t) => `<p dir="auto">${esc(t)}</p>`).join('') ||
              (n.hasAudio ? `<p class="muted">Voice note (not transcribed yet)</p>` : '');
            return `
          <div class="note" data-id="${n.id}">
            <div class="note-head"><span>${esc(when)}${n.author ? ` · ${esc(n.author)}` : ''}</span><span class="status ${esc(n.status)}">${STATUS[n.status] ?? esc(n.status)}</span></div>
            ${body}
            ${n.hasAudio ? `<button type="button" class="link small" data-play="${n.id}">▶︎ Play recording</button>` : ''}
            ${n.status === 'new' ? `<button type="button" class="link small danger" data-del="${n.id}">Delete</button>` : ''}
          </div>`;
          })
          .join('')
      : '<p class="muted">Nothing sent yet.</p>';
  } catch (e) {
    $('#fb-notes').innerHTML = `<p class="error">${esc(e.message)}</p>`;
  }
}

$('#fb-close').addEventListener('click', () => dlg.close());

$('#feedback-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('#fb-text').value.trim();
  const author = $('#fb-author').value.trim();
  localStorage.setItem('feedbackAuthor', author);
  if (!text) {
    $('#fb-error').textContent = 'Type something first, or use the 🎙 button to record.';
    return;
  }
  const btn = $('#fb-send');
  btn.disabled = true;
  btn.textContent = 'Sending…';
  try {
    await api('POST', { text, author });
    $('#fb-text').value = '';
    $('#fb-error').textContent = '';
    await loadNotes();
  } catch (err) {
    $('#fb-error').textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Send';
  }
});

$('#fb-notes').addEventListener('click', async (e) => {
  const play = e.target.closest('[data-play]');
  const del = e.target.closest('[data-del]');
  if (play) {
    play.textContent = 'Loading…';
    const res = await fetch(`/api/feedback?audio=${play.dataset.play}`, { headers: { 'x-passcode': passcode() } });
    const audio = new Audio(URL.createObjectURL(await res.blob()));
    audio.onended = () => (play.textContent = '▶︎ Play recording');
    play.textContent = '■ Playing…';
    audio.play();
  }
  if (del && confirm('Delete this note?')) {
    await api('DELETE', null, `?id=${del.dataset.del}`);
    loadNotes();
  }
});
