// Automatisches Backup: ein Stand pro Tag und Gerät, Fotos einzeln und nur einmal.
//   taubenkodex-<gerät>-JJJJ-MM-TT.json            Daten
//   taubenkodex-<gerät>-foto-<foto>-<schlüssel>.json  Foto; anderer Schlüssel = anderes Passwort
{
  const S = TK.state;
  const DATA = /^taubenkodex-([0-9a-f]{8})-(\d{4}-\d{2}-\d{2})\.json$/;
  const device = () => S.me.slice(0, 8);
  const load = () => TK.store.get('kv', 'auto');
  const real = () => S.birds.filter((b) => !b.demo);

  // Kurzfassung für die Ansichten
  const show = (rec, pending) => {
    const before = JSON.stringify(S.auto);
    S.auto = rec ? { provider: rec.provider, ready: rec.ready, last: rec.last || 0, need: !!rec.need, error: rec.error || '', locked: !!rec.lock, pending: pending ?? S.auto?.pending ?? false } : null;
    if (JSON.stringify(S.auto) !== before) TK.onAuto?.();
  };
  // Schreibt nur, solange die Verbindung noch dieselbe ist: Trennen gewinnt gegen einen laufenden Upload.
  const save = async (rec) => {
    if ((await load())?.id !== rec.id) throw new Error('Verbindung wurde getrennt.');
    const { save: _, ...plain } = rec;
    await TK.store.write([['kv', 'put', plain]]);
  };
  const live = (rec) => Object.assign(rec, { save: () => save(rec) });
  const print = async () => {
    const { lastBackup, ...settings } = S.settings;
    const text = JSON.stringify([S.birds, S.tasks, settings, S.groups.map((g) => [g.id, g.name, g.status, g.log.at(-1)?.s, Object.keys(g.keys).sort(), g.relays, g.auto])]);
    return TK.toB64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
  };

  // Behalten: die letzten 10 Sicherungstage und je der neueste Stand der letzten 6 Monate
  TK.keepDates = (dates) => {
    const sorted = [...new Set(dates)].sort().reverse();
    const months = new Map();
    for (const d of sorted) if (!months.has(d.slice(0, 7))) months.set(d.slice(0, 7), d);
    return new Set([...sorted.slice(0, 10), ...[...months.values()].slice(0, 6)]);
  };

  const upload = async (rec) => {
    const cloud = TK.openCloud(rec);
    const mark = await print();
    const { birds, settings, groups, events, tasks, photos, files } = await TK.store.snapshot(); // Stand von jetzt; spätere Änderungen lösen einen neuen Lauf aus
    let lost = 0; // auf diesem Gerät nicht mehr vorhanden
    const there = new Set(await cloud.list());
    const photoFiles = {};
    const docFiles = {};
    for (const id of new Set(birds.map((b) => b.photoId).filter(Boolean))) {
      const name = `taubenkodex-${device()}-foto-${id}-${rec.lock?.id || 'offen'}.json`;
      if (!there.has(name)) {
        const p = photos.get(id);
        if (!p) { lost++; continue; }
        await cloud.write(name, await TK.photoText(p, rec.lock));
      }
      photoFiles[id] = name;
    }
    for (const id of new Set(birds.flatMap((b) => (b.files || []).map((f) => f.id)))) {
      const name = `taubenkodex-${device()}-datei-${id}-${rec.lock?.id || 'offen'}.json`;
      if (!there.has(name)) {
        const d = files.get(id);
        if (!d?.blob) { lost++; continue; }
        await cloud.write(name, await TK.docText(d, rec.lock));
      }
      docFiles[id] = name;
    }
    const today = TK.today();
    const parts = { birds, photoFiles, ...(Object.keys(docFiles).length && { docFiles }), tasks, settings, groups, events };
    await cloud.write(`taubenkodex-${device()}-${today}.json`, await TK.dataText(parts, rec.lock));
    Object.assign(rec, { print: mark, last: Date.now(), need: false, error: lost ? `Unvollständig gesichert: ${lost === 1 ? 'Ein Foto oder eine Datei fehlt' : `${lost} Fotos oder Dateien fehlen`} auf diesem Gerät.` : '' });
    await save(rec);
    if (!lost) await TK.store.saveSettings({ lastBackup: rec.last });

    // Aufräumen, nur eigene Dateien dieses Geräts. Fotos und Anhänge erst, wenn kein behaltener Stand sie mehr braucht.
    try {
      const mine = [...there].filter((n) => n.startsWith(`taubenkodex-${device()}-`));
      const dates = [...mine.map((n) => DATA.exec(n)?.[2]).filter(Boolean), today];
      const keep = TK.keepDates(dates);
      for (const n of mine) { const d = DATA.exec(n)?.[2]; if (d && !keep.has(d)) await cloud.remove(n); }
      const oldest = [...keep].sort()[0];
      const used = new Set([...Object.values(photoFiles), ...Object.values(docFiles)]);
      const gone = {};
      for (const n of mine.filter((x) => (x.includes('-foto-') || x.includes('-datei-')) && !used.has(x))) {
        const since = rec.gone?.[n] || today;
        if (since < oldest) await cloud.remove(n); else gone[n] = since;
      }
      rec.gone = gone;
      await save(rec);
    } catch (e) { console.warn('Aufräumen im Backup verschoben:', e.message); }
  };

  const once = async (force) => {
    const rec = await load();
    if (!rec?.ready) { show(rec); return false; }
    if (!real().length) { show(rec, false); return false; } // leeres Gerät überschreibt nie etwas
    if (!force && rec.print === await print()) { show(rec, false); return true; }
    live(rec);
    try {
      await upload(rec);
      show(rec, rec.print !== await print());
      return true;
    } catch (e) {
      if ((await load())?.id !== rec.id) { show(await load()); return false; }
      rec.need = e instanceof TK.NeedLogin;
      rec.error = rec.need ? '' : e.message;
      await save(rec);
      show(rec, true);
      if (force) throw e;
      return false;
    }
  };
  // Nie zwei Läufe zugleich, auch nicht aus zwei Tabs
  const run = (force = false) => (navigator.locks ? navigator.locks.request('taubenkodex-auto', () => once(force)) : once(force));

  let timer;
  const soon = (ms = 8000) => { if (!S.auto?.ready) return; clearTimeout(timer); timer = setTimeout(() => run().catch((e) => console.warn(e)), ms); };
  if (TK.FEATURES.autoBackup) {
    TK.onStore = () => soon();
    addEventListener('online', () => soon(1000));
    document.addEventListener('visibilitychange', () => soon(document.visibilityState === 'hidden' ? 0 : 1500));
    setInterval(() => soon(0), 10 * 60000);
  }

  const fresh = async (rec) => {
    const old = await load();
    // Neu verbinden mit demselben Anbieter behält Schutz und Verlauf
    const next = old?.provider === rec.provider ? { ...old, ...rec, need: false, error: '' } : { ...rec, id: TK.uuid(), ready: false, last: 0 };
    delete next.back;
    await TK.store.write([['kv', 'put', { ...next, k: 'auto' }]]);
    show(next);
  };

  TK.auto = {
    run,
    // Beim Start: kommt jemand gerade von der Anmeldung zurück?
    async init() {
      if (!TK.FEATURES.autoBackup) return null;
      show(await load());
      const rec = await TK.cloudReturn();
      if (rec) await fresh(rec);
      soon(3000);
      return rec;
    },
    async connect(provider) {
      if (provider !== 'ordner') { await TK.cloudLogin(provider, location.hash); return false; }
      const had = S.auto?.provider === 'ordner' && (await TK.store.get('kv', 'backup'))?.dir;
      if (!had || await had.requestPermission({ mode: 'readwrite' }) !== 'granted') await TK.pickBackupFolder();
      await fresh({ provider });
      return true;
    },
    async protect(pass) {
      const rec = await load();
      if (!rec) return;
      const lock = pass && typeof pass === 'object' ? pass : pass ? await TK.makeLock(pass) : null;
      Object.assign(rec, { lock, ready: true, print: '' });
      await TK.store.write([['kv', 'put', rec]]);
      show(rec, true);
    },
    async disconnect() {
      clearTimeout(timer);
      await TK.store.write([['kv', 'delete', 'auto'], ['kv', 'delete', 'backup']]);
      show(null);
    },
    // Alle Stände aller Geräte in diesem Speicher, neueste zuerst
    async versions() {
      const rec = live(await load());
      const cloud = TK.openCloud(rec);
      const names = await cloud.list();
      const has = new Set(names);
      return names.map((name) => ({ name, m: DATA.exec(name) })).filter((x) => x.m)
        .map(({ name, m }) => ({ name, date: m[2], mine: m[1] === device() }))
        .sort((a, b) => b.date.localeCompare(a.date) || b.mine - a.mine)
        .map((v) => ({ ...v, open: async () => Object.assign(TK.parseFile(await cloud.read(v.name)), { fetchPhoto: async (n) => (has.has(n) ? cloud.read(n) : null) }) }));
    },
    lock: async () => (await load())?.lock,
  };
}
