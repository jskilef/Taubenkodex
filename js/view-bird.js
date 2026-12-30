// Steckbrief und Formular einer Taube.
{
  const { h, $, icon, raw } = TK;
  const S = TK.state;
  const checked = (c) => c && raw('checked');

  // --- Privatsphäre-Felder (Profil und einzelne Taube) ---
  TK.privacyFields = (p) => h`<div class="privacy">
    <div class="levels" role="radiogroup" aria-label="Sichtbarkeit">${Object.entries(TK.LEVELS).map(([k, l]) => h`<label class="level"><input type="radio" name="p_level" value="${k}" ${checked(p.level === k)}>${icon(l.icon)}<span><b>${l.label}</b><small>${l.hint}</small></span></label>`)}</div>
    ${TK.FEATURES.steckbriefe && h`<div class="when-group"><fieldset><legend>Fundort</legend><div class="segment">${Object.entries(TK.PLACES).map(([k, l]) => h`<label><input type="radio" name="p_ort" value="${k}" ${checked(p.ort === k)}><span>${l}</span></label>`)}</div></fieldset>
    <fieldset><legend>Diese Felder sieht die Gruppe</legend>${Object.entries(TK.SHARE_FIELDS).map(([k, l]) => h`<label class="switch">${l}<input type="checkbox" name="p_${k}" ${checked(p.felder[k])}></label>`)}</fieldset>
    <p class="hint">Name, Status, Alter, Gefieder sowie Aufnahme- und Enddatum gehören immer zum geteilten Steckbrief.</p></div>`}</div>`;
  TK.readPrivacy = (fd, old) => TK.cleanPrivacy(!TK.FEATURES.steckbriefe ? { ...old, level: fd.get('p_level') } : {
    level: fd.get('p_level'), ort: fd.get('p_ort'),
    felder: Object.fromEntries(Object.keys(TK.SHARE_FIELDS).map((k) => [k, fd.has(`p_${k}`)])),
  });

  // --- Steckbrief: dieselbe Darstellung für eigene, geteilte und Vorschau-Datensätze ---
  const section = (title, body, extra) => h`<section class="panel"><header><h2>${title}</h2>${extra}</header>${body}</section>`;
  const row = (k, v) => v && h`<div><dt>${k}</dt><dd>${v}</dd></div>`;
  const medSpan = (m) => (m.from || m.to ? `${m.from ? TK.fmt(m.from) : 'Beginn offen'} bis ${m.to ? TK.fmt(m.to) : 'auf Weiteres'}` : 'Zeitraum offen');
  const medItem = (m, edit, bird) => {
    const canCheck = bird && edit === 'med-edit' && ['pflege', 'haustaube'].includes(bird.status) && TK.medActive(m);
    return h`<li class="${canCheck && 'med-check-item'}"><div><b>${m.name}</b>${m.times > 1 && h`<span class="med-freq">${m.times}× täglich</span>`}${TK.medActive(m) && h`<span class="live">läuft</span>`}<p>${[m.dose, medSpan(m)].filter(Boolean).join(' · ')}</p>${m.notes && h`<p class="pre">${m.notes}</p>`}${canCheck && TK.medDoseButtons(bird, m)}</div>
      ${edit && h`<button type="button" class="round" data-act="${edit}" data-med="${m.id}" aria-label="${m.name} bearbeiten">${icon('edit')}</button>`}</li>`;
  };
  const pastMeds = (b) => TK.medChecklist([b], TK.daysAgo(1)).items.some((x) => !x.complete);
  const home = (b) => [row('Haustaube seit', b.homeDate ? TK.fmt(b.homeDate) : 'Datum unbekannt'), row('Neues Zuhause', b.homePlace)];
  const end = (b) => (b.status === 'haustaube' ? home(b) : b.status === 'entlassen'
    ? [row('Entlassen am', b.releaseDate ? TK.fmt(b.releaseDate) : 'Datum unbekannt'), row('Auswilderung oder Abgabe', b.releasePlace)]
    : b.status === 'verstorben' ? [b.homeDate && home(b), row('Verstorben am', b.deathDate ? TK.fmt(b.deathDate) : 'Datum unbekannt'), row('Todesursache', b.deathReason)] : '');
  TK.sheetBody = (b, own) => {
    const d = TK.careDays(b);
    const misc = [row('Merkmale', b.traits), row('Charakter', b.character), row('Fußring', b.ring), row('Notizen', b.notes)].filter(Boolean);
    return h`${section('Steckbrief', h`<dl>${row('Aufgenommen am', TK.fmt(b.intakeDate))}${d != null && (b.status === 'pflege' ? row('In Pflege seit', TK.sinceDays(d)) : row('Pflegedauer', TK.nDays(d)))}${row('Situation', TK.situation(b))}${end(b)}
        ${row('Alter', TK.AGES[b.ageClass])}${row('Geschätzt bei Aufnahme', b.ageEst)}${row('Gefieder', TK.PLUMAGE[b.plumage])}
        ${row('Fundort', [b.area, b.exact].filter(Boolean).join(', '))}</dl>`)}
      ${(b.tags.length > 0 || b.findings || own) && section('Erkrankungen und Befunde', h`${b.tags.length > 0 && h`<div class="chips">${b.tags.map((t) => h`<span class="chip tag">${t}</span>`)}</div>`}
        ${b.findings ? h`<p class="pre">${b.findings}</p>` : !b.tags.length && h`<p class="hint">Noch nichts eingetragen.</p>`}`)}
      ${(b.meds.length > 0 || own) && section('Medikation und Behandlung', b.meds.length ? h`<ul class="meds">${b.meds.map((m) => medItem(m, own && 'med-edit', own && b))}</ul>${own && pastMeds(b) && h`<a class="dash-link med-past" href="#medikamente-${TK.daysAgo(1)}">Gaben von gestern nachtragen${icon('next')}</a>`}` : h`<p class="hint">Keine Behandlung eingetragen.</p>`,
        own && h`<button class="btn small" data-act="med-add">${icon('plus')}Mittel</button>`)}
      ${misc.length > 0 && section('Sonstiges', h`<dl class="stack">${misc}</dl>`)}`;
  };

  let current = null;
  TK.views.taube = (el, id) => {
    const b = current = TK.store.bird(id);
    if (!b) { el.innerHTML = h`<div class="wrap empty"><h2>Diese Taube gibt es nicht mehr</h2><a class="btn" href="#${TK.home}">Zur Übersicht</a></div>`; return; }
    let order = TK.kodexOrder();
    if (!order.includes(b)) order = TK.filterBirds(S.birds, {});
    const i = order.indexOf(b);
    const p = TK.privacyOf(b, S.settings.privacy);
    el.innerHTML = h`<div class="wrap detail">
      <div class="topbar"><a class="round" href="#${TK.home}" aria-label="Zurück zur Übersicht">${icon('back')}</a>
        <span class="grow">${b.demo && 'Beispieltaube'}</span>
        ${order[i - 1] && h`<a class="round" href="#taube-${order[i - 1].id}" aria-label="Vorherige Taube: ${TK.birdName(order[i - 1])}">${icon('prev')}</a>`}
        ${order[i + 1] && h`<a class="round" href="#taube-${order[i + 1].id}" aria-label="Nächste Taube: ${TK.birdName(order[i + 1])}">${icon('following')}</a>`}</div>
      <div class="portrait"><div class="art">${TK.portrait(b, 'full')}<span class="nr">${TK.nr(b.nr)}</span></div>
        <div class="title"><h1>${TK.birdName(b)}</h1>${TK.badge(b.status)}</div>
        <div class="quick">${b.status === 'pflege'
    ? h`<button class="btn" data-act="finish" data-to="entlassen">${icon('wing')}Entlassen</button><button class="btn" data-act="finish" data-to="verstorben">${icon('flower')}Verstorben</button><button class="btn" data-act="finish" data-to="haustaube">${icon('heart')}Haustaube</button>`
    : h`<button class="btn" data-act="reopen">${icon('house')}Wieder in Pflege</button>${b.status === 'haustaube' && h`<button class="btn" data-act="finish" data-to="verstorben">${icon('flower')}Verstorben</button>`}`}
          <a class="btn primary" href="#bearbeiten-${b.id}">${icon('edit')}Bearbeiten</a></div></div>
      <div class="facts">${TK.diarySection(b)}${TK.taskSection(b)}${TK.sheetBody(b, true)}${TK.vaccineSection(b)}${TK.fileSection(b)}
        ${section('Freigabe für die Gruppe', h`${b.demo && h`<p class="hint">Beispieltauben werden nie geteilt.</p>`}<p class="with-icon">${icon(TK.LEVELS[p.level].icon)}<span><b>${TK.LEVELS[p.level].label}</b><br><small>${b.privacy ? 'Eigene Einstellung für diese Taube' : 'Folgt deinem Profil-Standard'}</small></span></p>`,
    h`<button class="btn small" data-act="preview-share">${icon('eye')}Vorschau</button>`)}
        <button class="btn quiet danger-text" data-act="delete-bird">${icon('trash')}Taube löschen</button></div></div>`;
  };

  TK.views.gast = (el, pid, id) => {
    const pack = S.packages.find((p) => p.id === pid);
    const b = pack?.birds.find((x) => x.id === id);
    if (!b) { el.innerHTML = h`<div class="wrap empty"><h2>Dieser Steckbrief wird nicht mehr geteilt</h2><a class="btn" href="#gruppen">Zu den Gruppen</a></div>`; return; }
    el.innerHTML = h`<div class="wrap detail"><div class="topbar"><a class="round" href="#gruppen" aria-label="Zurück zu den Gruppen">${icon('back')}</a><span class="grow">Geteilt von ${pack.senderName}, Stand ${TK.fmtTime(pack.createdAt)}</span></div>
      <div class="portrait"><div class="art">${TK.portrait(b)}<span class="nr">${TK.nr(b.nr)}</span></div><div class="title"><h1>${TK.birdName(b)}</h1>${TK.badge(b.status)}</div></div>
      <div class="facts">${TK.sheetBody(b, false)}</div></div>`;
  };

  // --- Medikament erfassen (Steckbrief und Formular) ---
  // onSave(Eingaben oder null = löschen, Eingaben beim Öffnen) → Fehlermeldung oder nichts
  const medSheet = (m, onSave) => {
    const isNew = !m;
    const v = m || TK.cleanMed({ from: TK.today() });
    let remove = false;
    let first = null;
    const read = (fd) => TK.cleanMed({ ...Object.fromEntries(fd), id: v.id });
    const known = [...new Set(S.birds.flatMap((b) => b.meds.map((x) => x.name)))];
    return TK.sheet({
      title: isNew ? 'Mittel eintragen' : 'Mittel bearbeiten', submit: 'Speichern',
      body: h`<label class="field">Mittel oder Behandlung<input id="m-name" name="name" value="${v.name}" list="m-known" maxlength="120" autocomplete="off"></label><datalist id="m-known">${known.map((k) => h`<option value="${k}">`)}</datalist>
        <label class="field">Dosierung<input id="m-dose" name="dose" value="${v.dose}" maxlength="200" placeholder="Menge und Häufigkeit laut Tierarztpraxis"></label>
        <fieldset><legend>Gaben pro Tag (für die Checkliste)</legend><div class="segment">${[1, 2, 3].map((n) => h`<label><input type="radio" name="times" value="${n}" ${checked((v.times || 1) === n)}><span>${n}× täglich</span></label>`)}</div></fieldset>
        <div class="pair"><label class="field">Von<input type="date" id="m-from" name="from" value="${v.from}"></label><label class="field">Bis (optional)<input type="date" id="m-to" name="to" value="${v.to}"></label></div>
        <label class="field">Notizen<textarea id="m-notes" name="notes" rows="2" maxlength="1000">${v.notes}</textarea></label>
        ${!isNew && h`<button type="button" class="btn quiet danger-text" id="m-del">${icon('trash')}Eintrag löschen</button>`}`,
      onOpen: (d) => { first = read(new FormData($('form', d))); $('#m-del', d)?.addEventListener('click', () => { remove = true; $('form', d).requestSubmit(); }); },
      onSubmit: async (fd) => {
        if (remove) { remove = false; return onSave(null, first); }
        const n = read(fd);
        if (!n.name) return 'Bitte ein Mittel oder eine Behandlung angeben.';
        return MED.check(n) || onSave(n, first);
      },
    });
  };
  // Abgehakte Gaben kommen immer aus dem vorhandenen Eintrag, nie aus dem Fenster
  const mergeMed = (meds, m, id) => (!m ? meds.filter((x) => x.id !== id) : meds.some((x) => x.id === id) ? meds.map((x) => (x.id === id ? TK.medReplan(x, { ...m, given: x.given }) : x)) : [...meds, m]);
  // Mittel, Dosierung und Gaben pro Tag gelten nur zusammen: Aus zwei Änderungen darf keine Kombination entstehen, die niemand eingetragen hat
  const medPlan = (m) => [m.name, m.dose, `${m.times}× täglich`].filter(Boolean).join(', ');
  const MED = {
    key: 'meds', what: 'Das Mittel', pron: 'es', put: mergeMed,
    label: { plan: (m) => `Mittel und Dosierung (dort jetzt: ${medPlan(m)})`, from: 'Beginn', to: 'Ende', notes: 'Notizen' },
    pack: ({ name, dose, times, ...m }) => ({ ...m, plan: [name, dose, times] }),
    unpack: ({ plan: [name, dose, times], ...m }) => ({ ...m, name, dose, times }),
    check: (m) => m.from && m.to && m.to < m.from && 'Das Enddatum liegt vor dem Beginn.',
    brief: (m) => [medPlan(m), medSpan(m), m.notes].filter(Boolean).join(', '),
  };

  // Optionale Auswahl; „Keine Angabe“ macht eine Wahl wieder rückgängig
  const situationChips = (status, name, val) => h`<fieldset><legend>${{ pflege: 'Aktuelle Situation', entlassen: 'Wohin?', haustaube: 'Wo lebt sie?', verstorben: 'Wie?' }[status]} (optional)</legend><div class="chips">${[...Object.entries(TK.SITUATIONS[status]), ['', 'Keine Angabe']].map(([k, l]) => h`<label class="chip"><input type="radio" name="${name}" value="${k}" ${checked(val === k)}>${l}</label>`)}</div></fieldset>`;

  const earlyHome = (b) => b.status === 'verstorben' && !!b.homeDate && b.homeDate < b.intakeDate;
  const futureHome = (b) => b.status === 'verstorben' && !!b.homeDate && b.homeDate > TK.today();
  const endError = (b) => {
    const e = TK.endDate(b);
    if (e && !TK.isDate(e)) return 'Bitte ein gültiges Datum angeben.';
    if (b.status === 'verstorben' && b.homeDate && !TK.isDate(b.homeDate)) return 'Bitte ein gültiges Datum angeben.';
    if (e && e < b.intakeDate) return `Das Datum liegt vor der Aufnahme am ${TK.fmt(b.intakeDate)}.`;
    if (earlyHome(b)) return `Der Einzug als Haustaube am ${TK.fmt(b.homeDate)} liegt vor der Aufnahme am ${TK.fmt(b.intakeDate)}.`;
    if (futureHome(b)) return 'Der Einzug als Haustaube liegt in der Zukunft.';
    if (b.status === 'verstorben' && e && b.homeDate && e < b.homeDate) return `Das Datum liegt vor dem Einzug als Haustaube am ${TK.fmt(b.homeDate)}.`;
    if (e && e > TK.today()) return 'Das Datum liegt in der Zukunft.';
    return '';
  };

  const { fresh } = TK.store;
  const editMed = async (bird, med) => {
    const before = TK.screen();
    const done = await medSheet(med, (n, first) => TK.saveEntry(MED, { bird, old: med, first, now: n, done: () => { TK.toast(!n ? 'Eintrag gelöscht' : med ? 'Mittel gespeichert' : 'Mittel eingetragen'); TK.render(); } }));
    if (!done) await TK.catchUp(before);
  };
  Object.assign(TK.actions, {
    'med-add': () => current && editMed(current, null),
    'med-edit': (el) => {
      if (!current) return;
      const med = current.meds.find((m) => m.id === el.dataset.med);
      if (!med) { TK.render(); return; }
      return editMed(current, med);
    },
    finish: (el) => {
      const b0 = current; if (!b0) return; const id = b0.id; const to = el.dataset.to; const name = TK.birdName(b0);
      const c = {
        entlassen: { title: `${name} entlassen`, label: 'Auswilderungsort oder Abgabe', date: 'releaseDate', text: 'releasePlace' },
        haustaube: { title: `${name} ist jetzt Haustaube`, label: 'Neues Zuhause', date: 'homeDate', text: 'homePlace' },
        verstorben: { title: `${name} ist verstorben`, label: 'Grund', date: 'deathDate', text: 'deathReason' },
      }[to];
      if (!c) return;
      TK.sheet({
        title: c.title, submit: 'Speichern',
        body: h`${to === 'haustaube' && h`<p>${name} belegt dann keinen Pflegeplatz mehr und bleibt im Kodex.</p>`}<label class="field">Datum<input type="date" id="e-date" name="date" value="${TK.today()}" min="${b0.homeDate || b0.intakeDate}" max="${TK.today()}"></label>${situationChips(to, 'situation', b0.status === 'haustaube' ? 'haustaube' : '')}
          <label class="field">${c.label} (optional)<input id="e-text" name="text" maxlength="${to === 'verstorben' ? 1000 : 300}"></label>`,
        onSubmit: async (fd) => {
          if (!fd.get('date')) return 'Bitte ein Datum angeben.';
          const b = await fresh(id);
          if (b.status !== b0.status) return 'Der Status wurde inzwischen in einem anderen Tab geändert. Bitte dieses Fenster schließen und noch einmal ansehen.';
          const n = { ...b, status: to, situation: fd.get('situation'), [c.date]: fd.get('date'), [c.text]: fd.get('text') };
          const err = endError(n);
          if (err) return err;
          await TK.store.saveBird(n);
          TK.toast('Status gespeichert');
          TK.render();
        },
      });
    },
    reopen: async () => {
      if (!current) return;
      const id = current.id;
      if (!await TK.confirm('Wieder in Pflege nehmen?', 'Enddatum und Angaben zu Entlassung, neuem Zuhause oder Tod werden dabei entfernt.', 'Wieder aufnehmen', false)) return;
      await TK.store.saveBird({ ...await fresh(id), status: 'pflege' });
      TK.render();
    },
    'delete-bird': async () => {
      const b0 = current; if (!b0) return;
      if (!await TK.confirm(`${TK.birdName(b0)} löschen?`, `Steckbrief, Foto, Tagebuch, Impfpass, Dateien und Medikation${S.tasks.some((t) => t.birdId === b0.id) ? ' sowie alle Aufgaben zu dieser Taube' : ''} werden endgültig von diesem Gerät entfernt.`)) return;
      await TK.store.deleteBird(b0.id);
      TK.toast('Taube gelöscht');
      if (location.hash === `#taube-${b0.id}`) TK.go(TK.home, true); // wer schon weitergegangen ist, bleibt dort
    },
    'preview-share': () => {
      const b = current; if (!b) return;
      const p = TK.privacyOf(b, S.settings.privacy);
      const v = TK.shareView(b, p);
      const a = TK.anonView(b);
      TK.sheet({
        title: 'Das sehen andere in der Gruppe',
        body: p.level === 'privat' ? h`<p>Nichts. Diese Taube fließt in keine Gruppenstatistik ein.</p>`
          : p.level === 'statistik' ? h`<p>Nur diese Werte. Die App zeigt sie in Summen, technisch bleibt erkennbar, dass sie von deiner Pflegestelle kommen.</p><dl>${row('Aufnahmemonat', `${TK.MONTHS[a.month.slice(5) - 1]} ${a.month.slice(0, 4)}`)}${row('Alter', TK.AGES[a.ageClass])}${row('Status', TK.STATUS[a.status].label)}${row('Situation', TK.situation(a))}${row('Pflegedauer', a.careDays == null ? 'unbekannt' : TK.nDays(a.careDays))}${row('Befunde', a.tags.join(', ') || 'keine')}</dl>`
            : h`<div class="mini-portrait">${TK.portrait(TK.cleanBird(v))}<div><b>${TK.nr(v.nr)} ${TK.birdName(v)}</b><br>${TK.badge(v.status)}</div></div>${TK.sheetBody(TK.cleanBird(v), false)}`,
      });
    },
  });

  // --- Formular ---
  // Angaben, die zusammengehören: Bezeichnung, Felder im Formular, Felder der Taube
  const PARTS = [
    ['Nummer', /^nr$/, ['nr']], ['Name', /^name$/, ['name']],
    ['Status', /^(status|s_\w+|releaseDate|releasePlace|homeDate|homePlace|vHomeDate|deathDate|deathReason)$/, ['status', 'situation', 'releaseDate', 'releasePlace', 'homeDate', 'homePlace', 'deathDate', 'deathReason']],
    ['Aufnahmedatum', /^intakeDate$/, ['intakeDate']], ['Fundort', /^(area|exact)$/, ['area', 'exact']], ['Alter', /^age(Class|Est)$/, ['ageClass', 'ageEst']],
    ['Gefieder', /^plumage$/, ['plumage']], ['Befunde', /^tags$/, ['tags']], ['Beschreibung der Befunde', /^findings$/, ['findings']],
    ['Merkmale', /^traits$/, ['traits']], ['Charakter', /^character$/, ['character']], ['Fußring', /^ring$/, ['ring']], ['Notizen', /^notes$/, ['notes']],
    ['Freigabe', /^(own_privacy|p_\w+)$/, ['privacy']],
  ];
  const inForm = (fd, re) => JSON.stringify([...fd].filter(([k]) => re.test(k)));
  const inBird = (b, keys) => JSON.stringify(keys.map((k) => b[k]));
  TK.views.form = (el, id) => {
    const old = id && TK.store.bird(id);
    if (id && !old) { TK.go(TK.home, true); return; }
    // Gespeichert wird aus einem Beispiel eine echte Taube. Sie folgt dann dem Profil-Standard, nicht der Freigabe des Beispiels.
    const b = old ? { ...old, ...(old.demo && { privacy: null }) } : TK.cleanBird({ nr: TK.store.nextNr(), ageClass: 'unbekannt' });
    let { meds } = b;
    const medIds = new Set(); // hier geänderte Mittel, werden beim Speichern auf den dann aktuellen Stand angewendet
    // both: Mittel, die auch anderswo geändert wurden, dort aber anders
    const withMeds = (cur) => {
      const both = []; let out = cur.meds; let err = '';
      for (const mid of medIds) {
        const [base, mine, there] = [b.meds, meds, cur.meds].map((l) => l.find((x) => x.id === mid));
        let next = mine;
        if (base && mine && there) {
          const m = TK.mergeEntry(MED, { first: base, now: mine, base, cur: there });
          both.push(...m.both.map((x) => `„${there.name}“: ${x}`)); next = m.next; err ||= MED.check(next);
        } else if (base && mine) { both.push(`„${base.name}“ (dort gelöscht)`); out = [...out, base]; } else if (there && !TK.sameEntry(MED, there, base)) both.push(`„${there.name}“ (dort jetzt: ${MED.brief(there)}, hier gelöscht)`);
        if (next || there) out = mergeMed(out, next, mid);
      }
      return { meds: out, both, err };
    };
    let photo; // siehe store.saveBird
    let photoURL = old && TK.store.photoURL(old, 'full');
    let tempURL = null;
    let alive = true;
    const dropTempURL = () => { if (tempURL) { URL.revokeObjectURL(tempURL); tempURL = null; } };
    const tags = [...new Set([...TK.TAGS, ...S.birds.flatMap((x) => x.tags)])];
    const areas = TK.knownAreas(S.birds, S.settings.areas).map((x) => x.name);
    const chip = (t, on) => h`<label class="chip"><input type="checkbox" name="tags" value="${t}" ${checked(on)}>${t}</label>`;
    const areaChip = (a) => {
      const on = b.area.toLowerCase() === a.toLowerCase();
      return h`<button type="button" class="chip ${on && 'on'}" data-area-pick="${a}" aria-pressed="${on ? 'true' : 'false'}">${a}</button>`;
    };
    const seg = (name, set, val) => h`<div class="segment">${Object.entries(set).map(([k, l]) => h`<label><input type="radio" name="${name}" value="${k}" ${checked(val === k)}><span>${l}</span></label>`)}</div>`;

    el.innerHTML = h`<form class="wrap form" id="bird-form" novalidate data-status="${b.status}">
      <div class="topbar"><a class="round" href="${old ? `#taube-${b.id}` : `#${TK.home}`}" aria-label="Abbrechen">${icon('x')}</a><h1 class="grow">${old ? `${TK.birdName(b)} bearbeiten` : 'Neue Taube'}</h1></div>
      ${b.demo && h`<p class="note">Das ist eine Beispieltaube. Wenn du sie speicherst, wird sie eine echte Taube und zählt mit.</p>`}
      <section class="panel photo-panel"><div class="art" id="photo-view"></div>
        <div class="photo-btns"><label class="btn primary cam">${icon('camera')}Foto machen<input type="file" id="f-camera" accept="image/*" capture="environment"></label>
        <label class="btn">${icon('image')}Bild wählen<input type="file" id="f-gallery" accept="image/*"></label>
        <button type="button" class="btn" id="photo-crop">${icon('crop')}Zuschneiden</button><button type="button" class="btn quiet danger-text" id="photo-del">Foto entfernen</button><p class="hint" id="photo-info">Fotos sind quadratisch, den Ausschnitt wählst du selbst. Alles wird auf dem Gerät verkleinert. Alle Metadaten (EXIF, auch der Standort) werden automatisch entfernt.</p></div></section>
      <section class="panel"><div class="pair name"><label class="field">Nummer<input id="f-nr" name="nr" inputmode="numeric" value="${b.nr || ''}"></label><label class="field">Name<input id="f-name" name="name" value="${b.name}" maxlength="80" autocomplete="off" placeholder="z. B. Krümel"></label></div>
        <fieldset><legend>Status</legend><div class="two-rows">${seg('status', Object.fromEntries(Object.entries(TK.STATUS).map(([k, x]) => [k, x.label])), b.status)}</div></fieldset>
        <div class="only-pflege">${situationChips('pflege', 's_pflege', b.status === 'pflege' ? b.situation : '')}</div>
        <div class="only-entlassen">${situationChips('entlassen', 's_entlassen', b.status === 'entlassen' ? b.situation : '')}<label class="field">Entlassen am<input type="date" id="f-rel" name="releaseDate" value="${b.releaseDate}" max="${TK.today()}"></label><label class="field">Auswilderungsort oder Abgabe (optional)<input id="f-relp" name="releasePlace" value="${b.releasePlace}" maxlength="300"></label></div>
        <div class="only-haustaube">${situationChips('haustaube', 's_haustaube', b.status === 'haustaube' ? b.situation : '')}<label class="field">Haustaube seit<input type="date" id="f-home" name="homeDate" value="${b.homeDate}" max="${TK.today()}"></label><label class="field">Neues Zuhause (optional)<input id="f-homep" name="homePlace" value="${b.homePlace}" maxlength="300"></label></div>
        <div class="only-verstorben">${situationChips('verstorben', 's_verstorben', b.status === 'verstorben' ? b.situation : '')}<label class="field">Verstorben am<input type="date" id="f-dea" name="deathDate" value="${b.deathDate}" max="${TK.today()}"></label><label class="field">Grund (optional)<input id="f-dear" name="deathReason" value="${b.deathReason}" maxlength="1000"></label>${b.homeDate && h`<label class="field">Haustaube seit (optional)<input type="date" id="f-vhome" name="vHomeDate" value="${b.homeDate}" max="${TK.today()}"></label>`}</div>
        <label class="field">Aufgenommen am<input type="date" id="f-in" name="intakeDate" value="${b.intakeDate}" max="${TK.today()}"></label></section>
      <section class="panel"><h2>Fundort</h2><label class="field">Stadtteil oder Gegend<input id="f-area" name="area" value="${b.area}" maxlength="120" list="areas" autocomplete="off" placeholder="Frei eingeben oder unten wählen"></label><datalist id="areas">${areas.map((a) => h`<option value="${a}">`)}</datalist>
        ${areas.length > 0 && h`<div class="chips" id="area-chips">${areas.slice(0, 12).map(areaChip)}</div>${areas.length > 12 && h`<details><summary>Alle ${areas.length} bekannten Stadtteile</summary><div class="chips">${areas.slice(12).map(areaChip)}</div></details>`}`}
        <label class="field">Genaue Stelle (getrennt gespeichert, damit sie privat bleiben kann)<input id="f-exact" name="exact" value="${b.exact}" maxlength="300"></label></section>
      <section class="panel"><h2>Alter und Gefieder</h2><fieldset><legend>Altersstufe</legend><div class="chips">${Object.entries(TK.AGES).map(([k, l]) => h`<label class="chip"><input type="radio" name="ageClass" value="${k}" ${checked(b.ageClass === k)}>${l}</label>`)}</div></fieldset>
        <fieldset class="age"><legend>Geschätztes Alter bei der Aufnahme</legend><input type="hidden" name="ageEst" value="${b.ageEst}">
          <div class="age-row"><button type="button" class="round" data-age="-1" aria-label="Jünger">${icon('minus')}</button><output id="age-out" for="f-age"></output><button type="button" class="round" data-age="1" aria-label="Älter">${icon('plus')}</button></div>
          <input type="range" id="f-age" min="0" max="${TK.AGE_STEPS.length - 1}" value="${TK.ageStep(b.ageEst)}" aria-label="Geschätztes Alter bei der Aufnahme">
          <div class="age-scale" aria-hidden="true" style="grid-template-columns:${TK.AGE_UNITS.map(([, n]) => `${n}fr`).join(' ')}">${TK.AGE_UNITS.map(([l]) => h`<span>${l}</span>`)}</div></fieldset>
        <fieldset><legend>Gefieder</legend><div class="chips">${Object.entries(TK.PLUMAGE).map(([k, l]) => h`<label class="chip"><input type="radio" name="plumage" value="${k}" ${checked(b.plumage === k)}>${l}</label>`)}</div></fieldset></section>
      <section class="panel"><h2>Erkrankungen und Befunde</h2><div class="chips" id="tag-chips">${tags.map((t) => chip(t, b.tags.includes(t)))}</div>
        <div class="inline"><label class="field">Eigener Tag<input id="new-tag" maxlength="40" autocomplete="off"></label><button type="button" class="btn" id="tag-add">Hinzufügen</button></div>
        <label class="field">Beschreibung<textarea id="f-findings" name="findings" rows="4" maxlength="5000">${b.findings}</textarea></label></section>
      <section class="panel"><header><h2>Medikation und Behandlung</h2><button type="button" class="btn small" id="med-new">${icon('plus')}Mittel</button></header><ul class="meds" id="form-meds"></ul></section>
      <section class="panel"><h2>Sonstiges</h2><label class="field">Besondere Merkmale<input id="f-traits" name="traits" value="${b.traits}" maxlength="2000"></label><label class="field">Charakter<input id="f-char" name="character" value="${b.character}" maxlength="2000"></label>
        <label class="field">Fußring-Nummer<input id="f-ring" name="ring" value="${b.ring}" maxlength="60" autocapitalize="characters" autocomplete="off"></label><label class="field">Notizen<textarea id="f-notes" name="notes" rows="3" maxlength="5000">${b.notes}</textarea></label></section>
      <section class="panel"><h2>Freigabe für die Gruppe</h2><label class="switch">Eigene Einstellung für diese Taube<input type="checkbox" name="own_privacy" id="own-privacy" ${checked(b.privacy)}></label>
        <p class="hint">Sonst gilt dein Profil-Standard: ${TK.LEVELS[S.settings.privacy.level].label}.</p><div id="privacy-box" ${!b.privacy && raw('hidden')}>${TK.privacyFields(b.privacy || S.settings.privacy)}</div></section>
      <div class="savebar"><p class="form-error" role="alert"></p><button class="btn primary">Speichern</button></div></form>`;

    const form = $('#bird-form');
    const dirty = () => { TK.dirty = true; };
    const showPhoto = () => {
      const plumage = new FormData(form).get('plumage'); const ageClass = new FormData(form).get('ageClass');
      $('#photo-view').innerHTML = photoURL ? h`<img src="${photoURL}" alt="Aktuelles Foto">` : TK.pigeon({ plumage, ageClass });
      $('#photo-crop').hidden = !photoURL;
      $('#photo-del').hidden = !photoURL && !(old?.photoId && photo === undefined); // auch ein Foto, dessen Inhalt fehlt, lässt sich entfernen
    };
    const showMeds = () => { $('#form-meds').innerHTML = meds.length ? h`${meds.map((m) => medItem(m, 'form-med'))}` : h`<li class="hint">Keine Behandlung eingetragen.</li>`; };
    const editMed = (m) => medSheet(m, (n, first) => {
      const { id: mid } = m || n;
      medIds.add(mid); meds = mergeMed(meds, m && n ? TK.mergeEntry(MED, { first, now: n, base: m, cur: m }).next : n, mid); dirty(); showMeds();
    });
    TK.actions['form-med'] = (x) => { const m = meds.find((y) => y.id === x.dataset.med); if (m) editMed(m); };
    TK.onLeave = () => { alive = false; dropTempURL(); TK.actions['form-med'] = null; };
    const age = $('#f-age');
    const showAge = () => { const t = form.elements.ageEst.value || 'Keine Angabe'; $('#age-out').textContent = t; age.setAttribute('aria-valuetext', t); };
    const setAge = () => { form.elements.ageEst.value = TK.AGE_STEPS[age.value].text; showAge(); };
    age.addEventListener('input', setAge);
    TK.$$('[data-age]', form).forEach((x) => x.addEventListener('click', () => {
      const cur = Number(age.value);
      const next = Math.min(TK.AGE_STEPS.length - 1, Math.max(0, cur + Number(x.dataset.age)));
      if (next === cur) return; // verhindert versehentliches Löschen alter Freitext-Angaben am Anschlag
      age.value = next; setAge(); dirty();
    }));
    showPhoto(); showMeds(); showAge();

    const addTag = () => {
      const i = $('#new-tag'); const t = i.value.trim();
      if (!t) return;
      const known = TK.$$('#tag-chips input').find((c) => c.value.toLowerCase() === t.toLowerCase());
      if (known) known.checked = true; else $('#tag-chips').insertAdjacentHTML('beforeend', chip(t, true));
      i.value = ''; dirty();
    };
    let source = null; // { file, cut }: das Original, solange das Formular offen ist, damit man den Ausschnitt neu wählen kann
    let cropping = false;
    const usePhoto = async (file, start, stored) => { // stored: das gespeicherte Foto, sonst ein neues
      if (cropping) return;
      cropping = true;
      try {
        const cut = await TK.cropPhoto(file, start);
        if (!alive || !cut || (stored && cut.whole)) return; // abgebrochen oder unverändert
        $('#photo-info').textContent = 'Foto wird verkleinert …';
        const { before, ...p } = await TK.processPhoto(file, cut);
        if (!alive) return;
        source = { file, cut };
        photo = p;
        dropTempURL();
        photoURL = tempURL = URL.createObjectURL(p.full);
        dirty();
        $('#photo-info').textContent = `Verkleinert von ${TK.bytes(before)} auf ${TK.bytes(p.full.size)}. EXIF-Daten und Standort sind entfernt.`;
        showPhoto();
      } catch (x) { if (alive) $('#photo-info').textContent = x.message; } finally { cropping = false; }
    };
    const takePhoto = (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (file) usePhoto(file);
    };
    $('#f-camera').addEventListener('change', takePhoto);
    $('#f-gallery').addEventListener('change', takePhoto);
    $('#photo-crop').addEventListener('click', async () => {
      if (cropping) return;
      if (source) { usePhoto(source.file, source.cut); return; }
      const stored = old?.photoId && await TK.store.get('photos', old.photoId);
      if (!alive) return;
      if (stored?.full) usePhoto(stored.full, null, true); else $('#photo-info').textContent = 'Das Foto wurde nicht gefunden.';
    });
    $('#photo-del').addEventListener('click', () => { dropTempURL(); source = null; photo = null; photoURL = null; dirty(); showPhoto(); });
    $('#med-new').addEventListener('click', () => editMed(null));
    $('#tag-add').addEventListener('click', addTag);
    $('#new-tag').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } });
    const areaInput = $('#f-area');
    const syncArea = () => {
      const val = areaInput.value.trim().toLowerCase();
      TK.$$('[data-area-pick]', form).forEach((x) => {
        const on = !!val && x.dataset.areaPick.toLowerCase() === val;
        x.classList.toggle('on', on);
        x.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    };
    areaInput.addEventListener('input', syncArea);
    form.addEventListener('click', (e) => {
      const pick = e.target.closest('[data-area-pick]');
      if (!pick) return;
      const same = areaInput.value.trim().toLowerCase() === pick.dataset.areaPick.toLowerCase();
      areaInput.value = same ? '' : pick.dataset.areaPick;
      syncArea();
      dirty();
    });
    form.addEventListener('input', dirty);
    form.addEventListener('change', (e) => {
      const { name, value } = e.target;
      if (name === 'status') {
        form.dataset.status = value;
        const d = value !== 'pflege' && $({ entlassen: '#f-rel', haustaube: '#f-home', verstorben: '#f-dea' }[value]);
        if (d && !d.value) d.value = TK.today();
      }
      if (name === 'own_privacy') $('#privacy-box').hidden = !e.target.checked;
      if ((name === 'plumage' || name === 'ageClass') && !photoURL) showPhoto();
    });
    const start = new FormData(form);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('.savebar .btn', form);
      if (btn.disabled) return;
      addTag();
      const fd = new FormData(form);
      const error = (msg, sel) => { btn.disabled = false; $('.savebar .form-error', form).textContent = msg; if (sel) $(sel)?.focus(); return null; };
      // Nur was hier geändert wurde, zählt. Alles andere kommt aus dem gespeicherten Stand, er kann neuer sein als dieses Formular.
      const touched = PARTS.filter(([, re]) => !old || inForm(fd, re) !== inForm(start, re));
      const untouched = PARTS.filter((x) => !touched.includes(x)).flatMap(([, , keys]) => keys);
      // Prüft die Eingaben und setzt sie auf einen gespeicherten Stand. null: Es gab eine Fehlermeldung
      const build = (cur) => {
        const nr = untouched.includes('nr') ? String(cur.nr || '') : fd.get('nr').replace(/^#/, '').trim();
        if (nr && !/^\d{1,6}$/.test(nr)) return error('Die Nummer darf nur aus Ziffern bestehen.', '#f-nr');
        const twin = nr && S.birds.find((x) => x.nr === Number(nr) && x.id !== b.id);
        if (twin) return error(`Die Nummer ${TK.nr(twin.nr)} gehört schon zu ${TK.birdName(twin)}.`, '#f-nr');
        const inDate = untouched.includes('intakeDate') ? cur.intakeDate : fd.get('intakeDate');
        if (!inDate || !TK.isDate(inDate)) return error('Bitte ein gültiges Aufnahmedatum angeben.', '#f-in');
        if (inDate > TK.today()) return error('Das Aufnahmedatum liegt in der Zukunft.', '#f-in');
        const medsNow = withMeds(cur);
        if (medsNow.err) return error(medsNow.err);
        const next = { ...cur, demo: false, ...Object.fromEntries([...fd].filter(([k]) => !/^[ps]_/.test(k) && k !== 'own_privacy' && k !== 'vHomeDate')), nr: Number(nr) || TK.store.nextNr(), situation: fd.get(`s_${fd.get('status')}`), tags: fd.getAll('tags'), meds: medsNow.meds, privacy: fd.has('own_privacy') ? TK.readPrivacy(fd, b.privacy) : null };
        if (next.status !== 'entlassen') next.releaseDate = next.releasePlace = '';
        // Beim Wechsel zu „Verstorben“ zählt eine schon gespeicherte Zeit als Haustaube (lässt sich im Formular anpassen oder leeren)
        if (next.status !== 'haustaube') {
          const vh = next.status === 'verstorben' ? (fd.has('vHomeDate') ? fd.get('vHomeDate') : cur.homeDate) : '';
          next.homeDate = vh;
          next.homePlace = vh ? cur.homePlace : '';
        }
        if (next.status !== 'verstorben') next.deathDate = next.deathReason = '';
        for (const k of untouched) if (k !== 'nr') next[k] = cur[k];
        const err = endError(next);
        if (err) return error(err, { entlassen: '#f-rel', haustaube: '#f-home' }[next.status] || ((earlyHome(next) || futureHome(next)) && $('#f-vhome') ? '#f-vhome' : '#f-dea'));
        return next;
      };
      if (!build(b)) return;
      btn.disabled = true;
      let next;
      try {
        if (old) {
          const now = await TK.store.fresh(b.id);
          const cur = { ...now, ...(now.demo && { privacy: null }) }; // wie oben bei b
          next = build(cur);
          if (!next) return;
          const both = touched.filter(([, , keys]) => inBird(cur, keys) !== inBird(b, keys) && inBird(cur, keys) !== inBird(next, keys)).map(([label]) => label);
          both.push(...withMeds(cur).both);
          if (photo !== undefined && cur.photoId !== b.photoId) both.unshift('Foto');
          if (both.length && !await TK.confirm('In einem anderen Tab geändert', `Seit du dieses Formular geöffnet hast, wurde auch dort geändert: ${both.join(', ')}. Sollen deine Eingaben von hier gelten?`, 'Meine Eingaben speichern', false)) {
            error('Noch nicht gespeichert.');
            return;
          }
        } else { await TK.store.reload(); next = build(b); }
      } catch (x) { error(x.message); return; }
      if (!next) return;
      try {
        const saved = await TK.store.saveBird(next, photo);
        dropTempURL();
        if (alive) TK.dirty = false;
        TK.toast(old ? 'Änderungen gespeichert' : `${TK.birdName(saved)} ist im Kodex`);
        if (alive) TK.go(`taube-${saved.id}`, true);
      } catch (x) { error(x.message); }
    });
  };
}
