// רץ לבד כל 15 דקות: מושך לידים חדשים מהמייל ומעלה לדרייב מסמכים שחיכו.
import { getDb } from '../../server/db.js';
import { pullGmailLeads } from '../../server/integrations/gmail-leads.js';
import { makeApi } from '../../server/api.js';
import { notify } from '../../server/push.js';

export default async () => {
  const db = await getDb();
  try {
    const before = Number((await db.one("SELECT COUNT(*) n FROM leads")).n);
    const added = await pullGmailLeads(db);
    if (added) {
      const last = await db.one('SELECT name, phone FROM leads ORDER BY id DESC LIMIT 1');
      await notify(db, { title: added > 1 ? `${added} לידים חדשים מהאתר` : 'ליד חדש מהאתר', body: [last?.name, last?.phone].filter(Boolean).join(' · ') || 'פנייה חדשה', url: '/#leads' });
    }
    console.log('leads', before, '+', added);
  } catch (e) { console.error('leads sync:', e.message); }
  try {
    console.log('docs', JSON.stringify(await makeApi(db).syncDocs()));
  } catch (e) { console.error('docs sync:', e.message); }
};

export const config = { schedule: '*/15 * * * *' };
