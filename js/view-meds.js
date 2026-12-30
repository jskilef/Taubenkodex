// Tägliche Medikamenten-Checkliste und Gaben-Schalter für den Steckbrief.
{
  const { h, icon, raw } = TK;
  const S = TK.state;
  let viewDay = ''; // leer = immer heute (wechselt über Mitternacht automatisch mit), sonst der frühere Tag aus der Adresse

  const dayLabel = (d, today) => (d === today ? 'Heute' : d === TK.daysAgo(1) ? 'Gestern'
    : new Date(`${d}T12:00`).toLocaleDateString('de-DE', { weekday: 'long' }));

  // Gemeinsame Abhak-Schalter für Checkliste (#medikamente) und Steckbrief (#taube-...)
  TK.medDoseButtons = (bird, med, day = TK.today()) => {
    return h`<div class="dose-row">${TK.medSlots(med, day).map(({ slot, label, on }) => {
      return h`<button type="button" class="chip dose ${on && 'on'}" data-act="med-toggle" data-bird="${bird.id}" data-med="${med.id}" data-day="${day}" ${day === TK.today() && raw('data-today')} data-slot="${slot}" data-mark="${TK.medMark(med, day, slot)}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${TK.birdName(bird)}, ${med.name}: ${label} am ${TK.fmt(day)}">${icon('check')}${label}</button>`;
    })}</div>`;
  };

  TK.views.medikamente = (el, past) => {
    const today = TK.today();
    viewDay = TK.isDate(past) && past < today ? past : '';
    const day = viewDay || today;
    const check = TK.medChecklist(S.birds, day);
    const openBirds = check.items.filter((x) => !x.complete).length;
    el.innerHTML = h`<div class="wrap narrow">
      <div class="topbar"><a class="round" href="#${TK.home}" aria-label="Zurück zur Übersicht">${icon('back')}</a>
        <h1 class="grow">Medikamente</h1>
        ${day !== today && h`<button type="button" class="btn small" data-act="med-day" data-dir="0">Heute</button>`}</div>
      <div class="med-day">
        <button type="button" class="round" data-act="med-day" data-dir="-1" aria-label="Vorheriger Tag">${icon('back')}</button>
        <div class="med-day-label"><b>${dayLabel(day, today)}</b><small>${TK.fmt(day)}</small></div>
        <button type="button" class="round" data-act="med-day" data-dir="1" aria-label="Nächster Tag" ${day >= today && raw('disabled')}>${icon('next')}</button>
      </div>
      ${check.total === 0 ? h`<div class="panel empty">
        <h2>Keine Medikamente für ${day === today ? 'heute' : TK.fmt(day)}</h2>
        <p class="hint">Sobald bei einer Taube in Pflege oder einer Haustaube eine laufende Behandlung eingetragen ist, erscheint sie hier zum Abhaken.</p>
        <a class="btn" href="#${TK.home}">Zur Übersicht</a></div>`
      : h`<section class="panel med-summary">
        <div class="med-sum-head"><b>${check.done} von ${check.total} ${check.total === 1 ? 'Gabe' : 'Gaben'}</b>
          <span>${openBirds === 0 ? 'Alles erledigt' : openBirds === 1 ? '1 Taube noch offen' : `${openBirds} Tauben noch offen`}</span></div>
        <div class="progress" role="progressbar" aria-label="Erledigte Medikamentengaben" aria-valuenow="${check.done}" aria-valuemin="0" aria-valuemax="${check.total}"><i style="width:${Math.round((check.done / check.total) * 100)}%"></i></div>
      </section>
      ${check.items.map(({ bird, meds, done, total, complete }) => h`<section class="panel med-group ${complete && 'done'}">
        <header class="med-bird">
          <a class="med-bird-link" href="#taube-${bird.id}">
            <span class="med-thumb">${TK.portrait(bird)}</span>
            <span><b>${TK.birdName(bird)}</b> <small>${TK.nr(bird.nr)}</small>${bird.status === 'haustaube' && h`<span class="med-home">Haustaube</span>`}</span>
          </a>
          <span class="med-frac ${complete && 'ok'}">${complete && icon('check')}${done}/${total}</span>
        </header>
        <ul class="meds">${meds.map((m) => {
          const info = [m.dose, m.to && `bis ${TK.fmt(m.to)}`].filter(Boolean).join(' · ');
          return h`<li class="med-check-item"><div>
            <p class="med-title"><b>${m.name}</b>${TK.medTimes(m, day) > 1 && h`<span class="med-freq">${TK.medTimes(m, day)}× täglich</span>`}</p>
            ${info && h`<p>${info}</p>`}
            ${m.notes && h`<p class="pre">${m.notes}</p>`}
            ${TK.medDoseButtons(bird, m, day)}
          </div></li>`;
        })}</ul>
      </section>`)}`}</div>`;
  };

  let queue = Promise.resolve();
  Object.assign(TK.actions, {
    'med-day': (el) => {
      const dir = Number(el.dataset.dir);
      const next = dir ? TK.addDays(viewDay || TK.today(), dir) : TK.today();
      TK.swap(next >= TK.today() ? 'medikamente' : `medikamente-${next}`);
    },
    'med-toggle': async (el) => {
      const { bird: bid, med: mid, day, slot, mark } = el.dataset;
      if (!TK.isDate(day) || !/^[0-2]$/.test(slot)) return;
      const give = el.getAttribute('aria-pressed') !== 'true'; // was man sieht, zählt: nicht umschalten, falls ein anderer Tab schneller war
      // Als „heute“ angezeigt, aber inzwischen ist Mitternacht vorbei
      if ('today' in el.dataset && day !== TK.today()
        && !await TK.confirm('Ein neuer Tag hat begonnen', `Die Liste war noch vom ${TK.fmt(day)}. Soll die Änderung für diesen Tag gelten? Für heute hakst du danach in der neuen Liste ab.`, `Für den ${TK.fmt(day)}`, false)) { TK.render(); return; }
      queue = queue.catch(() => {}).then(async () => {
        const key = `${day}:${slot}`;
        // Angehakt wird nur, was zu sehen war. Hat ein anderer Tab das Mittel inzwischen geändert, wird erst nachgefragt
        for (let seen = mark; TK.store.bird(bid);) {
          let now = null; // Stand, der nicht mehr zur Anzeige passt
          await TK.store.editBird(bid, (b) => {
            now = null;
            const med = b.meds.find((m) => m.id === mid);
            if (!med || TK.medMark(med, day, slot) !== seen) { now = { bird: b, med }; return null; }
            return { ...b, meds: b.meds.map((m) => (m.id !== mid ? m : { ...m, given: [...(m.given || []).filter((x) => x !== key), ...(give ? [key] : [])] })) };
          }).catch((e) => { if (TK.store.bird(bid)) throw e; });
          if (!now) break;
          await TK.refresh();
          const { med } = now;
          seen = TK.medMark(med, day, slot);
          if (!seen) { TK.toast('Diese Gabe ist inzwischen nicht mehr vorgesehen. Es wurde nichts geändert.', true); return; }
          const { label } = TK.medSlots(med, day).find((x) => x.slot === Number(slot));
          if (!await TK.confirm('Das Mittel wurde inzwischen geändert', `Für ${TK.birdName(now.bird)} steht hier jetzt: ${[med.name, med.dose, `${TK.medTimes(med, day)}× täglich`, med.notes].filter(Boolean).join(', ')}. ${give ? 'Soll diese Gabe als gegeben gelten' : 'Soll das Häkchen weg'} (${label}, ${TK.fmt(day)})?`, give ? 'Als gegeben eintragen' : 'Häkchen entfernen', false)) return;
        }
        await TK.refresh(el);
      });
      await queue;
    },
  });
}
