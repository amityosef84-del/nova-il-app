// חיבור ל-Google Drive של נובה.
// בני מאשר פעם אחת מחשבון הגוגל שלו (OAuth), והמערכת שומרת מפתח רענון במסד הנתונים.
// מבנה הדרייב: לקוחות / 2027 / "שם לקוח - מספר הזמנה". מסמכים לרו"ח: תיקייה חודשית.
import { getSetting, setSetting } from '../db.js';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
// חיבור אחד לחשבון Google: דרייב מלא (כדי לראות את תיקיות הלקוחות הקיימות; drive.file רואה רק קבצים שהאפליקציה יצרה)
// וקריאה בלבד של המייל, כדי למשוך לידים מהטופס באתר שמגיעים למייל.
const SCOPE = 'https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/gmail.readonly';
const FOLDER = 'application/vnd.google-apps.folder';

export function driveConfig() {
  const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret, APP_URL, DRIVE_CUSTOMERS_ROOT_ID: root, DRIVE_ACCOUNTING_FOLDER_ID: acc } = process.env;
  return { configured: !!(id && secret && root), id, secret, redirect: `${APP_URL || ''}/api/drive/callback`, root, acc };
}

export async function driveStatus(db) {
  const c = driveConfig();
  const tok = await getSetting(db, 'drive_tokens');
  return { configured: c.configured, connected: !!tok?.refresh_token, account: tok?.email || null };
}

export function authUrl(state) {
  const c = driveConfig();
  const p = new URLSearchParams({ client_id: c.id, redirect_uri: c.redirect, response_type: 'code', scope: SCOPE + ' email', access_type: 'offline', prompt: 'consent', state });
  return `${AUTH_URL}?${p}`;
}

export async function handleCallback(db, code) {
  const c = driveConfig();
  const r = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams({ code, client_id: c.id, client_secret: c.secret, redirect_uri: c.redirect, grant_type: 'authorization_code' }) });
  const t = await r.json();
  if (!r.ok) throw new Error('Google: ' + (t.error_description || t.error));
  let email = null;
  try { email = JSON.parse(Buffer.from(t.id_token.split('.')[1], 'base64url')).email; } catch {}
  await setSetting(db, 'drive_tokens', { refresh_token: t.refresh_token, email, connected_at: new Date().toISOString() });
}

let cached = { token: null, exp: 0 };
async function accessToken(db) {
  if (cached.token && Date.now() < cached.exp - 60e3) return cached.token;
  const c = driveConfig(), tok = await getSetting(db, 'drive_tokens');
  if (!tok?.refresh_token) throw new Error('הדרייב עוד לא מחובר');
  const r = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, refresh_token: tok.refresh_token, grant_type: 'refresh_token' }) });
  const t = await r.json();
  if (!r.ok) throw new Error('Google: ' + (t.error_description || t.error));
  cached = { token: t.access_token, exp: Date.now() + t.expires_in * 1000 };
  return cached.token;
}

export async function googleFetch(db, url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${await accessToken(db)}`, ...(opts.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Google: ' + (j.error?.message || r.status));
  return j;
}

async function api(db, path, opts = {}) {
  const r = await fetch(path.startsWith('http') ? path : API + path, { ...opts, headers: { Authorization: `Bearer ${await accessToken(db)}`, ...(opts.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Drive: ' + (j.error?.message || r.status));
  return j;
}

const q = s => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

export async function findFolder(db, name, parentId) {
  const query = `name='${q(name)}' and '${q(parentId)}' in parents and mimeType='${FOLDER}' and trashed=false`;
  const j = await api(db, `/files?q=${encodeURIComponent(query)}&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`);
  return j.files?.[0] || null;
}

export async function findOrCreateFolder(db, name, parentId) {
  const f = await findFolder(db, name, parentId);
  if (f) return f.id;
  const j = await api(db, '/files?supportsAllDrives=true', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER, parents: [parentId] }) });
  return j.id;
}

// תיקיית הלקוח: לקוחות / שנה / "שם - מספר הזמנה". מחפש קודם תיקייה קיימת.
export async function customerFolder(db, order) {
  if (order.drive_folder_id) return order.drive_folder_id;
  const c = driveConfig();
  const year = String(order.ordered_at || order.created_at || new Date().toISOString()).slice(0, 4);
  const yearId = await findOrCreateFolder(db, year, c.root);
  return findOrCreateFolder(db, `${(order.customer || '').trim()} - ${order.order_no}`, yearId);
}

// מסמכים חודשיים לרואה החשבון
export async function accountingFolder(db, month) {
  const c = driveConfig();
  let base = c.acc;
  if (!base) base = await findOrCreateFolder(db, 'הנהלת חשבונות', await findOrCreateFolder(db, month.slice(0, 4), c.root));
  return findOrCreateFolder(db, month, base);
}

export async function uploadFile(db, parentId, name, mime, buffer) {
  const boundary = 'nova' + Date.now();
  const meta = JSON.stringify({ name, parents: [parentId] });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime || 'application/octet-stream'}\r\n\r\n`),
    buffer, Buffer.from(`\r\n--${boundary}--`)
  ]);
  return api(db, `${UPLOAD}?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
}

export async function listFolder(db, folderId, { foldersOnly = false } = {}) {
  const query = `'${q(folderId)}' in parents and trashed=false${foldersOnly ? ` and mimeType='${FOLDER}'` : ''}`;
  const out = [];
  let token = '';
  do {
    const j = await api(db, `/files?q=${encodeURIComponent(query)}&fields=nextPageToken,files(id,name,mimeType,webViewLink,modifiedTime)&orderBy=modifiedTime desc&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true${token ? '&pageToken=' + encodeURIComponent(token) : ''}`);
    out.push(...(j.files || []));
    token = j.nextPageToken || '';
  } while (token && out.length < 2000);
  return out;
}

// תיקיות לקוחות קיימות בדרייב, בשם "שם לקוח - מספר הזמנה", מתוך תיקיות השנים
export async function existingCustomerFolders(db) {
  const c = driveConfig();
  const years = (await listFolder(db, c.root, { foldersOnly: true })).filter(f => /^20\d\d$/.test(f.name.trim()));
  const found = [];
  for (const y of years) for (const f of await listFolder(db, y.id, { foldersOnly: true })) {
    const m = f.name.trim().match(/^(.+?)\s*-\s*(\d{1,6})$/);
    if (m) found.push({ customer: m[1].trim(), order_no: +m[2], folder_id: f.id, year: y.name.trim(), created: f.modifiedTime });
  }
  return found;
}

export const folderLink = id => `https://drive.google.com/drive/folders/${id}`;
