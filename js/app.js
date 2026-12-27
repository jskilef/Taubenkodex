// Start, Navigation und Ereignisverteilung.
{
  const { $ } = TK;
  const NAV = { kodex: 'kodex', taube: 'kodex', bearbeiten: 'kodex', neu: 'neu', statistik: 'statistik', gruppen: 'gruppen', gast: 'gruppen', privatsphaere: 'gruppen', backup: 'gruppen' };
  const TITLE = { neu: 'Neue Taube', statistik: 'Statistik', gruppen: 'Gruppen', privatsphaere: 'Privatsphäre', backup: 'Backup' };
  let route = '';
  let drawn = 0;
  let kodexScroll = 0;

  const parse = () => {
    const r = location.hash.slice(1);
    let m;
    if ((m = /^(taube|bearbeiten)-([\w-]+)$/.exec(r))) return [m[1], m[2]];
    if ((m = /^gast-([\w-]+)\.([\w-]+)$/.exec(r))) return ['gast', m[1], m[2]];
    return [NAV[r] ? r : 'kodex'];
  };

  TK.render = () => {
    const [name, a, b] = parse();
    const n = ++drawn;
    const live = () => n === drawn; // asynchrone Ansichten dürfen eine neuere nicht überschreiben
    const el = $('#view');
    document.title = TITLE[name] ? `${TITLE[name]} · Taubenkodex` : 'Taubenkodex';
    TK.$$('#nav a').forEach((x) => (x.dataset.nav === NAV[name] ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current')));
    document.body.dataset.route = name;
    if (name === 'neu') return TK.views.form(el);
    if (name === 'bearbeiten') return TK.views.form(el, a);
    if (name === 'gast') return TK.views.gast(el, a, b);
    if (name === 'taube') return TK.views.taube(el, a);
    return TK.views[name](el, null, live);
  };

  const arrive = async () => {
    const from = route;
    route = location.hash;
    await TK.render();
    const back = parse()[0] === 'kodex' && from.startsWith('#taube-');
    scrollTo(0, back ? kodexScroll : 0);
    $('#view').focus({ preventScroll: true });
  };
  TK.go = (r, replace) => {
    if (`#${r}` === location.hash) { arrive(); return; }
    if (replace) location.replace(`#${r}`); else location.hash = r;
  };

  addEventListener('hashchange', async () => {
    if (location.hash === route) return;
    if (TK.dirty) {
      const to = location.hash;
      history.pushState(null, '', route || '#kodex');
      if (!await TK.confirm('Änderungen verwerfen?', 'Deine Eingaben sind noch nicht gespeichert.', 'Verwerfen')) return;
      TK.dirty = false;
      if (to === location.hash) arrive(); else location.replace(to || '#kodex');
      return;
    }
    TK.$$('dialog').forEach((d) => d.close());
    arrive();
  });
  addEventListener('beforeunload', (e) => { if (TK.dirty) e.preventDefault(); });
  addEventListener('scroll', () => { if (document.body.dataset.route === 'kodex') kodexScroll = scrollY; }, { passive: true });

  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    try { await TK.actions[el.dataset.act]?.(el); } catch (x) { console.error(x); TK.toast(x.message, true); }
  });

  // Zweiter Tab oder Rückkehr zur App: Stand neu einlesen, außer mitten in einer Eingabe.
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !route || $('dialog') || ['neu', 'bearbeiten', 'backup'].includes(parse()[0])) return;
    await TK.store.reload();
    if (document.activeElement?.id !== 'q') TK.render();
  });

  (async () => {
    try {
      await TK.store.init();
      route = location.hash;
      await TK.render();
    } catch (e) {
      console.error(e);
      $('#view').innerHTML = TK.h`<div class="wrap empty"><h2>Die Datenbank lässt sich nicht öffnen</h2><p>${e.message}</p><p>Bitte andere Tabs mit dem Taubenkodex schließen und neu laden.</p></div>`;
    }
    if ('serviceWorker' in navigator && location.protocol.startsWith('http') && self === top) {
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline-Modus nicht verfügbar', e));
    }
  })();
}
