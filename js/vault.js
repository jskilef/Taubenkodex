// Backup-Dateien, Verschlüsselung, Gruppendateien und Ordner-Abgleich.
{
  const S = TK.state;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const APP = 'taubenkodex';
  const subtle = () => {
    if (!crypto.subtle) throw new Error('Verschlüsselung braucht eine sichere Verbindung (https).');
    return crypto.subtle;
  };

  // --- AES-256-GCM ---
  const seal = async (key, obj, aad) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, enc.encode(JSON.stringify(obj)));
    return { iv: TK.toB64(iv), data: TK.toB64(new Uint8Array(ct)) };
  };
  const unseal = async (key, box, aad) => JSON.parse(dec.decode(await subtle().decrypt(
    { name: 'AES-GCM', iv: TK.fromB64(box.iv), additionalData: enc.encode(aad) }, key, TK.fromB64(box.data))));
  const passKey = async (pass, salt, iterations) => subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    await subtle().importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']),
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

  const stamp = () => TK.today();
  const slug = (s) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pflegestelle';

  // --- Vollständiges Backup ---
  // Erste Zeile: Daten. Danach je Zeile ein Foto oder eine angehängte Datei, photoFiles/docFiles nennen die Zeile.
  // So hängt die Größe nicht an der Höchstlänge eines Textes im Browser, und es liegt nie alles zugleich im Arbeitsspeicher.
  TK.makeBackup = async (pass) => {
    const lock = pass ? await TK.makeLock(pass) : null;
    const snap = await TK.store.snapshot(); // auch, was ein anderer Tab gerade eingetragen hat
    const { birds, settings, groups, events, tasks } = snap;
    const photoFiles = {};
    const docFiles = {};
    const lines = [];
    const lost = []; // was dieses Gerät selbst nicht mehr lesen kann. Das darf nicht alle künftigen Backups verhindern.
    const add = async (index, id, what, usable, text) => {
      let line = null;
      try { line = usable && await text(); } catch (e) { console.warn('Nicht lesbar:', what, e); }
      if (!line) { lost.push(what); return; }
      lines.push(new Blob(['\n', line]));
      index[id] = lines.length;
    };
    for (const b of birds) {
      if (b.photoId) {
        const p = snap.photos.get(b.photoId);
        await add(photoFiles, b.photoId, `Foto von ${TK.birdName(b)}`, p?.full?.size > 0, () => TK.photoText(p, lock));
      }
      for (const f of b.files) {
        const d = snap.files.get(f.id);
        await add(docFiles, f.id, `„${f.name}“ von ${TK.birdName(b)}`, d?.blob?.size > 0 && Object.hasOwn(TK.FILE_TYPES, d.blob.type), () => TK.docText(d, lock));
      }
    }
    const parts = { birds, photoFiles, ...(Object.keys(docFiles).length && { docFiles }), tasks, settings, groups, events };
    const data = new Blob([await TK.dataText(parts, lock), ...lines], { type: 'application/json' });
    // Gegenprobe: Als gesichert gilt nur, was sich auch wieder öffnen lässt.
    let ok = false;
    try {
      const o = await TK.openBackup(await TK.readFile(data), lock);
      const ids = (l, k) => l.map((x) => x[k]).join();
      ok = ids(o.birds, 'id') === ids(birds, 'id') && ids(o.groups, 'id') === ids(groups, 'id') && ids(o.events, 'key') === ids(events, 'key') && JSON.stringify(o.tasks) === JSON.stringify(tasks);
      for (const id of Object.keys(photoFiles)) ok &&= TK.dataURLToBlob((await photoOf(o, id))?.full)?.size === snap.photos.get(id).full.size;
      for (const id of Object.keys(docFiles)) ok &&= (await docBlobOf(o, id))?.size === snap.files.get(id).blob.size;
    } catch (e) { console.warn('Gegenprobe:', e.message); }
    if (!ok) throw new Error('Das Backup ist unvollständig und wurde nicht gespeichert. Bitte noch einmal versuchen.');
    return { name: `taubenkodex-backup-${stamp()}${lost.length ? '-unvollstaendig' : ''}.json`, data, lost };
  };
  // Abgeleiteter Schlüssel für das automatische Backup. Das Passwort selbst wird nicht aufbewahrt.
  TK.makeLock = async (pass) => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iterations = 600000;
    return { id: TK.uuid().slice(0, 8), key: await passKey(pass, salt, iterations), salt: TK.toB64(salt), iterations };
  };
  const wrap = async (kind, body, lock, aad) => {
    const head = { app: APP, kind, version: kind === 'backup' ? 3 : 1 }; // ältere Versionen würden still weglassen: 2 (0.12) Impfungen, Dateien und Gaben, 3 (0.13) Aufgaben, Wiege-Erinnerungen und Übersicht
    if (!lock) return JSON.stringify({ ...head, ...body });
    return JSON.stringify({ ...head, enc: { alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iterations: lock.iterations, salt: lock.salt }, ...await seal(lock.key, body, aad) });
  };
  TK.dataText = async ({ settings: { k, seeded, ...settings }, ...parts }, lock) => {
    return wrap('backup', { createdAt: Date.now(), ...parts, settings }, lock, 'backup');
  };
  TK.photoText = async (p, lock) => wrap('foto', { id: p.id, full: await TK.blobToDataURL(p.full), thumb: await TK.blobToDataURL(p.thumb) }, lock, `foto:${p.id}`);
  TK.docText = async (d, lock) => wrap('datei', { id: d.id, type: d.blob.type, data: TK.toB64(new Uint8Array(await d.blob.arrayBuffer())) }, lock, `datei:${d.id}`);

  const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
  const check = (o) => {
    if (o?.app !== APP || !['backup', 'gruppe'].includes(o.kind)) throw new Error('Diese Datei ist kein Taubenkodex-Export.');
    if (o.version !== 1 && !(o.kind === 'backup' && [2, 3].includes(o.version))) throw new Error('Diese Datei stammt aus einer neueren Version. Bitte zuerst die App aktualisieren.');
    return o;
  };
  TK.parseFile = (text) => check(parse(text));
  // Liest nur die erste Zeile ganz ein, Fotos und Dateien erst bei Bedarf. Dateien bis 0.9.0 bestehen aus einer einzigen Zeile.
  TK.readFile = async (file) => {
    const STEP = 4 << 20;
    const lines = [];
    let from = 0;
    for (let at = 0; at < file.size; at += STEP) {
      const b = new Uint8Array(await file.slice(at, at + STEP).arrayBuffer());
      for (let i = b.indexOf(10); i >= 0; i = b.indexOf(10, i + 1)) { lines.push([from, at + i]); from = at + i + 1; }
    }
    lines.push([from, file.size]);
    const line = (n) => file.slice(...lines[n]).text();
    const o = parse(await line(0)) ?? parse(await file.text()); // zweiter Versuch, falls nachträglich umgebrochen
    return Object.assign(check(o), { fetchPhoto: async (n) => (Number.isInteger(n) && n > 0 && n < lines.length ? line(n) : null) });
  };
  TK.openBackup = async (o, pass) => {
    if (!o.enc) return o;
    const n = Number(o.enc.iterations);
    let salt;
    try { salt = TK.fromB64(o.enc.salt); } catch { /* unten */ }
    if (!(n >= 1e5 && n <= 5e6) || !salt?.length) throw new Error('Das Backup ist beschädigt.');
    const key = pass?.key || await passKey(pass, salt, n); // Passwort oder gespeicherter Schlüssel
    try { return Object.assign(await unseal(key, o, 'backup'), { key, fetchPhoto: o.fetchPhoto }); } catch { throw new Error('Das Passwort passt nicht zu diesem Backup.'); }
  };
  // Fotos liegen in eigenen Zeilen der Datei, bis 0.9.0 in den Daten selbst, beim automatischen Backup einzeln daneben
  const photoOf = async (o, id) => {
    if (Object.hasOwn(o.photos || {}, id)) return o.photos[id];
    const name = Object.hasOwn(o.photoFiles || {}, id) ? o.photoFiles[id] : null;
    const text = name && o.fetchPhoto ? await o.fetchPhoto(name) : null;
    if (!text) return null;
    try {
      const p = JSON.parse(text);
      if (o.key) return p?.enc ? await unseal(o.key, p, `foto:${id}`) : null;
      return p?.enc ? null : p;
    } catch { return null; }
  };
  const docOf = async (o, id) => {
    if (Object.hasOwn(o.files || {}, id)) return o.files[id];
    const name = Object.hasOwn(o.docFiles || {}, id) ? o.docFiles[id] : null;
    const text = name && o.fetchPhoto ? await o.fetchPhoto(name) : null;
    if (!text) return null;
    try {
      const d = JSON.parse(text);
      if (o.key) return d?.enc ? await unseal(o.key, d, `datei:${id}`) : null;
      return d?.enc ? null : d;
    } catch { return null; }
  };
  const docBlobOf = async (o, id) => {
    const d = await docOf(o, id);
    if (!d || typeof d.data !== 'string' || !Object.hasOwn(TK.FILE_TYPES, d.type)) return null;
    try {
      const bytes = TK.fromB64(d.data);
      return bytes.length ? new Blob([bytes], { type: d.type }) : null;
    } catch { return null; }
  };
  // Vergibt beim Zusammenführen doppelte Nummern neu: Vorhandenes behält seine, nur Beispieltauben machen Platz.
  // Gibt die Beispieltauben zurück, die dadurch eine andere Nummer haben.
  const settleNumbers = (o, incoming) => {
    const ids = new Set(incoming.map((b) => b.id));
    const owner = new Map(S.birds.filter((b) => b.nr && !ids.has(b.id)).map((b) => [b.nr, b]));
    let maxNr = 0;
    for (const b of S.birds) if (b.nr > maxNr) maxNr = b.nr;
    for (const b of incoming) if (b.nr > maxNr) maxNr = b.nr;
    let next = maxNr + 1;
    const takeNr = () => {
      if (next < 1e6) return next++;
      for (let n = 1; n < 1e6; n++) if (!owner.has(n)) return n;
      return 0;
    };
    const moved = [];
    for (const b of incoming.filter((x) => x.nr)) {
      const other = owner.get(b.nr);
      if (other?.demo && !b.demo) { const n = { ...other, nr: takeNr() }; if (n.nr) owner.set(n.nr, n); moved.push(n); } else if (other) { b.nr = takeNr(); o.renumbered++; }
      if (b.nr) owner.set(b.nr, b);
    }
    return moved.filter((b) => !ids.has(b.id));
  };
  // Angaben zur selben Datei auf zwei Geräten. Bis 0.12.0 bekam sie bei jedem Einspielen eine neue ID, der Zeitpunkt des Anhängens blieb.
  const sameFile = (list, f) => {
    const hit = list.find((x) => x.id === f.id);
    if (hit) return hit;
    const near = list.filter((x) => x.addedAt === f.addedAt && x.type === f.type);
    return near.length === 1 ? near[0] : near.find((x) => x.name === f.name);
  };
  // mode 'merge': je Taube gewinnt der neuere Stand · 'replace': alles Bisherige wird ersetzt
  // Fehlen im Backup Fotos oder Dateien, entscheidet ask (nichts ist bis dahin geändert). Rückgabe null: nicht eingespielt.
  // Ohne ask gilt: zusammenführen ja, denn Vorhandenes bleibt dabei erhalten, ersetzen nein.
  TK.restoreBackup = async (o, mode, ask = () => mode === 'merge') => {
    if (!Array.isArray(o.birds)) throw new Error('Das Backup enthält keine Tauben.');
    await TK.store.reload();
    const ops = [];
    if (mode === 'replace') for (const s of ['birds', 'photos', 'files', 'groups', 'events', 'tasks']) ops.push([s, 'clear']);
    let n = 0;
    o.missing = 0;
    o.missingFiles = 0;
    o.renumbered = 0;
    const seen = new Set();
    const todo = [];
    const base = new Map(); // Stand, auf dem das Zusammenführen aufbaut
    const [havePhotos, haveFiles] = (await Promise.all(['photos', 'files'].map(TK.store.keys))).map((l) => new Set(l));
    const taken = new Set(mode === 'merge' ? haveFiles : []);
    const newFileId = (id) => { const r = taken.has(id) ? TK.uuid() : id; taken.add(r); return r; };
    const readPhoto = async (id) => {
      const p = await photoOf(o, id);
      const full = await TK.cleanPhoto(TK.dataURLToBlob(p?.full), 1280);
      return full && { full, thumb: await TK.cleanPhoto(TK.dataURLToBlob(p.thumb), 480) || full };
    };
    const readDoc = async (f) => { const raw = await docBlobOf(o, f.id); return raw && TK.cleanDocBlob(raw, f.type); };
    // Die Taube ist hier schon auf diesem oder einem neueren Stand: nur ergänzen, was ihr an Fotos und Dateien fehlt.
    const repair = async (mine, b) => {
      const same = mine.updatedAt === b.updatedAt;
      const next = { ...mine, files: [...mine.files] };
      const before = ops.length;
      const noPhoto = mine.photoId ? !havePhotos.has(mine.photoId) && (same || mine.photoId === b.photoId) : same;
      const photo = b.photoId && noPhoto && await readPhoto(b.photoId);
      if (photo) { next.photoId = TK.uuid(); ops.push(['photos', 'put', { id: next.photoId, ...photo }]); }
      for (const f of b.files) {
        const m = sameFile(mine.files, f);
        if (m ? haveFiles.has(m.id) : !same) continue;
        const doc = await readDoc(f);
        if (!doc) continue;
        const id = m?.id || newFileId(f.id);
        ops.push(['files', 'put', { id, blob: doc.blob }]);
        const n = { ...(m || f), id, type: doc.type, size: doc.size };
        if (m) next.files[mine.files.indexOf(m)] = n; else next.files.push(n);
      }
      if (ops.length === before) return;
      base.set(mine.id, mine.updatedAt);
      ops.push(['birds', 'put', TK.cleanBird(next)]);
      n++;
    };
    for (const raw of o.birds) {
      if (!raw || typeof raw !== 'object') continue;
      const b = TK.cleanBird(raw);
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      const mine = mode === 'merge' && TK.store.bird(b.id);
      if (mine && mine.updatedAt >= b.updatedAt) { await repair(mine, b); continue; }
      todo.push(b);
      if (mode === 'merge') base.set(b.id, mine ? mine.updatedAt : null);
    }
    if (mode === 'merge') for (const b of settleNumbers(o, todo)) { ops.push(['birds', 'put', b]); base.set(b.id, b.updatedAt); }
    for (const b of todo) {
      const gaps = o.missing + o.missingFiles;
      const mine = mode === 'merge' && TK.store.bird(b.id);
      const photo = b.photoId ? await readPhoto(b.photoId) : null;
      if (b.photoId && !photo) { // fehlt oder ist beschädigt: vorhandenes Foto nicht verlieren
        o.missing++;
        b.photoId = mine?.photoId || (mode === 'merge' && havePhotos.has(b.photoId) ? null : b.photoId); // der Verweis bleibt, so lässt sich das Foto später ergänzen
      } else {
        if (mine?.photoId) ops.push(['photos', 'delete', mine.photoId]);
        b.photoId = photo ? TK.uuid() : null;
        if (photo) ops.push(['photos', 'put', { id: b.photoId, ...photo }]);
      }
      const keepMine = new Set();
      const keptFiles = [];
      for (const f of b.files || []) {
        const m = sameFile((mine?.files || []).filter((x) => !keepMine.has(x.id)), f);
        const doc = await readDoc(f);
        if (!doc) {
          o.missingFiles++;
          const id = m?.id || newFileId(f.id);
          keepMine.add(id);
          keptFiles.push({ ...f, id, ...(m && { type: m.type, size: m.size }) }); // auch ohne Inhalt: Man sieht, was fehlt, und kann es ergänzen oder löschen
        } else {
          const id = m?.id || newFileId(f.id);
          keepMine.add(id);
          ops.push(['files', 'put', { id, blob: doc.blob }]);
          keptFiles.push({ ...f, id, type: doc.type, size: doc.size });
        }
      }
      for (const oldF of mine?.files || []) if (!keepMine.has(oldF.id)) ops.push(['files', 'delete', oldF.id]);
      b.files = keptFiles;
      if (o.missing + o.missingFiles > gaps) b.updatedAt = Math.max(1, b.updatedAt - 1); // gilt als etwas älter: Das vollständige Backup ergänzt später den Rest
      ops.push(['birds', 'put', b]);
      n++;
    }
    // Aufgaben: Beim Zusammenführen bleibt je Termin die spätere Änderung, kein Häkchen geht verloren. Backups bis 0.12 enthalten keine.
    o.tasksChanged = 0;
    const birdIds = new Set([...seen, ...(mode === 'merge' ? S.birds.map((b) => b.id) : [])]);
    const taskIds = new Set();
    for (const raw of Array.isArray(o.tasks) ? o.tasks.slice(0, 20000) : []) {
      const t = TK.cleanTask(raw);
      if (!t || taskIds.has(t.id)) continue;
      taskIds.add(t.id);
      if (t.birdId && !birdIds.has(t.birdId)) t.birdId = '';
      ops.push(['tasks', 'update', t.id, (old) => {
        const n = TK.mergeTask(old && TK.cleanTask(old), t);
        if (old && JSON.stringify(n) === JSON.stringify(TK.cleanTask(old))) return undefined;
        o.tasksChanged++;
        return n;
      }]);
    }
    // Gruppen hängen am Geräteschlüssel und kommen deshalb nur beim vollständigen Ersetzen mit.
    if (mode === 'replace') {
      const groups = (Array.isArray(o.groups) ? o.groups : []).map(TK.cleanGroup).filter(Boolean);
      const keepKeys = new Set(groups.map(TK.groupFolderKey));
      for (const row of await TK.store.all('kv')) if (typeof row?.k === 'string' && row.k.startsWith('g_') && !keepKeys.has(row.k)) ops.push(['kv', 'delete', row.k]);
      ops.push(...groups.map((g) => ['groups', 'put', g]));
      const rows = (Array.isArray(o.events) ? o.events : []).map((r) => TK.cleanEventRow(r, groups)).filter(Boolean);
      ops.push(...rows.map((r) => ['events', 'put', r]));
      if (o.settings) ops.push(['kv', 'put', { ...TK.cleanSettings(o.settings), seeded: true, since: Date.now() }]);
    }
    if (o.missing + o.missingFiles && !await ask(o)) return null;
    await TK.store.write(ops, base);
    await TK.store.reload();
    if (mode === 'replace') { TK.clearGroupCaches(); await TK.loadGroups(); }
    await TK.touchGroups();
    return n;
  };

  // --- Gruppen ohne automatischen Abgleich: dieselben verschlüsselten Ereignisse als Datei ---
  TK.shareSets = () => {
    const full = []; const anon = [];
    for (const b of S.birds.filter((x) => !x.demo)) { // Beispieltauben verlassen das Gerät nie
      const p = TK.privacyOf(b, S.settings.privacy);
      if (p.level === 'gruppe') full.push(TK.shareView(b, p)); else if (p.level === 'statistik') anon.push(TK.anonView(b));
    }
    // Neutral sortieren: Die Eingabereihenfolge soll nichts verraten.
    anon.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    // Über der Obergrenze zählen überall dieselben, nämlich die zuletzt aufgenommenen. anon beginnt mit dem Aufnahmemonat.
    const over = Math.max(0, full.length + anon.length - TK.MAX_SHARE);
    const old = Math.min(over, anon.length);
    if (over > old) full.sort((a, b) => a.intakeDate.localeCompare(b.intakeDate));
    return { full: full.slice(over - old), anon: anon.slice(old), over };
  };
  TK.groupFile = async (g) => {
    await TK.touchGroups();
    return {
      name: `taubengruppe-${slug(g.name)}-${slug(S.settings.memberName)}-${S.me.slice(0, 6)}.json`,
      text: JSON.stringify({ app: APP, kind: 'gruppe', version: 1, groupId: g.id, events: TK.groupEvents(g) }),
    };
  };
  // Abmeldung für Gruppen, die sie nicht über einen Server bekommen. Ist ein Ordner verbunden, landet sie dort statt der Zahlen.
  TK.saveGoodbye = async (g, events) => {
    const name = `taubengruppe-${slug(g.name)}-${slug(S.settings.memberName)}-${S.me.slice(0, 6)}.json`;
    const text = JSON.stringify({ app: APP, kind: 'gruppe', version: 1, groupId: g.id, events });
    const key = TK.groupFolderKey(g);
    if (await TK.folderName(key)) { await put(await folder(key), name, text); return true; }
    if (TK.canShareFiles()) return TK.shareFile(name, text);
    await TK.saveFile(name, text);
    return true;
  };
  TK.importGroupFile = async (o) => {
    const g = S.groups.find((x) => x.id === o.groupId);
    if (!g) throw new Error('Diese Datei gehört zu einer Gruppe, der du noch nicht beigetreten bist.');
    let any = false;
    // Zweimal: Neue Mitglieder aus der Liste gelten erst danach als bekannt.
    for (let i = 0; i < 2; i++) any = (await TK.receive(g.id, Array.isArray(o.events) ? o.events.slice(0, 20000) : [])).any || any;
    return { g, any };
  };

  // --- Ordner (z. B. der synchronisierte Ordner von Drive, Dropbox, OneDrive, iCloud, Nextcloud) ---
  TK.canFolder = () => typeof window.showDirectoryPicker === 'function' && window.self === window.top;
  const folder = async (key, pick) => {
    let dir = (await TK.store.get('kv', key))?.dir;
    if (pick || !dir) {
      dir = await window.showDirectoryPicker({ id: key.slice(0, 32), mode: 'readwrite' });
      await TK.store.write([['kv', 'put', { k: key, dir }]]);
    }
    const o = { mode: 'readwrite' };
    if (await dir.queryPermission(o) !== 'granted' && await dir.requestPermission(o) !== 'granted') throw new Error('Kein Zugriff auf den Ordner.');
    return dir;
  };
  TK.folderName = async (key) => (await TK.store.get('kv', key))?.dir?.name || '';
  TK.pickBackupFolder = () => folder('backup', true);
  const put = TK.putFile = async (dir, name, text) => {
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(text);
    await w.close();
  };
  TK.groupFolderKey = (g) => `g_${g.id}`.replace(/-/g, '').slice(0, 32);
  TK.syncGroupFolder = async (g, pick) => {
    const dir = await folder(TK.groupFolderKey(g), pick);
    const f = await TK.groupFile(g);
    await put(dir, f.name, f.text);
    let fresh = 0;
    for await (const entry of dir.values()) {
      if (entry.kind !== 'file' || entry.name === f.name || !/^taubengruppe-.*\.(json|txt)$/.test(entry.name)) continue;
      try {
        const o = TK.parseFile(await (await entry.getFile()).text());
        if (o.kind === 'gruppe' && o.groupId === g.id && (await TK.importGroupFile(o)).any) fresh++;
      } catch (e) { console.warn('Übersprungen:', entry.name, e.message); }
    }
    return { dir: dir.name, fresh };
  };
}
