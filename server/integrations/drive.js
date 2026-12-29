// חיבור ל-Google Drive של נובה.
// בני מאשר פעם אחת מחשבון הגוגל שלו (OAuth), והמערכת שומרת מפתח רענון במסד הנתונים.
// מבנה הדרייב: לקוחות / 2027 / "שם לקוח - מספר הזמנה". מסמכים לרו"ח: תיקייה חודשית.
import { getSetting, setSetting } from '../db.js';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
// הרשאת drive מלאה נדרשת כדי לראות את התיקיות הקיימות של בני (drive.file רואה רק קבצים שהאפליקציה יצרה)
const SCOPE = 'https://www.googleapis.com/auth/drive';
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

export async function listFolder(db, folderId) {
  const query = `'${q(folderId)}' in parents and trashed=false`;
  return (await api(db, `/files?q=${encodeURIComponent(query)}&fields=files(id,name,mimeType,webViewLink,modifiedTime)&orderBy=modifiedTime desc&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`)).files || [];
}

export const folderLink = id => `https://drive.google.com/drive/folders/${id}`;
