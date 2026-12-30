// Übersicht auf der Startseite: Heute, Braucht Aufmerksamkeit, Demnächst. Gerechnet wird in dashboard.js, hier wird gezeigt und bedient.
{
  const { h, $, icon, raw } = TK;
  const S = TK.state;
  // So viele Zeilen je Bereich, der Rest auf Wunsch: Bis zu den Tauben soll es nicht weit sein.
  const CAP = 4; const CAP_ALERTS = 3; const CAP_SOON = 5;
  const GROUP_ICON = { meds: 'pill', weigh: 'scale', vaccines: 'syringe', tasks: 'list' };
  const checked = (c) => c && raw('checked');
  // Nur für diese Sitzung: was gerade auf- oder zugeklappt ist, ob alles gezeigt wird, und die Reihenfolge beim Öffnen der Seite.
  // Abgehaktes bleibt so lange an seinem Platz, sonst rutscht die nächste Zeile unter den Finger.
  let open = {};
  let all = {};
  let pinned = {};
  let html = {}; // zuletzt gezeigter Stand je Abschnitt

  const isOpen = (k) => open[k] ?? !S.settings.dash.closed.includes(k);
  const chevron = (k) => h`<span class="chev">${icon(isOpen(k) ? 'prev' : 'following')}</span>`;
  const small = (d) => `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
  TK.dueShort = (left) => (left < 0 ? 'überfällig' : left === 0 ? 'heute' : left === 1 ? 'morgen' : `in ${TK.sinceDays(left)}`);

  // --- Reihenfolge und Kürzung ---
  const isDone = (x) => (x.state ? x.state !== 'offen' : x.complete);
  const pick = (g, items) => {
    const key = (x) => x.key || x.bird.id;
    const { showDone } = S.settings.dash;
    const old = pinned[g];
    let list = items.filter((x) => showDone || !isDone(x) || old?.includes(key(x)));
    if (old) {
      const at = (x) => { const i = old.indexOf(key(x)); return i < 0 ? 1e9 : i; };
      list = list.map((x, i) => [x, i]).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map(([x]) => x);
    } else list = [...list.filter((x) => !isDone(x)), ...list.filter(isDone)];
    pinned[g] = list.map(key);
    return { shown: all[g] ? list : list.slice(0, CAP), more: all[g] ? 0 : Math.max(0, list.length - CAP) };
  };
  const moreButton = (g, n) => n > 0 && h`<button type="button" class="link" data-act="dash-all" data-key="${g}">${n === 1 ? '1 weitere anzeigen' : `${n} weitere anzeigen`}</button>`;

  // --- Heute ---
  const medsBody = (g) => {
    const { shown } = pick('meds', g.items);
    const openBirds = g.items.filter((x) => !x.complete).length;
    const total = g.done + g.open;
    return h`<ul class="dash-list">${shown.map(({ bird, meds, complete }) => h`<li class="dash-item med ${complete && 'done'}"><div class="dash-meds">
        <a href="#taube-${bird.id}"><b>${TK.birdName(bird)}</b> <small>${TK.nr(bird.nr)}</small></a>
        ${meds.map((m) => h`<div><p>${m.name}${m.dose && h` <small>${m.dose}</small>`}</p>${TK.medDoseButtons(bird, m)}</div>`)}</div></li>`)}</ul>
      <a class="todo-bar ${openBirds === 0 && 'done'}" href="#medikamente">${icon('pill')}<span><b>Medikamente heute</b><small>${g.done} von ${total} ${total === 1 ? 'Gabe' : 'Gaben'} · ${openBirds === 0 ? 'Alles erledigt' : openBirds === 1 ? '1 Taube offen' : `${openBirds} Tauben offen`}</small></span>${icon('next')}</a>`;
  };
  const weighBody = (g) => {
    const { shown, more } = pick('weigh', g.items);
    return h`<ul class="dash-list">${shown.map(({ bird, state, late, w }) => h`<li class="dash-item ${state !== 'offen' && 'done'}">
        <button type="button" class="dash-main" data-act="weigh-menu" data-bird="${bird.id}"><span class="dash-title"><b>${TK.birdName(bird)}</b> <small>${TK.nr(bird.nr)}</small>${late > 0 && h` <span class="flag late">seit ${TK.sinceDays(late)} überfällig</span>`}${state === 'ausgelassen' && h` <span class="flag">ausgelassen</span>`}</span>
          <small>${w.last ? `${state === 'erledigt' ? 'Heute' : 'Zuletzt'} ${TK.num(w.last.weight, 1)} g${state === 'erledigt' ? '' : ` am ${small(w.last.at.slice(0, 10))}`}` : 'Noch kein Gewicht'}</small></button>
        ${state === 'erledigt' ? h`<span class="done-btn on" role="img" aria-label="Gewogen">${icon('check')}</span>` : h`<button type="button" class="btn small" data-act="weigh-now" data-bird="${bird.id}" aria-label="${TK.birdName(bird)} wiegen">${icon('scale')}Wiegen</button>`}</li>`)}</ul>${moreButton('weigh', more)}`;
  };
  const vaccinesBody = (g) => {
    const n = g.open + g.late + g.soon.length;
    const { shown, more } = pick('vaccines', g.items);
    return h`<div class="vac-note ${g.open + g.late > 0 && 'warn'}">${n > 0 && h`<p class="hint">${n === 1 ? '1 Impfung steht an' : `${n} Impfungen stehen an`}</p>`}
      ${shown.length > 0 && h`<ul class="dash-list">${shown.map(({ bird, v, left, state }) => h`<li class="dash-item ${state === 'erledigt' && 'done'}">
        <a class="dash-main" href="#taube-${bird.id}"><b>${TK.birdName(bird)} (${v.against}, ${state === 'erledigt' ? 'erledigt' : TK.dueShort(left)})</b><small>${TK.VACCINE_NEXT[v.nextKind] || 'Folgetermin'} am ${TK.fmt(v.nextDate)}</small></a>
        ${state === 'erledigt' ? h`<span class="done-btn on" role="img" aria-label="Eingetragen">${icon('check')}</span>` : h`<button type="button" class="btn small" data-act="vac-followup" data-bird="${bird.id}" data-vac="${v.id}" aria-label="Impfung ${v.against} für ${TK.birdName(bird)} eintragen">Eintragen</button>`}</li>`)}</ul>`}${moreButton('vaccines', more)}
      ${g.soon.length > 0 && h`<p class="dash-soon">Demnächst: ${g.soon.slice(0, 4).map(({ bird, v, left }, i) => h`${i > 0 && ', '}<a href="#taube-${bird.id}">${TK.birdName(bird)} (${v.against}, ${TK.dueShort(left)})</a>`)}${g.soon.length > 4 && ` und ${g.soon.length - 4} weitere`}</p>`}</div>`;
  };
  const tasksBody = (g, today) => {
    const { shown, more } = pick('tasks', g.items);
    return h`<ul class="dash-list">${shown.map((x) => TK.taskRow(x.o, { today, bird: x.bird }))}</ul>${moreButton('tasks', more)}`;
  };
  const BODY = { meds: medsBody, weigh: weighBody, vaccines: vaccinesBody, tasks: tasksBody };
  const countText = (k, g) => [
    g.open > 0 && `${g.open}\u00a0${k === 'vaccines' ? 'fällig' : 'offen'}`, g.late > 0 && `${g.late}\u00a0überfällig`,
  ].filter(Boolean).join(' · ') || (g.done || g.early ? 'Erledigt' : g.skipped ? 'Ausgelassen' : g.soon?.length ? `${g.soon.length} demnächst` : '');
  const progress = ({ done, total, overdue, skipped, early }) => {
    const extra = [overdue > 0 && `${overdue}\u00a0überfällig`, skipped > 0 && `${skipped}\u00a0ausgelassen`].filter(Boolean).join(' · ');
    if (!total) return h`<p class="dash-sum">${extra || (early ? 'Was heute anstand, ist schon erledigt.' : 'Für heute steht nichts an.')}</p>`;
    const text = `${done} von ${total} ${total === 1 ? 'Aufgabe' : 'Aufgaben'} erledigt`;
    return h`<div class="dash-progress"><p class="dash-sum"><b>${text}</b>${extra && h` <span>${extra}</span>`}</p>
      <div class="progress" role="progressbar" aria-label="Fortschritt heute" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-valuetext="${[text, extra].filter(Boolean).join(', ')}"><i style="width:${Math.round((done / total) * 100)}%"></i></div>
      ${done === total && h`<p class="dash-all-done">${icon('check')}${overdue ? 'Was heute dran war, ist geschafft.' : 'Alles geschafft für heute. Danke, dass du dich kümmerst!'}</p>`}</div>`;
  };
  const head = (k, extra) => h`<header><h2><button type="button" class="dash-head" data-act="dash-toggle" data-key="${k}" aria-expanded="${isOpen(k) ? 'true' : 'false'}" aria-controls="dash-in-${k}">${TK.DASH_SECTIONS[k]}${chevron(k)}</button></h2>${extra}</header>`;
  const addTask = () => h`<button type="button" class="btn small" data-act="task-add">${icon('plus')}Aufgabe</button>`;
  TK.addTaskButton = addTask;
  const allTasks = () => S.tasks.length > 0 && h`<a class="dash-link" href="#aufgaben">Alle Aufgaben${icon('next')}</a>`;
  const heute = ({ daily, day }) => h`${head('heute', addTask())}${progress(daily)}
    <div id="dash-in-heute" class="dash-in" ${!isOpen('heute') && raw('hidden')}>${Object.entries(daily.groups).map(([k, g]) => (g.items.length || g.soon?.length) > 0 && h`<div class="dash-group" data-group="${k}">
      <h3><button type="button" class="dash-row" data-act="dash-toggle" data-key="${k}" aria-expanded="${isOpen(k) ? 'true' : 'false'}" aria-controls="dash-in-${k}">${icon(GROUP_ICON[k])}<span>${TK.DASH_GROUPS[k]}</span><span class="dash-n ${g.late > 0 && 'late'} ${!g.open && !g.late && g.done > 0 && 'ok'}">${g.late > 0 && icon('alert')}${!g.open && !g.late && g.done > 0 && icon('check')}${countText(k, g)}</span>${chevron(k)}</button></h3>
      <div id="dash-in-${k}" class="dash-body" ${!isOpen(k) && raw('hidden')}>${BODY[k](g, day)}</div></div>`)}${allTasks()}</div>`;

  // --- Braucht Aufmerksamkeit: je Taube eine Karte mit allen Hinweisen ---
  const byBird = (alerts) => {
    const m = new Map();
    for (const a of alerts) { const k = a.bird?.id || ''; m.set(k, [...(m.get(k) || []), a]); }
    return [...m.values()];
  };
  const achtung = ({ alerts }) => {
    const groups = byBird(alerts);
    if (!groups.length) return '';
    const shown = all.achtung ? groups : groups.slice(0, CAP_ALERTS);
    return h`${head('achtung', h`<span class="dash-n">${groups.length}</span>`)}<div id="dash-in-achtung" class="dash-in" ${!isOpen('achtung') && raw('hidden')}><ul class="dash-list">${shown.map((l) => {
      const { bird } = l[0];
      const name = bird ? TK.birdName(bird) : 'Ohne Taube';
      const missed = l.find((a) => a.day);
      return h`<li class="dash-item ${missed && 'has-do'}"><a class="dash-main" href="#${bird ? `taube-${bird.id}` : 'aufgaben'}"><span class="dash-title"><b>${name}</b>${bird && h` <small>${TK.nr(bird.nr)}</small>`}</span>
        ${l.map((a) => h`<span class="alert-line">${icon(a.icon)}<span>${a.title}${a.text && h`<small>${a.text}</small>`}</span></span>`)}</a>
        <button type="button" class="round" data-act="alert-hide" data-bird="${bird?.id || ''}" aria-label="Hinweise zu ${name} ausblenden">${icon('x')}</button>
        ${missed && h`<a class="btn small alert-do" href="#medikamente-${missed.day}" aria-label="Gaben nachtragen: ${name}, gestern">${icon('check')}Gaben nachtragen</a>`}</li>`;
    })}</ul>${moreButton('achtung', groups.length - shown.length)}</div>`;
  };

  // --- Demnächst ---
  const demnaechst = ({ upcoming, alerts, day }) => {
    const { hidden } = S.settings.dash;
    const told = new Set(hidden.includes('achtung') ? [] : alerts.map((a) => a.key));
    // Was heute ansteht, steht schon oben
    const list = upcoming.filter((e) => !told.has(e.key) && (e.date > day || e.kind === 'end' || hidden.includes('heute')));
    if (!list.length) return '';
    const shown = all.demnaechst ? list : list.slice(0, CAP_SOON);
    const days = [...new Set(shown.map((e) => e.date))];
    const main = (e) => h`<span>${e.time && `${e.time} Uhr · `}${e.title}${e.bird && h` · <b>${TK.birdName(e.bird)}</b>`}</span>`;
    return h`${head('demnaechst')}<div id="dash-in-demnaechst" class="dash-in" ${!isOpen('demnaechst') && raw('hidden')}>${days.map((d) => h`<div class="dash-day"><h3>${TK.dayTitle(d, day)}</h3><ul>${shown.filter((e) => e.date === d).map((e) => h`<li>
        ${e.kind === 'tasks' ? h`<button type="button" class="dash-main" data-act="task-menu" data-task="${e.o.task.id}" data-occ="${e.o.key}">${main(e)}</button>` : h`<a class="dash-main" href="#taube-${e.bird.id}">${main(e)}</a>`}
        ${e.kind === 'vaccines' && h`<button type="button" class="round" data-act="vac-ics" data-bird="${e.bird.id}" data-vac="${e.v.id}" aria-label="${e.title}, ${TK.birdName(e.bird)}: in den Kalender">${icon('calendar')}</button>`}</li>`)}</ul></div>`)}${moreButton('demnaechst', list.length - shown.length)}</div>`;
  };

  const VIEW = { heute, achtung, demnaechst };
  const build = () => {
    const { dash } = S.settings;
    const sum = TK.dashboardSummary(S.birds, S.tasks, dash);
    return { sum, parts: Object.fromEntries(dash.order.filter((k) => !dash.hidden.includes(k)).map((k) => [k, String(VIEW[k](sum))])) };
  };
  const say = ({ daily: { done, total, overdue } }) => (total ? `${done} von ${total} erledigt${overdue ? `, ${overdue} überfällig` : ''}` : '');
  TK.hasDash = () => S.birds.length > 0 || S.tasks.length > 0;
  // Ist „Heute“ ausgeblendet, stehen die Knöpfe für Aufgaben darunter
  const extra = () => String(S.settings.dash.hidden.includes('heute') ? h`<div class="btns dash-extra">${addTask()}${allTasks()}</div>` : '');
  TK.dashboard = () => {
    pinned = {};
    const { parts } = build();
    html = parts;
    return h`<div id="dash" role="region" aria-label="Tagesübersicht">${Object.entries(parts).map(([k, x]) => h`<section class="panel dash" data-dash="${k}">${raw(x)}</section>`)}</div>
      <div id="dash-extra">${raw(extra())}</div><p class="sr" role="status" id="dash-live"></p>`;
  };
  // Gleicht vorhandene Elemente an, statt sie zu ersetzen: Ein Knopf, der gerade gedrückt wird, bleibt derselbe. Sonst ginge
  // beim schnellen Abhaken der zweite Tipp verloren, wenn das Speichern des ersten dazwischen fertig wird.
  const patch = (old, next) => {
    for (const { name } of [...old.attributes]) if (!next.hasAttribute(name)) old.removeAttribute(name);
    for (const { name, value } of next.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
    const from = [...old.childNodes]; const to = [...next.childNodes];
    to.forEach((n, i) => {
      const o = from[i];
      if (!o) old.append(n); else if (o.nodeName !== n.nodeName) o.replaceWith(n); else if (n.nodeType === 1) patch(o, n); else if (o.data !== n.data) o.data = n.data;
    });
    from.slice(to.length).forEach((o) => o.remove());
  };
  // Ändert nur Abschnitte, in denen sich etwas getan hat. false: Die Startseite ist nicht offen oder braucht einen neuen Aufbau.
  TK.updateDash = () => {
    const box = $('#dash');
    if (!box || document.body.dataset.route !== 'pflege') return false;
    const { sum, parts } = build();
    if (Object.keys(parts).join() !== Object.keys(html).join() || !TK.updateList()) return false;
    for (const [k, x] of Object.entries(parts)) if (x !== html[k]) {
      const now = $(`[data-dash=${k}]`, box); const next = now.cloneNode(false);
      next.innerHTML = x; patch(now, next);
    }
    html = parts;
    const more = $('#dash-extra').cloneNode(false); more.innerHTML = extra(); patch($('#dash-extra'), more);
    const live = say(sum);
    if ($('#dash-live').textContent !== live) $('#dash-live').textContent = live;
    return true;
  };

  // --- Übersicht anpassen ---
  // Jedes Feld einzeln, damit zwei Fenster sich nur ins Gehege kommen, wenn sie dasselbe ändern
  const NAMES = { order: 'Reihenfolge', showDone: 'Erledigtes', ahead: 'Zeitraum von „Demnächst“', weight: 'Gewichtsveränderungen', weightPct: 'Prozent', weightDays: 'Tage dazwischen', weightGain: 'Zunahme', gapHours: 'Fehlende Einträge', pets: 'Haustauben' };
  const PANELS = { ...TK.DASH_SECTIONS, ...TK.DASH_GROUPS };
  const spread = ({ hidden, closed, seen: _, ...d }) => ({
    ...d, ...Object.fromEntries(Object.keys(TK.DASH_SECTIONS).map((k) => [`show:${k}`, !hidden.includes(k)])), ...Object.fromEntries(Object.keys(PANELS).map((k) => [`open:${k}`, !closed.includes(k)])),
  });
  const gather = (x) => {
    const off = (p) => Object.keys(x).filter((k) => k.startsWith(p) && !x[k]).map((k) => k.slice(p.length));
    return { ...x, hidden: off('show:'), closed: off('open:') };
  };
  const nameOf = (k) => NAMES[k] || PANELS[k.slice(5)];
  const settingsSheet = () => {
    const d = S.settings.dash;
    const start = spread(d);
    let first = null; // Eingaben beim Öffnen
    const whole = (fd, k, max) => { const v = fd.get(k).trim(); return /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= max ? Number(v) : null; };
    const read = (fd) => spread({
      order: fd.getAll('order'), hidden: Object.keys(TK.DASH_SECTIONS).filter((k) => !fd.getAll('show').includes(k)), closed: Object.keys(PANELS).filter((k) => !fd.getAll('open').includes(k)),
      showDone: fd.has('showDone'), ahead: Number(fd.get('ahead')), weight: fd.has('weight'), weightPct: whole(fd, 'weightPct', 50), weightDays: whole(fd, 'weightDays', 60), weightGain: fd.has('weightGain'),
      gapHours: fd.get('gap') === 'eigen' ? whole(fd, 'hours', 1440) : Number(fd.get('gap')), pets: fd.has('pets'),
    });
    const own = d.gapHours > 0 && ![24, 48, 72].includes(d.gapHours);
    const opt = (list, val) => list.map(([v, l]) => h`<option value="${v}" ${v === val && raw('selected')}>${l}</option>`);
    const box = (name, value, label, on) => h`<label class="check"><input type="checkbox" name="${name}" value="${value}" ${checked(on)}>${label}</label>`;
    return TK.sheet({
      title: 'Übersicht anpassen', submit: 'Speichern',
      body: h`<fieldset><legend>Abschnitte und Reihenfolge</legend><ul class="dash-order">${d.order.map((k) => h`<li data-sec="${k}"><input type="hidden" name="order" value="${k}"><div><b>${TK.DASH_SECTIONS[k]}</b>
            <div class="dash-checks">${box('show', k, 'Anzeigen', !d.hidden.includes(k))}${box('open', k, 'Aufgeklappt', !d.closed.includes(k))}</div></div>
          <button type="button" class="round" data-move="-1" aria-label="${TK.DASH_SECTIONS[k]} nach oben">${icon('prev')}</button><button type="button" class="round" data-move="1" aria-label="${TK.DASH_SECTIONS[k]} nach unten">${icon('following')}</button></li>`)}</ul></fieldset>
        <fieldset><legend>Unter „Heute“ aufgeklappt</legend><div class="dash-checks">${Object.entries(TK.DASH_GROUPS).map(([k, l]) => box('open', k, l, !d.closed.includes(k)))}</div></fieldset>
        <label class="switch">Erledigtes weiter anzeigen<input type="checkbox" name="showDone" ${checked(d.showDone)}></label>
        <label class="field">„Demnächst“ zeigt<select id="o-ahead" name="ahead">${opt(TK.DASH_RANGES.map((n) => [n, `die nächsten ${n} Tage`]), d.ahead)}</select></label>
        <fieldset><legend>Gewichtsveränderungen</legend><label class="switch">Auffällige Veränderungen melden<input type="checkbox" name="weight" ${checked(d.weight)}></label>
          <div class="pair"><label class="field">Ab wie viel Prozent<input id="o-pct" name="weightPct" inputmode="numeric" maxlength="2" autocomplete="off" value="${d.weightPct}"></label>
            <label class="field">Höchstens Tage dazwischen<input id="o-days" name="weightDays" inputmode="numeric" maxlength="2" autocomplete="off" value="${d.weightDays}"></label></div>
          <label class="switch">Auch Zunahme melden<input type="checkbox" name="weightGain" ${checked(d.weightGain)}></label>
          <p class="hint">Die Prozentzahl legt nur fest, wann ein Hinweis erscheint. Sie ist kein medizinischer Grenzwert.</p></fieldset>
        <fieldset><legend>Fehlende Tagebucheinträge</legend><label class="field">Hinweis, wenn es länger keinen Eintrag gibt<select id="o-gap" name="gap">${opt([[0, 'Aus'], [24, 'nach 24 Stunden'], [48, 'nach 48 Stunden'], [72, 'nach 72 Stunden'], ['eigen', 'Eigener Zeitraum']], own ? 'eigen' : d.gapHours)}</select></label>
          <label class="field" id="o-own" ${!own && raw('hidden')}>Stunden ohne Eintrag<input id="o-hours" name="hours" inputmode="numeric" maxlength="4" autocomplete="off" value="${own ? d.gapHours : ''}" placeholder="z. B. 96"></label></fieldset>
        <div><label class="switch">Haustauben mitbeobachten<input type="checkbox" name="pets" ${checked(d.pets)}></label>
          <p class="hint">Gilt für Gewichtsveränderungen und fehlende Einträge. Medikamente, Impfungen, Aufgaben und eingestellte Wiege-Erinnerungen erscheinen immer.</p></div>
        ${d.seen.length > 0 && h`<label class="check"><input type="checkbox" name="unsee">Ausgeblendete Hinweise wieder zeigen</label>`}`,
      onOpen: (el) => {
        first = read(new FormData($('form', el)));
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-move]');
          if (!b) return;
          const li = b.closest('li');
          if (b.dataset.move === '-1') li.previousElementSibling?.before(li); else li.nextElementSibling?.after(li);
          b.focus();
        });
        $('#o-gap', el).addEventListener('change', (e) => { $('#o-own', el).hidden = e.target.value !== 'eigen'; });
      },
      onSubmit: async (fd) => {
        const now = read(fd);
        if (!now.weightPct) return 'Bitte bei der Gewichtsveränderung 1 bis 50 Prozent angeben.';
        if (!now.weightDays) return 'Bitte beim Abstand der Messungen 1 bis 60 Tage angeben.';
        if (now.gapHours === null) return 'Bitte beim Zeitraum ohne Eintrag 1 bis 1440 Stunden angeben.';
        for (let base = start; ;) {
          let both = []; let cur = null;
          await TK.store.saveSettings((s) => {
            const old = TK.cleanDash(s.dash);
            cur = spread(old);
            const m = TK.mergeForm({ first, now, base, cur });
            both = m.both;
            return both.length ? {} : { dash: TK.cleanDash({ ...old, ...gather(m.next), ...(fd.has('unsee') && { seen: [] }) }) };
          });
          if (!both.length) break;
          if (!await TK.askBoth(both.map(nameOf))) return 'Noch nicht gespeichert.';
          base = cur;
        }
        open = {}; all = {};
        TK.toast('Übersicht gespeichert'); TK.render();
      },
    });
  };

  Object.assign(TK.actions, {
    'dash-settings': () => settingsSheet(),
    'dash-toggle': (el) => { const { key } = el.dataset; open[key] = !isOpen(key); return TK.refresh(el); },
    'dash-all': (el) => { all[el.dataset.key] = true; return TK.refresh(el); },
    // Blendet nur Hinweise aus. An den Einträgen selbst ändert sich nichts.
    'alert-hide': async (el) => {
      const list = TK.attentionAlerts(S.birds, S.tasks, S.settings.dash).filter((a) => (a.bird?.id || '') === el.dataset.bird);
      if (!list.length) return TK.refresh(el);
      const how = await TK.choose({
        title: list[0].bird ? TK.birdName(list[0].bird) : 'Hinweise ausblenden',
        body: h`<ul class="alert-list">${list.map((a) => h`<li>${a.title}</li>`)}</ul><p class="hint">Ausgeblendet wird nur der Hinweis. An deinen Einträgen ändert sich nichts.</p>`,
        options: [['today', 'Bis morgen ausblenden', 'calendar'], ['seen', 'Zur Kenntnis genommen', 'check']],
      });
      if (!how) return;
      const until = how === 'today' ? TK.addDays(TK.today(), 1) : '';
      await TK.store.saveSettings((s) => ({ dash: TK.cleanDash({ ...s.dash, seen: [...(s.dash?.seen || []), ...list.map((a) => [a.key, until])] }) }));
      TK.toast(how === 'today' ? 'Bis morgen ausgeblendet' : 'Ausgeblendet, bis sich etwas ändert');
      return TK.refresh(el);
    },
  });
}
