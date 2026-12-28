// Eigene Aufgaben: Datenmodell, Wiederholungen und Termine (ohne DOM, ohne Speicher).
// Gespeichert wird nur die Regel und was mit einzelnen Terminen geschehen ist. Die Termine selbst werden immer ausgerechnet.
//   log[Termin] = { s: '' offen | 'erledigt' | 'ausgelassen' | 'weg', on: Kalendertag der Erledigung, to: verschoben auf,
//                   edit: Abweichungen nur für diesen Termin, at: Zeitpunkt der letzten Änderung }
// Schlüssel ist immer der ursprünglich geplante Tag. So bleibt der Verlauf richtig, wenn sich der Plan ändert.
{
  const { str } = TK;
  const date = (v) => (TK.isDate(v) ? v : '');
  const time = (v) => (typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '');
  const okId = (v) => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
  const stamp = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  const MAX_LOG = 5000;

  TK.TASK_UNITS = { tag: ['Tag', 'Tage'], woche: ['Woche', 'Wochen'], monat: ['Monat', 'Monate'] };
  TK.TASK_IDEAS = ['Verband wechseln', 'Kontrolltermin', 'Sammelkotprobe abgeben', 'Voliere reinigen', 'Transport organisieren', 'Medikamente nachbestellen', 'Fütterung'];
  const STATES = ['erledigt', 'ausgelassen', 'weg'];

  const cleanEdit = (e) => {
    if (!e || typeof e !== 'object') return null;
    const o = {};
    if (str(e.title, 120)) o.title = str(e.title, 120);
    if (typeof e.time === 'string') o.time = time(e.time);
    if (typeof e.notes === 'string') o.notes = str(e.notes, 1000);
    if (typeof e.important === 'boolean') o.important = e.important;
    return Object.keys(o).length ? o : null;
  };
  const cleanLog = (log) => {
    const rows = Object.entries(log && typeof log === 'object' && !Array.isArray(log) ? log : {}).filter(([k, v]) => date(k) && v && typeof v === 'object');
    return Object.fromEntries(rows.sort((a, b) => a[0].localeCompare(b[0])).slice(-MAX_LOG).map(([k, v]) => {
      const s = STATES.includes(v.s) ? v.s : '';
      const edit = cleanEdit(v.edit);
      return [k, { s, on: s === 'erledigt' ? date(v.on) || k : '', to: date(v.to), ...(edit && { edit }), at: stamp(v.at) }];
    }));
  };
  // Einziger Weg, auf dem Aufgaben in die App kommen. Ohne Titel oder Datum: null
  TK.cleanTask = (t) => {
    const title = str(t?.title, 120);
    const d = date(t?.date);
    if (!title || !d) return null;
    const every = Math.trunc(Number(t.every));
    const unit = Object.hasOwn(TK.TASK_UNITS, t.unit ?? '') ? t.unit : '';
    const until = date(t.until);
    return {
      id: okId(t.id) ? t.id : TK.uuid(), title, birdId: okId(t.birdId) ? t.birdId : '',
      date: d, time: time(t.time), notes: str(t.notes, 1000), important: t.important === true,
      unit, every: unit ? (every >= 1 && every <= 365 ? every : 1) : 0,
      until: unit ? until : '',
      since: unit ? date(t.since) : '', // ab hier gilt der aktuelle Plan; davor zählt nur, was wirklich geschehen ist
      log: cleanLog(t.log),
      createdAt: stamp(t.createdAt) || Date.now(), updatedAt: stamp(t.updatedAt) || Date.now(),
    };
  };

  // --- Wiederholungen: gerechnet wird mit Kalendertagen, nie mit Stunden. Sommerzeit und Zeitzone spielen keine Rolle. ---
  const ym = (s) => { const [y, m] = s.split('-').map(Number); return y * 12 + m - 1; };
  // Immer vom Beginn aus: 31. Januar, 28. Februar, 31. März. Vom Vormonat aus bliebe es beim 28.
  TK.addMonths = (s, n) => {
    const t = ym(s) + n;
    const y = Math.floor(t / 12); const m = t - y * 12;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return `${String(y).padStart(4, '0')}-${String(m + 1).padStart(2, '0')}-${String(Math.min(Number(s.slice(8)), last)).padStart(2, '0')}`;
  };
  const step = (t) => (t.unit === 'woche' ? 7 : 1) * t.every;
  const nth = (t, n) => (t.unit === 'monat' ? TK.addMonths(t.date, n * t.every) : TK.addDays(t.date, n * step(t)));
  // Nummer des letzten Termins bis einschließlich day, -1 = noch keiner
  const index = (t, day) => {
    if (day < t.date) return -1;
    if (!t.unit) return 0;
    if (t.unit !== 'monat') return Math.floor(TK.days(t.date, day) / step(t));
    const n = Math.floor((ym(day) - ym(t.date)) / t.every);
    return nth(t, n) <= day ? n : n - 1;
  };
  const start = (t) => (t.since > t.date ? t.since : t.date);
  // Letzter vorgesehener Termin bis einschließlich day
  const lastPlan = (t, day) => {
    const d = t.until && t.until < day ? t.until : day;
    const n = index(t, d);
    const p = n < 0 ? '' : nth(t, n);
    return p >= start(t) ? p : '';
  };
  const planned = (t, key) => lastPlan(t, key) === key;
  const plan = (t, from, to) => {
    const a = from > start(t) ? from : start(t);
    const b = t.until && t.until < to ? t.until : to;
    const out = [];
    if (a > b) return out;
    let n = Math.max(0, index(t, a));
    if (nth(t, n) < a) n++;
    for (; t.unit || n === 0; n++) {
      const d = nth(t, n);
      if (d > b) break;
      out.push(d);
    }
    return out;
  };

  const occurrence = (t, key) => {
    const l = t.log[key];
    const e = l?.edit || {};
    return {
      task: t, key, date: l?.to || key, moved: !!l?.to && l.to !== key, state: l?.s || '', on: l?.on || '',
      title: e.title || t.title, time: e.time ?? t.time, notes: e.notes ?? t.notes, important: e.important ?? t.important,
    };
  };
  const byTime = (a, b) => a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99') || b.important - a.important || a.title.localeCompare(b.title, 'de') || a.task.id.localeCompare(b.task.id);
  TK.byTaskTime = byTime;
  // Alle Termine, die in den Zeitraum fallen, auch dorthin verschobene. Offene, die der heutige Plan nicht mehr vorsieht,
  // gibt es nicht mehr; Erledigtes und Ausgelassenes bleibt als Verlauf.
  TK.taskOccurrences = (t, from, to) => {
    const keys = new Set(plan(t, from, to));
    for (const [k, l] of Object.entries(t.log)) {
      const d = l.to || k;
      if (d >= from && d <= to && (l.s || planned(t, k))) keys.add(k);
    }
    return [...keys].map((k) => occurrence(t, k)).filter((o) => o.date >= from && o.date <= to && o.state !== 'weg').sort(byTime);
  };
  TK.taskOccurrence = (t, key) => (t && (t.log[key]?.s || planned(t, key)) ? occurrence(t, key) : null);
  // Offen und vor day fällig. Bei Serien höchstens der letzte Termin, und nur bis der nächste an der Reihe ist:
  // Eine Fütterung von gestern lässt sich nicht nachholen. Ausdrücklich Verschobenes bleibt stehen.
  TK.overdueOccurrences = (t, day) => {
    const out = [];
    const p = lastPlan(t, day);
    if (p && p < day && !t.log[p]?.s && !t.log[p]?.to) out.push(occurrence(t, p));
    for (const [k, l] of Object.entries(t.log)) if (!l.s && l.to && l.to < day && planned(t, k)) out.push(occurrence(t, k));
    return out.sort(byTime);
  };
  // Nächster offener Termin nach day. Gesucht wird so weit, wie einzeln Erledigtes und Verschobenes reichen kann.
  TK.nextOccurrence = (t, day) => {
    const found = Object.entries(t.log).filter(([k, l]) => !l.s && l.to > day && planned(t, k)).map(([k]) => occurrence(t, k));
    let from = TK.addDays(day, 1);
    if (from < start(t)) from = start(t);
    let n = Math.max(0, index(t, from));
    if (nth(t, n) < from) n++;
    for (const max = n + Object.keys(t.log).length + 1; n <= max && (t.unit || n === 0); n++) {
      const d = nth(t, n);
      if (t.until && d > t.until) break;
      if (!t.log[d]?.s && !t.log[d]?.to) { found.push(occurrence(t, d)); break; }
    }
    return found.sort(byTime)[0] || null;
  };
  TK.taskHistory = (t) => Object.entries(t.log).filter(([, l]) => l.s === 'erledigt' || l.s === 'ausgelassen').map(([k]) => occurrence(t, k));

  // Aufgaben zu einer Taube ruhen, sobald sie nicht mehr da ist, und leben wieder auf, wenn sie zurückkommt
  TK.isHere = (b) => !!b && ['pflege', 'haustaube'].includes(b.status);
  TK.taskActive = (t, byId) => !t.birdId || TK.isHere(byId.get(t.birdId));

  TK.repeatText = (t) => {
    if (!t.unit) return '';
    const [one, many] = TK.TASK_UNITS[t.unit];
    const text = t.every === 1 ? { tag: 'täglich', woche: 'wöchentlich', monat: 'monatlich' }[t.unit] : `alle ${t.every} ${t.every === 1 ? one : many}`;
    return t.until ? `${text} bis ${TK.fmt(t.until)}` : text;
  };

  // --- Änderungen: jeweils alter Stand hinein, neuer heraus. Laufen in der Datenbank in einem Vorgang (store.editTask). ---
  const setLog = (t, key, patch) => ({ ...t, log: { ...t.log, [key]: { s: '', on: '', to: '', ...t.log[key], ...patch, at: Math.max(Date.now(), (t.log[key]?.at || 0) + 1) } } });
  TK.taskSetState = (t, key, s, day) => setLog(t, key, { s, on: s === 'erledigt' ? day : '' });
  TK.taskMove = (t, key, to) => setLog(t, key, { s: '', on: '', to: to === key ? '' : to });
  // Nur dieser Termin: gespeichert wird, was von der Serie abweicht
  TK.taskEditOne = (t, key, v) => {
    const edit = {};
    for (const k of ['title', 'time', 'notes', 'important']) if (v[k] !== t[k]) edit[k] = v[k];
    const n = setLog(t, key, { edit, to: v.date === key ? '' : v.date });
    if (!Object.keys(edit).length) delete n.log[key].edit;
    return n;
  };
  // Ganze Serie (oder einmalige Aufgabe). Ändert sich der Plan, gilt der neue ab heute; was erledigt ist, bleibt samt damaligem Titel.
  TK.taskEditAll = (t, v, key, today) => {
    if (!t.unit && !v.unit) {
      const { date: d, ...rest } = v;
      const n = { ...t, ...rest, date: t.date };
      if (n.log[t.date]?.edit) { const { edit: _, ...l } = n.log[t.date]; n.log = { ...n.log, [t.date]: l }; }
      return d === (t.log[t.date]?.to || t.date) ? n : TK.taskMove(n, t.date, d);
    }
    const replan = ['date', 'unit', 'every'].some((k) => v[k] !== t[k]);
    const log = Object.fromEntries(Object.entries(t.log).filter(([, l]) => l.s || !replan)
      .map(([k, l]) => [k, l.s && v.title !== t.title && !l.edit?.title ? { ...l, edit: { ...l.edit, title: t.title } } : l]));
    return { ...t, ...v, log, since: v.unit && replan ? today : t.since };
  };
  // Beendet eine Serie vor day. Was noch offen war, wird nicht als überfällig nachgetragen.
  TK.taskEnd = (t, day) => {
    let n = { ...t, until: TK.addDays(day, -1) };
    for (const o of TK.overdueOccurrences(t, day)) n = setLog(n, o.key, { s: 'weg' });
    for (const [k, l] of Object.entries(t.log)) if (!l.s && l.to) n = setLog(n, k, { s: 'weg' });
    return n;
  };
  // Zwei Stände derselben Aufgabe: Die Angaben kommen vom neueren, je Termin zählt die spätere Änderung. Kein Häkchen geht verloren.
  TK.mergeTask = (a, b) => {
    if (!a || !b) return a || b;
    const [older, newer] = a.updatedAt > b.updatedAt ? [b, a] : [a, b];
    const log = { ...older.log };
    for (const [k, l] of Object.entries(newer.log)) if (!log[k] || l.at >= log[k].at) log[k] = l;
    return TK.cleanTask({ ...newer, log });
  };
}
