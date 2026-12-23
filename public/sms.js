// SMS helpers for the Urgent screen. Uses the phone's own messaging app via sms: links.

// Accepts 05X-XXXXXXX, 05XXXXXXXX, +972 5X-XXX-XXXX, 972..., 00972...
// Returns E.164 "+9725XXXXXXXX", or null if it doesn't look like an Israeli number.
export function normalizeIsraeliNumber(input) {
  const s = String(input ?? '').replace(/[\s\-().]/g, '');
  let rest;
  if (s.startsWith('+972')) rest = s.slice(4);
  else if (s.startsWith('00972')) rest = s.slice(5);
  else if (s.startsWith('972')) rest = s.slice(3);
  else if (s.startsWith('0')) rest = s.slice(1);
  else return null;
  if (rest.startsWith('0')) rest = rest.slice(1); // "+972 05..." typed by mistake
  if (!/^\d{8,9}$/.test(rest)) return null; // 9 digits = mobile (5X...), 8 = landline
  return `+972${rest}`;
}

export function urgentMessage(items) {
  return ['Urgent shopping:', ...items.map((i) => `- ${i.name}`)].join('\n');
}

export function isIOS(nav = globalThis.navigator) {
  if (!nav) return false;
  return /iPad|iPhone|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
}

// iPhone wants  sms:NUMBER&body=TEXT ; Android (and others) want  sms:NUMBER?body=TEXT
export function smsLink(number, body, ios = isIOS()) {
  return `sms:${number}${ios ? '&' : '?'}body=${encodeURIComponent(body)}`;
}

// Voice list: "Milk, eggs, and two pitas." -> ['Milk', 'Eggs', 'Two pitas']
// "and" on its own doesn't split, so "mac and cheese" and "salt and pepper" stay whole.
export function splitList(text) {
  return String(text ?? '')
    .split(/[\n;،]+|,(?!\d)|[.!?]+(?=\s|$)/)
    .map((s) => s.trim().replace(/^(?:[-•*]\s*|and\s+|וגם\s+)+/i, '').trim())
    .filter(Boolean)
    .map((s) => s[0].toUpperCase() + s.slice(1));
}

export function listMessage(text) {
  return `Shopping list:\n${splitList(text).map((i) => `- ${i}`).join('\n')}`;
}
