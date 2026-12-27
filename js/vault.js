// Backup-Dateien, verschlüsselte Gruppenpakete, Ordner-Abgleich und Google-Drive-Anbindung.
{
  const S = TK.state;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const APP = 'taubenkodex';
  const subtle = () => {
    if (!crypto.subtle) throw new Error('Verschlüsselung braucht eine sichere Verbindung (https).');
    return crypto.subtle;
  };
  const b64url = (bytes) => TK.toB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64url = (s) => TK.fromB64(s.replace(/-/g, '+').replace(/_/g, '/'));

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
  const groupKey = (g) => subtle().importKey('raw', unb64url(g.secret), 'AES-GCM', false, ['encrypt', 'decrypt']);

  const stamp = () => TK.today();
  const slug = (s) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pflegestelle';

  // --- Vollständiges Backup ---
  TK.makeBackup = async (pass) => {
    const photos = {};
    for (const p of await TK.store.all('photos')) {
      photos[p.id] = { full: await TK.blobToDataURL(p.full), thumb: await TK.blobToDataURL(p.thumb) };
    }
    const { k, seeded, ...settings } = S.settings;
    const body = { createdAt: Date.now(), birds: S.birds, photos, settings, groups: S.groups, packages: S.packages };
    const head = { app: APP, kind: 'backup', version: 1 };
    const name = `taubenkodex-backup-${stamp()}.json`;
    if (!pass) return { name, text: JSON.stringify({ ...head, ...body }) };
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iterations = 600000;
    const box = await seal(await passKey(pass, salt, iterations), body, 'backup');
    return { name, text: JSON.stringify({ ...head, enc: { alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iterations, salt: TK.toB64(salt) }, ...box }) };
  };

  TK.parseFile = (text) => {
    let o;
    try { o = JSON.parse(text); } catch { throw new Error('Diese Datei ist kein Taubenkodex-Export.'); }
    if (o?.app !== APP || !['backup', 'paket'].includes(o.kind)) throw new Error('Diese Datei ist kein Taubenkodex-Export.');
    if (o.version !== 1) throw new Error('Diese Datei stammt aus einer neueren Version. Bitte zuerst die App aktualisieren.');
    return o;
  };
  TK.openBackup = async (o, pass) => {
    if (!o.enc) return o;
    const n = Number(o.enc.iterations);
    if (!(n >= 1e5 && n <= 5e6)) throw new Error('Das Backup ist beschädigt.');
    const key = await passKey(pass, TK.fromB64(o.enc.salt), n);
    try { return await unseal(key, o, 'backup'); } catch { throw new Error('Das Passwort passt nicht zu diesem Backup.'); }
  };
  // mode 'merge': je Taube gewinnt der neuere Stand · 'replace': alles Bisherige wird ersetzt
  TK.restoreBackup = async (o, mode) => {
    if (!Array.isArray(o.birds)) throw new Error('Das Backup enthält keine Tauben.');
    const ops = [];
    if (mode === 'replace') for (const s of ['birds', 'photos', 'groups', 'packages']) ops.push([s, 'clear']);
    let n = 0;
    const seen = new Set();
    for (const raw of o.birds) {
      if (!raw || typeof raw !== 'object') continue;
      const b = TK.cleanBird(raw);
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      const mine = mode === 'merge' && TK.store.bird(b.id);
      if (mine && mine.updatedAt >= b.updatedAt) continue;
      if (mine?.photoId) ops.push(['photos', 'delete', mine.photoId]);
      const p = b.photoId && Object.hasOwn(o.photos || {}, b.photoId) ? o.photos[b.photoId] : null;
      const full = TK.dataURLToBlob(p?.full);
      const thumb = TK.dataURLToBlob(p?.thumb) || full;
      b.photoId = full ? TK.uuid() : null;
      if (full) ops.push(['photos', 'put', { id: b.photoId, full, thumb }]);
      ops.push(['birds', 'put', b]);
      n++;
    }
    for (const g of (o.groups || []).map(TK.cleanGroup)) {
      if (g && (mode === 'replace' || !S.groups.some((x) => x.id === g.id))) ops.push(['groups', 'put', g]);
    }
    for (const p of (o.packages || []).map(TK.cleanPackage)) {
      if (p && (mode === 'replace' || !S.packages.some((x) => x.id === p.id && x.createdAt >= p.createdAt))) ops.push(['packages', 'put', p]);
    }
    if (mode === 'replace' && o.settings) ops.push(['kv', 'put', { ...TK.cleanSettings(o.settings), seeded: true }]);
    await TK.store.write(ops);
    await TK.store.reload();
    return n;
  };

  // --- Gruppen: gemeinsames Geheimnis im Einladungscode, Pakete Ende-zu-Ende-verschlüsselt ---
  TK.newGroup = (name) => ({ id: TK.uuid(), name, secret: b64url(crypto.getRandomValues(new Uint8Array(32))), createdAt: Date.now() });
  TK.inviteCode = (g) => `TK1.${b64url(enc.encode(JSON.stringify([g.id, g.name, g.secret])))}`;
  TK.readInvite = (code) => {
    try {
      const m = /TK1\.([\w-]+)/.exec(code);
      const [id, name, secret] = JSON.parse(dec.decode(unb64url(m[1])));
      const g = TK.cleanGroup({ id, name, secret });
      if (g) return g;
    } catch { /* unten */ }
    throw new Error('Dieser Einladungscode ist unvollständig oder ungültig.');
  };

  TK.shareSets = () => {
    const full = []; const anon = [];
    for (const b of S.birds) {
      const p = TK.privacyOf(b, S.settings.privacy);
      if (p.level === 'gruppe') full.push(TK.shareView(b, p)); else if (p.level === 'statistik') anon.push(TK.anonView(b));
    }
    // Neutral sortieren: Die Eingabereihenfolge soll nichts verraten.
    anon.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return { full, anon };
  };
  const wrapPackage = async (g, inner) => JSON.stringify({ app: APP, kind: 'paket', version: 1, groupId: g.id, ...await seal(await groupKey(g), inner, `paket:${g.id}`) });
  TK.makePackage = async (g) => {
    const { full, anon } = TK.shareSets();
    const birds = [];
    for (const { photoId, ...b } of full) {
      const p = photoId && await TK.store.get('photos', photoId);
      birds.push(p ? { ...b, photo: await TK.blobToDataURL(p.thumb) } : b);
    }
    const inner = { senderId: S.settings.memberId, senderName: S.settings.memberName, createdAt: Date.now(), birds, anon };
    return { name: `taubenpaket-${slug(g.name)}-${slug(S.settings.memberName)}-${S.settings.memberId.slice(0, 4)}.json`, text: await wrapPackage(g, inner) };
  };
  // Ergebnis: { pack, state: 'neu' | 'eigen' | 'alt' }
  TK.importPackage = async (o) => {
    const g = S.groups.find((x) => x.id === o.groupId);
    if (!g) throw new Error('Dieses Paket gehört zu einer Gruppe, der du noch nicht beigetreten bist.');
    let inner;
    try { inner = await unseal(await groupKey(g), o, `paket:${g.id}`); } catch { throw new Error('Das Paket ist beschädigt oder passt nicht zum Gruppenschlüssel.'); }
    const pack = TK.cleanPackage({ ...inner, groupId: g.id });
    if (!pack) throw new Error('Das Paket ist unvollständig.');
    if (pack.senderId === S.settings.memberId) return { pack, state: 'eigen' };
    const old = S.packages.find((p) => p.id === pack.id);
    if (old && old.createdAt >= pack.createdAt) return { pack, state: 'alt' };
    await TK.store.write([['packages', 'put', pack]]);
    await TK.store.reload();
    return { pack, state: 'neu' };
  };
  // Beispielpaket zum Ausprobieren, läuft durch denselben Ver- und Entschlüsselungsweg
  TK.demoPackage = async (g) => TK.parseFile(await wrapPackage(g, {
    senderId: 'demo', senderName: 'Pflegestelle Beispiel', createdAt: Date.now(),
    birds: [{ id: TK.uuid(), nr: 14, name: 'Olga', status: 'pflege', intakeDate: TK.daysAgo(20), ageClass: 'adult', plumage: 'rot', area: 'Südstadt', tags: ['PMV'], findings: 'Kopfverdrehen, frisst mit Unterstützung.', traits: 'Rotfahles Gefieder' }],
    anon: [
      { month: TK.daysAgo(60).slice(0, 7), status: 'entlassen', ageClass: 'jung', tags: ['Abgemagert'], careDays: 24 },
      { month: TK.daysAgo(95).slice(0, 7), status: 'entlassen', ageClass: 'adult', tags: ['Verschnürung'], careDays: 11 },
    ],
  }));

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
  const put = async (dir, name, text) => {
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(text);
    await w.close();
  };
  TK.backupToFolder = async (makeFile, pick) => {
    const dir = await folder('backup', pick); // zuerst fragen, solange die Nutzergeste gilt
    const f = await makeFile();
    await put(dir, f.name, f.text);
    return dir.name;
  };
  TK.groupFolderKey = (g) => `g_${g.id}`.replace(/-/g, '').slice(0, 32);
  TK.syncGroupFolder = async (g, pick) => {
    const dir = await folder(TK.groupFolderKey(g), pick);
    const f = await TK.makePackage(g);
    await put(dir, f.name, f.text);
    let fresh = 0;
    for await (const entry of dir.values()) {
      if (entry.kind !== 'file' || entry.name === f.name || !/^taubenpaket-.*\.(json|txt)$/.test(entry.name)) continue;
      try {
        const o = TK.parseFile(await (await entry.getFile()).text());
        if (o.kind === 'paket' && o.groupId === g.id && (await TK.importPackage(o)).state === 'neu') fresh++;
      } catch (e) { console.warn('Übersprungen:', entry.name, e.message); }
    }
    return { dir: dir.name, fresh };
  };

  // --- Google Drive: nur nach Klick, nur mit eigener Client-ID, Rechte nur auf selbst angelegte Dateien ---
  let token = null;
  const loadGis = () => new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) { resolve(); return; }
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = resolve;
    s.onerror = () => { s.remove(); reject(new Error('Google-Anmeldung nicht erreichbar.')); };
    document.head.append(s);
  });
  const driveToken = async () => {
    if (token && token.until > Date.now()) return token.value;
    await loadGis();
    return new Promise((resolve, reject) => {
      google.accounts.oauth2.initTokenClient({
        client_id: S.settings.driveClientId, scope: 'https://www.googleapis.com/auth/drive.file',
        callback: (r) => {
          if (r.error) { reject(new Error('Google-Anmeldung abgelehnt.')); return; }
          token = { value: r.access_token, until: Date.now() + (r.expires_in - 60) * 1000 };
          resolve(token.value);
        },
        error_callback: () => reject(new Error('Google-Anmeldung abgebrochen.')),
      }).requestAccessToken();
    });
  };
  const drive = async (url, init = {}) => {
    const r = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${await driveToken()}` } });
    if (r.status === 401) token = null;
    if (!r.ok) throw new Error(`Google Drive meldet einen Fehler (${r.status}).`);
    return r;
  };
  TK.driveUpload = async (makeFile) => {
    await driveToken();
    const f = await makeFile();
    const start = await drive('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: f.name, mimeType: 'application/json', appProperties: { app: APP } }),
    });
    await drive(start.headers.get('Location'), { method: 'PUT', body: new Blob([f.text], { type: 'application/json' }) });
  };
  TK.driveLatest = async () => {
    const q = new URLSearchParams({ q: `appProperties has { key='app' and value='${APP}' } and trashed=false`, orderBy: 'createdTime desc', pageSize: '1', fields: 'files(id,name)' });
    const { files } = await (await drive(`https://www.googleapis.com/drive/v3/files?${q}`)).json();
    if (!files?.length) throw new Error('In Google Drive liegt noch kein Taubenkodex-Backup.');
    return (await drive(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(files[0].id)}?alt=media`)).text();
  };
}
