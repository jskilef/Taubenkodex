// Tagesübersicht: rechnet aus Tauben, Aufgaben und Einstellungen aus, was heute ansteht, was auffällt und was kommt.
// Reine Funktionen ohne DOM und ohne Speicher. Medikamente, Impfungen und Gewichte werden nur gelesen, nie doppelt geführt.
{
  const S_ORDER = { heute: 'Heute', achtung: 'Braucht Aufmerksamkeit', demnaechst: 'Demnächst' };
  TK.DASH_SECTIONS = S_ORDER;
  TK.DASH_GROUPS = { meds: 'Medikamente', weigh: 'Wiegen', vaccines: 'Impfungen', tasks: 'Aufgaben' };
  TK.DASH_RANGES = [3, 7, 14];
  const int = (v, min, max, fallback) => { const n = Math.trunc(Number(v)); return v !== '' && v != null && n >= min && n <= max ? n : fallback; };
  const names = (v, set) => [...new Set((Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && Object.hasOwn(set, x)))];
  const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback);

  // Einstellungen der Übersicht. Hinweise auf fehlende Einträge sind anfangs aus: Nach dem Update soll niemand
  // von Erinnerungen für alte Tauben überrascht werden.
  TK.cleanDash = (d) => {
    const order = names(d?.order, S_ORDER);
    const seen = new Map();
    for (const x of Array.isArray(d?.seen) ? d.seen : []) {
      if (Array.isArray(x) && typeof x[0] === 'string' && x[0].length <= 300) { seen.delete(x[0]); seen.set(x[0], TK.isDate(x[1]) ? x[1] : ''); }
    }
    return {
      order: [...order, ...Object.keys(S_ORDER).filter((k) => !order.includes(k))],
      hidden: names(d?.hidden, S_ORDER),
      closed: names(d?.closed, { ...S_ORDER, ...TK.DASH_GROUPS }),
      weight: bool(d?.weight, true), // Gewichtsveränderungen melden
      weightPct: int(d?.weightPct, 1, 50, 8), // reine Anzeigeschwelle, kein medizinischer Grenzwert
      weightDays: int(d?.weightDays, 1, 60, 7), // weiter auseinander liegende Messungen werden nicht verglichen
      weightGain: bool(d?.weightGain, false),
      gapHours: int(d?.gapHours, 1, 24 * 60, 0), // Stunden ohne Tagebucheintrag, 0 = aus
      ahead: TK.DASH_RANGES.includes(d?.ahead) ? d.ahead : 7,
      showDone: bool(d?.showDone, true),
      pets: bool(d?.pets, true),
      seen: [...seen].slice(-500), // zur Kenntnis genommene Hinweise: [Schlüssel, ausgeblendet bis zu diesem Tag oder '' = bis sich etwas ändert]
    };
  };

  // --- Wiegen: Das Tagebuch ist die einzige Quelle, gespeichert ist nur der Rhythmus (bird.weigh, siehe TK.cleanWeigh) ---
  const dayOf = (e) => e.at.slice(0, 10);
  const weightsUntil = (b, day) => (b.diary || []).filter((e) => e.weight != null && dayOf(e) <= day);
  TK.weighState = (b, day = TK.today()) => {
    const w = b.weigh;
    if (!w) return null;
    const list = weightsUntil(b, day);
    const last = list.at(-1) || null;
    const before = list.filter((e) => dayOf(e) < day).at(-1);
    const dueAfter = (e) => {
      let d = e ? TK.addDays(dayOf(e), w.every) : w.from;
      if (w.from > d) d = w.from;
      if (w.skip && TK.addDays(w.skip, w.every) > d) d = TK.addDays(w.skip, w.every);
      if (w.laterTo > d && (!e || dayOf(e) < w.laterOn)) d = w.laterTo; // gilt nur, bis wieder gewogen wurde
      return d;
    };
    const due = dueAfter(before);
    const weighed = !!last && dayOf(last) === day;
    const state = weighed ? (due <= day || w.skip === day ? 'erledigt' : '') : w.skip === day ? 'ausgelassen' : due <= day ? 'offen' : '';
    return { state, due, last, late: state === 'offen' ? TK.days(due, day) : 0, next: state === 'offen' ? '' : dueAfter(last) };
  };
  const EVERY = { 1: 'täglich', 7: 'wöchentlich' };
  TK.weighText = (w) => (w ? EVERY[w.every] || `alle ${w.every} Tage` : 'aus');

  // --- Gewichtsverlauf: vergleicht die letzte Messung mit früheren Tagen. Vom selben Tag nicht, denn Futter im Kropf wiegt mit. ---
  TK.weightTrend = (b, dash, day = TK.today()) => {
    const list = weightsUntil(b, day);
    const to = list.at(-1);
    if (!to || TK.days(dayOf(to), day) > dash.weightDays) return null;
    const perDay = new Map(list.filter((e) => dayOf(e) < dayOf(to) && TK.days(dayOf(e), dayOf(to)) <= dash.weightDays).map((e) => [dayOf(e), e])); // je Tag die letzte
    const all = [...perDay.values()].map((from) => {
      const diff = Math.round((to.weight - from.weight) * 10) / 10;
      const pct = Math.round((diff / from.weight) * 1000) / 10;
      return { from, to, diff, pct, days: TK.days(dayOf(from), dayOf(to)), alert: Math.abs(pct) >= dash.weightPct && (diff < 0 || dash.weightGain) };
    });
    if (!all.length) return null;
    const prev = all.at(-1);
    // Zuerst der Vergleich mit der Messung davor, sonst die stärkste Veränderung im Zeitraum (langsames Abnehmen)
    return prev.alert ? prev : all.filter((x) => x.alert).sort((x, y) => Math.abs(y.pct) - Math.abs(x.pct) || x.days - y.days)[0] || prev;
  };
  const signed = (n, unit) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${TK.num(Math.abs(n), 1)} ${unit}`;
  const short = (d) => `${d.slice(8)}.${d.slice(5, 7)}.`;
  TK.trendText = (t, day = TK.today()) => {
    const a = dayOf(t.from); const b = dayOf(t.to);
    const when = b !== day ? `vom ${short(a)} bis ${short(b)}` : t.days === 1 ? 'seit gestern' : `seit ${TK.sinceDays(t.days)} (${short(a)})`;
    return { values: `${TK.num(t.from.weight, 1)} g → ${TK.num(t.to.weight, 1)} g`, change: `${signed(t.diff, 'g')} (${signed(t.pct, '%')}) ${when}` };
  };

  const here = (birds) => birds.filter(TK.isHere);
  const index = (birds) => new Map(birds.map((b) => [b.id, b]));

  // --- Heute ---
  // Fortschritt: heute Erledigtes von allem, was heute vorgesehen ist oder heute nachgeholt wurde. Überfälliges, das noch offen ist,
  // zählt getrennt; Ausgelassenes und Verschobenes zählt gar nicht, also nie als erledigt.
  TK.dailyTasks = (birds, tasks, dash, day = TK.today()) => {
    const byId = index(birds);
    const check = TK.medChecklist(birds, day);
    const meds = { items: [...check.items].sort((a, b) => a.bird.nr - b.bird.nr), done: check.done, open: check.total - check.done, late: 0, skipped: 0 };

    const weigh = { items: [], done: 0, open: 0, late: 0, skipped: 0 };
    for (const bird of here(birds)) {
      const w = TK.weighState(bird, day);
      if (w?.state) weigh.items.push({ key: bird.id, bird, state: w.state, late: w.late, w });
    }
    weigh.items.sort((a, b) => b.late - a.late || a.bird.nr - b.bird.nr);

    // Erledigt ist eine Impfung heute, wenn sie ohne die heutigen Einträge noch offen wäre
    const vaccines = { items: [], soon: [], done: 0, open: 0, late: 0, skipped: 0 };
    for (const bird of here(birds)) {
      const open = TK.openVaccines(bird);
      const ids = new Set(open.map((v) => v.id));
      for (const v of open) {
        const left = TK.days(day, v.nextDate);
        if (left <= 0) vaccines.items.push({ key: v.id, bird, v, left, state: 'offen', late: -left });
        else if (left <= TK.VACCINE_REMIND_DAYS) vaccines.soon.push({ key: v.id, bird, v, left });
      }
      for (const v of TK.openVaccines({ vaccines: (bird.vaccines || []).filter((x) => x.date < day) })) {
        if (v.nextDate <= day && !ids.has(v.id)) vaccines.items.push({ key: v.id, bird, v, left: 0, state: 'erledigt', late: 0 });
      }
    }
    const byDue = (a, b) => a.v.nextDate.localeCompare(b.v.nextDate) || a.bird.nr - b.bird.nr;
    vaccines.items.sort(byDue); vaccines.soon.sort(byDue);

    const own = { items: [], done: 0, open: 0, late: 0, skipped: 0 };
    for (const t of tasks) {
      if (!TK.taskActive(t, byId)) continue;
      const list = [...TK.overdueOccurrences(t, day), ...TK.taskOccurrences(t, day, day)];
      for (const [k, l] of Object.entries(t.log)) if (l.s === 'erledigt' && l.on === day && (l.to || k) !== day) list.push(TK.taskOccurrence(t, k)); // nachgeholt oder vorgezogen
      for (const o of list) own.items.push({ key: `${t.id}:${o.key}`, bird: byId.get(t.birdId) || null, o, state: o.state || 'offen', late: !o.state && o.date < day ? TK.days(o.date, day) : 0, early: o.state === 'erledigt' && o.on < day });
    }
    own.items.sort((a, b) => TK.byTaskTime(a.o, b.o));

    for (const g of [weigh, vaccines, own]) {
      for (const x of g.items) {
        if (x.early) g.early = (g.early || 0) + 1; // schon an einem früheren Tag erledigt und dort gezählt
        else if (x.state === 'erledigt') g.done++; else if (x.state === 'ausgelassen') g.skipped++; else if (x.late > 0) g.late++; else g.open++;
      }
    }
    const groups = { meds, weigh, vaccines, tasks: own };
    const sum = (k) => Object.values(groups).reduce((n, g) => n + g[k], 0);
    const done = sum('done');
    return { groups, done, total: done + sum('open'), overdue: sum('late'), skipped: sum('skipped'), early: own.early || 0 };
  };

  // --- Braucht Aufmerksamkeit: reine Hinweise auf vorhandene Einträge, keine Bewertung ---
  // Vergleich der Ortszeiten wie auf der Uhr abgelesen, damit die Sommerzeit keine Stunde verschiebt
  const wall = (at) => Date.UTC(at.slice(0, 4), at.slice(5, 7) - 1, at.slice(8, 10), at.slice(11, 13), at.slice(14, 16));
  const late = (n) => `seit ${TK.sinceDays(n)}`;
  TK.attentionAlerts = (birds, tasks, dash, day = TK.today(), now = TK.now()) => {
    const out = [];
    const add = (prio, bird, key, icon, title, text, day) => out.push({ prio, bird, key: `${key}`, icon, title, text, ...(day && { day }) }); // day: Gaben dieses Tages lassen sich nachtragen
    const watched = (b) => b.status === 'pflege' || dash.pets;
    const list = here(birds);

    // Gestern nicht abgehakte Gaben, aber nur, wenn die Checkliste davor überhaupt benutzt wurde
    const yesterday = TK.addDays(day, -1); const week = TK.addDays(day, -8);
    const usesList = list.some((b) => b.meds.some((m) => (m.given || []).some((x) => x.slice(0, 10) >= week && x.slice(0, 10) <= yesterday)));
    for (const { bird, meds, done, total } of usesList ? TK.medChecklist(birds, yesterday).items : []) {
      if (done === total) continue;
      const open = meds.map((m) => [m.name, TK.medSlots(m, yesterday).filter((x) => !x.on).map((x) => x.label)]).filter(([, l]) => l.length);
      add(1, bird, `gabe:${bird.id}:${yesterday}:${done}`, 'pill', `Gestern ${total - done === 1 ? 'eine Gabe' : `${total - done} Gaben`} nicht abgehakt`,
        open.map(([name, l]) => (l[0] === 'Gegeben' ? name : `${name} (${l.join(', ')})`)).join(' · '), yesterday);
    }
    for (const b of list) {
      const trend = dash.weight && watched(b) && TK.weightTrend(b, dash, day);
      if (trend?.alert) {
        const t = TK.trendText(trend, day);
        add(1, b, `gewicht:${b.id}:${trend.from.id}:${trend.from.weight}:${trend.to.id}:${trend.to.weight}`, 'scale', t.change, t.values);
      }
      for (const v of TK.openVaccines(b)) {
        if (v.nextDate < day) add(2, b, `impfung:${b.id}:${v.id}:${v.nextDate}`, 'syringe', `Impfung ${v.against} ${late(TK.days(v.nextDate, day))} überfällig`, `Vorgesehen am ${TK.fmt(v.nextDate)}`);
      }
      const w = TK.weighState(b, day);
      if (w?.late > 0) add(4, b, `wiegen:${b.id}:${w.due}`, 'scale', `Wiegen ${late(w.late)} überfällig`, w.last ? `Zuletzt ${TK.num(w.last.weight, 1)} g am ${TK.fmt(dayOf(w.last))}` : 'Noch kein Gewicht eingetragen');
      if (dash.gapHours && watched(b)) {
        const last = b.diary.filter((e) => e.at <= now).at(-1);
        const from = last?.at || `${b.intakeDate}T00:00`;
        const hours = (wall(now) - wall(from)) / 36e5;
        if (hours >= dash.gapHours) add(5, b, `eintrag:${b.id}:${last?.id || 'nie'}`, 'edit', last ? `Seit ${hours < 48 ? `${Math.floor(hours)} Stunden` : TK.sinceDays(Math.floor(hours / 24))} kein Eintrag` : 'Noch kein Tagebucheintrag', last ? `Zuletzt am ${TK.fmt(dayOf(last))} um ${last.at.slice(11)} Uhr` : `Aufgenommen am ${TK.fmt(b.intakeDate)}`);
      }
      for (const m of b.meds) {
        const left = m.to && TK.medActive(m, day) ? TK.days(day, m.to) : 9;
        if (left <= 1) add(6, b, `ende:${b.id}:${m.id}:${m.to}`, 'pill', `Behandlung endet ${left ? 'morgen' : 'heute'}`, m.name);
      }
    }
    const byId = index(birds);
    for (const t of tasks) {
      if (!TK.taskActive(t, byId)) continue;
      for (const o of TK.overdueOccurrences(t, day)) add(o.important ? 2 : 3, byId.get(t.birdId) || null, `aufgabe:${t.id}:${o.key}:${o.date}`, 'list', `${o.title} ${late(TK.days(o.date, day))} überfällig`, `Vorgesehen am ${TK.fmt(o.date)}`);
    }
    const hidden = new Map(dash.seen);
    return out.filter((a) => !hidden.has(a.key) || (hidden.get(a.key) && hidden.get(a.key) <= day))
      .sort((a, b) => a.prio - b.prio || (a.bird?.nr ?? 1e9) - (b.bird?.nr ?? 1e9) || a.key.localeCompare(b.key));
  };

  // --- Demnächst: von heute bis in dash.ahead Tagen. Serien und Wiegen stehen nur mit dem nächsten Termin darin. ---
  TK.upcomingEvents = (birds, tasks, dash, day = TK.today()) => {
    const end = TK.addDays(day, dash.ahead);
    const out = [];
    const add = (date, kind, key, bird, title, extra) => { if (date >= day && date <= end) out.push({ date, kind, key, bird, title, time: '', ...extra }); };
    for (const b of here(birds)) {
      for (const v of TK.openVaccines(b)) add(v.nextDate, 'vaccines', `impfung:${v.id}`, b, `${TK.VACCINE_NEXT[v.nextKind] || 'Impfung'} ${v.against}`, { v });
      for (const m of b.meds) if (m.to && (!m.from || m.from <= m.to)) add(m.to, 'end', `ende:${b.id}:${m.id}:${m.to}`, b, `Behandlung endet: ${m.name}`);
      const w = TK.weighState(b, day);
      if (w) add(w.state === 'offen' ? (w.late ? '' : day) : w.next, 'weigh', `wiegen:${b.id}`, b, 'Wiegen');
    }
    const byId = index(birds);
    for (const t of tasks) {
      if (!TK.taskActive(t, byId)) continue;
      const next = TK.nextOccurrence(t, day);
      for (const o of [...TK.taskOccurrences(t, day, day).filter((x) => !x.state), ...(next ? [next] : [])]) add(o.date, 'tasks', `${t.id}:${o.key}`, byId.get(t.birdId) || null, o.title, { o, time: o.time });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99') || (a.bird?.nr ?? 1e9) - (b.bird?.nr ?? 1e9) || a.title.localeCompare(b.title, 'de'));
  };
  TK.dayTitle = (d, day = TK.today()) => {
    const n = TK.days(day, d);
    if (n >= -1 && n <= 2) return ['Gestern', 'Heute', 'Morgen', 'Übermorgen'][n + 1];
    const year = d.slice(0, 4) !== day.slice(0, 4) && n > 180;
    return new Date(`${d}T12:00`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', ...(year && { year: 'numeric' }) });
  };

  TK.dashboardSummary = (birds, tasks, dash, day = TK.today(), now = TK.now()) => ({
    day, daily: TK.dailyTasks(birds, tasks, dash, day), alerts: TK.attentionAlerts(birds, tasks, dash, day, now), upcoming: TK.upcomingEvents(birds, tasks, dash, day),
  });
}
