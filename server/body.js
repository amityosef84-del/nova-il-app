// פענוח גוף בקשה: JSON או טופס רגיל (כמו שטפסי אתרים שולחים)
export function parseBody(raw, type = '') {
  if (!raw) return {};
  if (type.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(raw));
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error('גוף בקשה לא תקין'), { status: 400 }); }
}
