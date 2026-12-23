import { sendVoiceList } from '../lib/voicelist.js';
import { endpoint, readBody, send } from '../lib/http.js';

//   POST /api/voice-list { text } -> { message }   (texts the list to SMS_TO)
export default endpoint(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  return send(res, 200, await sendVoiceList(await readBody(req)));
});
