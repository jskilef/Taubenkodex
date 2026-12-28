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
  TK.diarySection = (b) => {
    const list = [...b.diary].reverse();
    // Die letzten Tage offen, aber mindestens drei Einträge; der Rest lässt sich ausklappen
    const recent = Math.max(3, list.filter((e) => day(e.at) >= TK.daysAgo(2)).length);
    return h`<section class="panel diary"><header><h2>Tagebuch</h2><button class="btn small" data-act="diary-add" data-bird="${b.id}">${icon('plus')}Eintrag</button></header>
      ${list.length ? h`${weights(b.diary)}${days(b, list.slice(0, recent))}${list.length > recent && h`<details><summary>${list.length - recent === 1 ? '1 älterer Eintrag' : `${list.length - recent} ältere Einträge`}</summary>${days(b, list.slice(recent))}</details>`}`
    : h`<p class="hint">Noch keine Einträge. Halte hier Gewicht, Fütterung und Kot fest, dann siehst du den Verlauf.</p>`}</section>`;
  };

  // Auswahl als Chips; „Keine Angabe“ macht eine Wahl wieder rückgängig
  const pick = (title, name, set, val) => h`<fieldset><legend>${title}</legend><div class="chips">${[...Object.entries(set), ['', 'Keine Angabe']].map(([k, l]) => h`<label class="chip"><input type="radio" name="${name}" value="${k}" ${checked(val === k)}>${l}</label>`)}</div></fieldset>`;
  const now = () => { const d = new Date(); return `${TK.today()}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const entrySheet = async (bird, old) => {
    const e = old || { at: now(), weight: null, feeding: '', food: '', droppings: [], condition: '', note: '' };
    const last = bird.diary.filter((x) => x.weight != null && x !== old).at(-1);
    const foods = [...new Set(S.birds.flatMap((b) => b.diary.map((x) => x.food)).filter(Boolean))].slice(-30);
    let remove = false;
    const save = async (list, text) => {
      // Frisch lesen: Während das Fenster offen war, kann sich die Taube geändert haben
      const b = TK.store.bird(bird.id);
      if (!b) throw new Error('Diese Taube gibt es nicht mehr.');
      await TK.store.saveBird({ ...b, diary: list(b.diary) });
      TK.toast(text); TK.render();
    };
    await TK.sheet({
      title: old ? 'Eintrag bearbeiten' : 'Tagebuch: neuer Eintrag', submit: 'Speichern',
      body: h`<label class="field">Gewicht in Gramm<input id="d-weight" name="weight" inputmode="decimal" autocomplete="off" maxlength="10" value="${e.weight == null ? '' : TK.num(e.weight, 1).replace(/\./g, '')}" placeholder="${last ? `zuletzt ${TK.num(last.weight, 1)}` : 'z. B. 285'}"></label>
        ${pick('Fütterung', 'feeding', TK.FEEDING, e.feeding)}
        <label class="field">Was und wie viel<input id="d-food" name="food" maxlength="200" autocomplete="off" value="${e.food}" list="d-foods" placeholder="z. B. 15 ml Aufzuchtbrei"></label><datalist id="d-foods">${foods.map((x) => h`<option value="${x}">`)}</datalist>
        <fieldset><legend>Kot (mehreres möglich)</legend><div class="chips">${Object.entries(TK.DROPPINGS).map(([k, l]) => h`<label class="chip"><input type="checkbox" name="droppings" value="${k}" ${checked(e.droppings.includes(k))}>${l}</label>`)}</div></fieldset>
        ${pick('Allgemeinzustand', 'condition', TK.CONDITION, e.condition)}
        <label class="field">Notiz<textarea id="d-note" name="note" rows="2" maxlength="1000">${e.note}</textarea></label>
        <label class="field">Zeitpunkt<input type="datetime-local" id="d-at" name="at" value="${e.at}" max="${now()}"></label>
        ${old && h`<button type="button" class="btn quiet danger-text" id="d-del">${icon('trash')}Eintrag löschen</button>`}`,
      onOpen: (d) => $('#d-del', d)?.addEventListener('click', () => { remove = true; $('form', d).requestSubmit(); }),
      onSubmit: async (fd) => {
        if (remove) { await save((l) => l.filter((x) => x.id !== old.id), 'Eintrag gelöscht'); return; }
        const w = fd.get('weight').trim().replace(/\s*g$/i, '').replace(',', '.');
        if (w && !(/^\d{1,4}(\.\d+)?$/.test(w) && Math.round(Number(w) * 10) / 10 > 0 && Number(w) <= TK.MAX_WEIGHT)) return 'Bitte das Gewicht in Gramm angeben, zum Beispiel 285 oder 32,5.';
        const n = TK.cleanEntry({ ...Object.fromEntries(fd), id: old?.id, at: fd.get('at').slice(0, 16), weight: w ? Number(w) : null, droppings: fd.getAll('droppings') });
        if (!n) return 'Bitte Datum und Uhrzeit angeben.';
        if (n.at > now()) return 'Der Zeitpunkt liegt in der Zukunft.';
        if (n.weight == null && !n.feeding && !n.food && !n.droppings.length && !n.condition && !n.note) return 'Bitte mindestens eine Angabe machen.';
        await save((l) => [...l.filter((x) => x.id !== n.id), n], old ? 'Eintrag gespeichert' : 'Ins Tagebuch eingetragen');
      },
    });
  };
  Object.assign(TK.actions, {
    'diary-add': (el) => { const b = TK.store.bird(el.dataset.bird); if (b) return entrySheet(b); },
    'diary-edit': (el) => {
      const b = TK.store.bird(el.dataset.bird);
      const entry = b?.diary.find((e) => e.id === el.dataset.entry);
      if (!b || !entry) { TK.render(); return; }
      return entrySheet(b, entry);
    },
  });
}
