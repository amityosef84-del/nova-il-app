// יצירת המשתמש הראשון (מנהל) מהטרמינל, בלי שהסיסמה תיכתב בשום קובץ:
//   npm run create-manager -- amit "עמית"
// הסקריפט שואל את הסיסמה בטרמינל.
import { createInterface } from 'node:readline/promises';
import { openDb } from '../server/db.js';
import { hashPassword } from '../server/auth.js';

const [username, name, role = 'manager'] = process.argv.slice(2);
if (!username || !name) { console.log('שימוש: npm run create-manager -- <username> "<שם>" [manager|clerk|accountant]'); process.exit(1); }
const rl = createInterface({ input: process.stdin, output: process.stdout });
const pw = await rl.question('סיסמה (לפחות 8 תווים): ');
rl.close();
const db = openDb();
db.prepare('INSERT INTO users(username,name,role,pass_hash) VALUES(?,?,?,?)').run(username.toLowerCase(), name, role, hashPassword(pw));
console.log(`נפתח משתמש ${username} (${role})`);
