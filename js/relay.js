// Automatischer Abgleich über Nostr-Relays: voneinander unabhängige, öffentliche Zwischenspeicher.
// Sie sehen nur verschlüsselte Inhalte, zufällige Kennungen, Zeitpunkte und die IP-Adresse.
{
  const S = TK.state;
  TK.RELAYS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net', 'wss://relay.nostr.net'];
  TK.validRelay = (u) => {
    if (typeof u !== 'string' || !/^wss:\/\/[\w.-]+(:\d+)?(\/[\w./-]*)?$/.test(u)) return false;
    try { const p = new URL(u); return p.protocol === 'wss:' && !!p.hostname && !p.hostname.startsWith('.') && !p.hostname.endsWith('.'); } catch { return false; }
  };
  TK.cleanRelays = (list) => {
    const ok = (Array.isArray(list) ? list : []).filter(TK.validRelay).slice(0, 8);
    return ok.length ? [...new Set(ok)] : [...TK.RELAYS];
  };

  const links = new Map(); // url -> Verbindung
  const dOf = (e) => e.tags.find((t) => Array.isArray(t) && t[0] === 'd')?.[1];
  const tOf = (e) => e.tags.find((t) => Array.isArray(t) && t[0] === 't')?.[1];
  const active = () => S.groups.filter((g) => g.auto);
  let timer;
  const changed = () => { clearTimeout(timer); timer = setTimeout(() => TK.onSync?.(), 150); };

  // Nachrichten tragen die Uhrzeit des Absenders. Geht dessen Uhr nach oder die eigene vor, wirken auch neue alt.
  // Nach seitenweisem Abruf (until) reicht das Live-Abo einen Tag zurück; bereits Gesehenes überspringt l.known per ID.
  const REACH = 86400;
  const connect = (url) => {
    const l = { url, ready: false, live: false, tries: 0, seen: new Map(), acks: new Map(), sub: 0, topics: '', busy: false, again: false, state: new Map(), closed: 0, liveAt: 0, paged: false, ending: false };
    links.set(url, l);
    const groups = () => active().filter((g) => g.relays.includes(url));
    const send = (m) => { if (l.ws?.readyState === 1) l.ws.send(JSON.stringify(m)); };
    const remember = (id) => {
      if (typeof id !== 'string') return;
      if (l.known.size >= 5000) l.known.delete(l.known.values().next().value);
      l.known.add(id);
    };

    // Holt alles zu den eigenen Themen, danach bleibt das Abo für Neues offen.
    const subscribe = () => {
      const topics = groups().flatMap(TK.groupTopics);
      const key = topics.join();
      if (key === l.topics && l.sub) return;
      l.topics = key;
      l.ready = false;
      clearTimeout(l.renew);
      if (l.sub) send(['CLOSE', `tk${l.sub}`]);
      l.sub++;
      l.batch = [];
      l.known = new Set();
      l.live = false;
      l.paged = false;
      l.ending = false;
      l.filter = { kinds: [30078], '#t': topics, limit: 500 };
      if (topics.length) send(['REQ', `tk${l.sub}`, l.filter]);
    };
    const deliver = async (events) => {
      for (const e of events) {
        const d = e.pubkey === S.me && dOf(e);
        if (d && e.created_at > (l.seen.get(d) || 0) && TK.validEvent(e)) l.seen.set(d, e.created_at);
      }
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
    // l.state: je Gruppe, wann dieses Relay zuletzt alles angenommen hat (at), ob es etwas ablehnt (refused) oder noch etwas aussteht (waiting)
    l.push = async () => {
      if (l.busy) { l.again = true; return; } // sonst bliebe liegen, was während des Sendens dazukommt
      if (!l.ready || l.ws?.readyState !== 1) return;
      l.busy = true;
      const later = (ms) => { clearTimeout(l.later); l.later = setTimeout(l.push, ms); };
      try {
        for (const g of groups()) {
          const { at = 0 } = l.state.get(g.id) || {};
          let refused = false;
          for (const ev of TK.ownEvents(g)) {
            if (!l.ready) return;
            if ((l.seen.get(dOf(ev)) || 0) >= ev.created_at || (!ev.content && !l.seen.has(dOf(ev)))) continue;
            const [ok, why] = await l.publish(ev);
            if (ok || /^(duplicate|replaced|blocked: replaced)/.test(why)) l.seen.set(dOf(ev), ev.created_at);
            else if (/^(rate-limited|timeout)/.test(why)) { l.state.set(g.id, { at, waiting: true }); l.again = false; later(30000); return; } else { refused = true; console.warn(`${url} lehnt ab: ${why}`); }
          }
          l.state.set(g.id, refused ? { at, refused } : { at: Date.now() });
          if (refused) later(300000);
        }
      } finally {
        l.busy = false;
        if (groups().length) changed();
        if (l.again) { l.again = false; l.push(); }
      }
    };
    l.publish = (ev) => new Promise((resolve) => {
      const t = setTimeout(() => { l.acks.delete(ev.id); resolve([false, 'timeout']); }, 10000);
      l.acks.set(ev.id, (ok, why) => { clearTimeout(t); l.acks.delete(ev.id); resolve([ok, why]); });
      send(['EVENT', ev]);
    });
    const onEnd = async () => {
      if (l.ending) return;
      l.ending = true;
      const sub = l.sub;
      try {
        const batch = l.batch.splice(0);
        const older = batch.length ? Math.min(...batch.map((e) => e.created_at)) : 0;
        const news = batch.some((e) => !l.known.has(e.id));
        batch.forEach((e) => remember(e.id));
        await deliver(batch);
        if (sub !== l.sub) return;
        if (news && batch.length >= 50) { // Relays kürzen lange Antworten: seitenweise Älteres holen
          l.paged = true;
          send(['REQ', `tk${l.sub}`, { ...l.filter, until: older }]);
          return;
        }
        // Während deliver() eingetroffene Live-Ereignisse mitnehmen, bevor l.live umschaltet
        while (l.batch.length) {
          const extra = l.batch.splice(0);
          extra.forEach((e) => remember(e.id));
          await deliver(extra);
          if (sub !== l.sub) return;
        }
        l.live = true; // ab jetzt nur noch Neues
        l.liveAt = Date.now();
        l.ready = true;
        // Ohne until-Blättern ist das ursprüngliche Abo bereits offen für alle neuen Ereignisse, ganz ohne doppelten Abruf.
        if (l.paged) send(['REQ', `tk${l.sub}`, { ...l.filter, since: Math.floor(Date.now() / 1000) - REACH }]);
        l.push();
      } finally {
        if (sub === l.sub) l.ending = false;
      }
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
        if (a[0] === 'CLOSED' && a[1] === `tk${l.sub}`) {
          // Ohne Abo käme nichts Neues mehr an: gilt als getrennt, bis es wieder steht. Bei Wiederholung in wachsenden Abständen.
          console.warn(`${url} beendet das Abo: ${a[2]}`);
          if (l.liveAt && Date.now() - l.liveAt > 60000) l.closed = 0;
          l.liveAt = 0;
          l.ready = false; l.live = false;
          clearTimeout(l.renew);
          l.renew = setTimeout(() => { l.topics = ''; subscribe(); }, Math.min(300000, 3000 * 2 ** l.closed++));
          changed();
          return;
        }
        if (a[1] !== `tk${l.sub}`) return;
        if (a[0] === 'EVENT' && a[2] && Array.isArray(a[2].tags)) {
          if (l.live) {
            if (typeof a[2].id === 'string' && l.known.has(a[2].id)) return;
            remember(a[2].id);
            deliver([a[2]]).then(l.push).catch((e) => console.warn(e));
          } else if (l.batch.length < 5000) l.batch.push(a[2]);
        }
        if (a[0] === 'EOSE' && !l.live) onEnd().catch((e) => console.warn(e));
      };
      ws.onclose = () => { if (l.ws !== ws) return; l.ready = false; l.live = false; clearTimeout(l.renew); for (const f of [...l.acks.values()]) f(false, 'timeout'); retry(); changed(); };
    };
    const retry = () => { clearTimeout(l.timer); l.timer = setTimeout(open, Math.min(300000, 3000 * 2 ** l.tries++)); };
    l.open = open;
    l.subscribe = subscribe;
    l.close = () => {
      links.delete(url); clearTimeout(l.timer); clearTimeout(l.later); clearTimeout(l.renew);
      l.ready = false; l.live = false;
      for (const f of [...l.acks.values()]) f(false, 'timeout');
      const { ws } = l; l.ws = null; ws?.close();
    };
    open();
  };

  let wakeTimer;
  const syncNow = () => {
    const want = new Set(active().flatMap((g) => g.relays));
    for (const [url, l] of links) if (!want.has(url)) l.close();
    for (const url of want) {
      const l = links.get(url);
      if (!l) connect(url); else if (l.ws?.readyState === 1) { l.subscribe(); l.push(); }
    }
  };
  TK.sync = {
    // online: verbundene Relays · at: wann zuletzt eines alles angenommen hat · refused: alle verbundenen lehnen etwas ab
    status: (g) => {
      const ls = [...links.values()].filter((l) => l.ready && (!g || g.relays.includes(l.url)));
      const st = g ? ls.map((l) => l.state.get(g.id) || {}) : [];
      return { online: ls.length, at: Math.max(0, ...st.filter((s) => !s.refused && !s.waiting).map((s) => s.at || 0)), refused: st.length > 0 && st.every((s) => s.refused) };
    },
    // Verbindungen an die Gruppen anpassen und Ausstehendes senden
    wake(immediate = false) {
      clearTimeout(wakeTimer);
      if (immediate) syncNow(); else wakeTimer = setTimeout(syncNow, 200);
    },
    // Nach Rückkehr zur App oder ins Netz sofort neu verbinden
    retryNow() {
      for (const l of links.values()) {
        if (!l.ws || l.ws.readyState > 1) { clearTimeout(l.timer); l.tries = 0; l.open(); }
        else if (l.ws.readyState === 1 && !l.ready) { clearTimeout(l.renew); l.closed = 0; l.topics = ''; l.subscribe(); }
      }
    },
    // Beim Verlassen einer Gruppe: Abschied an alle erreichbaren Relays, höchstens zehn Sekunden
    async farewell(g, events) {
      const ls = [...links.values()].filter((l) => l.ready && g.relays.includes(l.url));
      const res = await Promise.all(ls.map(async (l) => {
        let all = true;
        for (const e of events) { const [ok, why] = await l.publish(e); if (why === 'timeout') return false; all = ok && all; }
        return all;
      }));
      return res.some(Boolean);
    },
  };
  addEventListener('online', () => TK.sync.retryNow());
}
