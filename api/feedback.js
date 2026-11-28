import { listFeedback, getAudio, addFeedback, deleteFeedback, setFeedbackStatus, transcribeOnly } from '../lib/feedback.js';
import { endpoint, readBody, send } from '../lib/http.js';

//   GET    /api/feedback            -> { notes }   (latest 50, without audio)
//   GET    /api/feedback?status=new -> { notes }   (all notes with that status, oldest first)
//   GET    /api/feedback?audio=12   -> the recording (audio bytes)
//   PATCH  /api/feedback            { ids: [..], status: 'reported' | 'done' | 'new' } -> { notes }
//   POST   /api/feedback            { audio?: base64, mime?, text?, author?, transcript? } -> { note }
//   POST   /api/feedback?transcribe=1  { audio: base64, mime } -> { text, error? }   (nothing saved)
//   DELETE /api/feedback?id=12      -> { ok }
// The daily report task uses header  x-report-token: <REPORT_TOKEN>  instead of the passcode,
// which only allows  GET ?status=...  and  PATCH (status changes).
export default endpoint(async (req, res, url) => {
  switch (req.method) {
    case 'GET': {
      const audioId = url.searchParams.get('audio');
      if (audioId) {
        const { audio, mime } = await getAudio(audioId);
        res.statusCode = 200;
        res.setHeader('Content-Type', mime);
        res.setHeader('Cache-Control', 'private, max-age=86400');
        return res.end(audio);
      }
      return send(res, 200, { notes: await listFeedback(url.searchParams.get('status') || undefined) });
    }
    case 'PATCH': {
      const { ids, status } = await readBody(req);
      return send(res, 200, { notes: await setFeedbackStatus(ids, status) });
    }
    case 'POST':
      if (url.searchParams.has('transcribe')) return send(res, 200, await transcribeOnly(await readBody(req)));
      return send(res, 201, { note: await addFeedback(await readBody(req)) });
    case 'DELETE':
      await deleteFeedback(url.searchParams.get('id'));
      return send(res, 200, { ok: true });
    default:
      return send(res, 405, { error: 'Method not allowed' });
  }
}, {
  canUseReportToken: (req, url) =>
    (req.method === 'GET' && url.searchParams.has('status')) || req.method === 'PATCH',
});
