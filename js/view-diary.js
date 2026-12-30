// Tagebuch einer Taube: Gewicht, Fütterung, Kot und Zustand mit Verlauf, wie eine Patientenkurve.
{
  const { h, $, icon, raw } = TK;
  const S = TK.state;
  const checked = (c) => c && raw('checked');
  const grams = (n) => `${TK.num(n, 1)} g`;
  const change = (n) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${grams(Math.abs(n))}`;
  const day = (at) => at.slice(0, 10);
  const short = (at) => `${at.slice(8, 10)}.${at.slice(5, 7)}.`;
  const dayName = (d) => (d === TK.today() ? 'Heute' : d === TK.daysAgo(1) ? 'Gestern' : new Date(`${d}T12:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }));

  // Höchstens vier Abschnitte mit runden Werten. Eine Linie darf über null beginnen, sonst sähe man kleine Änderungen nicht.
  const scale = (values) => {
    const lo = Math.min(...values); const hi = Math.max(...values);
    const step = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find((s) => Math.ceil(hi / s) - Math.floor(lo / s) <= 4) || 1000;
    const from = Math.floor(lo / step) * step; const to = Math.max(from + step, Math.ceil(hi / step) * step);
    return { from, to, ticks: Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step) };
  };
  const curve = (list) => {
    const t = list.map((e) => new Date(e.at).getTime());
    const span = t.at(-1) - t[0];
    if (!span) return '';
    const { from, to, ticks } = scale(list.map((e) => e.weight));
    const x = t.map((v) => ((v - t[0]) / span) * 100);
    const y = (v) => 100 - ((v - from) / (to - from)) * 100;
    const oneDay = day(list[0].at) === day(list.at(-1).at);
    const label = (e) => (oneDay ? e.at.slice(11) : short(e.at));
    // Jeder Wert reagiert auf der ganzen Höhe, bis zur Mitte zum Nachbarn: auch mit dem Finger gut zu treffen
    const hits = list.map((e, i) => {
      const a = i ? (x[i - 1] + x[i]) / 2 : 0; const b = i < x.length - 1 ? (x[i] + x[i + 1]) / 2 : 100;
      const tip = `${dayName(day(e.at))}, ${e.at.slice(11)} Uhr: ${grams(e.weight)}`;
      return h`<div class="hit" tabindex="0" role="img" aria-label="${tip}" aria-describedby="tip" style="left:${a}%;width:${b - a}%" data-tip="${tip}"><i style="left:${b > a ? ((x[i] - a) / (b - a)) * 100 : 0}%;top:${y(e.weight)}%"></i></div>`;
    });
    return h`<div class="curve ${list.length > 30 && 'many'}" role="group" aria-label="Gewichtsverlauf von ${grams(list[0].weight)} am ${TK.fmt(day(list[0].at))} bis ${grams(list.at(-1).weight)} am ${TK.fmt(day(list.at(-1).at))}">
      <div class="plot">${ticks.map((v) => h`<span class="tick" style="top:${y(v)}%"><b>${TK.num(v, 1)}</b></span>`)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${list.map((e, i) => `${x[i].toFixed(2)},${y(e.weight).toFixed(2)}`).join(' ')}"/></svg>${hits}</div>
      <div class="ends" aria-hidden="true"><span>${label(list[0])}</span><span>${label(list.at(-1))}</span></div></div>`;
  };
  const weights = (diary) => {
    const list = diary.filter((e) => e.weight != null);
    if (!list.length) return '';
    const [first, prev, last] = [list[0], list.at(-2), list.at(-1)];
    const since = (e) => `${change(last.weight - e.weight)} seit ${day(e.at) === day(last.at) ? `${e.at.slice(11)} Uhr` : short(e.at)}`;
    return h`<div class="weight"><div><b>${grams(last.weight)}</b><span>${[prev && since(prev), list.length > 2 && since(first)].filter(Boolean).join(' · ') || `gewogen am ${TK.fmt(day(last.at))}`}</span></div>${list.length > 1 && curve(list)}</div>`;
  };

  const line = (k, v) => v && h`<p><span>${k}</span> ${v}</p>`;
  const item = (b, e) => h`<li><div><p><b>${e.at.slice(11)}</b>${e.weight != null && h` <b>${grams(e.weight)}</b>`}</p>
      ${line('Fütterung', [TK.FEEDING[e.feeding], e.food].filter(Boolean).join(', '))}${line('Kot', e.droppings.map((k) => TK.DROPPINGS[k]).join(', '))}${line('Zustand', TK.CONDITION[e.condition])}${e.note && h`<p class="pre">${e.note}</p>`}</div>
      <button type="button" class="round" data-act="diary-edit" data-bird="${b.id}" data-entry="${e.id}" aria-label="Eintrag vom ${TK.fmt(day(e.at))}, ${e.at.slice(11)} Uhr bearbeiten">${icon('edit')}</button></li>`;
  const days = (b, list) => {
    const by = new Map();
    for (const e of list) by.set(day(e.at), [...(by.get(day(e.at)) || []), e]);
    return [...by].map(([d, l]) => h`<h3>${dayName(d)}</h3><ul class="meds">${l.map((e) => item(b, e))}</ul>`);
  };
  const weighLine = (b) => {
    const w = TK.weighState(b);
    const state = !w ? '' : w.state === 'offen' ? (w.late ? `seit ${TK.sinceDays(w.late)} überfällig` : 'heute fällig') : `nächstes Mal ${TK.dayTitle(w.next).replace(/^(Heute|Morgen|Übermorgen)$/, (x) => x.toLowerCase())}`;
    return h`<button type="button" class="link weigh-line" data-act="weigh-plan" data-bird="${b.id}">${icon('scale')}<span>Ans Wiegen erinnern: ${TK.weighText(b.weigh)}${state && `, ${state}`}</span></button>`;
  };
  TK.diarySection = (b) => {
    const list = [...b.diary].reverse();
    // Die letzten Tage offen, aber mindestens drei Einträge; der Rest lässt sich ausklappen
    const recent = Math.max(3, list.filter((e) => day(e.at) >= TK.daysAgo(2)).length);
    return h`<section class="panel diary"><header><h2>Tagebuch</h2><button class="btn small" data-act="diary-add" data-bird="${b.id}">${icon('plus')}Eintrag</button></header>
      ${TK.isHere(b) && weighLine(b)}
      ${list.length ? h`${weights(b.diary)}${days(b, list.slice(0, recent))}${list.length > recent && h`<details><summary>${list.length - recent === 1 ? '1 älterer Eintrag' : `${list.length - recent} ältere Einträge`}</summary>${days(b, list.slice(recent))}</details>`}`
    : h`<p class="hint">Noch keine Einträge. Halte hier Gewicht, Fütterung und Kot fest, dann siehst du den Verlauf.</p>`}</section>`;
  };

  // Auswahl als Chips; „Keine Angabe“ macht eine Wahl wieder rückgängig
  const pick = (title, name, set, val) => h`<fieldset><legend>${title}</legend><div class="chips">${[...Object.entries(set), ['', 'Keine Angabe']].map(([k, l]) => h`<label class="chip"><input type="radio" name="${name}" value="${k}" ${checked(val === k)}>${l}</label>`)}</div></fieldset>`;
  const { now } = TK;
  const when = (at) => `${day(at) === TK.today() ? 'heute, ' : ''}${TK.fmt(day(at))}, ${at.slice(11, 16)} Uhr`;
  // quick: von der Startseite aus nur das Gewicht, alles andere zum Ausklappen
  // named: Taube im Titel nennen, weil sie im Hintergrund nicht zu sehen ist
  const who = (b) => `${TK.birdFull(b)} (${TK.STATUS[b.status].label})`;
  const LABEL = { at: 'Zeitpunkt', weight: 'Gewicht', feeding: 'Fütterung', food: 'Was und wie viel', droppings: 'Kot', condition: 'Allgemeinzustand', note: 'Notiz' };
  const empty = (e) => e.weight == null && !e.feeding && !e.food && !e.droppings.length && !e.condition && !e.note;
  const brief = (e) => [when(e.at), e.weight != null && grams(e.weight), TK.FEEDING[e.feeding], e.food, ...e.droppings.map((k) => TK.DROPPINGS[k]), TK.CONDITION[e.condition], e.note].filter(Boolean).join(', ');
  // Nach einem Fenster ohne Speichern: Hat ein anderer Tab inzwischen etwas geändert, zeigt die Ansicht dahinter den neuen Stand
  const screen = () => ({ hash: location.hash, mark: TK.mark([S.birds.map((b) => [b.id, b.updatedAt]), S.tasks, S.settings.dash]) });
  const catchUp = async (before) => {
    await TK.store.reload();
    const now = screen();
    if (now.hash === before.hash && now.mark !== before.mark) await TK.refresh();
  };
  const entrySheet = async (bird, old, quick = false, named = false) => {
    const e = old || { at: now(), weight: null, feeding: '', food: '', droppings: [], condition: '', note: '' };
    const last = bird.diary.filter((x) => x.weight != null && x !== old).at(-1);
    const foods = [...new Set(S.birds.flatMap((b) => b.diary.map((x) => x.food)).filter(Boolean))].slice(-30);
    let remove = false;
    let chosen = !!old; // Zeitpunkt selbst gewählt? Dann gilt er, auch über Mitternacht
    let seen = bird; // Stand der Taube, den man vor sich hat
    let first = null; // Eingaben beim Öffnen
    const before = screen();
    const read = (fd) => {
      const w = fd.get('weight').trim().replace(/\s*g$/i, '').replace(',', '.');
      return { w, n: TK.cleanEntry({ ...Object.fromEntries(fd), id: old?.id, at: fd.get('at').slice(0, 16), weight: w ? Number(w) : null, droppings: fd.getAll('droppings') }) };
    };
    // n: Eintrag aus dem Fenster, null = löschen. Rückgabe: Fehlermeldung oder nichts
    const save = async (n) => {
      const stop = 'Noch nicht gespeichert.';
      let base = old; // Stand des Eintrags, den man vor sich hat
      let revive = false;
      // Frisch lesen: Während das Fenster offen war, können sich Taube und Eintrag geändert haben. Nach jeder Rückfrage noch einmal
      for (;;) {
        const b = await TK.store.fresh(bird.id);
        if (who(b) !== who(seen)) {
          if (!await TK.confirm('Die Taube wurde inzwischen geändert', `Aus ${who(seen)} ist geworden: ${who(b)}. Soll das trotzdem für diese Taube gelten?`, 'Fortfahren', false)) return stop;
          seen = b;
          continue;
        }
        const cur = old && b.diary.find((x) => x.id === old.id);
        let next = n;
        if (cur && n) { // Nur was hier geändert wurde, zählt
          const m = TK.mergeForm({ first, now: n, base, cur });
          if (m.both.length) {
            if (!await TK.askBoth(m.both.map((k) => LABEL[k]))) return stop;
            base = cur;
            continue;
          }
          next = m.next;
          if (empty(next)) return 'Bitte mindestens eine Angabe machen.';
        } else if (cur && TK.mark(cur) !== TK.mark(base)) {
          if (!await TK.confirm('Der Eintrag wurde inzwischen geändert', `Hier steht jetzt: ${brief(cur)}. Trotzdem löschen?`)) return 'Noch nicht gelöscht.';
          base = cur;
          continue;
        } else if (old && !cur && n && !revive) {
          if (!await TK.confirm('Der Eintrag wurde inzwischen gelöscht', 'Soll er mit deinen Angaben wieder ins Tagebuch?', 'Wieder eintragen', false)) return stop;
          revive = true;
          continue;
        }
        if (n || cur) await TK.store.saveBird({ ...b, diary: [...b.diary.filter((x) => x.id !== (n || old).id), ...(n ? [next] : [])] });
        TK.toast(!n ? 'Eintrag gelöscht' : old ? 'Eintrag gespeichert' : named || quick ? `Ins Tagebuch von ${TK.birdFull(b)} eingetragen` : 'Ins Tagebuch eingetragen');
        TK.refresh();
        return null;
      }
    };
    const done = await TK.sheet({
      title: quick ? `${TK.birdFull(bird)} wiegen` : old ? 'Eintrag bearbeiten' : named ? `${TK.birdFull(bird)}: neuer Eintrag` : 'Tagebuch: neuer Eintrag', submit: 'Speichern',
      body: h`<label class="field">Gewicht in Gramm<input id="d-weight" name="weight" inputmode="decimal" autocomplete="off" maxlength="10" value="${e.weight == null ? '' : TK.num(e.weight, 1).replace(/\./g, '')}" placeholder="${last ? `zuletzt ${TK.num(last.weight, 1)}` : 'z. B. 285'}"></label>
        ${quick && h`<p class="hint">${last ? `Zuletzt ${grams(last.weight)} am ${TK.fmt(day(last.at))}` : 'Noch kein Gewicht eingetragen'}. Gespeichert wird für <b id="d-when">${when(e.at)}</b>.</p>`}
        ${quick ? raw('<details><summary>Weitere Angaben</summary><div class="more">') : ''}
        ${pick('Fütterung', 'feeding', TK.FEEDING, e.feeding)}
        <label class="field">Was und wie viel<input id="d-food" name="food" maxlength="200" autocomplete="off" value="${e.food}" list="d-foods" placeholder="z. B. 15 ml Aufzuchtbrei"></label><datalist id="d-foods">${foods.map((x) => h`<option value="${x}">`)}</datalist>
        <fieldset><legend>Kot (mehreres möglich)</legend><div class="chips">${Object.entries(TK.DROPPINGS).map(([k, l]) => h`<label class="chip"><input type="checkbox" name="droppings" value="${k}" ${checked(e.droppings.includes(k))}>${l}</label>`)}</div></fieldset>
        ${pick('Allgemeinzustand', 'condition', TK.CONDITION, e.condition)}
        <label class="field">Notiz<textarea id="d-note" name="note" rows="2" maxlength="1000">${e.note}</textarea></label>
        <label class="field">Zeitpunkt<input type="datetime-local" id="d-at" name="at" value="${e.at}" max="${now()}"></label>${quick ? raw('</div></details>') : ''}
        ${old && h`<button type="button" class="btn quiet danger-text" id="d-del">${icon('trash')}Eintrag löschen</button>`}`,
      onOpen: (d) => {
        first = read(new FormData($('form', d))).n;
        if (quick) $('#d-weight', d).focus();
        $('#d-at', d).addEventListener('input', (x) => { chosen = true; if (quick && x.target.value) $('#d-when', d).textContent = when(x.target.value); });
        $('#d-del', d)?.addEventListener('click', () => { remove = true; $('form', d).requestSubmit(); });
      },
      onSubmit: async (fd) => {
        if (remove) { remove = false; return save(null); }
        const { w, n } = read(fd);
        if (w && !(/^\d{1,4}(\.\d+)?$/.test(w) && Math.round(Number(w) * 10) / 10 > 0 && Number(w) <= TK.MAX_WEIGHT)) return 'Bitte das Gewicht in Gramm angeben, zum Beispiel 285 oder 32,5.';
        if (quick && !w) return 'Bitte das Gewicht eintragen.';
        if (!n) return 'Bitte Datum und Uhrzeit angeben.';
        if (n.at > now()) return 'Der Zeitpunkt liegt in der Zukunft.';
        if (empty(n)) return 'Bitte mindestens eine Angabe machen.';
        // Vor Mitternacht geöffnet, danach gespeichert: Welcher Tag gemeint ist, weiß nur, wer gewogen hat
        if (!chosen && day(n.at) !== TK.today()) {
          const at = now();
          const pick = await TK.choose({ title: 'Ein neuer Tag hat begonnen', body: h`<p>Für wann soll der Eintrag gelten?</p>`, options: [['new', when(at), 'calendar'], ['old', when(n.at), 'calendar']] });
          if (!pick) return 'Noch nicht gespeichert. Bitte den Tag wählen.';
          if (pick === 'new') n.at = at;
        }
        return save(n);
      },
    });
    if (!done) await catchUp(before);
  };
  // --- Wiege-Erinnerung je Taube ---
  const PLANS = [[0, 'Aus'], [1, 'Täglich'], [2, 'Alle 2 Tage'], [3, 'Alle 3 Tage'], [7, 'Wöchentlich']];
  const planSheet = (bird) => {
    const cur = bird.weigh?.every || 0;
    const own = !PLANS.some(([n]) => n === cur);
    return TK.sheet({
      title: `${TK.birdName(bird)}: ans Wiegen erinnern`, submit: 'Speichern',
      body: h`<fieldset><legend>Wie oft?</legend><div class="chips">${PLANS.map(([n, l]) => h`<label class="chip"><input type="radio" name="every" value="${n}" ${checked(!own && n === cur)}>${l}</label>`)}
          <label class="chip"><input type="radio" name="every" value="eigen" ${checked(own)}>Eigener Abstand</label></div></fieldset>
        <label class="field" id="w-own" ${!own && raw('hidden')}>Abstand in Tagen<input id="w-days" name="days" inputmode="numeric" maxlength="3" autocomplete="off" value="${own ? cur : ''}" placeholder="z. B. 5"></label>
        <p class="hint">Die Erinnerung steht auf der Startseite und erledigt sich von selbst, sobald im Tagebuch ein Gewicht steht.</p>`,
      onOpen: (d) => d.addEventListener('change', (e) => { if (e.target.name === 'every') { $('#w-own', d).hidden = e.target.value !== 'eigen'; if (e.target.value === 'eigen') $('#w-days', d).focus(); } }),
      onSubmit: async (fd) => {
        const v = fd.get('every') === 'eigen' ? fd.get('days').trim() : fd.get('every');
        if (!/^\d{1,3}$/.test(v) || Number(v) > 365 || (fd.get('every') === 'eigen' && Number(v) < 1)) return 'Bitte eine Zahl von 1 bis 365 angeben.';
        const every = Number(v);
        // Ein neuer Rhythmus beginnt heute, nicht rückwirkend
        await TK.store.editBird(bird.id, (b) => (every === (b.weigh?.every || 0) ? null : { ...b, weigh: every ? { every, from: TK.today() } : null }));
        TK.toast(every ? `Erinnerung ans Wiegen: ${TK.weighText({ every })}` : 'Keine Erinnerung ans Wiegen'); TK.refresh();
      },
    });
  };
  // --- Schnelleintrag von der Startseite: Taube antippen, eintragen, fertig ---
  const present = () => S.birds.filter(TK.isHere).sort((a, b) => (a.status === 'haustaube') - (b.status === 'haustaube') || a.nr - b.nr);
  TK.quickEntry = () => S.birds.some(TK.isHere) && h`<button type="button" class="btn quick-entry" data-act="diary-quick">${icon('edit')}Tagebucheintrag</button>`;
  const lastEntry = (b) => {
    const e = b.diary.filter((x) => x.at <= now()).at(-1);
    if (!e) return 'Noch kein Eintrag';
    const d = day(e.at);
    return d === TK.today() ? h`${icon('check')}Heute um ${e.at.slice(11)} Uhr` : `Zuletzt ${d === TK.daysAgo(1) ? 'gestern' : `am ${TK.fmt(d)}`}`;
  };
  // Suche nach Name, Nummer oder beidem: „pia“, „5“, „#005“, „pia #5“. 0: passt nicht, 1: passt, 2: eindeutig genug für die Eingabetaste.
  // Eine Nummer zählt dafür nur, wenn sie genau stimmt: Mit „#5“ ist nie die 512 gemeint.
  const matches = (b, text) => {
    const q = text.trim().toLowerCase().replace(/\s*#$/, '');
    const name = (b.name || 'Taube').toLowerCase();
    const [, before, digits] = /^(.*?)\s*#\s*(\d+)$/.exec(q) || [];
    const n = digits || (/^\d+$/.test(q) ? q : '');
    if (!n) return name.includes(q) ? 2 : 0;
    const exact = b.nr > 0 && b.nr === Number(n);
    const part = exact || String(b.nr).includes(n) || TK.nr(b.nr).includes(n);
    if (digits) return !name.includes(before) || !part ? 0 : exact ? 2 : 1;
    return exact || name.includes(q) ? 2 : part ? 1 : 0;
  };
  const pickBird = async () => {
    const birds = present();
    if (birds.length < 2) return birds[0]?.id;
    let id = '';
    await TK.sheet({
      title: 'Eintrag für welche Taube?',
      body: h`${birds.length > 8 && h`<label class="field">Suchen<input type="search" id="d-find" autocomplete="off" placeholder="Name oder Nummer"></label>`}
        <div class="choices birds">${birds.map((b) => h`<button type="button" class="btn" data-pick="${b.id}"><span class="med-thumb">${TK.portrait(b)}</span><span><b>${TK.birdName(b)}</b> <small>${TK.nr(b.nr)}</small><small class="last">${lastEntry(b)}</small></span></button>`)}</div>
        <p class="hint" id="d-none" role="status"></p>`,
      onOpen: (d) => {
        d.addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (b) { id = b.dataset.pick; d.close(); } });
        $('#d-find', d)?.addEventListener('input', (e) => {
          const fit = new Set(birds.filter((b) => matches(b, e.target.value)).map((b) => b.id));
          TK.$$('[data-pick]', d).forEach((b) => { b.hidden = !fit.has(b.dataset.pick); });
          $('#d-none', d).textContent = fit.size ? '' : 'Keine Taube passt zur Suche.';
          $('.form-error', d).textContent = '';
        });
      },
      // Eingabetaste in der Suche: gilt nur, wenn genau eine Taube gemeint sein kann
      onSubmit: (_, d) => {
        const l = birds.filter((b) => matches(b, $('#d-find', d)?.value || '') === 2);
        if (l.length !== 1) return 'Bitte eine Taube antippen.';
        id = l[0].id;
        return null;
      },
    });
    return id;
  };
  const birdOf = (el) => { const b = TK.store.bird(el.dataset.bird); if (!b) TK.render(); return b; };
  Object.assign(TK.actions, {
    'weigh-plan': (el) => { const b = birdOf(el); if (b) return planSheet(b); },
    'weigh-now': (el) => { const b = birdOf(el); if (b) return entrySheet(b, null, true); },
    'weigh-menu': async (el) => {
      const bird = birdOf(el); if (!bird) return;
      const today = TK.today(); // „heute“ ist der Tag, den das Menü zeigt, auch wenn inzwischen Mitternacht war
      const w = TK.weighState(bird, today);
      const last = w?.last ? `Zuletzt ${grams(w.last.weight)} am ${TK.fmt(day(w.last.at))}.` : 'Noch kein Gewicht eingetragen.';
      const open = w?.state === 'offen';
      const pick = await TK.choose({
        title: `${TK.birdName(bird)} wiegen`,
        body: h`<p>${last} Erinnerung ${TK.weighText(bird.weigh)}.</p>`,
        options: [
          w?.state !== 'erledigt' && ['now', 'Gewicht eintragen', 'scale'],
          open && ['later', 'Verschieben', 'calendar'], open && ['skip', 'Heute auslassen', 'skip'],
          w?.state === 'ausgelassen' && ['unskip', 'Doch noch wiegen', 'back'],
          ['plan', 'Erinnerung ändern', 'edit'], ['bird', 'Zur Taube', 'kodex'],
        ],
      });
      const edit = (patch) => TK.store.editBird(bird.id, (b) => b.weigh && { ...b, weigh: { ...b.weigh, ...patch } });
      if (pick === 'now') return entrySheet(bird, null, true);
      if (pick === 'plan') return planSheet(bird);
      if (pick === 'bird') { TK.go(`taube-${bird.id}`); return; }
      if (pick === 'later') { // ohne Messwert: Ins Tagebuch kommt dabei nichts
        const to = await TK.pickDay(`${TK.birdName(bird)}: Wiegen verschieben`);
        if (!to) return;
        await edit({ laterOn: today, laterTo: to }); TK.toast(`Wiegen verschoben auf ${TK.fmt(to)}`);
      } else if (pick === 'skip') { await edit({ skip: today }); TK.toast('Wiegen heute ausgelassen'); } else if (pick === 'unskip') await edit({ skip: '' }); else return;
      TK.refresh();
    },
    'diary-quick': async () => {
      const before = screen();
      const asks = present().length > 1;
      const id = await pickBird();
      if (asks) await catchUp(before); // die Auswahl kann lange offen gewesen sein
      if (!id || location.hash !== before.hash) return;
      const b = TK.store.bird(id);
      if (!b) { TK.toast('Diese Taube gibt es nicht mehr.', true); return; }
      return entrySheet(b, null, false, true);
    },
    'diary-add': (el) => { const b = TK.store.bird(el.dataset.bird); if (b) return entrySheet(b); },
    'diary-edit': (el) => {
      const b = TK.store.bird(el.dataset.bird);
      const entry = b?.diary.find((e) => e.id === el.dataset.entry);
      if (!b || !entry) { TK.render(); return; }
      return entrySheet(b, entry);
    },
  });
}
