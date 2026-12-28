// Gruppen: signierte Mitgliederliste, Admin-Rechte, Schlüsselwechsel und verschlüsselte Ereignisse.
// Transportneutral: Dieselben Ereignisse gehen über Relays (relay.js), Dateien oder Ordner (vault.js).
//
// Vertrauensmodell
// - Jedes Gerät hat ein Schlüsselpaar. Alles, was es verschickt, ist damit signiert.
// - Die Gruppe ist eine Kette signierter Schritte (Gründung, Aufnahme, Ausschluss, Rolle, Name).
//   Ihre Kennung ist der Hash der Gründung, daher kann niemand eine falsche Kette unterschieben.
// - Ein Ausschluss erzeugt einen neuen Gruppenschlüssel, den nur die Verbliebenen erhalten.
{
  const S = TK.state;
  const N = noble;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const DAY = 86400;
  const KIND = 30078; // Nostr NIP-78: App-Daten, je Absender und d-Kennung gilt nur das neueste Ereignis
  const MAX_CONTENT = 57000; // viele Relays nehmen höchstens 64 KB je Nachricht an
  const hex = N.bytesToHex;
  const HEX64 = /^[0-9a-f]{64}$/;
  const B43 = /^[\w-]{43}$/;
  const b64url = (b) => TK.toB64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64url = (s) => TK.fromB64(s.replace(/-/g, '+').replace(/_/g, '/'));
  const hash = (s) => N.sha256(enc.encode(s));
  const mac = (key, label) => N.hmac(N.sha256, typeof key === 'string' ? enc.encode(key) : key, enc.encode(label));
  const now = () => Math.floor(Date.now() / 1000);
  const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

  TK.newSecret = () => hex(N.schnorr.utils.randomSecretKey());
  TK.validSecret = (s) => HEX64.test(s || '') && N.secp256k1.utils.isValidSecretKey(N.hexToBytes(s));
  TK.publicKey = (sk) => hex(N.schnorr.getPublicKey(N.hexToBytes(sk)));

  // --- AES-256-GCM, kompakt als Base64(iv + Daten) ---
  const aesKey = (raw) => {
    if (!crypto.subtle) throw new Error('Gruppen brauchen eine sichere Verbindung (https).');
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  };
  const seal = async (raw, bytes, aad) => {
    const iv = rand(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, await aesKey(raw), bytes));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv); out.set(ct, 12);
    return TK.toB64(out);
  };
  const open = async (raw, b64, aad) => {
    const b = TK.fromB64(b64);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: enc.encode(aad) }, await aesKey(raw), b.subarray(12)));
  };
  const sealJSON = (raw, obj, aad) => seal(raw, enc.encode(JSON.stringify(obj)), aad);
  const openJSON = async (raw, b64, aad) => JSON.parse(dec.decode(await open(raw, b64, aad)));

  // --- Kette der Gruppenschritte ---
  const opHash = (op) => b64url(hash(op.d));
  const signOp = (sk, body, plain) => {
    const d = plain ? body : JSON.stringify(body);
    return { d, s: b64url(N.schnorr.sign(hash(d), N.hexToBytes(sk))) };
  };
  const okCache = new Map();
  const verifyOp = (op, by) => {
    const k = `${op.s}${by}${op.d}`;
    if (okCache.has(k)) return true;
    let ok = false;
    try { ok = N.schnorr.verify(unb64url(op.s), hash(op.d), N.hexToBytes(by)); } catch { /* ungültig */ }
    if (ok) {
      if (okCache.size > 10000) okCache.clear();
      okCache.set(k, true);
    }
    return ok;
  };
  const pkCache = new Set();
  const validPubKey = (pk) => {
    if (!HEX64.test(pk || '')) return false;
    if (pkCache.has(pk)) return true;
    try {
      N.secp256k1.Point.fromHex(`02${pk}`);
      if (pkCache.size > 10000) pkCache.clear();
      pkCache.add(pk);
      return true;
    } catch { return false; }
  };
  const ts = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  // Unterschriebene Austrittserklärung: Damit darf jede Admin-Person jemanden austragen, auch Ranghöhere.
  // Sie gilt nur für die laufende Mitgliedschaft (since = Schritt der Aufnahme), nicht nach einem späteren Wiedereintritt.
  const exitText = (st, pk) => `austritt|${st.id}|${st.since.get(pk)}`;
  const validExit = (st, pk, s) => typeof s === 'string' && st.members.has(pk) && verifyOp({ d: exitText(st, pk), s }, pk);
  // Wendet einen Schritt an oder gibt null zurück, wenn die Rechte fehlen.
  // Rangfolge der Admins: Gründer:in zuerst, dann in der Reihenfolge der Ernennung. Nur Ranghöhere dürfen Admins entfernen.
  const apply = (st, op) => {
    let o;
    try { o = JSON.parse(op.d); } catch { return null; }
    if (!o || typeof o !== 'object' || !HEX64.test(o.b || '') || !verifyOp(op, o.b)) return null;
    const h = opHash(op);
    const name = TK.str(o.n, 60);
    if (!st) {
      if (o.t !== 'gruendung' || !name) return null;
      const keyId = h.slice(0, 16);
      return { id: h, name, members: new Map([[o.b, TK.str(o.m, 60)]]), founder: o.b, since: new Map([[o.b, h]]), admins: [o.b], removed: new Set(), keyId, pastKeys: new Set([keyId]), tip: h, len: 1 };
    }
    if (o.p !== st.tip || !st.admins.includes(o.b)) return null;
    const n = { ...st, members: new Map(st.members), since: new Map(st.since), admins: [...st.admins], removed: new Set(st.removed), pastKeys: new Set(st.pastKeys), tip: h, len: st.len + 1 };
    const rank = (pk) => { const i = st.admins.indexOf(pk); return i < 0 ? Infinity : i; };
    const outranks = rank(o.b) < rank(o.m);
    if (o.t === 'name') { if (!name) return null; n.name = name; return n; }
    if (!validPubKey(o.m)) return null;
    if (o.t === 'aufnahme') {
      if (st.members.has(o.m)) return null;
      n.members.set(o.m, name); n.since.set(o.m, h); n.removed.delete(o.m);
      return n;
    }
    if (!st.members.has(o.m)) return null;
    if (o.t === 'ausschluss') {
      if (!outranks && !validExit(st, o.m, o.a)) return null;
      n.members.delete(o.m); n.since.delete(o.m); n.admins = n.admins.filter((x) => x !== o.m); n.removed.add(o.m);
      n.keyId = h.slice(0, 16); // ab hier gilt ein neuer Schlüssel
      n.pastKeys.add(n.keyId);
      return n;
    }
    if (o.t === 'admin') { if (st.admins.includes(o.m)) return null; n.admins.push(o.m); return n; }
    if (o.t === 'kein-admin') { if (!outranks || !st.admins.includes(o.m)) return null; n.admins = n.admins.filter((x) => x !== o.m); return n; }
    return null;
  };
  const replay = (log) => {
    if (!Array.isArray(log) || log.length > MAX_STEPS) return null;
    let st = null;
    for (const op of log) { st = apply(st, op); if (!st) return null; }
    return st;
  };
  // Haben zwei Admins gleichzeitig gehandelt, gewinnt der Zweig mit dem ranghöchsten Beteiligten. So kann
  // jemand mit entzogenen Rechten die Entscheidung nicht durch einen älteren Seitenzweig rückgängig machen.
  const better = (a, b) => {
    let i = 0;
    while (i < a.length && i < b.length && a[i].d === b[i].d) i++;
    if (i === b.length) return a;
    if (i === a.length) return b;
    const { admins } = replay(a.slice(0, i));
    const best = (l) => Math.min(...l.slice(i).map((op) => { const r = admins.indexOf(JSON.parse(op.d).b); return r < 0 ? Infinity : r; }));
    const ra = best(a); const rb = best(b);
    if (ra !== rb) return ra < rb ? a : b;
    if (a.length !== b.length) return a.length > b.length ? a : b;
    return opHash(a[i]) < opHash(b[i]) ? a : b;
  };
  const stateCache = new Map();
  TK.groupState = (g) => {
    if (!g.log.length) return null;
    const k = opHash(g.log.at(-1));
    if (!stateCache.has(k)) {
      if (stateCache.size > 500) stateCache.clear();
      stateCache.set(k, replay(g.log));
    }
    return stateCache.get(k);
  };

  TK.cleanGroup = (g) => {
    if (!g || !B43.test(g.id || '')) return null;
    const log = Array.isArray(g.log) ? g.log.filter((o) => typeof o?.d === 'string' && typeof o?.s === 'string').map(({ d, s }) => ({ d, s })) : [];
    const st = log.length ? replay(log) : null;
    if (g.status === 'aktiv' && !B43.test(g.keys?.[st?.keyId] || '')) return null;
    if (log.length ? st?.id !== g.id : !/^[\w-]{22}$/.test(g.invite || '')) return null;
    return {
      id: g.id, name: TK.str(g.name, 60) || 'Gruppe', log,
      keys: Object.fromEntries(Object.entries(g.keys || {}).filter(([k, v]) => /^[\w-]{16}$/.test(k) && B43.test(v))),
      invite: log.length ? '' : g.invite,
      status: ['aktiv', 'wartet', 'draussen'].includes(g.status) ? g.status : 'wartet',
      relays: TK.cleanRelays(g.relays), auto: g.auto !== false, createdAt: ts(g.createdAt) || Date.now(),
      declined: Array.isArray(g.declined) ? g.declined.filter((x) => HEX64.test(x)) : [],
      demoSk: TK.validSecret(g.demoSk) ? g.demoSk : '',
      // Zeitpunkte und Schlüsselkennung der neuesten Liste und eines Ausschlusses, damit veraltete Listen nichts umwerfen
      listAt: ts(g.listAt), outAt: ts(g.outAt), outBy: HEX64.test(g.outBy || '') ? g.outBy : '', outKey: /^[\w-]{16}$/.test(g.outKey || '') ? g.outKey : '',
    };
  };

  // --- Kennungen, die Außenstehenden nichts verraten ---
  const topic = (g) => hex(mac(g.id, 'thema'));
  const dTag = (g, what) => hex(mac(g.id, what)).slice(0, 40);
  const inviteSecret = (g) => {
    const st = TK.groupState(g);
    const key = st && g.keys[st.keyId];
    return key ? b64url(mac(unb64url(key), 'einladung').subarray(0, 16)) : g.invite;
  };
  // Passt eine Mitgliederliste nicht in ein Ereignis, geht sie in Teilen hinaus, jeder unter eigener Kennung:
  // liste.<Prüfsumme des Ganzen>.<Nummer>.<Anzahl>.<Stück>
  const PAGE = /^liste\.([\w-]{16})\.(\d{1,2})\.(\d{1,2})\.(.*)$/s;
  const MAX_PAGES = 99;
  const MAX_STEPS = 5000; // passt auch mit langen Namen sicher in MAX_PAGES
  const tagCache = new Map();
  const listTags = (g) => {
    if (!tagCache.has(g.id)) tagCache.set(g.id, Array.from({ length: MAX_PAGES }, (_, i) => dTag(g, i ? `liste|${i}` : 'liste')));
    return tagCache.get(g.id);
  };
  const isList = (g, e) => listTags(g).includes(tag(e, 'd'));
  const checksum = (s) => b64url(hash(s)).slice(0, 16);
  const split = (s) => {
    if (s.length <= MAX_CONTENT) return [s];
    const size = MAX_CONTENT - 40;
    const n = Math.ceil(s.length / size);
    if (n > MAX_PAGES) { console.warn('Mitgliederliste zu groß für den Abgleich'); return []; }
    return Array.from({ length: n }, (_, i) => `liste.${checksum(s)}.${i}.${n}.${s.slice(i * size, (i + 1) * size)}`);
  };
  const askTopic = (secret) => hex(mac(unb64url(secret), 'anfragen'));
  TK.groupTopics = (g) => {
    const s = inviteSecret(g);
    return [topic(g), ...(s ? [askTopic(s)] : [])];
  };

  // --- Signierte Ereignisse im Nostr-Format (NIP-01) ---
  const eventId = (e) => hex(hash(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content])));
  const tag = (e, name) => e.tags.find((t) => Array.isArray(t) && t[0] === name)?.[1];
  const makeEvent = (sk, t, d, content, after = 0, back = 0) => {
    const at = Math.max(now() - back, after + 1);
    const e = { pubkey: TK.publicKey(sk), created_at: at, kind: KIND, tags: [['d', d], ['t', t], ['expiration', String(at + 90 * DAY)]], content };
    e.id = eventId(e);
    e.sig = hex(N.schnorr.sign(N.hexToBytes(e.id), N.hexToBytes(sk)));
    return e;
  };
  const SKEW = 3600; // so weit darf die Uhr eines anderen Geräts vorgehen (oder die eigene nach)
  const validEvent = (e) => {
    try {
      return e.kind === KIND && HEX64.test(e.pubkey) && HEX64.test(e.id) && Number.isInteger(e.created_at) && e.created_at > 0 && e.created_at <= now() + SKEW &&
        typeof e.content === 'string' && e.content.length <= 65536 && Array.isArray(e.tags) && e.tags.length < 10 &&
        e.tags.every((t) => Array.isArray(t) && t.every((x) => typeof x === 'string')) && /^[0-9a-f]{40}$/.test(tag(e, 'd') || '') &&
        eventId(e) === e.id && N.schnorr.verify(N.hexToBytes(e.sig), N.hexToBytes(e.id), N.hexToBytes(e.pubkey));
    } catch { return false; }
  };
  TK.validEvent = validEvent;
  const rowKey = (g, e) => `${g.id}|${e.pubkey}|${tag(e, 'd')}`;
  const rows = new Map(); // key -> { key, gid, ev, h? }
  const opened = new Map(); // Ereignis-ID -> entschlüsselter Inhalt oder null
  const rowsOf = (g) => [...rows.values()].filter((r) => r.gid === g.id);
  const keep = async (list) => {
    for (const r of list) rows.set(r.key, r);
    await TK.store.write(list.map((r) => ['events', 'put', r]));
  };
  TK.groupEvents = (g) => rowsOf(g).map((r) => r.ev);
  TK.ownEvents = (g) => rowsOf(g).filter((r) => r.ev.pubkey === S.me).map((r) => r.ev);

  // --- Mitgliederliste ver- und entpacken: ein Schlüsselfach je Mitglied ---
  const slotKeys = (sk, pk, g, keyId) => {
    const shared = N.secp256k1.getSharedSecret(N.hexToBytes(sk), N.hexToBytes(`02${pk}`)).subarray(1, 33);
    return { id: hex(mac(shared, `fach|${g.id}|${keyId}`)).slice(0, 16), key: mac(shared, `schluessel|${g.id}|${keyId}`) };
  };
  const packState = async (g, sk) => {
    const st = TK.groupState(g);
    const raw = unb64url(g.keys[st.keyId]);
    const slots = {};
    for (const pk of st.members.keys()) {
      try {
        const s = slotKeys(sk, pk, g, st.keyId);
        slots[s.id] = await seal(s.key, raw, st.keyId);
      } catch { /* ungültiger Schlüssel übersprungen */ }
    }
    return JSON.stringify({ k: st.keyId, slots, box: await sealJSON(raw, g.log, `liste|${g.id}`) });
  };
  // Ergebnis: { log, keyId, key, named } | 'kein-fach' | null. named: Die Liste hat ein Fach für mich.
  // Ohne Fach, aber mit bekanntem Schlüssel lässt sie sich trotzdem lesen: So erfährt auch, wer auf einem unterlegenen Zweig
  // aufgenommen wurde, dass die Aufnahme nicht gilt.
  const unpackState = async (g, ev) => {
    let c;
    try { c = JSON.parse(ev.content); } catch { return null; }
    if (!c || !/^[\w-]{16}$/.test(c.k || '')) return null;
    const s = slotKeys(S.settings.sk, ev.pubkey, g, c.k);
    let key = g.keys[c.k];
    const named = typeof c.slots?.[s.id] === 'string';
    if (!named && !key) return 'kein-fach';
    try {
      if (!key) key = b64url(await open(s.key, c.slots[s.id], c.k));
      const log = await openJSON(unb64url(key), c.box, `liste|${g.id}`);
      const st = Array.isArray(log) && log.every((o) => typeof o?.d === 'string' && typeof o?.s === 'string') ? replay(log) : null;
      if (st?.id !== g.id || !st.admins.includes(ev.pubkey) || st.keyId !== c.k) return null;
      return { log: log.map(({ d, s: sig }) => ({ d, s: sig })), keyId: c.k, key, named };
    } catch { return null; }
  };

  // Eigene Liste als [Kennung, Eintrag]. Alle Teile stammen aus demselben Guss: Ist einer veraltet, wird neu gepackt.
  const listParts = async (g, st) => {
    const mine = rowsOf(g).filter((r) => r.ev.pubkey === S.me && r.ev.content && isList(g, r.ev));
    const n = Number(PAGE.exec(mine[0]?.ev.content || '')?.[3] || 1);
    if (mine.length === n && mine.every((r) => r.h === st.tip && r.ev.created_at > now() - 30 * DAY)) return mine.map((r) => [tag(r.ev, 'd'), { current: true }]);
    const parts = split(await packState(g, S.settings.sk));
    if (!parts.length) return mine.map((r) => [tag(r.ev, 'd'), { current: true }]); // nicht bestehende Liste löschen
    return parts.map((c, i) => [listTags(g)[i], { t: topic(g), h: st.tip, current: false, make: async () => c }]);
  };
  // Einträge unter dem eigenen Schlüssel, die ein anderes Gerät geschrieben hat (Umzug per Backup): rowKey -> { gid, d, at, empty }
  const twin = new Map();
  // Zählen in der Gruppe gerade die Tauben eines anderen Geräts? Was vor Umzug oder Beitritt liegt, ist kein zweites Gerät.
  TK.twinCounts = (g) => [...twin].some(([key, x]) => x.gid === g.id && key.startsWith(`${g.id}|${S.me}|`) && x.at > (rows.get(key)?.ev.created_at || 0) &&
    x.at * 1000 > Math.max(S.settings.since || 0, g.createdAt) + 10000);
  const pending = new Map(); // Teile unvollständiger Listen, nur im Arbeitsspeicher
  // Setzt eine geteilte Liste zusammen: { content, parts } oder null, solange noch Teile fehlen
  const assemble = (g, ev) => {
    const m = PAGE.exec(ev.content);
    if (!m) return { content: ev.content, parts: [ev] };
    const st = TK.groupState(g);
    if (st && !st.members.has(ev.pubkey)) return null; // Fremde sollen den Speicher nicht füllen
    if (pending.size > 500) pending.clear();
    const own = rowKey(g, ev);
    if (!(pending.get(own)?.created_at > ev.created_at)) pending.set(own, ev);
    const parts = [];
    let content = '';
    for (let i = 0; i < Number(m[3]); i++) {
      const key = `${g.id}|${ev.pubkey}|${listTags(g)[i]}`;
      const p = pending.get(key) || rows.get(key)?.ev;
      const q = PAGE.exec(p?.content || '');
      if (!q || q[1] !== m[1] || Number(q[2]) !== i || q[3] !== m[3]) return null;
      parts.push(p);
      content += q[4];
    }
    if (checksum(content) !== m[1]) return null;
    for (const p of parts) pending.delete(rowKey(g, p));
    return { content, parts };
  };

  const saveGroup = async (g) => { await TK.store.write([['groups', 'put', g]]); TK.onStore?.(); };

  // Eigene Schritte anhängen. Nach einem Ausschluss entsteht sofort ein neuer Schlüssel.
  const append = (g, body) => {
    const st = TK.groupState(g);
    const op = signOp(S.settings.sk, { p: st.tip, b: S.me, at: now(), ...body });
    const next = apply(st, op);
    if (!next) return false;
    g.log = [...g.log, op];
    if (next.keyId !== st.keyId) { g.keys = { ...g.keys, [next.keyId]: b64url(rand(32)) }; g.declined = []; }
    return true;
  };

  // Alle Änderungen laufen nacheinander, damit Empfang und Eingaben sich nicht überholen.
  let chain = Promise.resolve();
  const queue = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };

  // --- Eigene Ereignisse auf den Sollstand bringen ---
  const photoCache = new Map();
  const miniPhoto = async (id) => {
    if (!id) return null;
    if (!photoCache.has(id)) {
      if (photoCache.size > 500) photoCache.clear();
      const p = await TK.store.get('photos', id);
      photoCache.set(id, p ? await TK.blobToDataURL(await TK.miniPhoto(p.thumb)) : null);
    }
    return photoCache.get(id);
  };
  const desired = async (g) => {
    const out = new Map(); // d -> { t, h, make }
    const me = S.settings.memberName;
    if (g.status === 'wartet') {
      const secret = inviteSecret(g);
      if (secret) out.set(dTag(g, 'anfrage'), { t: askTopic(secret), h: `anfrage|${me}`, make: () => sealJSON(mac(unb64url(secret), 'post'), { name: me }, `anfrage|${S.me}`) });
      return out;
    }
    const st = TK.groupState(g);
    if (g.status !== 'aktiv' || !st?.members.has(S.me)) return out;
    const raw = unb64url(g.keys[st.keyId]);
    const add = (d, obj) => {
      const plain = JSON.stringify(obj);
      out.set(d, { t: topic(g), h: `${st.keyId}|${hex(hash(plain))}`, make: async () => `${st.keyId}.${await sealJSON(raw, obj, `${g.id}|${S.me}|${d}`)}` });
    };
    if (st.admins.includes(S.me)) for (const [d, part] of await listParts(g, st)) out.set(d, part);
    add(dTag(g, 'profil'), { k: 'profil', name: me });
    const { full, anon } = TK.shareSets();
    for (const { photoId, ...b } of full) {
      const photo = await miniPhoto(photoId);
      add(dTag(g, `taube|${b.id}`), { k: 'taube', bird: photo ? { ...b, photo } : b });
    }
    // Nach Größe teilen: Tauben mit vielen Befunden brauchen mehr Platz. Verschlüsselt und als Base64 wächst alles um ein Drittel.
    const lists = [[]];
    let size = 0;
    for (const a of anon) {
      const n = enc.encode(JSON.stringify(a)).length + 1;
      if (lists.at(-1).length === 200 || (size && size + n > MAX_CONTENT * 0.72)) { lists.push([]); size = 0; }
      lists.at(-1).push(a);
      size += n;
    }
    lists.forEach((list, i) => { if (list.length) add(dTag(g, `anonym|${i * 200}`), { k: 'anonym', list }); });
    return out;
  };
  const leaving = new Set(); // Abschied ist unterwegs: nichts mehr schreiben, sonst überschriebe es ihn
  // claim: Zahlen dieses Geräts wieder vor die eines zweiten setzen
  const refresh = async (g, claim = false) => {
    if (leaving.has(g.id)) return 0;
    const want = await desired(g);
    const mine = new Map(rowsOf(g).filter((r) => r.ev.pubkey === S.me).map((r) => [tag(r.ev, 'd'), r]));
    const list = [];
    const others = new Map([...twin.values()].filter((x) => x.gid === g.id).map((x) => [x.d, x]));
    const after = (d, old) => Math.max(old?.ev.created_at || 0, others.get(d)?.at || 0); // die letzte Änderung soll gelten
    const taken = (d) => others.get(d)?.at > (mine.get(d)?.ev.created_at || 0); // gerade gilt die Fassung des anderen Geräts
    const isCurrent = (d, w) => { const old = mine.get(d); return w.current ?? (!!old && old.h === w.h && tag(old.ev, 't') === w.t && old.ev.created_at > now() - 30 * DAY); };
    // Schreibt dieses Gerät neue Zahlen, dann alle: Vom anderen darf nichts daneben stehen bleiben.
    const all = claim || [...want].some(([d, w]) => w.current === undefined && !isCurrent(d, w)) || [...mine].some(([d, r]) => !want.has(d) && r.ev.content && !isList(g, r.ev));
    for (const [d, w] of want) {
      const old = mine.get(d);
      if (isCurrent(d, w) && !(all && w.current === undefined && taken(d))) continue;
      let content = await w.make();
      if (content.length > MAX_CONTENT) { console.warn('Eintrag zu groß für den Abgleich'); continue; }
      // Höchstens 20 Ereignisse je Sekunde, sonst bliebe der seitenweise Abruf an gleichen Zeitstempeln hängen
      const ev = makeEvent(S.settings.sk, w.t, d, content, after(d, old), Math.floor(list.length / 20));
      list.push({ key: rowKey(g, ev), gid: g.id, ev, h: w.h });
    }
    // Nicht mehr Freigegebenes wird durch ein leeres Ereignis ersetzt, damit Relays die alte Fassung verwerfen.
    for (const [d, r] of mine) {
      if (want.has(d) || !r.ev.content) continue;
      const ev = makeEvent(S.settings.sk, tag(r.ev, 't'), d, '', after(d, r));
      list.push({ key: r.key, gid: g.id, ev, h: '' });
    }
    if (all) {
      for (const [d, x] of others) {
        if (want.has(d) || x.empty || !taken(d) || list.some((r) => tag(r.ev, 'd') === d)) continue;
        const ev = makeEvent(S.settings.sk, topic(g), d, '', x.at);
        list.push({ key: rowKey(g, ev), gid: g.id, ev, h: '' });
      }
    }
    if (list.length) await keep(list);
    return list.length;
  };

  // --- Fremde Ereignisse aufnehmen ---
  const readContent = async (g, ev) => {
    if (opened.has(ev.id)) return opened.get(ev.id);
    let v = null;
    if (ev.content) {
      const [k, box] = ev.content.split('.');
      if (!g.keys[k]) return null; // Schlüssel kommt vielleicht noch, daher nicht merken
      try { v = await openJSON(unb64url(g.keys[k]), box, `${g.id}|${ev.pubkey}|${tag(ev, 'd')}`); } catch { /* beschädigt */ }
    }
    if (opened.size > 10000) opened.clear();
    opened.set(ev.id, v);
    return v;
  };
  const adopt = async (g, found) => {
    const before = g.log;
    const oldKey = TK.groupState(g)?.keyId;
    const next = before.length ? better(before, found.log) : found.log;
    const keyAdded = !g.keys[found.keyId];
    if (next === found.log || keyAdded) g.keys = { ...g.keys, [found.keyId]: found.key };
    if (next === before) return keyAdded ? 'key' : false;
    let fork = 0;
    while (fork < before.length && fork < next.length && before[fork].d === next[fork].d) fork++;
    const renamed = next.slice(fork).some((o) => JSON.parse(o.d).t === 'name');
    g.log = next;
    const st = TK.groupState(g);
    g.name = st.name;
    g.invite = '';
    if (oldKey && st.keyId !== oldKey) g.declined = [];
    // Eigene Admin-Schritte, die durch einen gleichzeitigen Zweig verloren gingen, erneut ausführen
    const have = new Set(next.map((o) => o.d));
    for (const o of before) {
      if (have.has(o.d)) continue;
      const { t, m, n, a, b } = JSON.parse(o.d);
      if (b === S.me && t !== 'gruendung' && !(t === 'name' && renamed)) append(g, { t, m, n, a });
    }
    return 'log';
  };
  const ingest = async (g, events) => {
    const mainTopic = topic(g);
    const askD = dTag(g, 'anfrage');
    const fresh = events.filter((e) => {
      const old = e?.tags && Array.isArray(e.tags) && rows.get(rowKey(g, e));
      return !(old && (old.ev.id === e.id || old.ev.created_at >= e.created_at));
    }).filter(validEvent);
    let changed = false;
    let dirty = false;
    const list = [];
    const tips = new Map(); // eigene Listen eines zweiten Geräts: Ereignis-ID -> letzter Schritt darin
    const counted = TK.twinCounts(g);
    for (const ev of fresh.filter((e) => tag(e, 't') === mainTopic && isList(g, e)).sort((a, b) => a.created_at - b.created_at)) {
      const st = TK.groupState(g);
      const own = ev.pubkey === S.me;
      // Eigene Listen zählen nur mit bestehender Mitgliedschaft. Sonst nähme sich auf, wer nach einem Austritt neu anfragt.
      if (own && g.status !== 'aktiv') continue;
      if (!ev.content) { if (st?.members.has(ev.pubkey)) { list.push(ev); tips.set(ev.id, ''); } continue; }
      const whole = assemble(g, ev);
      if (!whole) continue;
      const { content, parts } = whole;
      const at = parts[0].created_at;
      const got = await unpackState(g, { pubkey: ev.pubkey, content });
      if (got === 'kein-fach' && !own) {
        // Liste einer bekannten Admin-Person ohne Fach für mich: ausgeschlossen.
        // Schlüssel aus der eigenen Vorgeschichte (pastKeys) sind sicher veraltet, unabhängig von den Uhren.
        let c;
        try { c = JSON.parse(content); } catch { continue; }
        // Meine eigene Liste zählt nur gegen Rangniedrigere: Wer über mir steht, kann mich ausgeschlossen haben, während ich offline weitergearbeitet habe.
        const above = st?.admins.includes(ev.pubkey) && !(st.admins.includes(S.me) && st.admins.indexOf(S.me) < st.admins.indexOf(ev.pubkey));
        const sent = above ? 0 : rows.get(`${g.id}|${S.me}|${listTags(g)[0]}`)?.ev.created_at || 0;
        if (g.status === 'aktiv' && st?.admins.includes(ev.pubkey) && !st.pastKeys.has(c.k) && at > Math.max(g.listAt, sent) - SKEW) {
          g.status = 'draussen'; g.outAt = Math.min(at, now()); g.outBy = ev.pubkey; g.outKey = c.k; changed = true; dirty = true; list.push(...parts);
        }
      } else if (got && got !== 'kein-fach') {
        for (const p of parts) tips.set(p.id, opHash(got.log.at(-1)));
        const res = await adopt(g, got);
        if (res === 'log') changed = true;
        if (res) dirty = true;
        if (at > g.listAt) { g.listAt = at; dirty = true; }
        const cur = TK.groupState(g);
        // Der Schlüssel eines unterlegenen Zweigs taucht nie in pastKeys auf. Dann hebt eine sicher jüngere Liste, die mich nennt,
        // den Ausschluss auf: von derselben Admin-Person (gleiche Uhr) oder jünger, als Uhren voneinander abweichen dürfen.
        const back = g.outKey && got.named && cur.members.has(S.me) && at >= g.outAt + (ev.pubkey === g.outBy ? 0 : SKEW);
        if (back || (g.outBy && !cur.admins.includes(g.outBy)) || (g.outKey && cur.pastKeys.has(g.outKey))) { g.outAt = 0; g.outBy = ''; g.outKey = ''; dirty = true; }
        const state = !cur.members.has(S.me) ? 'draussen' : got.named && !g.outKey && at >= g.outAt ? 'aktiv' : g.status;
        if (state !== g.status) { g.status = state; changed = true; dirty = true; }
        list.push(...parts);
      }
    }
    const st = TK.groupState(g);
    const secret = inviteSecret(g);
    for (const ev of fresh) {
      if (isList(g, ev)) continue;
      if (ev.pubkey === S.me) { // nicht übernehmen, nur merken
        const d = tag(ev, 'd');
        if (tag(ev, 't') === mainTopic && !(twin.get(rowKey(g, ev))?.at >= ev.created_at)) twin.set(rowKey(g, ev), { gid: g.id, d, at: ev.created_at, empty: !ev.content });
        continue;
      }
      if (tag(ev, 't') === mainTopic ? st?.members.has(ev.pubkey) : secret && tag(ev, 't') === askTopic(secret) && tag(ev, 'd') === askD && !st?.members.has(ev.pubkey)) list.push(ev);
    }
    if (list.length) await keep(list.map((ev) => ({ key: rowKey(g, ev), gid: g.id, ev, ...(ev.pubkey === S.me && { h: tips.get(ev.id) }) })));
    if (dirty) await saveGroup(g);
    return { changed, any: list.length > 0 || dirty || TK.twinCounts(g) !== counted };
  };

  // --- Ansichtsdaten aus den Ereignissen ableiten ---
  const derive = async () => {
    const packages = [];
    const asks = {};
    for (const g of S.groups) {
      asks[g.id] = [];
      const st = TK.groupState(g);
      if (g.status !== 'aktiv' || !st) continue;
      const byPk = new Map();
      const secret = inviteSecret(g);
      const askD = dTag(g, 'anfrage');
      for (const { ev } of rowsOf(g)) {
        if (ev.pubkey === S.me || isList(g, ev)) continue;
        if (tag(ev, 't') !== topic(g)) {
          if (!ev.content || tag(ev, 't') !== askTopic(secret) || tag(ev, 'd') !== askD || st.members.has(ev.pubkey) || g.declined.includes(ev.pubkey)) continue;
          try {
            const { name } = await openJSON(mac(unb64url(secret), 'post'), ev.content, `anfrage|${ev.pubkey}`);
            asks[g.id].push({ pk: ev.pubkey, name: TK.str(name, 60) || 'Ohne Namen', known: st.removed.has(ev.pubkey) });
          } catch { /* keine gültige Anfrage */ }
          continue;
        }
        if (!st.members.has(ev.pubkey)) continue;
        const v = await readContent(g, ev);
        const p = byPk.get(ev.pubkey) || { groupId: g.id, senderId: ev.pubkey, senderName: st.members.get(ev.pubkey), createdAt: 0, birds: [], anon: [] };
        byPk.set(ev.pubkey, p);
        p.createdAt = Math.max(p.createdAt, ev.created_at * 1000);
        if (v?.k === 'profil') { p.senderName = TK.str(v.name, 60) || p.senderName; p.exit = v.left === true && validExit(st, ev.pubkey, v.a) ? v.a : ''; p.left = !!p.exit || (v.left === true && ev.content.startsWith(`${st.keyId}.`)); } // ohne Erklärung (bis 0.9.1) gilt ein Abschied nur bis zum nächsten Schlüsselwechsel
        if (v?.k === 'taube' && v.bird && typeof v.bird === 'object') { if (TK.FEATURES.steckbriefe) p.birds.push(v.bird); else p.anon.push(TK.anonView(TK.cleanBird(v.bird))); }
        if (v?.k === 'anonym' && Array.isArray(v.list)) p.anon.push(...v.list);
      }
      for (const p of byPk.values()) {
        const c = TK.cleanPackage(p);
        if (c) packages.push({ ...c, left: p.left === true, exit: p.exit || '' });
      }
    }
    S.packages = packages;
    S.asks = asks;
  };

  // Wer gegangen ist, wird automatisch ausgetragen: Danach gilt ein neuer Schlüssel.
  const tidy = async (g) => {
    if (g.status !== 'aktiv') return;
    for (const p of S.packages.filter((x) => x.groupId === g.id && x.left)) {
      if (g.log.length >= MAX_STEPS) break;
      const step = { t: 'ausschluss', m: p.senderId };
      if (append(g, step) || (p.exit && append(g, { ...step, a: p.exit }))) await saveGroup(g);
    }
  };
  // Veraltete Anfragen und Einträge ausgetragener Mitglieder aus der Datenbank räumen
  const prune = async (g) => {
    const st = TK.groupState(g);
    if (g.status !== 'aktiv' || !st) return;
    const mainTopic = topic(g);
    const askT = askTopic(inviteSecret(g));
    const askD = dTag(g, 'anfrage');
    const dead = rowsOf(g).filter((r) => {
      if (r.ev.pubkey === S.me || isList(g, r.ev)) return false;
      const t = tag(r.ev, 't');
      if (t === mainTopic) return !st.members.has(r.ev.pubkey);
      return t !== askT || tag(r.ev, 'd') !== askD || st.members.has(r.ev.pubkey);
    });
    if (!dead.length) return;
    for (const r of dead) { rows.delete(r.key); opened.delete(r.ev.id); }
    await TK.store.write(dead.map((r) => ['events', 'delete', r.key]));
  };
  const settle = async (g) => { // Beispielmitglied antworten lassen, aufräumen, eigene Ereignisse erneuern
    if (g.demoSk) await demoPosts(g);
    await derive();
    await tidy(g);
    await prune(g);
    await refresh(g);
    await derive();
    TK.sync?.wake();
  };

  Object.assign(TK, {
    loadGroups: () => queue(async () => {
      S.groups = (await TK.store.all('groups')).map(TK.cleanGroup).filter(Boolean);
      rows.clear();
      for (const r of await TK.store.all('events')) rows.set(r.key, r);
      await derive();
      TK.sync.wake();
    }),
    // Rückgabe: true, wenn sich etwas Sichtbares geändert hat
    receive: (gid, events) => queue(async () => {
      const g = S.groups.find((x) => x.id === gid);
      if (!g) return false;
      const { changed, any } = await ingest(g, events);
      if (changed || any) await settle(g);
      return { changed, any };
    }),
    // Nach jeder Änderung an Tauben oder Freigaben
    touchGroups: () => queue(async () => { for (const g of S.groups) await refresh(g); TK.sync?.wake(); }),
    foundGroup: (name) => queue(async () => {
      const op = signOp(S.settings.sk, { t: 'gruendung', b: S.me, n: name, m: S.settings.memberName, z: b64url(rand(16)), at: now() });
      const id = opHash(op);
      const g = TK.cleanGroup({ id, name, log: [op], keys: { [id.slice(0, 16)]: b64url(rand(32)) }, status: 'aktiv' });
      S.groups.push(g);
      await saveGroup(g);
      await settle(g);
      return g;
    }),
    inviteCode: (g) => {
      const extra = JSON.stringify(g.relays) === JSON.stringify(TK.RELAYS) ? [] : [g.relays];
      return b64url(enc.encode(JSON.stringify([2, g.id, inviteSecret(g), g.name, ...extra])));
    },
    readInvite: (text) => {
      const m = /(?:beitritt-|TK2-)([\w-]{40,})/.exec(text || '');
      try {
        const [v, id, invite, name, relays] = JSON.parse(dec.decode(unb64url(m[1])));
        const g = v === 2 && TK.cleanGroup({ id, invite, name, relays, status: 'wartet' });
        if (g) return g;
      } catch { /* unten */ }
      throw new Error('Diese Einladung ist unvollständig. Bitte den ganzen Link einfügen.');
    },
    askToJoin: (g) => queue(async () => {
      S.groups = S.groups.filter((x) => x.id !== g.id);
      S.groups.push(g);
      await saveGroup(g);
      await settle(g);
    }),
    // t: aufnahme | ausschluss | admin | kein-admin | name
    groupAct: (gid, body) => queue(async () => {
      const g = S.groups.find((x) => x.id === gid);
      if (!g) throw new Error('Diese Gruppe gibt es nicht mehr.');
      if (g.log.length >= MAX_STEPS) throw new Error('Diese Gruppe hat zu viele Änderungen hinter sich. Bitte eine neue Gruppe gründen.');
      if (!append(g, body)) throw new Error('Das geht nicht mehr. Vielleicht hat eine andere Admin-Person schneller gehandelt.');
      g.name = TK.groupState(g).name;
      g.declined = g.declined.filter((x) => x !== body.m);
      await saveGroup(g);
      await settle(g);
    }),
    claimGroup: (gid) => queue(async () => {
      const g = S.groups.find((x) => x.id === gid);
      if (!g) return;
      await refresh(g, true);
      TK.sync?.wake();
    }),
    declineAsk: (gid, pk) => queue(async () => {
      const g = S.groups.find((x) => x.id === gid);
      if (!g) return;
      g.declined = [...g.declined, pk].slice(-200);
      await saveGroup(g);
      await derive();
    }),
    updateGroup: (gid, patch) => queue(async () => {
      const g = S.groups.find((x) => x.id === gid);
      if (!g) return;
      Object.assign(g, patch);
      await saveGroup(g);
      TK.sync?.wake(true);
    }),
    // Hinterlässt nur ein Abschiedsprofil; alles andere wird zurückgezogen. Danach folgt dropGroup oder, wenn niemand erreichbar war, stay.
    stay: (gid) => leaving.delete(gid),
    sayGoodbye: (gid) => queue(async () => {
      const g = S.groups.find((x) => x.id === gid);
      if (!g) return [];
      leaving.add(gid);
      const st = TK.groupState(g);
      const out = [];
      const profD = dTag(g, 'profil');
      let hasProf = false;
      const byeProf = async () => `${st.keyId}.${await sealJSON(unb64url(g.keys[st.keyId]), { k: 'profil', name: S.settings.memberName, left: true, a: signOp(S.settings.sk, exitText(st, S.me), true).s }, `${g.id}|${S.me}|${profD}`)}`;
      for (const r of rowsOf(g).filter((x) => x.ev.pubkey === S.me)) {
        const d = tag(r.ev, 'd');
        let content = '';
        if (d === profD && g.status === 'aktiv' && st?.members.has(S.me)) { content = await byeProf(); hasProf = true; }
        // Die letzte Mitgliederliste bleibt stehen, sonst fänden neue Geräte die Gruppe nicht mehr.
        if (isList(g, r.ev)) continue;
        out.push(makeEvent(S.settings.sk, tag(r.ev, 't'), d, content, Math.max(r.ev.created_at, twin.get(r.key)?.at || 0)));
      }
      if (!hasProf && g.status === 'aktiv' && st?.members.has(S.me)) out.push(makeEvent(S.settings.sk, topic(g), profD, await byeProf(), twin.get(`${g.id}|${S.me}|${profD}`)?.at || 0));
      for (const [key, x] of twin) if (x.gid === g.id && !x.empty && !rows.has(key)) out.push(makeEvent(S.settings.sk, topic(g), x.d, '', x.at));
      return out;
    }),
    dropGroup: (gid) => queue(async () => {
      const g = S.groups.find((x) => x.id === gid);
      if (!g) return;
      const dead = rowsOf(g);
      await TK.store.write([['groups', 'delete', gid], ['kv', 'delete', TK.groupFolderKey(g)], ...dead.map((r) => ['events', 'delete', r.key])]);
      for (const r of dead) { rows.delete(r.key); opened.delete(r.ev.id); }
      for (const [key, x] of twin) if (x.gid === gid) twin.delete(key);
      for (const key of [...pending.keys()]) if (key.startsWith(`${gid}|`)) pending.delete(key);
      tagCache.delete(gid);
      leaving.delete(gid);
      S.groups = S.groups.filter((x) => x.id !== gid);
      await derive();
      TK.onStore?.();
      TK.sync?.wake(true);
    }),
    clearGroupCaches: () => {
      okCache.clear(); pkCache.clear(); stateCache.clear(); tagCache.clear(); opened.clear(); photoCache.clear(); pending.clear(); twin.clear();
    },
    cleanEventRow: (r, groups = S.groups) => {
      const g = groups.find((x) => x.id === r?.gid);
      return g && validEvent(r.ev) ? { key: rowKey(g, r.ev), gid: g.id, ev: r.ev, h: typeof r.h === 'string' ? r.h : undefined } : null;
    },
  });

  // --- Beispielmitglied zum Ausprobieren: durchläuft denselben Weg wie ein echtes Gerät, aber nur lokal ---
  const demoPosts = async (g) => {
    const pk = TK.publicKey(g.demoSk);
    const st = TK.groupState(g);
    const raw = st && g.keys[st.keyId] && unb64url(g.keys[st.keyId]);
    if (!raw) return;
    const post = async (d, obj, key = `${g.id}|${pk}|${d}`) => {
      const old = rows.get(`${g.id}|${pk}|${d}`);
      if (old && old.h === st.keyId) return;
      const ev = makeEvent(g.demoSk, topic(g), d, `${st.keyId}.${await sealJSON(raw, obj, key)}`, old?.ev.created_at);
      await keep([{ key: rowKey(g, ev), gid: g.id, ev, h: st.keyId }]);
    };
    if (st.members.has(pk)) {
      await post(dTag(g, 'profil'), { k: 'profil', name: 'Pflegestelle Beispiel' });
      await post(dTag(g, 'taube|olga'), { k: 'taube', bird: { id: 'olga', nr: 14, name: 'Olga', status: 'pflege', intakeDate: TK.daysAgo(20), ageClass: 'adult', plumage: 'rot', area: 'Südstadt', tags: ['PMV'], findings: 'Kopfverdrehen, frisst mit Unterstützung.', traits: 'Rotfahles Gefieder' } });
      await post(dTag(g, 'anonym|0'), { k: 'anonym', list: [
        { month: TK.daysAgo(60).slice(0, 7), status: 'entlassen', situation: 'ausgewildert', ageClass: 'jung', tags: ['Abgemagert'], careDays: 24 },
        { month: TK.daysAgo(95).slice(0, 7), status: 'entlassen', situation: 'vermittelt', ageClass: 'adult', tags: ['Verschnürung'], careDays: 11 }] });
    }
  };
  TK.demoMember = (gid) => queue(async () => {
    const g = S.groups.find((x) => x.id === gid);
    if (!g) return;
    g.demoSk = TK.newSecret();
    const pk = TK.publicKey(g.demoSk);
    const secret = inviteSecret(g);
    const ev = makeEvent(g.demoSk, askTopic(secret), dTag(g, 'anfrage'), await sealJSON(mac(unb64url(secret), 'post'), { name: 'Pflegestelle Beispiel' }, `anfrage|${pk}`));
    await saveGroup(g);
    await keep([{ key: rowKey(g, ev), gid: g.id, ev }]);
    await derive();
  });
}
