// Automatischer Abgleich über Nostr-Relays: voneinander unabhängige, öffentliche Zwischenspeicher.
// Sie sehen nur verschlüsselte Inhalte, zufällige Kennungen, Zeitpunkte und die IP-Adresse.
{
  const S = TK.state;
  TK.RELAYS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net', 'wss://relay.nostr.net'];
  TK.cleanRelays = (list) => {
    const ok = (Array.isArray(list) ? list : []).filter((u) => typeof u === 'string' && /^wss:\/\/[\w.-]+(:\d+)?(\/[\w./-]*)?$/.test(u)).slice(0, 8);
    return ok.length ? [...new Set(ok)] : [...TK.RELAYS];
  };

  const links = new Map(); // url -> Verbindung
  const dOf = (e) => e.tags.find((t) => t[0] === 'd')?.[1];
  const tOf = (e) => e.tags.find((t) => t[0] === 't')?.[1];
  const active = () => S.groups.filter((g) => g.auto);
  const status = { at: 0 };
  let timer;
  const changed = () => { clearTimeout(timer); timer = setTimeout(() => TK.onSync?.(), 150); };

  const connect = (url) => {
    const l = { url, ready: false, live: false, tries: 0, seen: new Map(), acks: new Map(), sub: 0, topics: '', busy: false };
    links.set(url, l);
    const groups = () => active().filter((g) => g.relays.includes(url));
    const send = (m) => { if (l.ws?.readyState === 1) l.ws.send(JSON.stringify(m)); };

    // Holt alles zu den eigenen Themen, danach bleibt das Abo für Neues offen.
    const subscribe = () => {
      const topics = groups().flatMap(TK.groupTopics);
      const key = topics.join();
      if (key === l.topics && l.sub) return;
      l.topics = key;
      l.ready = false;
      if (l.sub) send(['CLOSE', `tk${l.sub}`]);
      l.sub++;
      l.batch = [];
      l.known = new Set();
      l.live = false;
      l.filter = { kinds: [30078], '#t': topics, limit: 500 };
      if (topics.length) send(['REQ', `tk${l.sub}`, l.filter]);
    };
    const deliver = async (events) => {
      for (const e of events) if (e.pubkey === S.me) l.seen.set(dOf(e), Math.max(l.seen.get(dOf(e)) || 0, e.created_at));
      for (const g of groups()) {
        const t = TK.groupTopics(g);
        const mine = events.filter((e) => t.includes(tOf(e)));
        if (!mine.length) continue;
        const r = await TK.receive(g.id, mine);
        if (r?.any) changed();
        if (r?.changed) l.topics = ''; // neue Mitglieder oder Schlüssel: noch einmal vollständig holen
      }
      if (!l.topics) subscribe();
    };
    // Erst nach dem vollständigen Abruf senden: Sonst ginge nach einem Ausschluss noch etwas mit altem Schlüssel hinaus.
    l.push = async () => {
      if (!l.ready || l.busy || l.ws?.readyState !== 1) return;
      l.busy = true;
      try {
        for (const g of groups()) {
          for (const ev of TK.ownEvents(g)) {
            if (!l.ready) return;
            if ((l.seen.get(dOf(ev)) || 0) >= ev.created_at || (!ev.content && !l.seen.has(dOf(ev)))) continue;
            const [ok, why] = await l.publish(ev);
            if (ok || /^(duplicate|replaced|blocked: replaced)/.test(why)) l.seen.set(dOf(ev), ev.created_at);
            else if (/^(rate-limited|timeout)/.test(why)) { clearTimeout(l.later); l.later = setTimeout(l.push, 30000); return; } else console.warn(`${url} lehnt ab: ${why}`);
          }
        }
        if (groups().length) { status.at = Date.now(); changed(); }
      } finally { l.busy = false; }
    };
    l.publish = (ev) => new Promise((resolve) => {
      const t = setTimeout(() => { l.acks.delete(ev.id); resolve([false, 'timeout']); }, 10000);
      l.acks.set(ev.id, (ok, why) => { clearTimeout(t); l.acks.delete(ev.id); resolve([ok, why]); });
      send(['EVENT', ev]);
    });
    const onEnd = async () => {
      const batch = l.batch.splice(0);
      const sub = l.sub;
      const older = batch.length ? Math.min(...batch.map((e) => e.created_at)) : 0;
      const news = batch.some((e) => !l.known.has(e.id));
      batch.forEach((e) => l.known.add(e.id));
      await deliver(batch);
      if (sub !== l.sub) return;
      if (news && batch.length >= 50) { // Relays kürzen lange Antworten: seitenweise Älteres holen
        send(['REQ', `tk${l.sub}`, { ...l.filter, until: older }]);
        return;
      }
      l.live = true; // ab jetzt nur noch Neues
      l.ready = true;
      send(['REQ', `tk${l.sub}`, { ...l.filter, since: Math.floor(Date.now() / 1000) - 600 }]);
      l.push();
    };
    const open = () => {
      if (!links.has(url)) return;
      let ws;
      try { ws = new WebSocket(url); } catch { retry(); return; }
      l.ws = ws;
      ws.onopen = () => { l.tries = 0; l.sub = 0; l.topics = ''; l.seen.clear(); subscribe(); changed(); };
      ws.onmessage = (m) => {
        let a;
        try { a = JSON.parse(m.data); } catch { return; }
        if (!Array.isArray(a)) return;
        if (a[0] === 'OK') l.acks.get(a[1])?.(a[2] === true, String(a[3] || ''));
        if (a[0] === 'CLOSED' && a[1] === `tk${l.sub}`) console.warn(`${url} beendet das Abo: ${a[2]}`);
        if (a[1] !== `tk${l.sub}`) return;
        if (a[0] === 'EVENT' && a[2] && Array.isArray(a[2].tags)) { if (l.live) deliver([a[2]]).then(l.push); else if (l.batch.length < 5000) l.batch.push(a[2]); }
        if (a[0] === 'EOSE' && !l.live) onEnd();
      };
      ws.onclose = () => { if (l.ws !== ws) return; l.ready = false; l.live = false; for (const f of [...l.acks.values()]) f(false, 'timeout'); retry(); changed(); };
    };
    const retry = () => { clearTimeout(l.timer); l.timer = setTimeout(open, Math.min(300000, 3000 * 2 ** l.tries++)); };
    l.open = open;
    l.subscribe = subscribe;
    l.close = () => { links.delete(url); clearTimeout(l.timer); clearTimeout(l.later); l.ready = false; const { ws } = l; l.ws = null; ws?.close(); };
    open();
  };

  let wakeTimer;
  TK.sync = {
    status: () => ({ online: [...links.values()].filter((l) => l.ready).length, at: status.at }),
    // Verbindungen an die Gruppen anpassen und Ausstehendes senden
    wake() {
      clearTimeout(wakeTimer);
      wakeTimer = setTimeout(() => {
        const want = new Set(active().flatMap((g) => g.relays));
        for (const [url, l] of links) if (!want.has(url)) l.close();
        for (const url of want) {
          const l = links.get(url);
          if (!l) connect(url); else if (l.ws?.readyState === 1) { l.subscribe(); l.push(); }
        }
      }, 200);
    },
    // Nach Rückkehr zur App oder ins Netz sofort neu verbinden
    retryNow() { for (const l of links.values()) if (!l.ws || l.ws.readyState > 1) { clearTimeout(l.timer); l.tries = 0; l.open(); } },
    // Beim Verlassen einer Gruppe: Abschied an alle erreichbaren Relays, höchstens zehn Sekunden
    async farewell(g, events) {
      const ls = [...links.values()].filter((l) => l.ready && g.relays.includes(l.url));
      const res = await Promise.all(ls.map(async (l) => { let ok = true; for (const e of events) ok = (await l.publish(e))[0] && ok; return ok; }));
      return res.some(Boolean);
    },
  };
  addEventListener('online', () => TK.sync.retryNow());
}
