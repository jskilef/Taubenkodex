// Zwei Listen mit eigenen Filtern: Startseite (nur Tauben in Pflege) und der gesamte Kodex.
{
  const { h, $, icon } = TK;
  const S = TK.state;
  TK.views = {};
  TK.actions = {};
  const EMPTY = { q: '', status: '', age: '', tags: [], areas: [], from: '', to: '', vacDue: false, sort: 'neu' };
  const filters = { pflege: { ...EMPTY, tags: [], areas: [] }, kodex: { ...EMPTY, tags: [], areas: [] } };
  let f = filters.pflege;
  TK.home = 'pflege'; // zuletzt gezeigte Liste, Ziel der Zurück-Knöpfe
  const pool = () => (TK.home === 'pflege' ? S.birds.filter((b) => b.status === 'pflege') : S.birds);

  TK.badge = (status) => h`<span class="badge s-${status}">${icon(TK.STATUS[status].icon)}${TK.STATUS[status].label}</span>`;
  const quick = (b) => {
    const d = TK.careDays(b);
    if (b.status === 'pflege') return d === 0 ? 'Heute aufgenommen' : `Seit ${TK.sinceDays(d)} in Pflege`;
    if (b.status === 'haustaube' && b.homeDate) return `Zuhause seit ${TK.fmt(b.homeDate)}`;
    if (d == null) return 'Pflegedauer unbekannt';
    return `${TK.nDays(d)} in Pflege`;
  };
  TK.card = (b, href) => h`<a class="card" href="${href}">
    <div class="art">${TK.portrait(b)}<span class="nr">${TK.nr(b.nr)}</span></div>
    <div class="info"><h3>${TK.birdName(b)}</h3>${TK.badge(b.status)}
      <p>${[TK.AGES[b.ageClass], b.area].filter((x) => x && x !== 'Unbekannt').join(' · ')}</p>
      <p>${quick(b)}</p>
      ${b.tags.length > 0 && h`<p class="mini">${b.tags.slice(0, 2).map((t) => h`<span>${t}</span>`)}${b.tags.length > 2 && h`<span>+${b.tags.length - 2}</span>`}</p>`}
    </div></a>`;

  const active = () => [
    f.age && ['age', TK.AGES[f.age]], ...f.areas.map((a) => [`area:${a}`, a]), ...f.tags.map((t) => [`tag:${t}`, t]),
    f.vacDue && ['vacDue', 'Impfung fällig'],
    f.from && ['from', `ab ${TK.fmt(f.from)}`], f.to && ['to', `bis ${TK.fmt(f.to)}`],
  ].filter(Boolean);

  let listed = ''; // gezeigte Karten
  const results = () => {
    const all = pool();
    const list = TK.filterBirds(all, f);
    const act = active();
    const html = String(h`
      ${act.length > 0 && h`<div class="chips">${act.map(([k, l]) => h`<button class="chip on" data-act="unfilter" data-key="${k}" aria-label="Filter ${l} entfernen">${l}${icon('x')}</button>`)}</div>`}
      ${list.length ? h`<div class="cards">${list.map((b) => TK.card(b, `#taube-${b.id}`))}</div>`
        : all.length ? h`<div class="empty"><p>Keine Taube passt zu Suche und Filtern.</p><button class="btn" data-act="reset-filter">Filter zurücksetzen</button></div>`
          : S.birds.length ? h`<div class="empty">${TK.pigeon({ plumage: 'weiss', ageClass: 'adult' })}<h2>Gerade ist keine Taube in Pflege</h2><p>Alle bisherigen Tauben findest du im Kodex.</p><a class="btn primary" href="#neu">${icon('plus')}Taube aufnehmen</a><a class="btn" href="#kodex">Zum Kodex</a></div>`
          : h`<div class="empty">${TK.pigeon({ plumage: 'blau', ageClass: 'adult' })}<h2>Noch keine Taube im Kodex</h2><p>Für den ersten Eintrag reicht ein Foto oder ein Name.</p><a class="btn primary" href="#neu">${icon('plus')}Erste Taube anlegen</a></div>`}`);
    // Unverändert: Fokus und Bilder bleiben. Gezeichnete Tauben tragen jedes Mal neue Kennungen (pg1, pg2 …), die zählen nicht
    const key = html.replace(/(id="|url\(#)pg\d+/g, '$1');
    if (key !== listed) { $('#results').innerHTML = html; listed = key; }
    $('#count').textContent = act.length || f.q || f.status ? `${list.length} von ${all.length}` : '';
    TK.$$('[data-act=status]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.key === f.status));
    $('#filter-btn').classList.toggle('on', act.length > 0);
  };

  const dueLink = ({ bird, v, left }) => h`<a href="#taube-${bird.id}">${TK.birdName(bird)} (${v.against}, ${TK.dueShort(left)})</a>`;

  const view = (home) => (el) => {
    TK.home = home;
    f = filters[home];
    const n = (s) => S.birds.filter((b) => b.status === s).length;
    const real = S.birds.filter((b) => !b.demo).length;
    const { remindDays, lastBackup } = S.settings;
    const auto = S.auto?.ready ? S.auto : null;
    const stuck = auto && auto.pending && (auto.need || auto.error) && Date.now() - auto.last > 20 * 36e5;
    const due = !auto && real > 0 && remindDays > 0 && Date.now() - lastBackup > remindDays * 864e5;
    const treated = pool().filter((b) => b.meds.some(TK.medActive)).length;
    const dash = home === 'pflege' && TK.hasDash();
    const vacDue = home === 'kodex' ? TK.dueVaccines(S.birds) : []; // auf der Startseite Teil der Übersicht
    const anyOver = vacDue.some((x) => x.overdue || x.left === 0);
    el.innerHTML = h`<header class="hero"><div class="wrap">
        <div class="brand"><span class="lens" aria-hidden="true"></span><div><h1>${home === 'pflege' ? 'Taubenkodex' : 'Gesamter Kodex'} <span class="beta">Beta</span></h1>
          ${home === 'pflege' && h`<p>${new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</p><p>${n('pflege') === 1 ? '1 Taube' : `${n('pflege')} Tauben`} in Pflege${treated > 0 && `, ${treated} mit laufender Behandlung`}${n('haustaube') > 0 && ` · ${n('haustaube')}\u00a0${n('haustaube') === 1 ? 'Haustaube' : 'Haustauben'}`}</p>`}</div>
          ${dash && h`<button type="button" class="round hero-btn" data-act="dash-settings" aria-label="Übersicht anpassen">${icon('gear')}</button>`}</div>
        ${home === 'kodex' && h`<div class="status-row" role="group" aria-label="Nach Status filtern">
          <button data-act="status" data-key=""><b>${S.birds.length}</b>Alle</button>
          ${Object.keys(TK.STATUS).map((k) => h`<button data-act="status" data-key="${k}"><b><i class="led s-${k}"></i>${n(k)}</b>${TK.STATUS[k].label}</button>`)}
        </div>`}</div></header>
      <div class="wrap">
        ${dash && h`${TK.quickEntry()}${TK.dashboard()}<h2 class="list-title">Meine Tauben</h2>`}
        <div class="searchbar"><label class="search">${icon('search')}<span class="sr">Suche</span><input id="q" type="search" placeholder="Name, Nummer, Ort, Befund" value="${f.q}" autocomplete="off"></label>
          <button class="round" id="filter-btn" data-act="filter" aria-label="Filter und Sortierung">${icon('filter')}</button></div>
        ${vacDue.length > 0 && h`<p class="note vac-note ${anyOver && 'warn'}">${icon('shield')}<span><b>${vacDue.length === 1 ? '1 Impfung steht an' : `${vacDue.length} Impfungen stehen an`}:</b> ${vacDue.slice(0, 4).map((x, i) => h`${i > 0 && ', '}${dueLink(x)}`)}${vacDue.length > 4 && ` und ${vacDue.length - 4} weitere`}</span></p>`}
        ${!S.persistent && h`<p class="note warn">Dieser Browser erlaubt gerade keine dauerhafte Speicherung. Deine Einträge gehen beim Schließen verloren. Bitte den privaten Modus verlassen oder ein Backup sichern.</p>`}
        ${stuck && h`<p class="note">${auto.need ? `${TK.PROVIDERS[auto.provider].label} braucht kurz deine Bestätigung, damit das Backup weiterläuft.` : `Das automatische Backup hängt: ${auto.error}`} ${auto.need ? h`<button class="link" data-act="cloud-again">Jetzt bestätigen</button>` : h`<a href="#backup">Ansehen</a>`}</p>`}
        ${due && h`<p class="note">${lastBackup ? `Letztes Backup: ${TK.fmtTime(lastBackup)}.` : 'Deine Daten liegen nur auf diesem Gerät und sind noch nicht gesichert.'} <a href="#backup">Jetzt sichern</a></p>`}
        ${S.birds.some((b) => b.demo) && h`<p class="note">Zum Ausprobieren sind Beispieltauben angelegt. <button class="link" data-act="remove-demo">Beispiele entfernen</button></p>`}
        <p id="count" class="count" aria-live="polite"></p><div id="results"></div>
        ${home === 'pflege' && !dash && h`<div class="btns dash-extra">${TK.addTaskButton()}</div>`}</div>`;
    $('#q').addEventListener('input', (e) => { f.q = e.target.value; results(); });
    listed = '';
    results();
    shownHead = headline();
  };

  // Karten nachziehen, etwa nach einer Umbenennung in einem anderen Tab. false: Kopfzeile stimmt nicht mehr
  const headline = () => S.birds.map((b) => `${b.id}:${b.status}:${b.meds.some(TK.medActive)}`).join();
  let shownHead = '';
  TK.updateList = () => { if (shownHead !== headline()) return false; results(); return true; };
  TK.views.pflege = view('pflege');
  TK.views.kodex = view('kodex');

  Object.assign(TK.actions, {
    status: (b) => { f.status = b.dataset.key; results(); },
    'reset-filter': () => { Object.assign(f, EMPTY, { tags: [], areas: [] }); TK.render(); },
    unfilter: (b) => {
      const k = b.dataset.key;
      if (k.startsWith('tag:')) f.tags = f.tags.filter((t) => t !== k.slice(4));
      else if (k.startsWith('area:')) f.areas = f.areas.filter((a) => a.toLowerCase() !== k.slice(5).toLowerCase());
      else if (k === 'vacDue') f.vacDue = false;
      else f[k] = '';
      results();
    },
    'remove-demo': async () => {
      await TK.store.reload();
      const used = TK.store.usedDemos();
      const shown = { birds: new Map(S.birds.map((b) => [b.id, b.updatedAt])), tasks: new Set(S.tasks.map((t) => t.id)) };
      const extras = (b) => {
        const n = S.tasks.filter((t) => t.birdId === b.id).length;
        const l = [b.files.length > 0 && (b.files.length === 1 ? '1 Datei' : `${b.files.length} Dateien`), n > 0 && (n === 1 ? '1 Aufgabe' : `${n} Aufgaben`)].filter(Boolean);
        return l.length > 0 && ` (${l.join(', ')})`;
      };
      let keep = [];
      if (!await TK.sheet({
        title: 'Beispieltauben entfernen?', submit: 'Entfernen', danger: true,
        body: h`<p>Die mitgelieferten Beispiele werden gelöscht. Deine eigenen Tauben bleiben.</p>
          ${used.length > 0 && h`<fieldset><legend>Hier hast du selbst etwas eingetragen</legend>
            ${used.map((b) => h`<label class="check"><input type="checkbox" name="keep" value="${b.id}" checked>${TK.birdName(b)} behalten${extras(b)}</label>`)}
            <p class="hint">Behaltene werden zu eigenen Tauben, die nur du siehst. Ohne Häkchen wird die Taube mit deinen Ergänzungen und Aufgaben gelöscht.</p></fieldset>`}`,
        onSubmit: (fd) => { keep = fd.getAll('keep'); },
      })) return;
      try { await TK.store.removeDemo(keep, shown); } catch (e) {
        if (!e.clash) throw e;
        TK.toast('Bei den Beispielen wurde gerade noch etwas eingetragen. Bitte noch einmal prüfen.', true); // nichts gelöscht, neu fragen
        return TK.actions['remove-demo']();
      }
      TK.toast('Beispiele entfernt');
      TK.render();
    },
    filter: () => {
      const cur = pool();
      const used = new Map();
      cur.forEach((b) => b.tags.forEach((t) => used.set(t, (used.get(t) || 0) + 1)));
      const areas = TK.knownAreas(cur, f.areas);
      const selAreas = new Set(f.areas.map((a) => a.toLowerCase()));
      const y = TK.today().slice(0, 4);
      TK.sheet({
        title: 'Filter und Sortierung', submit: 'Anwenden',
        body: h`<label class="field">Sortieren nach<select id="f-sort" name="sort">${[['neu', 'Neueste Aufnahme'], ['nr', 'Nummer'], ['name', 'Name'], ['dauer', 'Längste Pflegedauer']].map(([k, l]) => h`<option value="${k}" ${f.sort === k && TK.raw('selected')}>${l}</option>`)}</select></label>
          <label class="field">Alter<select id="f-age" name="age"><option value="">Alle Altersstufen</option>${Object.entries(TK.AGES).map(([k, l]) => h`<option value="${k}" ${f.age === k && TK.raw('selected')}>${l}</option>`)}</select></label>
          <label class="check"><input type="checkbox" name="vacDue" ${f.vacDue && TK.raw('checked')}>Nur mit fälliger Impfung</label>
          ${areas.length > 0 && h`<fieldset><legend>Stadtteil / Fundort</legend><div class="chips">${areas.map((a) => h`<label class="chip"><input type="checkbox" name="areas" value="${a.name}" ${selAreas.has(a.name.toLowerCase()) && TK.raw('checked')}>${a.name} (${a.n})</label>`)}</div></fieldset>`}
          ${used.size > 0 && h`<fieldset><legend>Erkrankungen und Befunde</legend><div class="chips">${[...used].sort((a, b) => b[1] - a[1]).map(([t, c]) => h`<label class="chip"><input type="checkbox" name="tags" value="${t}" ${f.tags.includes(t) && TK.raw('checked')}>${t} (${c})</label>`)}</div></fieldset>`}
          <fieldset><legend>Aufgenommen im Zeitraum</legend><div class="chips">${[['30 Tage', TK.daysAgo(30), ''], ['Dieses Jahr', `${y}-01-01`, ''], ['Letztes Jahr', `${y - 1}-01-01`, `${y - 1}-12-31`], ['Beliebig', '', '']].map(([l, a, b]) => h`<button type="button" class="chip" data-from="${a}" data-to="${b}">${l}</button>`)}</div>
          <div class="pair"><label class="field">Von<input type="date" id="f-from" name="from" value="${f.from}"></label><label class="field">Bis<input type="date" id="f-to" name="to" value="${f.to}"></label></div></fieldset>`,
        onOpen: (d) => d.addEventListener('click', (e) => {
          const b = e.target.closest('[data-from]');
          if (b) { $('#f-from', d).value = b.dataset.from; $('#f-to', d).value = b.dataset.to; }
        }),
        onSubmit: (fd) => {
          const from = fd.get('from'); const to = fd.get('to');
          if (from && to && from > to) return 'Das Enddatum liegt vor dem Startdatum.';
          Object.assign(f, { sort: fd.get('sort'), age: fd.get('age'), vacDue: fd.has('vacDue'), areas: fd.getAll('areas'), tags: fd.getAll('tags'), from, to });
          results();
        },
      });
    },
  });
  TK.kodexOrder = () => TK.filterBirds(pool(), f);
}
