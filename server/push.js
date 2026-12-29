// התראות לטלפון (Web Push), כמו במערכת של פהפלצת.
// המפתחות (VAPID) נשמרים רק בהגדרות של Netlify. בלי מפתחות – פשוט לא נשלחות התראות.
let webpush = null;
async function lib() {
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return null;
  if (!webpush) {
    webpush = (await import('web-push')).default;
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || process.env.APP_URL || 'mailto:office@example.com', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  }
  return webpush;
}

// שולח לכל הטלפונים שהפעילו התראות (אפשר לסנן לפי תפקידים)
export async function notify(db, { title, body, url = '/', roles = null }) {
  const wp = await lib();
  if (!wp) return 0;
  const subs = await db.query(`SELECT s.endpoint, s.data FROM push_subs s JOIN users u ON u.id=s.user_id
    WHERE u.active ${roles ? 'AND u.role = ANY($1::text[])' : ''}`, roles ? [roles] : []);
  const payload = JSON.stringify({ title, body, url });
  let sent = 0;
  await Promise.all(subs.map(async s => {
    try { await wp.sendNotification(JSON.parse(s.data), payload, { TTL: 86400, urgency: 'high' }); sent++; }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) await db.run('DELETE FROM push_subs WHERE endpoint=$1', [s.endpoint]); }
  }));
  return sent;
}
