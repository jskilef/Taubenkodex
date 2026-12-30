// Dateien und Dokumente einer Taube: Laborbefunde, Rechnungen, Röntgenbilder u. ä.
// Bleiben vollständig auf dem Gerät und im eigenen Backup.
{
  const { h, $, icon, raw } = TK;
  const checked = (c) => c && raw('checked');
  const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,text/plain,.pdf,.jpg,.jpeg,.png,.webp,.txt';

  const guessKind = (name) => {
    if (/rechnung|quittung|beleg|kosten/i.test(name)) return 'rechnung';
    if (/r[oö]ntgen|x-?ray|ultraschall/i.test(name)) return 'roentgen';
    if (/brief|bericht|überweisung|ueberweisung|entlass/i.test(name)) return 'arztbrief';
    if (/labor|befund|kot|abstrich|probe|blut|pcr|test/i.test(name)) return 'befund';
    return 'sonstiges';
  };
  const baseName = (name) => TK.cleanFileName(String(name || '').replace(/\.[^.]{1,6}$/, ''));
  const downloadName = (f) => {
    const ext = TK.FILE_TYPES[f.type]?.ext || 'bin';
    const safe = TK.cleanFileName(f.name).replace(/[<>:"/\\|?*]+/g, '_') || 'dokument';
    return safe.toLowerCase().endsWith(`.${ext}`) ? safe : `${safe}.${ext}`;
  };
  const metaLine = (f) => [TK.DOC_KINDS[f.kind], TK.fmt(f.date), TK.bytes(f.size)].filter(Boolean).join(' · ');

  // --- Ansicht im Steckbrief ---
  const docItem = (b, f) => {
    const label = TK.FILE_TYPES[f.type]?.label || 'Datei';
    return h`<li class="doc-item">
      <button type="button" class="doc-open" data-act="file-open" data-bird="${b.id}" data-file="${f.id}">
        <span class="doc-head"><b>${f.name}</b><span class="doc-ext">${label}</span></span>
        <small>${metaLine(f)}</small>
        ${f.notes && h`<span class="pre doc-note">${f.notes}</span>`}
      </button>
      <div class="doc-acts">
        <button type="button" class="round" data-act="file-save" data-bird="${b.id}" data-file="${f.id}" aria-label="${f.name} herunterladen">${icon('down')}</button>
        <button type="button" class="round" data-act="file-edit" data-bird="${b.id}" data-file="${f.id}" aria-label="${f.name} bearbeiten">${icon('edit')}</button>
      </div>
    </li>`;
  };

  TK.fileSection = (b) => {
    const list = [...(b.files || [])].reverse();
    return h`<section class="panel docs"><header><h2>Dateien</h2><button class="btn small" data-act="file-add" data-bird="${b.id}">${icon('plus')}Datei</button></header>
      ${list.length ? h`<ul class="meds doc-list">${list.map((f) => docItem(b, f))}</ul>`
        : h`<p class="hint">Noch keine Dateien hinterlegt. Hier passen PDFs (z. B. Laborbefunde, Rechnungen), Fotos von Unterlagen oder Textdateien hin. Bilder verlieren beim Speichern automatisch ihre Metadaten.</p>`}</section>`;
  };

  // --- Neue Datei anhängen ---
  const addSheet = (bird) => {
    let picked = null;
    let pickedType = '';
    let manualName = false;
    let manualKind = false;
    return TK.sheet({
      title: 'Datei hinterlegen', submit: 'Speichern',
      body: h`<div class="doc-picker">
          <label class="btn primary doc-pick">${icon('file')}Datei wählen<input type="file" id="doc-input" accept="${ACCEPT}"></label>
          <p class="hint" id="doc-picked">PDF, Bild (JPEG, PNG, WebP) oder Textdatei, höchstens ${Math.round(TK.FILE_MAX_BYTES / 1048576)} MB.</p>
        </div>
        <label class="field">Bezeichnung<input id="doc-name" name="name" maxlength="160" autocomplete="off" placeholder="z. B. Laborbefund Kotprobe oder Rechnung"></label>
        <fieldset><legend>Art</legend><div class="chips">${Object.entries(TK.DOC_KINDS).map(([k, l]) => h`<label class="chip"><input type="radio" name="kind" value="${k}" ${checked(k === 'befund')}>${l}</label>`)}</div></fieldset>
        <label class="field">Datum<input type="date" id="doc-date" name="date" value="${TK.today()}" max="${TK.today()}"></label>
        <label class="field">Notizen (optional)<textarea id="doc-notes" name="notes" rows="2" maxlength="1000"></textarea></label>`,
      onOpen: (d) => {
        const input = $('#doc-input', d);
        const nameEl = $('#doc-name', d);
        const info = $('#doc-picked', d);
        const err = $('.form-error', d);
        nameEl.addEventListener('input', () => { manualName = !!nameEl.value.trim(); });
        d.addEventListener('change', (e) => { if (e.target.name === 'kind') manualKind = true; });
        input.addEventListener('change', () => {
          const f = input.files[0];
          err.textContent = '';
          if (!f) return;
          const type = TK.fileType(f);
          if (!type) {
            picked = null; pickedType = '';
            info.textContent = 'Dieses Dateiformat wird nicht unterstützt. Bitte PDF, JPEG, PNG, WebP oder Text wählen.';
            return;
          }
          if (!type.startsWith('image/') && f.size > TK.FILE_MAX_BYTES) {
            picked = null; pickedType = '';
            info.textContent = `Die Datei ist größer als ${Math.round(TK.FILE_MAX_BYTES / 1048576)} MB.`;
            return;
          }
          picked = f; pickedType = type;
          const label = TK.FILE_TYPES[type].label;
          info.textContent = `${f.name} · ${label} · ${TK.bytes(f.size)}${type.startsWith('image/') ? ' · Metadaten (EXIF) werden entfernt' : ''}`;
          if (!manualName) nameEl.value = baseName(f.name) || f.name;
          if (!manualKind) $(`[name=kind][value=${guessKind(f.name)}]`, d).checked = true;
        });
      },
      onSubmit: async (fd) => {
        if (!picked || !pickedType) return 'Bitte zuerst eine unterstützte Datei auswählen.';
        const name = TK.cleanFileName(fd.get('name'));
        if (!name) return 'Bitte eine Bezeichnung angeben.';
        const d = fd.get('date');
        if (!TK.isDate(d)) return 'Bitte ein gültiges Datum angeben.';
        if (d > TK.today()) return 'Das Datum liegt in der Zukunft.';
        const cleaned = await TK.cleanDocBlob(picked, pickedType);
        if (!cleaned) {
          return pickedType === 'application/pdf' ? 'Die Datei ist kein gültiges PDF.'
            : pickedType.startsWith('image/') ? 'Das Bild konnte nicht gelesen werden. Bitte JPEG, PNG oder WebP wählen.'
            : 'Die Datei konnte nicht verarbeitet werden.';
        }
        await TK.store.addFile(bird.id, {
          id: TK.uuid(), name, type: cleaned.type, size: cleaned.size,
          kind: fd.get('kind'), date: d, notes: fd.get('notes'), addedAt: Date.now(),
        }, cleaned.blob);
        TK.toast('Datei gespeichert');
        TK.render();
      },
    });
  };

  // --- Metadaten bearbeiten oder Datei löschen ---
  const FILE = {
    key: 'files', what: 'Die Datei', pron: 'sie', label: { name: 'Bezeichnung', kind: 'Art', date: 'Datum', notes: 'Notizen' },
    brief: (f) => [`„${f.name}“`, TK.DOC_KINDS[f.kind], TK.fmt(f.date), f.notes].filter(Boolean).join(', '),
    drop: (birdId, id) => TK.store.deleteFile(birdId, id), lost: 'Diese Datei gibt es nicht mehr.', // der Inhalt ist mit gelöscht
  };
  const editSheet = async (bird, f) => {
    let remove = false;
    let first = null; // Eingaben beim Öffnen
    const before = TK.screen();
    const read = (fd) => ({ id: f.id, name: TK.cleanFileName(fd.get('name')), kind: fd.get('kind'), date: fd.get('date'), notes: fd.get('notes').trim() });
    const save = (now, msg) => TK.saveEntry(FILE, { bird, old: f, first, now, done: () => { TK.toast(msg); TK.render(); } });
    const done = await TK.sheet({
      title: 'Datei bearbeiten', submit: 'Speichern',
      body: h`<p class="hint">${TK.FILE_TYPES[f.type]?.label || 'Datei'} · ${TK.bytes(f.size)}</p>
        <label class="field">Bezeichnung<input id="doc-name" name="name" value="${f.name}" maxlength="160" autocomplete="off"></label>
        <fieldset><legend>Art</legend><div class="chips">${Object.entries(TK.DOC_KINDS).map(([k, l]) => h`<label class="chip"><input type="radio" name="kind" value="${k}" ${checked(f.kind === k)}>${l}</label>`)}</div></fieldset>
        <label class="field">Datum<input type="date" id="doc-date" name="date" value="${f.date}" max="${TK.today()}"></label>
        <label class="field">Notizen (optional)<textarea id="doc-notes" name="notes" rows="2" maxlength="1000">${f.notes}</textarea></label>
        <button type="button" class="btn quiet danger-text" id="doc-del">${icon('trash')}Datei löschen</button>`,
      onOpen: (d) => { first = read(new FormData($('form', d))); $('#doc-del', d).addEventListener('click', () => { remove = true; $('form', d).requestSubmit(); }); },
      onSubmit: async (fd) => {
        if (remove) { remove = false; return save(null, 'Datei gelöscht'); }
        const n = read(fd);
        if (!n.name) return 'Bitte eine Bezeichnung angeben.';
        if (!TK.isDate(n.date)) return 'Bitte ein gültiges Datum angeben.';
        if (n.date > TK.today()) return 'Das Datum liegt in der Zukunft.';
        return save(n, 'Datei gespeichert');
      },
    });
    if (!done) await TK.catchUp(before);
  };

  // --- Datei ansehen / herunterladen ---
  const find = (el) => {
    const b = TK.store.bird(el.dataset.bird);
    const f = b?.files?.find((x) => x.id === el.dataset.file);
    return { b, f };
  };
  const openDoc = async (f) => {
    const rec = await TK.store.get('files', f.id);
    if (!rec?.blob) { TK.toast('Die Datei wurde auf diesem Gerät nicht gefunden.', true); return; }
    if (f.type.startsWith('image/')) {
      const url = URL.createObjectURL(rec.blob);
      try {
        const dl = await TK.sheet({
          title: f.name, submit: 'Herunterladen', cancel: 'Schließen',
          body: h`<img class="doc-img" src="${url}" alt="${f.name}"><p class="hint">${metaLine(f)}</p>${f.notes && h`<p class="pre">${f.notes}</p>`}`,
        });
        if (dl) await TK.saveFile(downloadName(f), rec.blob, f.type);
      } finally { URL.revokeObjectURL(url); }
      return;
    }
    if (f.type === 'text/plain') {
      const text = await rec.blob.text();
      const dl = await TK.sheet({
        title: f.name, submit: 'Herunterladen', cancel: 'Schließen',
        body: h`<pre class="doc-text">${text}</pre><p class="hint">${metaLine(f)}</p>${f.notes && h`<p class="pre">${f.notes}</p>`}`,
      });
      if (dl) await TK.saveFile(downloadName(f), rec.blob, f.type);
      return;
    }
    // PDF: im Browser-Tab öffnen (mit eigener Objekt-URL, nach 60 s freigegeben)
    const url = URL.createObjectURL(rec.blob);
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  Object.assign(TK.actions, {
    'file-add': (el) => { const b = TK.store.bird(el.dataset.bird); if (b) return addSheet(b); },
    'file-edit': (el) => { const { b, f } = find(el); if (!b || !f) { TK.render(); return; } return editSheet(b, f); },
    'file-open': (el) => { const { f } = find(el); if (!f) { TK.render(); return; } return openDoc(f); },
    'file-save': async (el) => {
      const { f } = find(el);
      if (!f) { TK.render(); return; }
      const rec = await TK.store.get('files', f.id);
      if (!rec?.blob) { TK.toast('Die Datei wurde auf diesem Gerät nicht gefunden.', true); return; }
      await TK.saveFile(downloadName(f), rec.blob, f.type);
      TK.toast('Datei heruntergeladen');
    },
  });
}
