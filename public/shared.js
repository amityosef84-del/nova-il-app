/* קוד משותף לדפדפן ולשרת: שלבי עבודה, תוכנית תשלומים, חישובי כספים ויעדים.
   קובץ רגיל (לא מודול) כדי שירוץ גם בתצוגה המקדימה וגם ב-Node. */
(function (g) {
  const VAT = 0.18;

  const ROLES = {
    manager: 'מנהל',
    clerk: 'פקידה / משרד',
    accountant: 'רואה חשבון'
  };

  // שורת הסטטוס של כל פרויקט, מהצעת מחיר ועד תשלום סופי
  const STAGES = [
    { key: 'quote', label: 'הצעת מחיר' },
    { key: 'order', label: 'הזמנה' },
    { key: 'advance', label: 'מקדמה' },
    { key: 'drafting', label: 'שרטוט' },
    { key: 'production', label: 'ייצור' },
    { key: 'paint', label: 'צביעה' },
    { key: 'install', label: 'התקנה' },
    { key: 'final', label: 'תשלום סופי' },
    { key: 'done', label: 'הושלם' }
  ];
  const stageIndex = k => STAGES.findIndex(s => s.key === k);
  const stageLabel = k => (STAGES.find(s => s.key === k) || { label: k }).label;

  // ברירת מחדל: 3 תשלומים. אפשר לשנות אחוזים ושמות בכל הזמנה ובהגדרות.
  const DEFAULT_PAYMENT_PLAN = [
    { label: 'מקדמה לפני ייצור', percent: 40, trigger: 'advance' },
    { label: 'תשלום ביניים', percent: 30, trigger: 'paint' },
    { label: 'תשלום סופי ביום ההתקנה', percent: 30, trigger: 'install' }
  ];

  function buildPayments(total, plan = DEFAULT_PAYMENT_PLAN) {
    let left = round(total);
    return plan.map((p, i) => {
      const amount = i === plan.length - 1 ? left : round(total * p.percent / 100);
      left = round(left - amount);
      return { seq: i + 1, label: p.label, percent: p.percent, amount, trigger_stage: p.trigger };
    });
  }

  // יעדים: מדרגות חודשיות עד נקודת האיזון, ואחריהן יעדי חיסכון ורכישה
  const DEFAULT_GOALS = {
    basis: 'pre_vat', // pre_vat = לפני מע"מ, total = כולל מע"מ
    ladder: [
      { id: 'suppliers', label: 'תשלום לכל הספקים', amount: 170000 },
      { id: 'salaries', label: 'משכורות עובדים', amount: 95000 },
      { id: 'fixed', label: 'הוצאות קבועות (שכירות, רכבים, ביטוחים)', amount: 35000 },
      { id: 'owners', label: 'משכורת לבעלים', amount: 50000 }
    ],
    allocation: 'order', // order = לפי הסדר, share = לפי אחוזים
    savings: [
      { id: 'machine', label: 'מכונה חדשה', target: 280000, saved: 60000, share: 40 },
      { id: 'renovation', label: 'שיפוץ המפעל', target: 150000, saved: 20000, share: 25 },
      { id: 'upgrade', label: 'שדרוג ציוד ורכבים', target: 90000, saved: 15000, share: 15 },
      { id: 'ads', label: 'פרסום ושיווק', target: 60000, saved: 10000, share: 20 }
    ]
  };

  function round(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  const sum = (arr, f) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);

  function incomeValue(r, basis) {
    const total = Number(r.total) || 0;
    if (basis === 'total') return total;
    return r.pre_vat != null && r.pre_vat !== '' ? Number(r.pre_vat) : total / (1 + VAT);
  }
  function expenseValue(r, basis) {
    const pre = Number(r.pre_vat) || 0;
    if (basis === 'total') return r.total != null && r.total !== '' ? Number(r.total) : pre * (1 + VAT);
    return pre || (Number(r.total) || 0) / (1 + VAT);
  }

  // מחשב חודש אחד: הכנסות, הוצאות, מדרגות יעד, עודף ליעדי חיסכון
  function computeMonth(income, expense, goals = DEFAULT_GOALS, extra = {}) {
    const basis = goals.basis || 'pre_vat';
    const inc = round(sum(income, r => incomeValue(r, basis)));
    const exp = round(sum(expense, r => expenseValue(r, basis)));
    let from = 0;
    const ladder = goals.ladder.map(step => {
      const to = from + (Number(step.amount) || 0);
      const filled = Math.max(0, Math.min(inc, to) - from);
      const row = { ...step, from, to, filled: round(filled), pct: step.amount ? Math.round(filled / step.amount * 100) : 100, done: inc >= to };
      from = to;
      return row;
    });
    const breakEven = from;
    const next = ladder.find(s => !s.done);
    const excess = round(Math.max(0, inc - breakEven));
    const savings = allocate(excess, goals);
    const nextSaving = savings.find(s => s.after < s.target);
    return {
      basis, income: inc, expenses: exp, profit: round(inc - exp), breakEven,
      ladder, excess, savings,
      next: next ? { label: next.label, remaining: round(next.to - inc), at: next.to }
        : nextSaving ? { label: nextSaving.label, remaining: round(nextSaving.target - nextSaving.after), at: null, saving: true } : null,
      toBreakEven: round(Math.max(0, breakEven - inc)),
      openQuotes: extra.openQuotes || 0
    };
  }

  // מחלק את העודף בין יעדי החיסכון
  function allocate(excess, goals) {
    const list = goals.savings.map(s => ({ ...s, add: 0 }));
    if (goals.allocation === 'share') {
      const totalShare = sum(list, s => s.share) || 1;
      list.forEach(s => { s.add = round(Math.min(excess * s.share / totalShare, Math.max(0, s.target - s.saved))); });
    } else {
      let left = excess;
      for (const s of list) {
        const need = Math.max(0, s.target - s.saved);
        s.add = round(Math.min(left, need));
        left -= s.add;
      }
    }
    return list.map(s => ({ ...s, after: round(s.saved + s.add), pct: s.target ? Math.min(100, Math.round((s.saved + s.add) / s.target * 100)) : 0 }));
  }

  function computeYear(income, expense, year, goals = DEFAULT_GOALS) {
    const months = [];
    for (let m = 1; m <= 12; m++) {
      const key = `${year}-${String(m).padStart(2, '0')}`;
      const c = computeMonth(income.filter(r => r.month === key), expense.filter(r => r.month === key), goals);
      months.push({ month: key, income: c.income, expenses: c.expenses, profit: c.profit, breakEven: c.breakEven });
    }
    return months;
  }

  function topSuppliers(expense, basis = 'pre_vat', n = 6) {
    const map = new Map();
    for (const r of expense) {
      const k = (r.supplier || 'ללא שם').trim();
      map.set(k, (map.get(k) || 0) + expenseValue(r, basis));
    }
    return [...map].map(([name, amount]) => ({ name, amount: round(amount) })).sort((a, b) => b.amount - a.amount).slice(0, n);
  }

  const driveFolderName = o => `${(o.customer || '').trim()} - ${o.order_no}`;

  const HEB_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  const monthLabel = key => { const [y, m] = key.split('-'); return `${HEB_MONTHS[+m - 1]} ${y}`; };
  const money = n => '₪' + Math.round(Number(n) || 0).toLocaleString('he-IL');

  g.NovaShared = {
    VAT, ROLES, STAGES, stageIndex, stageLabel, DEFAULT_PAYMENT_PLAN, buildPayments,
    DEFAULT_GOALS, computeMonth, computeYear, allocate, topSuppliers, incomeValue, expenseValue,
    driveFolderName, HEB_MONTHS, monthLabel, money, round
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
