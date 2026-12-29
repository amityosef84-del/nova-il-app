/* קורא קבצי אקסל (xlsx) בלי ספריות חיצוניות, ומתרגם את קובץ "הוצאות הכנסות" של נובה
   לשורות הכנסה והוצאה. רץ בדפדפן וב-Node (משתמש ב-DecompressionStream). */
(function (g) {
  const td = typeof TextDecoder !== 'undefined' ? new TextDecoder() : { decode: () => '' };

  async function inflateRaw(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // קריאת ZIP דרך הספרייה המרכזית
  async function unzip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('הקובץ אינו קובץ אקסל תקין');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    for (let n = 0; n < count; n++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = td.decode(u8.subarray(p + 46, p + 46 + nlen));
      const lstart = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      files[name] = { method, data: u8.subarray(lstart, lstart + csize) };
      p += 46 + nlen + elen + clen;
    }
    return {
      has: name => name in files,
      async text(name) {
        const f = files[name];
        if (!f) return null;
        return td.decode(f.method === 0 ? f.data : await inflateRaw(f.data));
      }
    };
  }

  const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(d)).replace(/&amp;/g, '&');
  const attr = (tag, a) => { const m = tag.match(new RegExp('\\s' + a + '="([^"]*)"')); return m ? unesc(m[1]) : null; };

  // מחזיר { sheets: [{ name, cells: { A1: {v, f} } }] }
  async function readXlsx(buf) {
    const z = await unzip(buf);
    const ssXml = await z.text('xl/sharedStrings.xml');
    const shared = ssXml ? [...ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => unesc(t[1])).join('')) : [];
    const wbXml = await z.text('xl/workbook.xml');
    const relXml = await z.text('xl/_rels/workbook.xml.rels');
    const rels = {};
    for (const m of relXml.matchAll(/<Relationship\b[^>]*>/g)) rels[attr(m[0], 'Id')] = attr(m[0], 'Target');
    const sheets = [];
    for (const m of wbXml.matchAll(/<sheet\b[^>]*>/g)) {
      const name = attr(m[0], 'name'), rid = attr(m[0], 'r:id');
      let target = rels[rid] || '';
      target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
      const xml = await z.text(target);
      const cells = {};
      if (xml) for (const c of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const head = '<c' + c[1] + '>', body = c[2] || '';
        const ref = attr(head, 'r'), t = attr(head, 't');
        const vm = body.match(/<v>([\s\S]*?)<\/v>/), fm = body.match(/<f[^>]*>([\s\S]*?)<\/f>/);
        const im = body.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/);
        let v = vm ? unesc(vm[1]) : im ? unesc(im[1]) : null;
        if (v != null) {
          if (t === 's') v = shared[+v];
          else if (t === 'b') v = v === '1';
          else if (t !== 'str' && t !== 'inlineStr' && t !== 'e') v = Number(v);
        }
        cells[ref] = { v, f: fm ? unesc(fm[1]) : null };
      }
      sheets.push({ name, cells });
    }
    return { sheets };
  }

  const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  const excelDate = n => { const d = new Date(Math.round((n - 25569) * 864e5)); return d; };
  const ymd = d => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  const num = c => (c && typeof c.v === 'number' ? c.v : c && c.v != null && c.v !== '' && !isNaN(+c.v) ? +c.v : null);
  const str = c => (c && c.v != null && typeof c.v !== 'number' ? String(c.v).trim() : c && typeof c.v === 'number' ? String(c.v) : '');
  const r2 = n => Math.round(n * 100) / 100;

  // מתרגם את מבנה הקובץ "הוצאות הכנסות 2027"
  function parseNova(wb, fallbackYear) {
    const income = [], expense = [], months = new Set(), notes = [];
    let year = fallbackYear || new Date().getFullYear();
    const incSheet = wb.sheets.find(s => /הכנסות/.test(s.name));
    if (incSheet) {
      const ym = incSheet.name.match(/20\d\d/); if (ym) year = +ym[0];
      // כל חודש הוא בלוק: תא תאריך בעמודה A, שורת כותרת "לקוח", שורות, ושורת "סה"כ"
      const rows = Object.keys(incSheet.cells).filter(r => /^A\d+$/.test(r)).map(r => +r.slice(1)).sort((a, b) => a - b);
      let month = null, inBlock = false;
      for (let r = 1; r <= Math.max(0, ...rows) ; r++) {
        const a = incSheet.cells['A' + r];
        if (a && typeof a.v === 'number' && a.v > 30000) { const d = excelDate(a.v); month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; inBlock = false; continue; }
        const label = str(a);
        if (label === 'לקוח') { inBlock = true; continue; }
        if (/סה"?כ/.test(label)) { inBlock = false; continue; }
        if (!inBlock || !month) continue;
        const total = num(incSheet.cells['D' + r]);
        if (!label && !total) continue;
        const t = total || 0, pre = r2(t / 1.18);
        income.push({ month, client: label, pre_vat: pre, vat: r2(t - pre), total: t, payment_no: str(incSheet.cells['E' + r]) });
        months.add(month);
      }
      const c4 = incSheet.cells['C4'];
      if (c4 && c4.f && /D\d+\*0\.18/.test(c4.f)) notes.push('בגיליון ההכנסות עמודת המע"מ מחושבת כ־18% מהסכום הכולל. במערכת המע"מ מחושב מתוך הסכום (סכום ÷ 1.18), ולכן יכול להיות הבדל קטן.');
    }
    for (const s of wb.sheets) {
      const mi = MONTHS.findIndex(m => s.name.includes(m));
      if (mi < 0 || /הכנסות/.test(s.name)) continue;
      const month = `${year}-${String(mi + 1).padStart(2, '0')}`;
      for (let r = 4; r < 400; r++) {
        const a = s.cells['A' + r];
        if (/סה"?כ/.test(str(a))) break;
        const supplier = str(a), pre = num(s.cells['E' + r]);
        let vat = num(s.cells['F' + r]), total = num(s.cells['G' + r]);
        if (!supplier && !pre && !total) continue;
        if (pre && !vat) vat = r2(pre * 0.18);
        if (!total) total = r2((pre || 0) + (vat || 0));
        const dd = s.cells['D' + r], due = s.cells['H' + r];
        expense.push({
          month, supplier, doc_type: str(s.cells['B' + r]), doc_no: str(s.cells['C' + r]),
          doc_date: dd && typeof dd.v === 'number' ? ymd(excelDate(dd.v)) : str(dd),
          pre_vat: pre || r2(total / 1.18), vat: vat || 0, total, due: due && typeof due.v === 'number' ? ymd(excelDate(due.v)) : str(due),
          method: str(s.cells['I' + r]), receipt_no: str(s.cells['J' + r]), notes: str(s.cells['K' + r]), petty_cash: num(s.cells['L' + r])
        });
        months.add(month);
      }
    }
    return { year, income, expense, months: [...months].sort(), notes, sheetNames: wb.sheets.map(s => s.name) };
  }

  g.NovaXlsx = { readXlsx, parseNova };
})(typeof globalThis !== 'undefined' ? globalThis : window);
