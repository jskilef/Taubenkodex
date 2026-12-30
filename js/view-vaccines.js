// Impfpass einer Taube: Impfungen, Erinnerungen für Zweitimpfung/Auffrischung und Kalender-Export (.ics).
{
  const { h, $, icon, raw } = TK;
  const S = TK.state;

  const dueText = (v) => {
    const left = TK.days(TK.today(), v.nextDate);
    if (left < 0) return `überfällig seit ${TK.sinceDays(-left)} (${TK.fmt(v.nextDate)})`;
    if (left === 0) return `heute fällig (${TK.fmt(v.nextDate)})`;
    if (left === 1) return `morgen fällig (${TK.fmt(v.nextDate)})`;
    return `in ${TK.sinceDays(left)} (${TK.fmt(v.nextDate)})`;
  };

  // --- Kalender-Export (RFC 5545, ganztägiger Termin mit Erinnerung am Vortag um 9 Uhr) ---
  const escIcs = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
  // Höchstens 75 Bytes je Zeile, ohne ein Zeichen (Umlaut, Emoji) zu zerteilen
  const foldIcs = (line) => {
    const bytes = (c) => { const n = c.codePointAt(0); return n < 0x80 ? 1 : n < 0x800 ? 2 : n < 0x10000 ? 3 : 4; };
    let out = '';
    let size = 0;
    for (const c of line) {
      if (size + bytes(c) > 75) { out += '\r\n '; size = 1; }
      out += c; size += bytes(c);
    }
    return out;
  };
  // time leer: ganztägig mit Erinnerung am Vortag, sonst Termin in Ortszeit mit Erinnerung eine Stunde vorher
  TK.eventIcs = ({ uid, prod, date, time = '', summary, desc, alarm }) => {
    const day = date.replace(/-/g, '');
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      `PRODID:-//Taubenkodex//${prod}//DE`,
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:${uid}@local`,
      `DTSTAMP:${stamp}`,
      ...(time ? [`DTSTART:${day}T${time.replace(':', '')}00`, 'DURATION:PT1H']
        : [`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${TK.addDays(date, 1).replace(/-/g, '')}`]),
      `SUMMARY:${escIcs(summary)}`,
      `DESCRIPTION:${escIcs(desc)}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `TRIGGER:-PT${time ? 1 : 15}H`,
      `DESCRIPTION:${escIcs(alarm)}`,
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ];
    return `${lines.map(foldIcs).join('\r\n')}\r\n`;
  };
  TK.vaccineIcs = (bird, v) => {
    const kind = TK.VACCINE_NEXT[v.nextKind] || 'Folgeimpfung';
    return TK.eventIcs({
      uid: `taubenkodex-vac-${v.id}`, prod: 'Impfpass', date: v.nextDate,
      summary: `${kind} ${v.against} – ${TK.birdName(bird)} (${TK.nr(bird.nr)})`,
      desc: [
        `Taube: ${TK.birdName(bird)} (${TK.nr(bird.nr)})`,
        `Impfung gegen: ${v.against}`,
        v.product && `Impfstoff: ${v.product}`,
        `Vorherige Impfung am: ${TK.fmt(v.date)}`,
        v.vet && `Tierarztpraxis: ${v.vet}`,
        v.notes && `Notizen: ${v.notes}`,
      ].filter(Boolean).join('\n'),
      alarm: `Morgen: ${kind} ${v.against} für ${TK.birdName(bird)}`,
    });
  };

  // --- Ansicht im Steckbrief ---
  const vacItem = (b, v, openIds, alive) => {
    const meta = [v.product, v.batch && `Charge ${v.batch}`, v.vet].filter(Boolean).join(' · ');
    const kind = TK.VACCINE_NEXT[v.nextKind] || 'Folgetermin';
    const nextInfo = v.nextDate
      ? (openIds.has(v.id)
        ? (alive ? `Nächster Termin: ${kind} am ${TK.fmt(v.nextDate)}` : `Geplant war: ${kind} am ${TK.fmt(v.nextDate)}`)
        : `${kind} vom ${TK.fmt(v.nextDate)} erledigt`)
      : '';
    return h`<li><div><p class="vac-head"><b>${v.against}</b><span class="vac-date">${TK.fmt(v.date)}</span></p>
      ${meta && h`<p>${meta}</p>`}
      ${nextInfo && h`<p>${nextInfo}</p>`}
      ${v.notes && h`<p class="pre">${v.notes}</p>`}</div>
      <button type="button" class="round" data-act="vac-edit" data-bird="${b.id}" data-vac="${v.id}" aria-label="Impfung ${v.against} vom ${TK.fmt(v.date)} bearbeiten">${icon('edit')}</button></li>`;
  };

  TK.vaccineSection = (b) => {
    const list = [...(b.vaccines || [])].reverse();
    const alive = ['pflege', 'haustaube'].includes(b.status);
    const open = TK.openVaccines(b);
    const openIds = new Set(open.map((x) => x.id));
    return h`<section class="panel vaccines"><header><h2>Impfpass</h2><button class="btn small" data-act="vac-add" data-bird="${b.id}">${icon('plus')}Impfung</button></header>
      ${alive && open.length > 0 && h`<div class="vac-dues">${open.map((v) => {
        const left = TK.days(TK.today(), v.nextDate);
        const cls = left <= 0 ? 'over' : left <= TK.VACCINE_REMIND_DAYS ? 'soon' : '';
        return h`<div class="vac-due ${cls}"><div><b>${TK.VACCINE_NEXT[v.nextKind] || 'Folgetermin'}: ${v.against}</b><p>${dueText(v)}</p></div>
          <div class="btns"><button type="button" class="btn small primary" data-act="vac-followup" data-bird="${b.id}" data-vac="${v.id}">${icon('check')}Jetzt eintragen</button>
          <button type="button" class="btn small" data-act="vac-ics" data-bird="${b.id}" data-vac="${v.id}">${icon('calendar')}Kalender</button></div></div>`;
      })}</div>`}
      ${list.length ? h`<ul class="meds">${list.map((v) => vacItem(b, v, openIds, alive))}</ul>`
        : h`<p class="hint">Noch keine Impfung eingetragen. Hier lassen sich Impfungen sowie Termine für Zweitimpfung oder Auffrischung festhalten.</p>`}</section>`;
  };

  // --- Bottom-Sheet zum Eintragen und Bearbeiten ---
  const VACCINE = {
    key: 'vaccines', what: 'Die Impfung', pron: 'sie',
    label: { against: 'Impfung gegen', date: 'Impfdatum', termin: 'Nächster Termin', product: 'Impfstoff', batch: 'Charge', vet: 'Tierarztpraxis', notes: 'Notizen' },
    pack: ({ nextDate, nextKind, ...v }) => ({ ...v, termin: [nextDate, nextKind] }), // Termin und Art gelten nur zusammen
    unpack: ({ termin: [nextDate, nextKind], ...v }) => ({ ...v, nextDate, nextKind }),
    check: (v) => v.nextDate && v.nextDate < v.date && 'Der nächste Termin liegt vor dem Impfdatum.',
    brief: (v) => [v.against, `geimpft am ${TK.fmt(v.date)}`, v.nextDate && `${TK.VACCINE_NEXT[v.nextKind]} am ${TK.fmt(v.nextDate)}`, v.product, v.batch && `Charge ${v.batch}`, v.vet, v.notes].filter(Boolean).join(', '),
  };
  const vaccineSheet = async (bird, old, preset) => {
    const v = old || {
      against: preset?.against || '',
      product: preset?.product || '',
      date: preset?.date || TK.today(),
      nextDate: preset?.nextDate || '',
      nextKind: preset?.nextKind || 'zweit',
      batch: '',
      vet: preset?.vet || '',
      notes: '',
    };
    const products = [...new Set(S.birds.flatMap((b) => (b.vaccines || []).map((x) => x.product)).filter(Boolean))].slice(-30);
    const vets = [...new Set(S.birds.flatMap((b) => (b.vaccines || []).map((x) => x.vet)).filter(Boolean))].slice(-30);
    let remove = false;
    const title = old ? 'Impfung bearbeiten' : preset?.title || 'Impfung eintragen';

    let first = null; // Eingaben beim Öffnen
    const before = TK.screen();
    const read = (fd) => TK.cleanVaccine({ ...Object.fromEntries(fd), id: old?.id });
    const save = (n, msg) => TK.saveEntry(VACCINE, { bird, old, first, now: n, done: () => { TK.toast(msg); TK.refresh(); } });

    const done = await TK.sheet({
      title, submit: 'Speichern',
      body: h`<fieldset><legend>Schnellauswahl</legend><div class="chips">${TK.VACCINES.map((x) => h`<button type="button" class="chip ${v.against === x && 'on'}" data-vac-pick="${x}">${x}</button>`)}</div></fieldset>
        <label class="field">Impfung gegen<input id="v-against" name="against" value="${v.against}" maxlength="120" autocomplete="off" placeholder="z. B. PMV oder eigener Eintrag"></label>
        <label class="field">Geimpft am<input type="date" id="v-date" name="date" value="${v.date}" max="${TK.today()}"></label>
        <fieldset><legend>Erinnerung für nächsten Termin (optional)</legend>
          <div class="chips">
            <button type="button" class="chip" data-vac-next="none">Kein Termin</button>
            <button type="button" class="chip" data-vac-next="zweit:21">Zweitimpfung (+3 Wo.)</button>
            <button type="button" class="chip" data-vac-next="zweit:28">Zweitimpfung (+4 Wo.)</button>
            <button type="button" class="chip" data-vac-next="auffrischung:1y">Auffrischung (+1 Jahr)</button>
          </div>
          <div class="pair"><label class="field">Art<select id="v-nextkind" name="nextKind">${Object.entries(TK.VACCINE_NEXT).map(([k, l]) => h`<option value="${k}" ${(v.nextKind || 'zweit') === k && raw('selected')}>${l}</option>`)}</select></label>
            <label class="field">Termin am<input type="date" id="v-next" name="nextDate" value="${v.nextDate}"></label></div>
          <p class="hint">Abstand nach Angabe der Tierarztpraxis anpassen.</p></fieldset>
        <label class="field">Impfstoff / Präparat (optional)<input id="v-product" name="product" value="${v.product}" list="v-products" maxlength="120" autocomplete="off"></label><datalist id="v-products">${products.map((x) => h`<option value="${x}">`)}</datalist>
        <div class="pair"><label class="field">Charge (optional)<input id="v-batch" name="batch" value="${v.batch}" maxlength="60" autocomplete="off"></label>
          <label class="field">Tierarztpraxis (optional)<input id="v-vet" name="vet" value="${v.vet}" list="v-vets" maxlength="120" autocomplete="off"></label></div><datalist id="v-vets">${vets.map((x) => h`<option value="${x}">`)}</datalist>
        <label class="field">Notizen (optional)<textarea id="v-notes" name="notes" rows="2" maxlength="1000">${v.notes}</textarea></label>
        ${old && h`<button type="button" class="btn quiet danger-text" id="v-del">${icon('trash')}Eintrag löschen</button>`}`,
      onOpen: (d) => {
        first = read(new FormData($('form', d)));
        const against = $('#v-against', d);
        const syncPick = () => TK.$$('[data-vac-pick]', d).forEach((x) => x.classList.toggle('on', x.dataset.vacPick === against.value.trim()));
        against.addEventListener('input', syncPick);
        d.addEventListener('click', (e) => {
          const pick = e.target.closest('[data-vac-pick]');
          if (pick) { against.value = pick.dataset.vacPick; syncPick(); return; }
          const next = e.target.closest('[data-vac-next]');
          if (!next) return;
          const val = next.dataset.vacNext;
          if (val === 'none') { $('#v-next', d).value = ''; return; }
          const [kind, span] = val.split(':');
          const base = TK.isDate($('#v-date', d).value) ? $('#v-date', d).value : TK.today();
          $('#v-nextkind', d).value = kind;
          $('#v-next', d).value = span === '1y' ? TK.addYears(base, 1) : TK.addDays(base, Number(span));
        });
        $('#v-del', d)?.addEventListener('click', () => { remove = true; $('form', d).requestSubmit(); });
      },
      onSubmit: async (fd) => {
        if (remove) { remove = false; return save(null, 'Impfung gelöscht'); }
        const against = fd.get('against').trim();
        if (!against) return 'Bitte angeben, wogegen geimpft wurde.';
        const d = fd.get('date');
        if (!TK.isDate(d)) return 'Bitte ein gültiges Impfdatum angeben.';
        if (d > TK.today()) return 'Das Impfdatum liegt in der Zukunft.';
        const nextDate = fd.get('nextDate');
        if (nextDate && !TK.isDate(nextDate)) return 'Bitte ein gültiges Datum für den nächsten Termin angeben.';
        if (nextDate && nextDate < d) return 'Der nächste Termin liegt vor dem Impfdatum.';
        const n = read(fd);
        if (!n) return 'Bitte gültige Angaben machen.';
        return save(n, old ? 'Impfung gespeichert' : 'Impfung eingetragen');
      },
    });
    if (!done) await TK.catchUp(before);
  };

  Object.assign(TK.actions, {
    'vac-add': (el) => { const b = TK.store.bird(el.dataset.bird); if (b) return vaccineSheet(b); },
    'vac-edit': (el) => {
      const b = TK.store.bird(el.dataset.bird);
      const vac = b?.vaccines?.find((v) => v.id === el.dataset.vac);
      if (!b || !vac) { TK.render(); return; }
      return vaccineSheet(b, vac);
    },
    'vac-followup': (el) => {
      const b = TK.store.bird(el.dataset.bird);
      const vac = b?.vaccines?.find((v) => v.id === el.dataset.vac);
      if (!b || !vac) { TK.render(); return; }
      const today = TK.today();
      const kind = TK.VACCINE_NEXT[vac.nextKind] || 'Folgeimpfung';
      return vaccineSheet(b, null, {
        title: `${kind} eintragen`,
        against: vac.against,
        product: vac.product,
        vet: vac.vet,
        date: today,
        nextKind: 'auffrischung',
        nextDate: vac.nextKind === 'zweit' ? TK.addYears(today, 1) : '',
      });
    },
    'vac-ics': async (el) => {
      const b = TK.store.bird(el.dataset.bird);
      const vac = b?.vaccines?.find((v) => v.id === el.dataset.vac);
      if (!b || !vac || !vac.nextDate) { TK.render(); return; }
      const slug = TK.birdName(b).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'taube';
      await TK.saveFile(`impfung-${slug}-${vac.nextDate}.ics`, TK.vaccineIcs(b, vac), 'text/calendar;charset=utf-8');
      TK.toast('Kalendertermin gespeichert');
    },
  });
}
