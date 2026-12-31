// Start, Navigation und Ereignisverteilung.
{
  const { $ } = TK;
  const S = TK.state;
  const NAV = { pflege: 'pflege', medikamente: 'pflege', aufgaben: 'pflege', kodex: 'kodex', taube: '', bearbeiten: '', neu: 'neu', statistik: 'statistik', gruppen: 'gruppen', beitritt: 'gruppen', gast: 'gruppen', privatsphaere: 'gruppen', backup: 'gruppen', impressum: 'legal', datenschutz: 'legal', nutzung: 'legal' };
  const TITLE = { kodex: 'Kodex', medikamente: 'Medikamente', aufgaben: 'Aufgaben', beitritt: 'Einladung', neu: 'Neue Taube', statistik: 'Statistik', gruppen: 'Gruppen', privatsphaere: 'Privatsphäre', backup: 'Backup', impressum: 'Impressum', datenschutz: 'Datenschutz', nutzung: 'Nutzungshinweise' };
  let route = '';
  let drawn = 0;
  let drawnDay = ''; // Tag, an dem die Ansicht gezeichnet wurde
  const listScroll = { pflege: 0, kodex: 0, medikamente: 0, aufgaben: 0 };

  const parse = () => {
    const r = location.hash.slice(1);
    let m;
    if ((m = /^(taube|bearbeiten)-([\w-]+)$/.exec(r))) return [m[1], m[2]];
    if ((m = /^medikamente-(\d{4}-\d{2}-\d{2})$/.exec(r))) return ['medikamente', m[1]]; // früherer Tag
    if ((m = /^beitritt-([\w-]+)$/.exec(r))) return ['beitritt', m[1]];
    if ((m = /^gast-([\w-]+)\.([\w-]+)$/.exec(r))) return ['gast', m[1], m[2]];
    return [NAV[r] ? r : 'pflege']; // Startseite
  };

  let broken = null; // Die Datenbank ließ sich nicht öffnen: Jede Ansicht zeigt nur den Grund.
  TK.render = () => {
    if (broken && NAV[parse()[0]] !== 'legal') { // Impressum und Datenschutz brauchen keine Datenbank
      $('#view').innerHTML = TK.h`<div class="wrap empty"><h2>Deine Tauben lassen sich gerade nicht laden</h2><p>${broken.message}</p>${!broken.unusable && TK.h`<p>Bitte andere Tabs mit dem Taubenkodex schließen und neu laden.</p>`}<button class="btn primary" data-act="reload">Neu laden</button></div>`;
      return null;
    }
    TK.onLeave?.();
    TK.onLeave = null;
    const tip = $('#tip');
    if (tip) tip.hidden = true;
    const [name, a, b] = parse();
    const n = ++drawn;
    drawnDay = TK.today();
    const live = () => n === drawn; // asynchrone Ansichten dürfen eine neuere nicht überschreiben
    const el = $('#view');
    document.title = TITLE[name] ? `${TITLE[name]} · Taubenkodex` : 'Taubenkodex';
    TK.$$('#nav a').forEach((x) => (x.dataset.nav === (NAV[name] || TK.home) ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current')));
    TK.$$('#legal a').forEach((x) => (x.hash === `#${name}` ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current')));
    if (NAV[name] !== 'legal') TK.before = location.hash; // Ziel des Zurück-Knopfs der Rechtstexte, etwa eine Einladung
    document.body.dataset.route = name;
    TK.stale = false;
    navDot();
    if (name === 'neu') return TK.views.form(el);
    if (name === 'bearbeiten') return TK.views.form(el, a);
    if (name === 'gast') return TK.views.gast(el, a, b);
    if (name === 'beitritt') return TK.views.beitritt(el, a);
    if (name === 'taube') return TK.views.taube(el, a);
    return TK.views[name](el, a || null, live);
  };

  // Nach einer kleinen Änderung: Auf der Startseite erneuert sich nur, was sich geändert hat, sonst die Ansicht. Fokus und Stelle auf
  // dem Bildschirm bleiben. el: das benutzte Bedienelement, denn auf dem iPhone bekommt ein angetippter Knopf keinen Fokus.
  const marker = (el) => (el?.dataset?.act ? JSON.stringify(Object.entries(el.dataset).filter(([k]) => k !== 'to' && k !== 'mark')) : '');
  const find = (m) => m && TK.$$('#view [data-act]').find((x) => marker(x) === m);
  let opener = ''; // zuletzt in der Ansicht benutzt, dorthin geht der Fokus nach einem Fenster zurück
  TK.refresh = async (el) => {
    const used = marker(el?.closest('#view') ? el : document.activeElement?.closest?.('#view') && document.activeElement) || opener;
    const top = find(used)?.getBoundingClientRect().top;
    const at = scrollY;
    if (broken || drawnDay !== TK.today() || !TK.updateDash?.()) await TK.render();
    const now = find(used);
    scrollTo(0, now && top != null ? scrollY + now.getBoundingClientRect().top - top : at);
    const focus = () => { if (!$('dialog') && (!document.activeElement || document.activeElement === document.body)) find(used)?.focus({ preventScroll: true }); };
    const d = TK.$$('dialog').at(-1);
    if (d) d.addEventListener('close', () => setTimeout(focus)); else focus();
  };

  // Punkt am Menü, wenn jemand auf Aufnahme wartet
  const navDot = () => {
    const n = S.groups.reduce((x, g) => x + (TK.canManage(g) ? S.asks[g.id]?.length || 0 : 0), 0);
    $('#nav [data-nav=gruppen]').classList.toggle('dot', n > 0);
  };
  // Neues aus einer Gruppe: Ansicht erneuern, aber nie mitten in einer Eingabe
  TK.onSync = () => {
    navDot();
    if (!['gruppen', 'gast', 'statistik'].includes(parse()[0])) return;
    if ($('dialog') || document.activeElement?.matches('input, select, textarea')) { TK.stale = true; return; }
    TK.render();
  };

  TK.onAuto = () => {
    if (!drawn || !['pflege', 'kodex', 'backup'].includes(parse()[0]) || $('dialog') || document.activeElement?.matches('input, select, textarea')) return;
    TK.render();
  };

  const arrive = async () => {
    const from = route;
    route = location.hash;
    await TK.render();
    const back = parse()[0] in listScroll && from.startsWith('#taube-');
    scrollTo(0, back ? listScroll[parse()[0]] : 0);
    $('#view').focus({ preventScroll: true });
  };
  TK.go = (r, replace) => {
    if (`#${r}` === location.hash) { arrive(); return; }
    if (replace) location.replace(`#${r}`); else location.hash = r;
  };

  // Gleiche Ansicht, andere Adresse: sofort zeichnen, kein neuer Schritt im Verlauf
  TK.swap = (r) => { history.replaceState(null, '', `#${r}`); route = location.hash; return TK.render(); };

  let asking = false;
  addEventListener('hashchange', async () => {
    if (location.hash === route) return;
    if (TK.dirty) {
      const to = location.hash;
      history.pushState(null, '', route || '#pflege');
      if (asking) return;
      asking = true;
      const ok = await TK.confirm('Änderungen verwerfen?', 'Deine Eingaben sind noch nicht gespeichert.', 'Verwerfen');
      asking = false;
      if (!ok) return;
      TK.dirty = false;
      if (to === location.hash) arrive(); else location.replace(to || '#pflege');
      return;
    }
    TK.$$('dialog').forEach((d) => d.close());
    arrive();
  });
  addEventListener('beforeunload', (e) => { if (TK.dirty) e.preventDefault(); });
  addEventListener('scroll', () => { const r = document.body.dataset.route; if (r in listScroll) listScroll[r] = scrollY; }, { passive: true });

  TK.actions.reload = () => location.reload();
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (el.closest('#view')) opener = marker(el);
    try { await TK.actions[el.dataset.act]?.(el); } catch (x) { console.error(x); TK.toast(x.message, true); }
  });

  // Zweiter Tab oder Rückkehr zur App: Relays immer wecken, Stand neu einlesen außer mitten in einer Eingabe.
  const EDIT_ROUTES = ['neu', 'bearbeiten', 'backup', 'beitritt', 'privatsphaere'];
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !drawn) return;
    TK.sync.retryNow();
    if ($('dialog') || EDIT_ROUTES.includes(parse()[0])) return;
    await TK.store.reload();
    await TK.loadGroups();
    if (free()) redraw();
  });
  const free = () => !$('dialog') && !EDIT_ROUTES.includes(parse()[0]) && document.activeElement?.id !== 'q';
  const redraw = () => {
    const newDay = drawnDay !== TK.today() && $('.dose[data-today]');
    TK.render();
    if (newDay) TK.toast(`Ein neuer Tag hat begonnen. Abgehakt wird jetzt für heute, den ${TK.fmt(TK.today())}.`);
  };
  // Bleibt die App über Mitternacht offen, zeigt sie danach den neuen Tag
  // Hinweise wie „Seit 24 Stunden kein Eintrag“ hängen an der Uhrzeit: Die Übersicht rechnet deshalb jede Minute nach
  let minute = TK.now();
  setInterval(() => {
    if (!drawn || broken || document.visibilityState !== 'visible' || !free()) return;
    if (drawnDay !== TK.today()) redraw(); else if (minute !== TK.now()) TK.updateDash();
    minute = TK.now();
  }, 5000);

  (async () => {
    try {
      await TK.store.init();
      let back = null; let failed = null;
      try { back = await TK.auto.init(); } catch (e) { failed = e; }
      if (back?.back && S.auto.ready) history.replaceState(null, '', back.back);
      route = location.hash;
      await TK.render();
      if (failed) TK.toast(failed.message, true);
      if (back) TK.afterLogin();
    } catch (e) {
      console.warn('Start nicht möglich', e);
      broken = e;
      TK.render();
    }
    if ('serviceWorker' in navigator && location.protocol.startsWith('http') && self === top) {
      // Diese Seite ist fertig geladen: Eine neue Version darf übernehmen und gilt ab dem nächsten Öffnen.
      const takeOver = (w) => { if (w?.state === 'installed') w.postMessage('uebernehmen'); };
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
        const watch = (w) => { takeOver(w); w?.addEventListener('statechange', () => takeOver(w)); };
        watch(reg.waiting); watch(reg.installing);
        reg.addEventListener('updatefound', () => watch(reg.installing));
      }).catch((e) => console.warn('Offline-Modus nicht verfügbar', e));
    }
  })();
}
