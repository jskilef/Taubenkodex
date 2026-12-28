// Speicherorte für das automatische Backup: Dropbox, Google Drive, OneDrive oder ein Ordner am Computer.
// Beim Einschalten (TK.FEATURES.autoBackup) in index.html unter connect-src ergänzen:
// https://www.googleapis.com https://api.dropboxapi.com https://content.dropboxapi.com https://login.microsoftonline.com https://graph.microsoft.com https://*.1drv.com https://*.microsoftpersonalcontent.com https://*.sharepoint.com
// Alle bieten dieselben vier Schritte: list, read, write, remove. Anmeldung per Weiterleitung, ohne fremde Skripte.
{
  const S = TK.state;
  class NeedLogin extends Error {}
  TK.NeedLogin = NeedLogin;
  const FILE = /^taubenkodex-[\w-]+\.json$/;
  const home = () => location.origin + location.pathname.replace(/index\.html$/, '');
  TK.cloudHome = home;
  // Anmeldung braucht eine feste https-Adresse und klappt nicht in eingebetteten Vorschauen.
  TK.canCloud = () => self === top && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname));

  const ask = async (url, init) => {
    try { return await fetch(url, init); } catch { throw new Error('Keine Verbindung zum Cloud-Speicher.'); }
  };
  // rec = gespeicherter Zugang { provider, access, until, refresh }; rec.save() hält erneuerte Schlüssel fest
  const renew = async (rec) => {
    const p = PROVIDERS[rec.provider];
    if (!rec.refresh) throw new NeedLogin('Bitte neu verbinden.');
    const r = await ask(p.token, { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rec.refresh, client_id: TK.cloudId(rec.provider), ...(p.refreshScope && { scope: p.scope }) }) });
    if (r.status === 400 || r.status === 401) throw new NeedLogin('Bitte neu verbinden.');
    if (!r.ok) throw new Error(`${p.label} meldet einen Fehler (${r.status}).`);
    take(rec, await r.json());
    await rec.save();
  };
  const take = (rec, t) => {
    if (typeof t.access_token !== 'string') throw new Error('Die Anmeldung hat nicht geklappt.');
    rec.access = t.access_token;
    rec.until = Date.now() + (Number(t.expires_in) || 3600) * 1000 - 60000;
    if (t.refresh_token) rec.refresh = t.refresh_token;
  };
  const call = async (rec, url, init = {}, okay = []) => {
    if (!(rec.until > Date.now())) await renew(rec);
    const go = () => ask(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${rec.access}` } });
    let r = await go();
    if (r.status === 401) { rec.until = 0; await renew(rec); r = await go(); }
    if (r.status === 401) throw new NeedLogin('Bitte neu verbinden.');
    if (r.status === 507 || (r.status === 409 && /insufficient_space/.test(await r.clone().text()))) throw new Error('Der Cloud-Speicher ist voll.');
    if (!r.ok && !okay.includes(r.status)) throw new Error(`${PROVIDERS[rec.provider].label} meldet einen Fehler (${r.status}).`);
    return r;
  };
  const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  const PROVIDERS = TK.PROVIDERS = {
    dropbox: {
      label: 'Dropbox', hint: 'Läuft nach einmaliger Anmeldung dauerhaft von allein',
      auth: 'https://www.dropbox.com/oauth2/authorize', token: 'https://api.dropboxapi.com/oauth2/token',
      params: { token_access_type: 'offline' },
      open: (rec) => {
        const api = (path, body, okay) => call(rec, `https://api.dropboxapi.com/2/files/${path}`, json(body), okay);
        const data = (path, arg, body) => call(rec, `https://content.dropboxapi.com/2/files/${path}`, { method: 'POST', headers: { 'Dropbox-API-Arg': JSON.stringify(arg), ...(body && { 'Content-Type': 'application/octet-stream' }) }, body });
        return {
          async list() {
            const out = []; let r = await (await api('list_folder', { path: '', limit: 2000 })).json();
            for (;;) {
              out.push(...r.entries.filter((e) => e['.tag'] === 'file').map((e) => e.name));
              if (!r.has_more) return out;
              r = await (await api('list_folder/continue', { cursor: r.cursor })).json();
            }
          },
          read: async (name) => (await data('download', { path: `/${name}` })).text(),
          write: (name, text) => data('upload', { path: `/${name}`, mode: 'overwrite', mute: true }, new Blob([text])),
          remove: (name) => api('delete_v2', { path: `/${name}` }, [409]),
        };
      },
    },
    google: {
      label: 'Google Drive', hint: 'Google verlangt ab und zu einen Tipp zum Neuverbinden',
      auth: 'https://accounts.google.com/o/oauth2/v2/auth', scope: 'https://www.googleapis.com/auth/drive.file', implicit: true,
      open: (rec) => {
        const API = 'https://www.googleapis.com/drive/v3/files'; const UP = 'https://www.googleapis.com/upload/drive/v3/files';
        const TYPE = 'application/vnd.google-apps.folder';
        const ids = new Map(); let parent;
        const query = async (q) => {
          const out = []; let pageToken = '';
          do {
            const p = new URLSearchParams({ q: `${q} and trashed=false`, orderBy: 'modifiedTime', pageSize: '1000', fields: 'nextPageToken,files(id,name)', ...(pageToken && { pageToken }) });
            const r = await (await call(rec, `${API}?${p}`)).json();
            out.push(...r.files); pageToken = r.nextPageToken;
          } while (pageToken);
          return out;
        };
        return {
          async list() {
            parent = (await query(`mimeType='${TYPE}' and appProperties has { key='app' and value='taubenkodex' }`))[0]?.id
              || (await (await call(rec, `${API}?fields=id`, json({ name: 'Taubenkodex', mimeType: TYPE, appProperties: { app: 'taubenkodex' } }))).json()).id;
            for (const f of await query(`'${parent}' in parents`)) ids.set(f.name, f.id);
            return [...ids.keys()];
          },
          read: async (name) => (await call(rec, `${API}/${encodeURIComponent(ids.get(name))}?alt=media`)).text(),
          async write(name, text) {
            const id = ids.get(name);
            const start = await call(rec, `${UP}${id ? `/${encodeURIComponent(id)}` : ''}?uploadType=resumable&fields=id`, { ...json(id ? {} : { name, parents: [parent], mimeType: 'application/json' }), method: id ? 'PATCH' : 'POST' });
            const to = start.headers.get('Location');
            if (!to?.startsWith('https://www.googleapis.com/')) throw new Error('Google Drive hat den Upload nicht angenommen.');
            const r = await (await call(rec, to, { method: 'PUT', body: new Blob([text], { type: 'application/json' }) })).json();
            if (r.id) ids.set(name, r.id);
          },
          remove: (name) => call(rec, `${API}/${encodeURIComponent(ids.get(name))}`, { method: 'DELETE' }, [404]),
        };
      },
    },
    onedrive: {
      label: 'OneDrive', hint: 'Microsoft verlangt etwa täglich einen Tipp zum Neuverbinden',
      auth: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
      scope: 'Files.ReadWrite.AppFolder offline_access', refreshScope: true, params: { response_mode: 'query' },
      open: (rec) => {
        const ROOT = 'https://graph.microsoft.com/v1.0/me/drive/special/approot';
        const at = (name) => `${ROOT}:/${encodeURIComponent(name)}`;
        return {
          async list() {
            const out = []; let next = `${ROOT}/children?$top=200`;
            while (next) {
              const r = await (await call(rec, next)).json();
              out.push(...r.value.filter((f) => f.file).map((f) => f.name));
              next = r['@odata.nextLink']?.startsWith('https://graph.microsoft.com/') ? r['@odata.nextLink'] : '';
            }
            return out;
          },
          async read(name) {
            const url = (await (await call(rec, at(name))).json())['@microsoft.graph.downloadUrl'];
            if (!url?.startsWith('https://')) throw new Error('OneDrive hat keinen gültigen Download-Link geliefert.');
            const r = await ask(url); // vorab freigegebene Adresse, ohne Zugangsschlüssel
            if (!r.ok) throw new Error(`OneDrive meldet einen Fehler (${r.status}).`);
            return r.text();
          },
          async write(name, text) {
            const bytes = new TextEncoder().encode(text);
            if (bytes.length <= 4 << 20) {
              await call(rec, `${at(name)}:/content`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: text });
              return;
            }
            const { uploadUrl } = await (await call(rec, `${at(name)}:/createUploadSession`, json({ item: { '@microsoft.graph.conflictBehavior': 'replace' } }))).json();
            if (!uploadUrl?.startsWith('https://')) throw new Error('OneDrive hat den Upload nicht angenommen.');
            const CHUNK = 320 * 1024 * 10; // Vielfaches von 320 KB laut Microsoft Graph
            for (let i = 0; i < bytes.length; i += CHUNK) {
              const part = bytes.subarray(i, i + CHUNK);
              const r = await ask(uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes ${i}-${i + part.length - 1}/${bytes.length}` }, body: part });
              if (!r.ok) throw new Error(`OneDrive meldet einen Fehler (${r.status}).`);
            }
          },
          remove: (name) => call(rec, at(name), { method: 'DELETE' }, [404]),
        };
      },
    },
    ordner: {
      label: 'Ordner auf diesem Computer', hint: 'Auch für iCloud, Nextcloud und andere, die einen Ordner abgleichen',
      open: () => {
        let dir;
        const need = async () => {
          dir ||= (await TK.store.get('kv', 'backup'))?.dir;
          if (!dir || await dir.queryPermission({ mode: 'readwrite' }) !== 'granted') throw new NeedLogin('Bitte den Ordner wieder freigeben.');
          return dir;
        };
        return {
          async list() { const out = []; for await (const e of (await need()).values()) if (e.kind === 'file') out.push(e.name); return out; },
          read: async (name) => (await (await (await need()).getFileHandle(name)).getFile()).text(),
          write: async (name, text) => TK.putFile(await need(), name, text),
          remove: async (name) => (await need()).removeEntry(name),
        };
      },
    },
  };
  TK.cloudId = (p) => TK.CLOUD_IDS[p] || (p === 'google' && S.settings.driveClientId) || '';
  TK.openCloud = (rec) => {
    const d = PROVIDERS[rec.provider].open(rec);
    return { ...d, list: async () => (await d.list()).filter((n) => FILE.test(n)) };
  };

  // --- Anmeldung: Seite wechselt zum Anbieter und kommt mit einem Code (PKCE) bzw. Schlüssel zurück ---
  const b64url = (bytes) => TK.toB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
  TK.cloudLogin = async (provider, back) => {
    const p = PROVIDERS[provider];
    const state = random(); const verifier = random();
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    await TK.store.write([['kv', 'put', { k: 'login', provider, state, verifier, back, at: Date.now() }]]);
    location.assign(`${p.auth}?${new URLSearchParams({
      client_id: TK.cloudId(provider), redirect_uri: home(), state, response_type: p.implicit ? 'token' : 'code',
      ...(p.scope && { scope: p.scope }), ...(!p.implicit && { code_challenge: challenge, code_challenge_method: 'S256' }), ...p.params,
    })}`);
  };
  // Schlüssel sofort aus der Adresszeile nehmen, noch bevor irgendetwas anderes lädt
  let answer = null;
  if (TK.FEATURES.autoBackup) {
    const q = new URLSearchParams(location.search.slice(1)); const f = new URLSearchParams(location.hash.slice(1));
    const x = q.has('state') ? q : f.has('state') ? f : null;
    if (x) { answer = Object.fromEntries(x); history.replaceState(null, '', `${location.pathname}#backup`); }
  }
  // Liefert { provider, back, access, until, refresh } oder null, wenn gerade niemand von einer Anmeldung kommt
  TK.cloudReturn = async () => {
    if (!answer) return null;
    const a = answer; answer = null;
    const wait = await TK.store.get('kv', 'login');
    await TK.store.write([['kv', 'delete', 'login']]);
    if (!wait || wait.state !== a.state || Date.now() - wait.at > 30 * 60000) throw new Error('Die Anmeldung ist abgelaufen. Bitte noch einmal verbinden.');
    if (a.error) throw new Error('Die Anmeldung wurde abgebrochen.');
    const p = PROVIDERS[wait.provider];
    const rec = { provider: wait.provider, back: wait.back };
    if (p.implicit) {
      if (!a.scope?.split(/\s+/).includes(p.scope)) throw new Error('Ohne den Haken bei Google Drive kann die App nichts sichern.');
      take(rec, a);
    } else {
      const r = await ask(p.token, { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code: a.code || '', client_id: TK.cloudId(wait.provider), redirect_uri: home(), code_verifier: wait.verifier }) });
      if (!r.ok) throw new Error(`${p.label} hat die Anmeldung nicht angenommen (${r.status}).`);
      take(rec, await r.json());
    }
    return rec;
  };
}
