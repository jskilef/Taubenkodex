// Gemeinsame Helfer: sicheres HTML, Datum, Dialoge, Datei-Ausgabe.
// Klassische Skripte (keine ES-Module), damit die App auch per Doppelklick (file://) läuft.
window.TK = {};
{
  class Safe {
    constructor(s) { this.s = s; }
    toString() { return this.s; }
  }
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const part = (v) => {
    if (v == null || v === false || v === true) return '';
    if (v instanceof Safe) return v.s;
    if (Array.isArray(v)) return v.map(part).join('');
    return esc(v);
  };
  // h`...` maskiert jeden eingesetzten Wert; nur Ergebnisse von h/raw bleiben Markup.
  TK.h = (strings, ...vals) => new Safe(strings.reduce((out, s, i) => out + part(vals[i - 1]) + s));
  TK.raw = (s) => new Safe(s);
  const { h } = TK;

  TK.$ = (sel, root = document) => root.querySelector(sel);
  TK.$$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  TK.uuid = () => {
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const x = [...b].map((n) => n.toString(16).padStart(2, '0')).join('');
    return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
  };

  // Kurzes Kennzeichen für einen Stand: So merkt ein Knopf, ob sich seit der Anzeige etwas geändert hat
  TK.mark = (v) => {
    let a = 5381; let b = 52711;
    for (const c of JSON.stringify(v)) { const n = c.charCodeAt(0); a = Math.imul(a, 33) ^ n; b = Math.imul(b, 31) + n | 0; }
    return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
  };

  // Formular auf einen Stand anwenden, der neuer sein kann: Nur was hier geändert wurde, zählt.
  // first/now: Eingaben beim Öffnen und jetzt · base/cur: gespeicherter Stand beim Öffnen und jetzt
  // both: Felder, die auch anderswo geändert wurden, dort aber anders
  TK.mergeForm = ({ first, now, base, cur }) => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const changed = Object.keys(now).filter((k) => !same(now[k], first[k]));
    return {
      changed, both: changed.filter((k) => !same(cur[k], base[k]) && !same(cur[k], now[k])),
      next: { ...cur, ...Object.fromEntries(changed.map((k) => [k, now[k]])) },
    };
  };
  TK.askBoth = (labels) => TK.confirm('In einem anderen Tab geändert', `Seit du dieses Fenster geöffnet hast, wurde auch dort geändert: ${[...new Set(labels)].join(', ')}. Sollen deine Eingaben von hier gelten?`, 'Meine Eingaben speichern', false);

  // --- Datum: überall lokale Kalendertage als "YYYY-MM-DD" ---
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const utc = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  TK.today = () => iso(new Date());
  TK.now = () => `${TK.today()}T${new Date().toTimeString().slice(0, 5)}`; // Ortszeit wie im Tagebuch
  TK.daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
  TK.isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(utc(s)) &&
    new Date(utc(s)).toISOString().slice(0, 10) === s;
  TK.days = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
  TK.addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
  TK.addYears = (s, n) => { const [y, m, d] = s.split('-').map(Number); const dt = new Date(Date.UTC(y + n, m - 1, d)); if (dt.getUTCMonth() !== m - 1) dt.setUTCDate(0); return dt.toISOString().slice(0, 10); };
  TK.fmt = (s) => (s ? s.split('-').reverse().join('.') : '');
  TK.fmtTime = (ts) => new Date(ts).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
  TK.nDays = (n) => (n === 1 ? '1 Tag' : `${n} Tage`);
  TK.sinceDays = (n) => (Math.round(n) === 1 ? '1 Tag' : `${TK.num(n)} Tagen`); // Dativ: „seit 3 Tagen“
  TK.MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  TK.num = (n, digits = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: digits });
  TK.bytes = (n) => (n > 1048576 ? `${TK.num(n / 1048576, 1)} MB` : `${TK.num(Math.max(1, n / 1024))} KB`);

  // --- Icons (einheitlicher Strichstil) ---
  const ICONS = {
    kodex: '<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    shield: '<path d="M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6z"/><path d="m9 12 2 2 4-4"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 9.5h17"/>',
    file: '<path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/>',
    crop: '<path d="M7 2.5V17h14.5M2.5 7H17v14.5"/>',
    stats: '<path d="M5 20v-7M12 20V4M19 20v-11"/>',
    group: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.4-3.8 3-6 6.500-6s6.100 2.200 6.500 6M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.500c2 .8 3.200 2.700 3.500 5.500"/>',
    search: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>',
    filter: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    back: '<path d="m14.500 5-7 7 7 7"/>', next: '<path d="m9.500 5 7 7-7 7"/>',
    prev: '<path d="m5 14.500 7-7 7 7"/>', following: '<path d="m5 9.500 7 7 7-7"/>',
    x: '<path d="m6 6 12 12M18 6 6 18"/>',
    edit: '<path d="M4 20h4L19.500 8.500l-4-4L4 16zM13 7l4 4"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
    camera: '<path d="M4 8h3.500L9 5h6l1.500 3H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.500"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2.500"/><circle cx="8.500" cy="9.500" r="1.500"/><path d="m4 18 5-5 3.500 3.500L16 13l5 5"/>',
    house: '<path d="m3.500 11 8.500-7 8.500 7M6 9.500V20h12V9.500M10 20v-5h4v5"/>',
    wing: '<path d="M3 5c4 0 7 1 9.500 4C15 6 18 5 21 5c-1 6-4 10-8.500 14C7 16 4 11 3 5zM12.500 9v10"/>',
    heart: '<path d="M12 20C6 15.500 3.500 12.500 3.500 9A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 8.500 2c0 3.500-2.500 6.500-8.500 11z"/>',
    flower: '<path d="M12 21V11M12 17c-3 0-5-1.500-5.500-4M12 11c-3.500 0-4.500-3-4-7l2.200 2L12 3l1.800 3L16 4c.5 4-.5 7-4 7z"/>',
    pill: '<rect x="2.500" y="8" width="19" height="8" rx="4"/><path d="M12 8v8"/>',
    pin: '<path d="M12 21c4.500-5 7-8.300 7-11.500a7 7 0 0 0-14 0C5 12.700 7.500 16 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>',
    lock: '<rect x="5" y="10.500" width="14" height="10" rx="2.500"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/>',
    chart: '<path d="M4 20h16M7 16v-3M12 16V8M17 16v-5"/>',
    down: '<path d="M12 4v11M7 10.500l5 5 5-5M4 20h16"/>', up: '<path d="M12 16V5M7 9.500l5-5 5 5M4 20h16"/>',
    share: '<circle cx="6" cy="12" r="2.500"/><circle cx="17.500" cy="5.500" r="2.500"/><circle cx="17.500" cy="18.500" r="2.500"/><path d="m8.200 10.800 7-4M8.200 13.200l7 4"/>',
    folder: '<path d="M3 7a1.500 1.500 0 0 1 1.500-1.500H9l2 2.500h8.500A1.500 1.500 0 0 1 21 9.500V18a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18z"/>',
    cloud: '<path d="M7 18.500a4 4 0 0 1-.6-8A6 6 0 0 1 18 9.500a4.500 4.500 0 0 1-.5 9z"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2.500"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    gear: '<circle cx="12" cy="12" r="2.500"/><circle cx="12" cy="12" r="6.500"/><path d="M12 5.500v-3M12 21.500v-3M5.500 12h-3M21.500 12h-3M7.400 7.400 5.300 5.300M18.700 18.700l-2.100-2.100M7.400 16.600l-2.100 2.100M18.700 5.300l-2.100 2.100"/>',
    scale: '<rect x="4" y="4" width="16" height="16.500" rx="3"/><path d="M8 8.500a6 6 0 0 1 8 0l-2 2.500h-4zM12 8.500l1-1.500"/>',
    syringe: '<path d="m18 3 3 3M19.500 4.500 16 8M10 7l7 7M12 9l-7 7v3h3l7-7M8.500 12.500l1.500 1.500M5 19l-2 2"/>',
    list: '<rect x="4.500" y="4.500" width="15" height="16.500" rx="2.500"/><path d="M9 3h6v3H9zM8.500 11h7M8.500 15.500h5"/>',
    alert: '<path d="M12 4 2.800 19.500h18.400zM12 10v4.500M12 17.200v.1"/>',
    skip: '<path d="m5 6 8 6-8 6zM18 6v12"/>',
    eye: '<path d="M2.500 12C5 7.500 8 5.500 12 5.500s7 2 9.500 6.500c-2.500 4.500-5.500 6.500-9.500 6.500S5 16.500 2.500 12z"/><circle cx="12" cy="12" r="3"/>',
  };
  TK.icon = (name) => new Safe(`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`);

  // --- Rückmeldungen ---
  let toastTimer; let toastHide;
  TK.toast = (msg, isError = false) => {
    const t = TK.$('#toast');
    t.textContent = msg;
    t.className = isError ? 'show error' : 'show';
    clearTimeout(toastTimer); clearTimeout(toastHide);
    if (typeof t.showPopover === 'function') { try { t.hidePopover(); } catch {} try { t.showPopover(); } catch {} }
    toastTimer = setTimeout(() => {
      t.className = '';
      if (typeof t.hidePopover === 'function') toastHide = setTimeout(() => { try { t.hidePopover(); } catch {} }, 250);
    }, isError ? 7000 : 3200);
  };

  // Bottom-Sheet. onSubmit bekommt FormData; Rückgabe einer Zeichenkette = Fehlermeldung, Sheet bleibt offen.
  let sheetUid = 0;
  TK.sheet = ({ title, body, submit, danger, onSubmit, onOpen, cancel = 'Abbrechen' }) => new Promise((resolve) => {
    const d = document.createElement('dialog');
    const titleId = `sheet-title-${++sheetUid}`;
    d.className = 'sheet';
    d.setAttribute('aria-labelledby', titleId);
    d.innerHTML = h`<form novalidate>
      <header><h2 id="${titleId}">${title}</h2><button type="button" class="round" data-close aria-label="Schließen">${TK.icon('x')}</button></header>
      <div class="sheet-body">${body}</div>
      <p class="form-error" role="alert"></p>
      <footer><button type="button" class="btn quiet" data-close>${submit ? cancel : 'Schließen'}</button>
      ${submit && h`<button class="btn ${danger ? 'danger' : 'primary'}">${submit}</button>`}</footer></form>`;
    document.body.append(d);
    let result = null;
    let busy = false;
    d.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
    // Ein zweites Esc ließe sich mit cancel nicht aufhalten. Am Dokument, falls der Fokus nicht mehr im Fenster ist.
    const noEsc = (e) => { if (e.key === 'Escape' && TK.$$('dialog[open]').every((x) => x === d)) e.preventDefault(); };
    // Daneben tippen schließt. Wer Text markiert und erst daneben loslässt, soll seine Eingabe behalten.
    let outside = false;
    d.addEventListener('pointerdown', (e) => { outside = e.target === d; });
    d.addEventListener('click', (e) => { if (!busy && ((e.target === d && outside) || e.target.closest('[data-close]'))) d.close(); });
    d.addEventListener('close', () => {
      // Trotzdem geschlossen, etwa mit der Zurück-Geste: offen halten, sonst ginge bei einem Fehler die Eingabe verloren
      if (busy && !d.open) d.showModal();
      if (d.open) return;
      d.remove(); resolve(result); if (TK.stale) TK.onSync();
    });
    d.firstChild.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      const btns = TK.$$('footer .btn, [data-close]', d);
      const focused = document.activeElement;
      document.addEventListener('keydown', noEsc, true);
      d.tabIndex = -1;
      d.focus(); // ein gesperrter Knopf verliert den Fokus
      btns.forEach((b) => { b.disabled = true; });
      let err = null;
      try { err = onSubmit ? await onSubmit(new FormData(e.target), d) : null; } catch (x) { err = x.message; }
      busy = false;
      document.removeEventListener('keydown', noEsc, true);
      btns.forEach((b) => { b.disabled = false; });
      if (typeof err === 'string') {
        TK.$('.form-error', d).textContent = err;
        if (!d.open) d.showModal();
        if (d.contains(focused) && (document.activeElement === d || !d.contains(document.activeElement))) focused.focus();
        return;
      }
      result = err ?? true;
      d.close();
    });
    d.showModal();
    onOpen?.(d);
  });
  // Auswahl aus wenigen Möglichkeiten. Rückgabe: Schlüssel der gewählten, sonst null. options: [Schlüssel, Text, Icon, warnend]
  TK.choose = async ({ title, body, options }) => {
    let pick = null;
    await TK.sheet({
      title, body: h`${body}<div class="choices">${options.filter(Boolean).map(([k, label, icon, danger]) => h`<button type="button" class="btn ${danger && 'quiet danger-text'}" data-pick="${k}">${TK.icon(icon)}${label}</button>`)}</div>`,
      onOpen: (d) => d.addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (b) { pick = b.dataset.pick; d.close(); } }),
    });
    return pick;
  };
  TK.confirm = (title, text, submit = 'Löschen', danger = true) =>
    TK.sheet({ title, body: h`<p>${text}</p>`, submit, danger });

  // --- Eintrag einer Taube (Tagebuch, Mittel, Impfung, Datei) aus einem Fenster speichern, das schon länger offen sein kann ---
  // kind: key Liste in der Taube · what, pron „Das Mittel“, „es“ · label Feld → Bezeichnung oder Funktion(Stand dort) · brief Kurzfassung
  // pack, unpack fassen Felder zusammen, die nur gemeinsam gelten · check prüft den zusammengeführten Eintrag · put, drop speichern anders als üblich
  // lost: Meldung, falls sich anderswo Gelöschtes nicht wiederherstellen lässt
  const asIs = (x) => x;
  const fields = ({ label, pack = asIs }, e) => { const p = pack(e); return Object.fromEntries(Object.keys(label).filter((k) => k in p).map((k) => [k, p[k]])); };
  TK.sameEntry = (kind, a, b) => JSON.stringify(fields(kind, a)) === JSON.stringify(fields(kind, b));
  TK.mergeEntry = (kind, { first, now, base, cur }) => {
    const { label, pack = asIs, unpack = asIs } = kind;
    const m = TK.mergeForm({ first: fields(kind, first), now: fields(kind, now), base: fields(kind, base), cur: pack(cur) });
    return { both: m.both.map((k) => (typeof label[k] === 'function' ? label[k](cur) : label[k])), next: unpack(m.next) };
  };
  TK.putEntry = (list, e, id) => (!e ? list.filter((x) => x.id !== id) : list.some((x) => x.id === id) ? list.map((x) => (x.id === id ? e : x)) : [...list, e]);
  // bird, old: Taube und Eintrag, wie man sie vor sich hat, old null = neu · first, now: Eingaben beim Öffnen und jetzt, now null = löschen
  // Rückgabe: Fehlermeldung oder nichts, dann wurde done(Taube) aufgerufen
  TK.saveEntry = async (kind, { bird, old = null, first, now, done }) => {
    const { key, what, pron, put = TK.putEntry } = kind;
    const who = (b) => `${TK.birdFull(b)} (${TK.STATUS[b.status].label})`;
    const stop = 'Noch nicht gespeichert.';
    let seen = bird; let base = old; let revive = false;
    // Frisch lesen: Während das Fenster offen war, können sich Taube und Eintrag geändert haben. Nach jeder Rückfrage noch einmal
    for (;;) {
      const b = await TK.store.fresh(bird.id);
      if (who(b) !== who(seen)) {
        if (!await TK.confirm('Die Taube wurde inzwischen geändert', `Aus ${who(seen)} ist geworden: ${who(b)}. Soll das trotzdem für diese Taube gelten?`, 'Fortfahren', false)) return stop;
        seen = b;
        continue;
      }
      const cur = old && b[key].find((x) => x.id === old.id);
      let next = now;
      if (old && now) {
        if (!cur && kind.lost) return kind.lost;
        if (!cur && !revive) {
          if (!await TK.confirm(`${what} wurde inzwischen gelöscht`, `Soll ${pron} mit deinen Angaben wieder eingetragen werden?`, 'Wieder eintragen', false)) return stop;
          revive = true;
          continue;
        }
        // Nur was hier geändert wurde, zählt
        const m = TK.mergeEntry(kind, cur ? { first, now, base, cur } : { first, now, base: old, cur: old });
        if (m.both.length) {
          if (!await TK.askBoth(m.both)) return stop;
          base = cur;
          continue;
        }
        next = m.next;
      } else if (cur && !TK.sameEntry(kind, cur, base)) {
        if (!await TK.confirm(`${what} wurde inzwischen geändert`, `Hier steht jetzt: ${kind.brief(cur)}. Trotzdem löschen?`)) return 'Noch nicht gelöscht.';
        base = cur;
        continue;
      }
      const err = next && kind.check?.(next);
      if (err) return err;
      if (!now && kind.drop) await kind.drop(bird.id, old.id);
      else if (now || cur) await TK.store.saveBird({ ...b, [key]: put(cur || !old ? b[key] : [...b[key], old], next, (old || now).id) });
      await done(b);
      return null;
    }
  };
  // Nach einem Fenster ohne Speichern: Hat ein anderer Tab inzwischen etwas geändert, zeigt die Ansicht dahinter den neuen Stand
  TK.screen = () => ({ hash: location.hash, mark: TK.mark([TK.state.birds.map((b) => [b.id, b.updatedAt]), TK.state.tasks, TK.state.settings.dash]) });
  TK.catchUp = async (before) => {
    await TK.store.reload();
    const now = TK.screen();
    if (now.hash === before.hash && now.mark !== before.mark) await TK.refresh();
  };

  // --- Base64 / Bilder ---
  // Stückweise (Vielfache von 3): btoa gibt bei sehr großen Texten ohne Fehlermeldung einen leeren Text zurück.
  TK.toB64 = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x3000) s += btoa(String.fromCharCode(...bytes.subarray(i, i + 0x3000)));
    return s;
  };
  TK.fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  TK.blobToDataURL = async (blob) => `data:${blob.type};base64,${TK.toB64(new Uint8Array(await blob.arrayBuffer()))}`;
  // Nimmt nur Rasterbilder an – importierte Dateien könnten sonst SVG/HTML einschleusen.
  TK.dataURLToBlob = (url) => {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(url || '');
    if (!m) return null;
    try { return new Blob([TK.fromB64(m[2])], { type: m[1] }); } catch { return null; }
  };

  // --- Dateien ausgeben ---
  TK.saveFile = async (name, text, type = 'application/json') => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(text instanceof Blob ? text : new Blob([text], { type }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  // Browser teilen .json meist nicht, .txt schon. Der Import liest beide.
  const asShare = (name, text) => ({ files: [new File([text], name.replace(/\.json$/, '.txt'), { type: 'text/plain' })] });
  TK.canShareFiles = () => { try { return !!navigator.canShare?.(asShare('a.json', '{}')); } catch { return false; } };
  TK.shareFile = async (name, text) => {
    try { await navigator.share(asShare(name, text)); return true; } catch (e) {
      if (e.name === 'AbortError') return false;
      // z. B. abgelaufene Nutzergeste nach langer Verschlüsselung
      await TK.saveFile(name, text);
      return true;
    }
  };
  TK.pickFile = () => new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.id = 'import-file';
    i.hidden = true;
    i.addEventListener('change', () => { resolve(i.files[0] || null); i.remove(); });
    i.addEventListener('cancel', () => { resolve(null); i.remove(); });
    document.body.append(i);
    i.click();
  });
}
