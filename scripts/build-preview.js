// בונה קובץ HTML אחד לתצוגה מקדימה (בלי שרת, עם נתוני דוגמה): dist/preview.html
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const p = f => readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');
let html = p('index.html');
html = html.replace(/<link rel="manifest"[^>]*>\n|<link rel="apple-touch-icon"[^>]*>\n|<link rel="icon"[^>]*>\n/g, '');
html = html.replace('<link rel="stylesheet" href="/app.css">', () => `<style>\n${p('app.css')}\n</style>`);
html = html.replace(/<script src="\/(\w+)\.js"><\/script>/g, (_, f) => `<script>\n${p(f + '.js')}\n</script>`);
html = html.replace('<script>\n' + p('shared.js'), '<script>window.NOVA_DEMO=true;</script>\n<script>\n' + p('shared.js'));
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('../dist/preview.html', import.meta.url), html);
console.log('dist/preview.html', (html.length / 1024).toFixed(0) + 'KB');
