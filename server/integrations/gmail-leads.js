// לידים מהאתר דרך המייל: טופס האתר שולח כל פנייה גם למייל של עמית,
// והמערכת קוראת את המיילים האלה (קריאה בלבד) והופכת כל אחד לליד.
import { googleFetch, driveStatus } from './drive.js';
import { normalizeLead } from './leads.js';

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
// אפשר לשנות בהגדרות של Netlify, למשל: from:wordpress@nova-il.com subject:"טופס"
export const leadsQuery = () => process.env.LEADS_GMAIL_QUERY || 'from:nova-il.com newer_than:30d -in:sent';

function decode(data) { return Buffer.from(String(data || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); }

// מוציא את הטקסט מהמייל (טקסט רגיל, ואם אין – HTML בלי תגיות)
export function mailText(payload) {
  const parts = [];
  const walk = p => { if (!p) return; if (p.parts) p.parts.forEach(walk); else if (p.body?.data) parts.push({ type: p.mimeType, text: decode(p.body.data) }); };
  walk(payload);
  const plain = parts.find(p => p.type === 'text/plain');
  if (plain) return plain.text;
  const html = parts.find(p => p.type === 'text/html');
  return html ? html.text.replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&') : '';
}

// "שם: רון" / "Phone: 050..." -> שדות ליד
export function parseLeadMail(text) {
  const fields = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([^:：]{1,40})\s*[:：]\s*(.+?)\s*$/);
    if (m) fields[m[1].trim().toLowerCase()] = m[2].trim();
  }
  const l = normalizeLead(fields);
  if (!l.phone) { const p = text.match(/0\d{1,2}[-\s]?\d{3}[-\s]?\d{4}/); if (p) l.phone = p[0]; }
  if (!l.email) { const e = text.match(/[\w.+-]+@[\w-]+\.[\w.]+/); if (e) l.email = e[0]; }
  return l;
}

export async function pullGmailLeads(db) {
  if (!(await driveStatus(db)).connected) return 0;
  const list = await googleFetch(db, `${GMAIL}/messages?maxResults=50&q=${encodeURIComponent(leadsQuery())}`);
  let added = 0;
  for (const { id } of list.messages || []) {
    if (await db.one('SELECT 1 FROM leads WHERE external_id=$1', ['gmail-' + id])) continue;
    const m = await googleFetch(db, `${GMAIL}/messages/${id}?format=full`);
    const l = parseLeadMail(mailText(m.payload));
    const at = new Date(Number(m.internalDate)).toLocaleString('sv-SE', { timeZone: 'Asia/Jerusalem' }).slice(0, 19);
    const r = await db.run(`INSERT INTO leads(source,name,phone,email,message,page,external_id,created_at) VALUES('site',$1,$2,$3,$4,$5,$6,$7) ON CONFLICT(external_id) DO NOTHING`,
      [l.name, l.phone, l.email, l.message || (m.snippet || '').slice(0, 300), '', 'gmail-' + id, at]);
    added += r.count;
  }
  return added;
}
