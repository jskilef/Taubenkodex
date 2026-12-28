// Eigene Aufgaben: Liste, Formular und alles, was sich mit einem Termin tun lässt.
{
  const { h, $, icon, raw } = TK;
  const S = TK.state;
  const checked = (c) => c && raw('checked');
  const birdsById = () => new Map(S.birds.map((b) => [b.id, b]));

  // Tag auswählen, zum Verschieben. Rückgabe: Datum oder null
  TK.pickDay = async (title) => {
    const t = TK.today();
    let day = null;
    await TK.sheet({
      title, submit: 'Verschieben',
      body: h`<div class="chips">${[['Morgen', 1], ['Übermorgen', 2], ['In einer Woche', 7]].map(([l, n]) => h`<button type="button" class="chip" data-day="${TK.addDays(t, n)}">${l}</button>`)}</div>
        <label class="field">Neuer Tag<input type="date" id="t-to" name="to" value="${TK.addDays(t, 1)}" min="${TK.addDays(t, 1)}"></label>`,
      onOpen: (d) => d.addEventListener('click', (e) => { const b = e.target.closest('[data-day]'); if (b) $('#t-to', d).value = b.dataset.day; }),
      onSubmit: (fd) => {
        if (!TK.isDate(fd.get('to')) || fd.get('to') <= t) return 'Bitte einen Tag ab morgen wählen.';
        day = fd.get('to');
      },
    });
    return day;
  };

  // --- Eine Zeile je Termin, auf Startseite, Aufgabenliste und Steckbrief gleich ---
  TK.taskRow = (o, { today = TK.today(), dated = false, bird = birdsById().get(o.task.birdId), hideBird = false } = {}) => {
    const late = !o.state && o.date < today ? TK.days(o.date, today) : 0;
    const info = [
      (dated || late > 0) && TK.dayTitle(o.date, today), o.time && `${o.time} Uhr`, !hideBird && bird && TK.birdName(bird), TK.repeatText(o.task),
      o.state === 'erledigt' && o.on < o.date && `bereits am ${TK.fmt(o.on)} erledigt`,
    ].filter(Boolean).join(' · ');
    const done = o.state === 'erledigt';
    return h`<li class="dash-item ${o.state && 'done'}">
      <button type="button" class="dash-main" data-act="task-menu" data-task="${o.task.id}" data-occ="${o.key}">
        <span class="dash-title"><b>${o.title}</b>${o.important && h` <span class="flag">${icon('alert')}Wichtig</span>`}${late > 0 && h` <span class="flag late">überfällig</span>`}${o.state === 'ausgelassen' && h` <span class="flag">ausgelassen</span>`}</span>
        ${info && h`<small>${info}</small>`}${o.notes && h`<small class="dash-note">${o.notes}</small>`}</button>
      <button type="button" class="done-btn ${done && 'on'}" data-act="task-done" data-task="${o.task.id}" data-occ="${o.key}" data-to="${done ? '' : 'erledigt'}" data-mark="${TK.taskMark(o.task, o.key)}" aria-pressed="${done ? 'true' : 'false'}" aria-label="${o.title}${bird ? `, ${TK.birdName(bird)}` : ''}: erledigt">${icon('check')}</button></li>`;
  };

  // --- Formular ---
  // t: vorhandene Aufgabe · key: gewählter Termin · one: nur diesen Termin ändern · preset: Vorgaben für eine neue
  const LABEL = { title: 'Titel', birdId: 'Taube', date: 'Datum', time: 'Uhrzeit', notes: 'Notizen', important: 'Wichtig', plan: 'Wiederholung', until: 'Ende' };
  // Was das Formular von einer Aufgabe zeigt. null: Den Termin gibt es nicht mehr
  const values = (t, key, one) => {
    const o = TK.taskOccurrence(t, key);
    if (one && !o) return null;
    const { title, date, time, notes, important } = (one || !t.unit) && o ? o : t;
    return { title, date, time, notes, important, ...(!one && { birdId: t.birdId, plan: [t.unit, t.every], until: t.until }) };
  };
  const read = (fd, one) => {
    const p = fd.get('plan');
    const every = p === 'eigen' ? Number(fd.get('every').trim() || NaN) : 1;
    return {
      title: TK.str(fd.get('title'), 120), date: fd.get('date'), time: fd.get('time'), notes: TK.str(fd.get('notes'), 1000), important: fd.has('important'),
      ...(!one && { birdId: fd.get('birdId'), plan: p ? [p === 'eigen' ? fd.get('unit') : p, every] : ['', 0], until: p ? fd.get('until') : '' }),
    };
  };
  const taskSheet = async ({ t = null, key = '', one = false, preset = {} } = {}) => {
    const today = TK.today();
    const start = t && values(t, key, one);
    if (t && !start) { TK.render(); return; }
    let first = null; // Eingaben beim Öffnen
    const v = t ? { ...t, ...start }
      : { title: '', birdId: '', date: today, time: '', notes: '', important: false, unit: '', every: 1, until: '', ...preset };
    const birds = S.birds.filter((b) => TK.isHere(b) || b.id === v.birdId).sort((a, b) => TK.birdName(a).localeCompare(TK.birdName(b), 'de'));
    const ideas = [...new Set([...S.tasks.map((x) => x.title).reverse(), ...TK.TASK_IDEAS])].slice(0, 40);
    const plan = !v.unit ? '' : v.every === 1 ? v.unit : 'eigen';
    const id = t?.id || TK.uuid(); // eine Kennung je Fenster: Doppeltes Tippen legt nichts doppelt an
    const nextId = TK.uuid(); // falls eine andere Taube die Aufgabe übernimmt
    await TK.sheet({
      title: !t ? 'Neue Aufgabe' : one ? 'Nur diesen Termin ändern' : t.unit ? 'Ganze Serie ändern' : 'Aufgabe bearbeiten', submit: 'Speichern',
      body: h`<label class="field">Was ist zu tun?<input id="t-title" name="title" value="${v.title}" maxlength="120" autocomplete="off" list="t-ideas"></label><datalist id="t-ideas">${ideas.map((x) => h`<option value="${x}">`)}</datalist>
        ${!t && h`<div class="chips ideas">${['Verband wechseln', 'Kontrolltermin', 'Voliere reinigen', 'Fütterung'].map((x) => h`<button type="button" class="chip" data-idea="${x}">${x}</button>`)}</div>`}
        ${!one && h`<label class="field">Taube (optional)<select id="t-bird" name="birdId"><option value="">Keine bestimmte</option>${birds.map((b) => h`<option value="${b.id}" ${b.id === v.birdId && raw('selected')}>${TK.birdName(b)}${b.name && ` (${TK.nr(b.nr)})`}</option>`)}</select></label>`}
        <div class="pair"><label class="field">${t?.unit && !one ? 'Beginn' : 'Datum'}<input type="date" id="t-date" name="date" value="${v.date}"></label><label class="field">Uhrzeit (optional)<input type="time" id="t-time" name="time" value="${v.time}"></label></div>
        ${!one && h`<label class="field">Wiederholen<select id="t-plan" name="plan">${[['', 'Nicht wiederholen'], ['tag', 'Täglich'], ['woche', 'Wöchentlich'], ['monat', 'Monatlich'], ['eigen', 'Eigener Abstand']].map(([k, l]) => h`<option value="${k}" ${k === plan && raw('selected')}>${l}</option>`)}</select></label>
        <div class="pair" id="t-own" ${plan !== 'eigen' && raw('hidden')}><label class="field">Alle<input id="t-every" name="every" inputmode="numeric" maxlength="3" autocomplete="off" value="${v.every > 1 ? v.every : 2}"></label>
          <label class="field">Einheit<select id="t-unit" name="unit">${Object.entries(TK.TASK_UNITS).map(([k, [, l]]) => h`<option value="${k}" ${k === v.unit && raw('selected')}>${l}</option>`)}</select></label></div>
        <label class="field" id="t-end" ${!plan && raw('hidden')}>Endet am (optional)<input type="date" id="t-until" name="until" value="${v.until}"></label>`}
        <label class="switch">Wichtig<input type="checkbox" name="important" ${checked(v.important)}></label>
        <label class="field">Notizen (optional)<textarea id="t-notes" name="notes" rows="2" maxlength="1000">${v.notes}</textarea></label>
        ${t && !one && TK.taskHistory(t).length > 0 && h`<p class="hint" id="t-over" hidden>Für die neue Auswahl beginnt die Aufgabe neu. Was schon erledigt oder ausgelassen ist, bleibt, wo es war.</p>`}
        ${t?.unit && !one && h`<p class="hint">Ändern sich Beginn oder Abstand, gilt der neue Plan ab heute. Was schon erledigt ist, bleibt im Verlauf.</p>`}`,
      onOpen: (d) => {
        first = read(new FormData($('form', d)), one);
        $('#t-bird', d)?.addEventListener('change', (e) => { const x = $('#t-over', d); if (x) x.hidden = e.target.value === t.birdId; });
        if (!t) $('#t-title', d).focus();
        d.addEventListener('click', (e) => { const b = e.target.closest('[data-idea]'); if (b) { $('#t-title', d).value = b.dataset.idea; } });
        $('#t-plan', d)?.addEventListener('change', (e) => { $('#t-own', d).hidden = e.target.value !== 'eigen'; $('#t-end', d).hidden = !e.target.value; });
      },
      onSubmit: async (fd) => {
        const n = read(fd, one);
        if (!n.title) return 'Bitte angeben, was zu tun ist.';
        if (!TK.isDate(n.date)) return 'Bitte ein gültiges Datum angeben.';
        if (!one) {
          const [unit, every] = n.plan;
          if (unit && !(Number.isInteger(every) && every >= 1 && every <= 365)) return 'Bitte beim Abstand eine Zahl von 1 bis 365 angeben.';
          if (n.until && !TK.isDate(n.until)) return 'Bitte ein gültiges Enddatum angeben.';
          if (n.until && n.until < n.date) return 'Das Ende liegt vor dem Beginn.';
        }
        const flat = ({ plan: p, ...x }) => (p ? { ...x, unit: p[0], every: p[1] } : x);
        if (!t) {
          const w = flat(n);
          await TK.store.editTask(id, (cur) => cur || { ...w, since: w.unit && w.date < TK.today() ? TK.today() : '' }); // ein Beginn in der Vergangenheit bestimmt nur den Rhythmus
          TK.toast('Aufgabe eingetragen'); TK.refresh(); return;
        }
        let split = false;
        for (let base = start; ;) {
          let both = null; let seen = null;
          await TK.store.editTask(id, (cur) => {
            both = null; split = false;
            if (!cur) throw new Error('Diese Aufgabe gibt es nicht mehr.');
            seen = values(cur, key, one);
            if (!seen) throw new Error('Diesen Termin gibt es nicht mehr.');
            const m = TK.mergeForm({ first, now: n, base, cur: seen });
            if (m.both.length) { both = m.both; return null; }
            if (!m.changed.length) return null;
            const w = flat(m.next);
            if (w.until && w.until < w.date) throw new Error('Das Ende liegt vor dem Beginn.');
            if (one) return TK.taskEditOne(cur, key, w);
            const pair = TK.taskHandOver(cur, w, key, TK.today(), nextId);
            split = !!pair;
            return pair || TK.taskEditAll(cur, w, key, TK.today());
          }, nextId);
          if (!both) break;
          if (!await TK.askBoth(both.map((k) => LABEL[k]))) return 'Noch nicht gespeichert.';
          base = seen;
        }
        TK.toast(split ? 'Neu begonnen, Erledigtes bleibt bei der bisherigen Aufgabe' : 'Aufgabe gespeichert'); TK.refresh();
      },
    });
  };

  // --- Aktionen ---
  // Wendet eine Änderung auf den aktuellen Stand an, auch wenn ein anderer Tab schneller war.
  // key, mark: Termin und sein Kennzeichen, wie er angezeigt wurde. Steht dort inzwischen etwas anderes, wird erst nachgefragt.
  const edit = async (id, make, text, { el, key, mark } = {}) => {
    for (let seen = mark; ;) {
      let now = null;
      await TK.store.editTask(id, (cur) => {
        now = null;
        if (!cur) throw new Error('Diese Aufgabe gibt es nicht mehr.');
        if (key && TK.taskMark(cur, key) !== seen) { now = cur; return null; }
        return make(cur);
      });
      if (!now) break;
      await TK.refresh();
      seen = TK.taskMark(now, key);
      if (!seen) { TK.toast('Diesen Termin gibt es nicht mehr. Es wurde nichts geändert.', true); return; }
      const o = TK.taskOccurrence(now, key); const bird = birdsById().get(now.birdId);
      if (!await TK.confirm('Die Aufgabe wurde inzwischen geändert', `Hier steht jetzt: ${[`„${o.title}“`, bird && TK.birdName(bird), TK.fmt(o.date), o.time && `${o.time} Uhr`, o.notes].filter(Boolean).join(', ')}. Trotzdem fortfahren?`, 'Fortfahren', false)) return;
    }
    if (text) TK.toast(text);
    await TK.refresh(el);
  };
  const removeTask = async (t, key, at) => {
    const today = TK.today();
    if (!t.unit) {
      if (!await TK.confirm(`„${t.title}“ löschen?`, 'Die Aufgabe verschwindet samt Verlauf.')) return;
    } else {
      const how = await TK.choose({
        title: `„${t.title}“ löschen?`, body: h`<p>Diese Aufgabe wiederholt sich ${TK.repeatText(t)}.</p>`,
        options: [key && ['one', `Nur den Termin am ${TK.fmt(TK.taskOccurrence(t, key)?.date || key)}`, 'calendar'], ['end', 'Serie ab heute beenden, Verlauf behalten', 'skip'], ['all', 'Ganze Serie samt Verlauf löschen', 'trash', true]],
      });
      if (!how) return;
      if (how === 'one') return edit(t.id, (cur) => TK.taskSetState(cur, key, 'weg'), 'Termin gelöscht', at);
      if (how === 'end') return edit(t.id, (cur) => TK.taskEnd(cur, today), 'Serie beendet');
    }
    await TK.store.deleteTask(t.id);
    TK.toast('Aufgabe gelöscht'); await TK.refresh();
  };
  const taskIcs = async (t, o, bird) => {
    const slug = o.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'aufgabe';
    await TK.saveFile(`aufgabe-${slug}-${o.date}.ics`, TK.eventIcs({
      uid: `taubenkodex-aufgabe-${t.id}-${o.key}`, prod: 'Aufgaben', date: o.date, time: o.time,
      summary: `${o.title}${bird ? ` – ${TK.birdName(bird)} (${TK.nr(bird.nr)})` : ''}`,
      desc: [bird && `Taube: ${TK.birdName(bird)} (${TK.nr(bird.nr)})`, o.notes].filter(Boolean).join('\n'),
      alarm: `${o.time ? '' : 'Morgen: '}${o.title}${bird ? ` für ${TK.birdName(bird)}` : ''}`,
    }), 'text/calendar;charset=utf-8');
    TK.toast('Kalendertermin gespeichert');
  };
  const taskMenu = async (t, key) => {
    const o = TK.taskOccurrence(t, key);
    const bird = birdsById().get(t.birdId);
    const active = TK.taskActive(t, birdsById());
    const open = o && !o.state && active;
    const what = o && [TK.fmt(o.date) + (o.time && `, ${o.time} Uhr`), o.state === 'erledigt' ? `erledigt am ${TK.fmt(o.on)}` : o.state, o.moved && `verschoben vom ${TK.fmt(o.key)}`].filter(Boolean).join(' · ');
    const pick = await TK.choose({
      title: o?.title || t.title,
      body: h`${what && h`<p>${what}</p>`}${[bird && `Taube: ${TK.birdName(bird)}`, t.unit && `Wiederholt sich ${TK.repeatText(t)}`].filter(Boolean).map((x) => h`<p class="hint">${x}</p>`)}${(o?.notes || t.notes) && h`<p class="pre">${o ? o.notes : t.notes}</p>`}`,
      options: [
        open && ['done', 'Erledigt', 'check'], o?.state && active && ['open', 'Wieder öffnen', 'back'],
        open && ['move', 'Verschieben', 'calendar'], open && ['skip', 'Auslassen', 'skip'],
        t.unit && open && ['one', 'Nur diesen Termin ändern', 'edit'], ['all', t.unit ? 'Ganze Serie ändern' : 'Bearbeiten', 'edit'],
        open && ['ics', 'In den Kalender', 'calendar'], bird && ['bird', `Zu ${TK.birdName(bird)}`, 'kodex'], ['del', 'Löschen', 'trash', true],
      ],
    });
    const { id } = t;
    const at = { key, mark: TK.taskMark(t, key) };
    if (pick === 'done') return edit(id, (cur) => TK.taskSetState(cur, key, 'erledigt', TK.today()), 'Erledigt', at);
    if (pick === 'open') return edit(id, (cur) => TK.taskSetState(cur, key, '', TK.today()), 'Wieder offen', at);
    if (pick === 'skip') return edit(id, (cur) => TK.taskSetState(cur, key, 'ausgelassen'), 'Ausgelassen, zählt nicht als erledigt', at);
    if (pick === 'move') { const to = await TK.pickDay(`„${o.title}“ verschieben`); return to && edit(id, (cur) => TK.taskMove(cur, key, to), `Verschoben auf ${TK.fmt(to)}`, at); }
    if (pick === 'one') return taskSheet({ t, key, one: true });
    if (pick === 'all') return taskSheet({ t, key: t.unit ? key : t.date });
    if (pick === 'ics') return taskIcs(t, o, bird);
    if (pick === 'bird') return TK.go(`taube-${bird.id}`);
    if (pick === 'del') return removeTask(t, open ? key : '', at);
  };
  const taskOf = (el) => { const t = S.tasks.find((x) => x.id === el.dataset.task); if (!t) TK.render(); return t; };
  Object.assign(TK.actions, {
    'task-add': (el) => taskSheet({ preset: { birdId: el.dataset.bird || '' } }),
    'task-menu': (el) => { const t = taskOf(el); if (t) return taskMenu(t, el.dataset.occ); },
    // Es gilt, was man sieht: Der Knopf nennt den gewünschten Zustand und den Termin, zweimal tippen ändert nichts doppelt
    'task-done': (el) => { const { task, occ, to, mark } = el.dataset; if (TK.isDate(occ)) return edit(task, (cur) => TK.taskSetState(cur, occ, to === 'erledigt' ? 'erledigt' : '', TK.today()), '', { el, key: occ, mark }); },
  });

  // --- Im Steckbrief: was für diese Taube ansteht ---
  const openRows = (t, today) => {
    const next = TK.nextOccurrence(t, today);
    return [...TK.overdueOccurrences(t, today), ...TK.taskOccurrences(t, today, today), ...(next ? [next] : [])];
  };
  TK.taskSection = (b) => {
    if (!TK.isHere(b)) return '';
    const today = TK.today();
    const rows = S.tasks.filter((t) => t.birdId === b.id).flatMap((t) => openRows(t, today)).sort(TK.byTaskTime);
    return h`<section class="panel tasks"><header><h2>Aufgaben</h2><button class="btn small" data-act="task-add" data-bird="${b.id}">${icon('plus')}Aufgabe</button></header>
      ${rows.length ? h`<ul class="dash-list">${rows.map((o) => TK.taskRow(o, { today, dated: true, bird: b, hideBird: true }))}</ul>` : h`<p class="hint">Nichts geplant. Hier lassen sich zum Beispiel Verbandwechsel oder Kontrolltermine festhalten.</p>`}</section>`;
  };

  // --- Alle Aufgaben ---
  TK.views.aufgaben = (el) => {
    const today = TK.today();
    const byId = birdsById();
    const active = S.tasks.filter((t) => TK.taskActive(t, byId));
    const paused = S.tasks.filter((t) => !TK.taskActive(t, byId));
    const rows = active.flatMap((t) => openRows(t, today)).sort(TK.byTaskTime);
    const late = rows.filter((o) => !o.state && o.date < today);
    const now = rows.filter((o) => o.date === today);
    const next = rows.filter((o) => o.date > today);
    const shown = new Set(rows.map((o) => `${o.task.id}:${o.key}`));
    const past = active.flatMap(TK.taskHistory).filter((o) => !shown.has(`${o.task.id}:${o.key}`)).sort((a, b) => TK.byTaskTime(b, a));
    const listed = new Set([...rows, ...past].map((o) => o.task.id));
    const over = active.filter((t) => !listed.has(t.id)); // beendete Serien ohne Verlauf: sollen sich trotzdem löschen lassen
    const block = (title, list, dated) => list.length > 0 && h`<section class="panel"><h2>${title}</h2><ul class="dash-list">${list.map((o) => TK.taskRow(o, { today, dated }))}</ul></section>`;
    const plain = (t, why) => h`<li class="dash-item"><button type="button" class="dash-main" data-act="task-menu" data-task="${t.id}" data-occ=""><span class="dash-title"><b>${t.title}</b></span><small>${why}</small></button></li>`;
    const why = (t) => { const b = byId.get(t.birdId); return b ? `${TK.birdName(b)} · ${TK.STATUS[b.status].label}` : 'Taube gelöscht'; };
    const unfolded = TK.$$('details[open]', el).map((d) => d.dataset.k);
    const fold = (k) => h`<details data-k="${k}" ${unfolded.includes(k) && raw('open')}>`;
    el.innerHTML = h`<div class="wrap narrow">
      <div class="topbar"><a class="round" href="#${TK.home}" aria-label="Zurück zur Übersicht">${icon('back')}</a><h1 class="grow">Aufgaben</h1>
        <button type="button" class="btn small primary" data-act="task-add">${icon('plus')}Aufgabe</button></div>
      ${!S.tasks.length && h`<div class="panel empty"><h2>Noch keine Aufgaben</h2><p class="hint">Trag ein, woran du denken willst: Verband wechseln, Kontrolltermin, Voliere reinigen. Einmalig oder regelmäßig.</p></div>`}
      ${block('Überfällig', late)}${block('Heute', now)}${block('Demnächst', next, true)}
      ${past.length + over.length > 0 && h`<section class="panel">${raw(fold('past'))}<summary>Verlauf (${past.length + over.length})</summary><ul class="dash-list">${past.slice(0, 100).map((o) => TK.taskRow(o, { today, dated: true }))}${over.map((t) => plain(t, 'Beendet'))}</ul>
        ${past.length > 100 && h`<p class="hint">Gezeigt werden die letzten 100.</p>`}</details></section>`}
      ${paused.length > 0 && h`<section class="panel">${raw(fold('paused'))}<summary>Ruhende Aufgaben (${paused.length})</summary><p class="hint">Diese Tauben sind nicht mehr da. Kommt eine zurück in Pflege, leben ihre Aufgaben wieder auf.</p><ul class="dash-list">${paused.map((t) => plain(t, why(t)))}</ul></details></section>`}</div>`;
  };
}
