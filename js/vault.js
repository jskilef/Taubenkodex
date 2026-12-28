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
    await TK.store.reload(); // auch, was ein anderer Tab gerade eingetragen hat
    const { birds } = S;
    const photoFiles = {};
    const docFiles = {};
    const lines = [];
    let last = null;
    let lastDoc = null;
    for (const id of new Set(birds.map((b) => b.photoId).filter(Boolean))) {
      const p = await TK.store.get('photos', id);
      if (!p) continue;
      lines.push(new Blob(['\n', await TK.photoText(p, lock)]));
      photoFiles[id] = lines.length;
      last = { id, size: p.full.size };
    }
    for (const id of new Set(birds.flatMap((b) => (b.files || []).map((f) => f.id)))) {
      const d = await TK.store.get('files', id);
      if (!d?.blob) continue;
      lines.push(new Blob(['\n', await TK.docText(d, lock)]));
      docFiles[id] = lines.length;
      lastDoc = { id, size: d.blob.size };
    }
    const parts = { birds, photoFiles, ...(Object.keys(docFiles).length && { docFiles }) };
    const data = new Blob([await TK.dataText(parts, lock), ...lines], { type: 'application/json' });
    // Gegenprobe: Als gesichert gilt nur, was sich auch wieder öffnen lässt.
    let ok = false;
    try {
      const o = await TK.openBackup(await TK.readFile(data), lock);
      ok = o.birds.length === birds.length
        && (!last || (TK.dataURLToBlob((await photoOf(o, last.id))?.full)?.size || 0) === last.size)
        && (!lastDoc || (await docBlobOf(o, lastDoc.id))?.size === lastDoc.size);
    } catch (e) { console.warn('Gegenprobe:', e.message); }
    if (!ok) throw new Error('Das Backup ist unvollständig und wurde nicht gespeichert. Bitte noch einmal versuchen.');
    return { name: `taubenkodex-backup-${stamp()}.json`, data };
  };
  // Abgeleiteter Schlüssel für das automatische Backup. Das Passwort selbst wird nicht aufbewahrt.
  TK.makeLock = async (pass) => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iterations = 600000;
    return { id: TK.uuid().slice(0, 8), key: await passKey(pass, salt, iterations), salt: TK.toB64(salt), iterations };
  };
  const wrap = async (kind, body, lock, aad) => {
    const head = { app: APP, kind, version: kind === 'backup' ? 2 : 1 }; // 2: ältere Versionen würden Impfungen, Dateien und Gaben still weglassen
    if (!lock) return JSON.stringify({ ...head, ...body });
    return JSON.stringify({ ...head, enc: { alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iterations: lock.iterations, salt: lock.salt }, ...await seal(lock.key, body, aad) });
  };
  TK.dataText = async (parts, lock) => {
    const { k, seeded, ...settings } = S.settings;
    return wrap('backup', { createdAt: Date.now(), ...parts, settings, groups: S.groups, events: await TK.store.all('events') }, lock, 'backup');
  };
  TK.photoText = async (p, lock) => wrap('foto', { id: p.id, full: await TK.blobToDataURL(p.full), thumb: await TK.blobToDataURL(p.thumb) }, lock, `foto:${p.id}`);
  TK.docText = async (d, lock) => wrap('datei', { id: d.id, type: d.blob.type, data: TK.toB64(new Uint8Array(await d.blob.arrayBuffer())) }, lock, `datei:${d.id}`);

  const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
  const check = (o) => {
    if (o?.app !== APP || !['backup', 'gruppe'].includes(o.kind)) throw new Error('Diese Datei ist kein Taubenkodex-Export.');
    if (o.version !== 1 && !(o.kind === 'backup' && o.version === 2)) throw new Error('Diese Datei stammt aus einer neueren Version. Bitte zuerst die App aktualisieren.');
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
  // mode 'merge': je Taube gewinnt der neuere Stand · 'replace': alles Bisherige wird ersetzt
  TK.restoreBackup = async (o, mode) => {
    if (!Array.isArray(o.birds)) throw new Error('Das Backup enthält keine Tauben.');
    await TK.store.reload();
    const ops = [];
    if (mode === 'replace') for (const s of ['birds', 'photos', 'files', 'groups', 'events']) ops.push([s, 'clear']);
    let n = 0;
    o.missing = 0;
    o.missingFiles = 0;
    o.renumbered = 0;
    const seen = new Set();
    const todo = [];
    for (const raw of o.birds) {
      if (!raw || typeof raw !== 'object') continue;
      const b = TK.cleanBird(raw);
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      const mine = mode === 'merge' && TK.store.bird(b.id);
      if (mine && mine.updatedAt >= b.updatedAt) continue;
      todo.push(b);
    }
    if (mode === 'merge') for (const b of settleNumbers(o, todo)) ops.push(['birds', 'put', b]);
    for (const b of todo) {
      const mine = mode === 'merge' && TK.store.bird(b.id);
      const p = b.photoId ? await photoOf(o, b.photoId) : null;
      const full = await TK.cleanPhoto(TK.dataURLToBlob(p?.full), 1280);
      if (b.photoId && !full) { // fehlt oder ist beschädigt: vorhandenes Foto nicht verlieren
        o.missing++;
        b.photoId = (mine && mine.photoId) || null;
      } else {
        if (mine?.photoId) ops.push(['photos', 'delete', mine.photoId]);
        b.photoId = full ? TK.uuid() : null;
        if (full) ops.push(['photos', 'put', { id: b.photoId, full, thumb: await TK.cleanPhoto(TK.dataURLToBlob(p.thumb), 480) || full }]);
      }
      const mineById = new Map((mine?.files || []).map((f) => [f.id, f]));
      const keepMine = new Set();
      const keptFiles = [];
      for (const f of b.files || []) {
        const rawBlob = await docBlobOf(o, f.id);
        const clean = rawBlob && await TK.cleanDocBlob(rawBlob, f.type);
        if (!clean) {
          o.missingFiles++;
          if (mineById.has(f.id)) { keepMine.add(f.id); keptFiles.push(mineById.get(f.id)); }
        } else {
          const newId = TK.uuid();
          ops.push(['files', 'put', { id: newId, blob: clean.blob }]);
          keptFiles.push({ ...f, id: newId, type: clean.type, size: clean.size });
        }
      }
      for (const oldF of mine?.files || []) if (!keepMine.has(oldF.id)) ops.push(['files', 'delete', oldF.id]);
      b.files = keptFiles;
      ops.push(['birds', 'put', b]);
      n++;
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
    await TK.store.write(ops);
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
    return { full, anon };
  };
  TK.groupFile = async (g) => {
    await TK.touchGroups();
    return {
      name: `taubengruppe-${slug(g.name)}-${slug(S.settings.memberName)}-${S.me.slice(0, 6)}.json`,
      text: JSON.stringify({ app: APP, kind: 'gruppe', version: 1, groupId: g.id, events: TK.groupEvents(g) }),
    };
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
