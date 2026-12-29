// לידים מהאתר. שתי דרכים, שתיהן בלי לגעת באתר עד שעמית מאשר:
// 1. Webhook: טופס האתר (אלמנטור פרו / WPForms / CF7) שולח כל פנייה לכתובת /api/leads/webhook?key=...
// 2. משיכה מוורדפרס עם Application Password (אלמנטור פרו שומר פניות ב-REST שלו).

const PICK = {
  name: ['name', 'full_name', 'fullname', 'your-name', 'שם', 'שם מלא', 'form_fields[name]'],
  phone: ['phone', 'tel', 'telephone', 'your-phone', 'טלפון', 'נייד', 'form_fields[phone]'],
  email: ['email', 'your-email', 'mail', 'אימייל', 'מייל', 'form_fields[email]'],
  message: ['message', 'your-message', 'msg', 'הודעה', 'פרטים', 'form_fields[message]']
};

// ממפה שדות של טפסים שונים לשדות ליד אחידים
export function normalizeLead(body) {
  const flat = {};
  const walk = (o, pre = '') => {
    for (const [k, v] of Object.entries(o || {})) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if ('value' in v) flat[String(v.id || v.title || k).toLowerCase()] = String(v.value ?? '');
        else walk(v, pre + k + '.');
      } else flat[(pre + k).toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v ?? '');
    }
  };
  walk(body);
  const entries = Object.entries(flat);
  const get = keys => {
    for (const k of keys) for (const [fk, fv] of entries) if (fv && (fk === k || fk.endsWith('.' + k))) return fv.trim();
    for (const k of keys) for (const [fk, fv] of entries) if (fv && fk.includes(k)) return fv.trim();
    return '';
  };
  return {
    name: get(PICK.name).slice(0, 120), phone: get(PICK.phone).slice(0, 40), email: get(PICK.email).slice(0, 120),
    message: get(PICK.message).slice(0, 2000), page: (flat.referer || flat.page_url || flat['meta.page_url'] || '').slice(0, 300)
  };
}

export function leadsConfig() {
  const { LEADS_WEBHOOK_KEY: key, WP_URL: wp, WP_USER: user, WP_APP_PASSWORD: pass } = process.env;
  return { webhook: !!key, key, wp: !!(wp && user && pass), wpUrl: wp, user, pass };
}

// משיכת פניות מאלמנטור פרו (נתיב ה-REST שמסך "Submissions" משתמש בו)
export async function pullElementor(db) {
  const c = leadsConfig();
  if (!c.wp) throw Object.assign(new Error('חיבור וורדפרס עוד לא הוגדר'), { status: 503 });
  const r = await fetch(`${c.wpUrl.replace(/\/$/, '')}/wp-json/elementor/v1/form-submissions?per_page=50&order=desc`, {
    headers: { Authorization: 'Basic ' + Buffer.from(`${c.user}:${c.pass}`).toString('base64') }
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('WordPress: ' + (j.message || r.status)), { status: 502 });
  let added = 0;
  for (const s of j.data || []) {
    const fields = Object.fromEntries((s.values || []).map(v => [v.key, v.value]));
    const l = normalizeLead(fields);
    const res = await db.run(`INSERT INTO leads(source,name,phone,email,message,page,external_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT(external_id) DO NOTHING`, ['site', l.name, l.phone, l.email, l.message, s.referer || '', 'elementor-' + s.id, String(s.created_at || new Date().toISOString()).replace('T', ' ').slice(0, 19)]);
    added += res.count;
  }
  return added;
}
