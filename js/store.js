// Persistenz in IndexedDB plus Zustand im Speicher.
{
  const STORES = { birds: 'id', photos: 'id', files: 'id', kv: 'k', groups: 'id', events: 'key', tasks: 'id' };
  let db = null;
  const mem = Object.fromEntries(Object.keys(STORES).map((s) => [s, new Map()])); // Fallback, z. B. strenger Privatmodus

  // Die Daten sind da, aber gerade nicht zugänglich: Dann nie mit einem leeren Speicher weitermachen.
  const unusable = (text) => Object.assign(new Error(text), { unusable: true });
  const open = () => new Promise((resolve, reject) => {
    const r = indexedDB.open('taubenkodex', 4);
    r.onupgradeneeded = () => {
      for (const [name, keyPath] of Object.entries(STORES)) {
        if (!r.result.objectStoreNames.contains(name)) r.result.createObjectStore(name, { keyPath });
      }
      if (r.result.objectStoreNames.contains('packages')) r.result.deleteObjectStore('packages'); // Vorversion
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => { r.result.close(); TK.toast?.('Die App wurde in einem anderen Tab aktualisiert. Bitte neu laden.', true); };
      resolve(r.result);
    };
    r.onerror = () => reject(r.error?.name === 'VersionError'
      ? unusable('Deine Daten wurden schon mit einer neueren Version der App geöffnet. Sie sind noch da. Bitte die App ganz schließen und mit Internetverbindung neu öffnen, damit sie sich aktualisiert.') : r.error);
    r.onblocked = () => reject(unusable('Eine ältere Version der App ist noch offen. Bitte andere Tabs mit dem Taubenkodex schließen und neu laden.'));
  });
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const all = (s) => (db ? req(db.transaction(s).objectStore(s).getAll()) : Promise.resolve([...mem[s].values()]));
  const get = (s, k) => (db ? req(db.transaction(s).objectStore(s).get(k)) : Promise.resolve(mem[s].get(k)));

  // Alle Operationen in einer Transaktion: entweder ganz oder gar nicht.
  // ops: [store, 'put', wert] | [store, 'delete', schlüssel] | [store, 'clear']
  //    | [store, 'update', schlüssel, fn]  liest und schreibt im selben Vorgang, kein anderer Tab kommt dazwischen.
  //                                        fn(alter Stand) → neuer Stand, undefined = nichts tun; ein Fehler darin bricht alles ab
  //    | [store, 'purge', prüfung]         löscht alle Einträge, auf die die Prüfung zutrifft
  // base: Tauben-ID → Stand (updatedAt), auf dem die Änderung aufbaut, null = gab es noch nicht. Hat ein anderer Tab
  // inzwischen etwas gespeichert, wird nichts geschrieben.
  const clash = () => Object.assign(new Error('Diese Taube wurde gerade in einem anderen Tab geändert. Bitte noch einmal speichern.'), { clash: true });
  const write = (ops, base = new Map()) => {
    if (!ops.length) return Promise.resolve();
    const fits = (b, at) => (b?.updatedAt ?? null) === (at ?? null);
    if (!db) {
      for (const [id, at] of base) if (!fits(mem.birds.get(id), at)) return Promise.reject(clash());
      const before = new Map(ops.map(([s]) => [s, new Map(mem[s])]));
      try {
        for (const [s, op, v, fn] of ops) {
          if (op === 'put') mem[s].set(v[STORES[s]], v); else if (op === 'delete') mem[s].delete(v); else if (op === 'clear') mem[s].clear();
          else if (op === 'purge') { for (const [k, x] of mem[s]) if (v(x)) mem[s].delete(k); } else { const n = fn(mem[s].get(v)); if (n) mem[s].set(v, n); }
        }
      } catch (e) { for (const [s, m] of before) mem[s] = m; return Promise.reject(e); }
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const t = db.transaction([...new Set([...ops.map((o) => o[0]), ...(base.size ? ['birds'] : [])])], 'readwrite');
      let stale = false;
      let broke = null; // Fehler aus einer update-Funktion
      const photos = ops.some((o) => o[0] === 'photos' && o[1] === 'put');
      const files = ops.some((o) => o[0] === 'files' && o[1] === 'put');
      const fail = () => reject(broke || (stale ? clash() : t.error?.name === 'QuotaExceededError'
        ? new Error('Der Speicher dieses Browsers ist voll. Bitte ein Backup sichern und Platz schaffen.')
        : photos ? new Error('Das Foto lässt sich nicht speichern. Im privaten Modus erlauben manche Browser das nicht. Ohne Foto klappt es.')
        : files ? new Error('Die Datei lässt sich nicht speichern. Im privaten Modus erlauben manche Browser das nicht.')
        : new Error(`Speichern fehlgeschlagen${t.error ? `: ${t.error.message}` : ''}`)));
      t.oncomplete = () => resolve();
      t.onabort = fail;
      t.onerror = fail;
      const run = () => {
        const safe = (step) => (e) => { try { step(e.target.result); } catch (x) { broke = x; t.abort(); } };
        for (const [s, op, v, fn] of ops) {
          const os = t.objectStore(s);
          if (op === 'clear') os.clear();
          else if (op === 'update') os.get(v).onsuccess = safe((old) => { const n = fn(old); if (n) os.put(n); });
          else if (op === 'purge') os.getAll().onsuccess = safe((l) => { for (const x of l) if (v(x)) os.delete(x[STORES[s]]); });
          else os[op](v);
        }
      };
      let open = base.size;
      if (!open) run();
      for (const [id, at] of base) {
        t.objectStore('birds').get(id).onsuccess = (e) => {
          if (stale) return;
          if (!fits(e.target.result, at)) { stale = true; t.abort(); } else if (!--open) run();
        };
      }
    });
  };
  const keys = (s) => (db ? req(db.transaction(s).objectStore(s).getAllKeys()) : Promise.resolve([...mem[s].keys()]));

  const ts = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  const cleanAreas = (v) => {
    const seen = new Set();
    const out = [];
    for (const x of Array.isArray(v) ? v : []) {
      const a = TK.str(x, 120);
      if (a && !seen.has(a.toLowerCase())) { seen.add(a.toLowerCase()); out.push(a); }
      if (out.length >= 200) break;
    }
    return out;
  };
  const DEFAULTS = () => ({ k: 'settings', sk: TK.newSecret(), memberName: '', privacy: TK.cleanPrivacy(null), remindDays: 14, lastBackup: 0, driveClientId: '', seeded: false, since: 0, areas: [], dash: TK.cleanDash(null) });
  const cleanSettings = (s) => {
    const d = DEFAULTS();
    return {
      ...d,
      sk: TK.validSecret(s?.sk) ? s.sk : d.sk, // Geräteschlüssel, verlässt das Gerät nur in einem Backup
      memberName: TK.str(s?.memberName, 60),
      privacy: TK.cleanPrivacy(s?.privacy),
      remindDays: [0, 7, 14, 30].includes(s?.remindDays) ? s.remindDays : d.remindDays,
      lastBackup: ts(s?.lastBackup),
      driveClientId: TK.str(s?.driveClientId, 200),
      seeded: s?.seeded === true,
      since: ts(s?.since), // seit wann dieses Gerät den Schlüssel aus einem Backup benutzt
      areas: cleanAreas(s?.areas),
      dash: TK.cleanDash(s?.dash),
    };
  };
  const cleanPackage = (p) => {
    if (!/^[\w-]{1,64}$/.test(p?.groupId || '') || !/^[\w-]{1,64}$/.test(p?.senderId || '')) return null;
    return {
      id: `${p.groupId}_${p.senderId}`, groupId: p.groupId, senderId: p.senderId,
      senderName: TK.str(p.senderName, 60) || 'Unbenannte Pflegestelle', createdAt: ts(p.createdAt),
      birds: (Array.isArray(p.birds) ? p.birds : []).slice(0, TK.MAX_SHARE).map((b) => {
        const c = TK.cleanBird(b || {});
        c.photoId = null; c.privacy = null; c.demo = false; c.weigh = null;
        const photo = typeof b?.photo === 'string' ? TK.dataURLToBlob(b.photo) && b.photo : null;
        return { ...c, photo };
      }),
      anon: (Array.isArray(p.anon) ? p.anon : []).slice(0, TK.MAX_SHARE).map(TK.cleanAnon).filter(Boolean),
    };
  };
  Object.assign(TK, { cleanSettings, cleanPackage });

  const S = TK.state = { birds: [], tasks: [], groups: [], packages: [], asks: {}, me: '', settings: null, auto: null, persistent: true };
  const urls = new Map(); // photoId -> { thumb, full, fullBlob } Objekt-URLs (full erst bei Bedarf)
  let settingsChain = Promise.resolve();

  const remove = (b) => [
    ['birds', 'delete', b.id],
    ...(b.photoId ? [['photos', 'delete', b.photoId]] : []),
    ...(b.files || []).map((f) => ['files', 'delete', f.id]),
    ['tasks', 'purge', (t) => t.birdId === b.id], // auch, was ein anderer Tab gerade angelegt hat
  ];
  // Freigegebenes in den Gruppen nachziehen
  const changed = () => { TK.touchGroups().catch((e) => console.warn('Abgleich nicht möglich', e)); };

  const readBird = (b) => ({
    ...b, diary: b.diary || [], vaccines: b.vaccines || [], files: b.files || [],
    meds: (b.meds || []).map((m) => ({ times: 1, given: [], ...m })),
    weigh: TK.cleanWeigh(b.weigh), ageClass: TK.cleanAge(b.ageClass), ...(b.privacy && { privacy: TK.cleanPrivacy(b.privacy) }),
  });
  const later = (b) => Math.max(Date.now(), (b?.updatedAt || 0) + 1); // jede Änderung ist am Stand zu erkennen, auch bei verstellter Uhr
  // Kleine Änderungen an einer Taube: Kam ein anderer Tab dazwischen, auf dem neuen Stand noch einmal
  const change = async (id, make) => {
    for (let i = 0; ; i++) {
      const old = await store.fresh(id);
      const [ops, result] = make(old);
      try { await write(ops, new Map([[id, old.updatedAt]])); } catch (e) { if (e.clash && i < 5) continue; throw e; }
      await store.reload();
      changed();
      return result;
    }
  };

  const limits = (b) => { for (const [k, max, what] of TK.LIMITS) if (b[k]?.length > max) throw new Error(`Mehr als ${TK.num(max)} ${what} je Taube sind nicht möglich.`); };

  const store = TK.store = {
    all, get, write, keys,
    // Alles für ein Backup aus einem einzigen Zeitpunkt, egal was dieser oder ein anderer Tab gerade ändert.
    // Fotos und Dateien sind dabei nur Verweise, ihr Inhalt wird erst beim Schreiben gelesen.
    async snapshot() {
      const names = Object.keys(STORES);
      const t = db?.transaction(names);
      const rows = await Promise.all(names.map((s) => (t ? req(t.objectStore(s).getAll()) : [...mem[s].values()])));
      const o = Object.fromEntries(names.map((s, i) => [s, rows[i]]));
      return {
        birds: o.birds.map(readBird), groups: o.groups.map(TK.cleanGroup).filter(Boolean), events: o.events, tasks: o.tasks.map(TK.cleanTask).filter(Boolean),
        settings: o.kv.find((x) => x.k === 'settings') || S.settings,
        photos: new Map(o.photos.map((x) => [x.id, x])), files: new Map(o.files.map((x) => [x.id, x])),
      };
    },
    async init() {
      try { db = await open(); } catch (e) {
        if (e?.unusable) throw e;
        console.warn('IndexedDB nicht verfügbar', e); S.persistent = false;
      }
      await store.reload();
      if (!S.settings.seeded) {
        const settings = { ...S.settings, seeded: true };
        // Wer über eine Einladung kommt, startet ohne Beispiele
        const birds = S.birds.length || location.hash.startsWith('#beitritt') ? [] : TK.demoBirds();
        await write([['kv', 'put', settings], ...birds.map((b) => ['birds', 'put', b])]);
        await store.reload();
      }
      await TK.loadGroups();
      changed();
    },
    async reload() {
      const [birds, settings, tasks] = await Promise.all([all('birds'), get('kv', 'settings'), all('tasks')]);
      S.birds = birds.map(readBird);
      S.tasks = tasks.map(TK.cleanTask).filter(Boolean);
      S.settings = settings || S.settings || DEFAULTS();
      S.settings.privacy = TK.cleanPrivacy(S.settings.privacy);
      S.settings.areas = cleanAreas(S.settings.areas);
      S.settings.dash = TK.cleanDash(S.settings.dash);
      if (!TK.validSecret(S.settings.sk)) { // erster Start oder Vorversion
        S.settings = cleanSettings(S.settings);
        await write([['kv', 'put', S.settings]]);
      }
      S.me = TK.publicKey(S.settings.sk);
      const known = new Set(birds.map((b) => b.photoId).filter(Boolean));
      for (const [id, u] of urls) if (!known.has(id)) { if (u.full) URL.revokeObjectURL(u.full); URL.revokeObjectURL(u.thumb); urls.delete(id); }
      const missing = [...known].filter((id) => !urls.has(id));
      if (missing.length) {
        const loaded = db ? await new Promise((res, rej) => {
          const os = db.transaction('photos').objectStore('photos');
          Promise.all(missing.map((id) => req(os.get(id)))).then(res, rej);
        }) : missing.map((id) => mem.photos.get(id));
        for (const p of loaded) if (p && !urls.has(p.id)) urls.set(p.id, { thumb: URL.createObjectURL(p.thumb), full: null, fullBlob: p.full });
      }
      TK.onStore?.();
    },
    bird: (id) => S.birds.find((b) => b.id === id),
    // Vor jeder Änderung frisch lesen: Ein anderer Tab kann die Taube inzwischen geändert haben.
    async fresh(id) {
      await store.reload();
      const b = store.bird(id);
      if (!b) throw new Error('Diese Taube gibt es nicht mehr.');
      return b;
    },
    nextNr: () => S.birds.reduce((m, b) => Math.max(m, b.nr), 0) + 1,
    photoURL: (b, size = 'thumb') => {
      if (b.photo) return b.photo;
      const u = urls.get(b.photoId);
      if (!u) return null;
      if (size === 'full' && !u.full && u.fullBlob) u.full = URL.createObjectURL(u.fullBlob);
      return u[size] || null;
    },
    // b: vollständiger, frisch gelesener Datensatz (siehe fresh) · photo: undefined = unverändert, null = entfernen, {full, thumb} = neu
    async saveBird(b, photo) {
      const old = store.bird(b.id);
      const ops = [];
      limits(b);
      const bird = TK.cleanBird({ ...b, updatedAt: later(old) });
      // Zurück in Pflege: Die Wiege-Erinnerung beginnt neu, statt Wochen der Abwesenheit als überfällig zu melden
      if (bird.weigh && old && !TK.isHere(old) && TK.isHere(bird)) bird.weigh = { ...bird.weigh, from: TK.today(), skip: '', laterOn: '', laterTo: '' };
      if (photo !== undefined) {
        if (old?.photoId) ops.push(['photos', 'delete', old.photoId]);
        bird.photoId = photo ? TK.uuid() : null;
        if (photo) ops.push(['photos', 'put', { id: bird.photoId, ...photo }]);
      }
      ops.push(['birds', 'put', bird]);
      await write(ops, new Map([[bird.id, old ? b.updatedAt ?? old.updatedAt : null]]));
      // Stadtteile als Vorschlag merken. Ein geänderter, sonst nirgends benutzter war ein Tippfehler und verschwindet wieder.
      const same = (x, y) => x.toLowerCase() === y.toLowerCase();
      const gone = old && !old.demo && old.area && !same(old.area, bird.area) && !S.birds.some((x) => x.id !== bird.id && !x.demo && same(x.area, old.area)) ? old.area : '';
      if (!bird.demo && (gone || (bird.area && !S.settings.areas.some((a) => same(a, bird.area))))) {
        await store.saveSettings((s) => ({ areas: cleanAreas([...(s.areas || []).filter((a) => !gone || !same(a, gone)), bird.area]) }));
      }
      await store.reload();
      changed();
      navigator.storage?.persist?.().catch(() => {}); // schützt vor automatischem Aufräumen
      return bird;
    },
    // Kleine Änderung, die nie an einem anderen Tab scheitert: make(aktueller Stand) → neuer Stand, null = nichts zu tun
    editBird: (id, make) => change(id, (old) => {
      const n = make(old);
      if (!n) return [[], old];
      limits(n);
      const b = TK.cleanBird({ ...n, id, updatedAt: later(old) });
      return [[['birds', 'put', b]], b];
    }),
    // Legt eine Aufgabe an oder ändert sie. make(aktueller Stand oder undefined) → neuer Stand. Lesen und Schreiben sind ein Vorgang:
    // Zwei Tabs oder schnelles Tippen überschreiben sich nicht.
    // Ein Paar [bisherige, neue] teilt die Aufgabe: Beide werden zusammen gespeichert oder keine (siehe TK.taskHandOver).
    async editTask(id, make, newId = TK.uuid()) {
      let task = null; let second = null;
      const known = new Set((await keys('birds')));
      await write([['tasks', 'update', id, (old) => {
        const made = make(old && TK.cleanTask(old));
        if (!made) return undefined;
        const [n, other] = Array.isArray(made) ? made : [made];
        const ready = (t, tid) => {
          const c = TK.cleanTask({ ...t, id: tid, updatedAt: later(old) });
          if (!c) throw new Error('Bitte Titel und Datum angeben.');
          if (c.birdId && c.birdId !== old?.birdId && !known.has(c.birdId)) throw new Error('Diese Taube gibt es nicht mehr.');
          return c;
        };
        if (other) second = ready(other, newId);
        task = ready(n, id);
        return task;
      }], ['tasks', 'update', newId, () => second || undefined]]);
      await store.reload();
      return task;
    },
    async deleteTask(id) { await write([['tasks', 'delete', id]]); await store.reload(); },
    async addFile(birdId, meta, blob) {
      const f = TK.cleanFile(meta);
      const bird = await change(birdId, (old) => {
        if (!f) throw new Error('Ungültige Dateiangaben.');
        if (old.files.length >= TK.MAX_FILES) throw new Error(`Mehr als ${TK.MAX_FILES} Dateien je Taube sind nicht möglich. Bitte zuerst eine alte löschen.`);
        const b = TK.cleanBird({ ...old, files: [...old.files, f], updatedAt: later(old) });
        return [[['files', 'put', { id: f.id, blob }], ['birds', 'put', b]], b];
      });
      navigator.storage?.persist?.().catch(() => {});
      return bird;
    },
    deleteFile: (birdId, fileId) => change(birdId, (old) => {
      const b = TK.cleanBird({ ...old, files: old.files.filter((f) => f.id !== fileId), updatedAt: later(old) });
      return [[['files', 'delete', fileId], ['birds', 'put', b]], b];
    }),
    deleteBird: (id) => change(id, (b) => [remove(b)]),
    // Beispiele, an denen selbst etwas geändert oder ergänzt wurde
    usedDemos: () => S.birds.filter((b) => b.demo && (b.updatedAt !== b.createdAt || S.tasks.some((t) => t.birdId === b.id))).sort((a, b) => a.nr - b.nr),
    // keep: Beispieltauben, die als eigene, private Einträge bleiben
    // shown: Stand, zu dem gefragt wurde { birds: ID → updatedAt, tasks: IDs }. Kam seither etwas dazu, wird nichts gelöscht
    async removeDemo(keep = [], shown = null) {
      await store.reload();
      const demos = S.birds.filter((b) => b.demo);
      const newer = () => Object.assign(new Error('Bei den Beispielen wurde gerade noch etwas eingetragen.'), { clash: true });
      if (shown && demos.some((b) => shown.birds.get(b.id) !== b.updatedAt)) throw newer();
      const gone = (b) => remove(b).map((op) => (shown && op[1] === 'purge' ? [op[0], op[1], (t) => { if (op[2](t) && !shown.tasks.has(t.id)) throw newer(); return op[2](t); }] : op));
      await write(demos.flatMap((b) => (keep.includes(b.id)
        ? [['birds', 'put', TK.cleanBird({ ...b, demo: false, privacy: { ...TK.cleanPrivacy(b.privacy), level: 'privat' }, updatedAt: later(b) })]] : gone(b))),
      new Map(demos.map((b) => [b.id, b.updatedAt])));
      await store.reload();
      changed();
    },
    saveSettings(patch) {
      const p = settingsChain.then(async () => {
        let next; let part;
        await write([['kv', 'update', 'settings', (cur) => { // ein anderer Tab kann sie geändert haben
          const now = { ...S.settings, ...cur };
          part = typeof patch === 'function' ? patch(now) : patch;
          next = { ...now, ...part };
          return next;
        }]]);
        if (next.sk !== S.settings.sk) S.me = TK.publicKey(next.sk); // dort wurde inzwischen ein Backup eingespielt
        S.settings = next;
        if ('privacy' in part || 'memberName' in part) changed();
      });
      settingsChain = p.catch(() => {});
      return p;
    },
  };

  // --- Beispieldaten ---
  TK.demoBirds = () => {
    const t = Date.now();
    const share = (level, extra = {}) => ({ ...TK.cleanPrivacy(null), level, ...extra });
    return [
      {
        nr: 1, name: 'Frieda', status: 'entlassen', situation: 'schlag', intakeDate: TK.daysAgo(74), releaseDate: TK.daysAgo(46), releasePlace: 'Betreuter Taubenschlag, Westpark',
        ageClass: 'adult', ageEst: 'etwa 2 Jahre', plumage: 'gehaemmert', area: 'Altstadt', exact: 'Vor der Glasfassade am Marktplatz',
        tags: ['Anflugtrauma', 'Flügelverletzung'], findings: 'Nach Scheibenanflug benommen, Schwellung am linken Flügel. Kein Bruch im Röntgenbild.',
        meds: [{ name: 'Schmerzmittel', dose: 'laut Tierarztpraxis', from: TK.daysAgo(74), to: TK.daysAgo(69), notes: 'Mit dem Futter gegeben' }],
        traits: 'Kleine weiße Feder über dem rechten Auge', character: 'Ruhig, frisst schnell selbstständig', ring: 'DV-0000-00-000', privacy: share('gruppe'),
      },
      {
        nr: 2, name: 'Pünktchen', status: 'verstorben', situation: 'gestorben', intakeDate: TK.daysAgo(33), deathDate: TK.daysAgo(29), deathReason: 'Fortgeschrittene Trichomonaden-Infektion',
        ageClass: 'jung', ageEst: 'etwa 6 Wochen', plumage: 'gescheckt', area: 'Bahnhofsviertel', tags: ['Trichomonaden', 'Abgemagert'],
        findings: 'Gelbliche Beläge im Rachen, stark untergewichtig, konnte nicht mehr schlucken.',
        meds: [{ name: 'Mittel gegen Trichomonaden', dose: 'laut Tierarztpraxis', from: TK.daysAgo(33), to: TK.daysAgo(29), notes: '' }],
        character: 'Suchte viel Nähe', privacy: share('statistik'),
      },
      {
        nr: 3, name: 'Krümel', status: 'pflege', situation: 'erholung', intakeDate: TK.daysAgo(12), ageClass: 'kueken', ageEst: 'etwa 4 Wochen', plumage: 'blau',
        area: 'Nordstadt', exact: 'Innenhof, unter der Feuertreppe', tags: ['Verschnürung', 'Beinverletzung'],
        findings: 'Haare und Faden um beide Füße, eine Zehe rechts stark geschwollen. Fäden vollständig entfernt.',
        meds: [{ name: 'Wundsalbe', dose: 'laut Tierarztpraxis, einmal täglich dünn', from: TK.daysAgo(12), to: '', notes: 'Füße vorher lauwarm baden' }],
        diary: [
          [12, '18:40', 236, 'hand', '10 ml Aufzuchtbrei', ['breiig', 'gruen'], 'matt', 'Kommt mit verschnürten Füßen, lässt sich gut halten.'], [10, '08:10', 233, 'hand', '15 ml Aufzuchtbrei', ['breiig'], 'ruhig', ''],
          [8, '08:05', 239, 'hand', '15 ml Aufzuchtbrei', ['breiig'], 'ruhig', ''], [6, '08:20', 247, 'hand', 'Aufzuchtbrei und erste Körner', ['normal'], 'munter', 'Pickt zum ersten Mal selbst.'],
          [4, '08:00', 252, 'selbst', '20 g Körner', ['normal'], 'munter', ''], [2, '08:15', 263, 'selbst', '25 g Körner', ['normal'], 'munter', ''], [1, '08:10', 268, 'selbst', '30 g Körner', ['normal'], 'munter', ''],
        ].map(([n, time, weight, feeding, food, droppings, condition, note]) => ({ at: `${TK.daysAgo(n)}T${time}`, weight, feeding, food, droppings, condition, note })),
        traits: 'Noch einzelne gelbe Flaumfedern am Kopf', character: 'Neugierig, pickt an Schnürsenkeln', notes: 'Kontrolle der Zehe vor dem Umzug in die Voliere.', privacy: share('gruppe'),
      },
    ].map((b) => TK.cleanBird({ ...b, id: TK.uuid(), demo: true, createdAt: t, updatedAt: t }));
  };
}
