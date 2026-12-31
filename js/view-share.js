// Gruppen, Privatsphäre-Standard und Backup.
{
  const { h, $, icon } = TK;
  const S = TK.state;
  const REPO = TK.REPO = 'https://github.com/jskilef/Taubenkodex';
  const TABS = { gruppen: 'Gruppen', privatsphaere: 'Privatsphäre', backup: 'Backup' };
  const frame = (tab, body) => h`<div class="wrap narrow"><nav class="tabs" aria-label="Gruppen, Privatsphäre und Backup">${Object.entries(TABS).map(([k, l]) => h`<a href="#${k}" ${k === tab && TK.raw('aria-current="page"')}>${l}</a>`)}</nav>${body}
    <footer class="about">Taubenkodex ${TK_VERSION} · <a href="${REPO}/blob/HEAD/CHANGELOG.md" target="_blank" rel="noopener">Neuerungen</a> · <a href="${REPO}" target="_blank" rel="noopener">Quellcode</a> · <a href="${REPO}/blob/HEAD/LICENSE" target="_blank" rel="noopener">Freie Software (AGPL)</a></footer></div>`;
  const run = async (fn) => { try { await fn(); } catch (e) { if (e.name !== 'AbortError') TK.toast(e.message || 'Das hat nicht geklappt.', true); } };
  const group = (el) => S.groups.find((g) => g.id === el.closest('[data-group]').dataset.group);

  // ---------- Gruppen ----------
  TK.canManage = (g) => g.status === 'aktiv' && !!TK.groupState(g)?.admins.includes(S.me);
  const plural = (n, one, many) => (n === 1 ? one : `${n} ${many}`);
  const roleOf = (st, pk) => (!st.admins.includes(pk) ? '' : pk === st.founder ? 'Gründung' : 'Admin');
  const clock = (ts) => new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const syncLine = (g) => {
    if (!g.auto) return h`<p class="sync">Automatischer Abgleich ist aus.</p>`;
    const { online, at, refused } = TK.sync.status(g);
    if (refused) return h`<p class="sync warn">Die Server lehnen deine Einträge gerade ab. Neues von dir ist noch nicht bei der Gruppe. Die App versucht es weiter. Bleibt es dabei, trag unter „Weitere Einstellungen“ andere Server ein.</p>`;
    return online ? h`<p class="sync on">${at ? `Automatisch abgeglichen, zuletzt um ${clock(at)}` : 'Wird abgeglichen …'}</p>`
      : h`<p class="sync">Gerade keine Verbindung. Der Abgleich holt alles von selbst nach.</p>`;
  };
  const moreWays = (g, folder) => h`<details><summary>Weitere Einstellungen</summary><div class="more">
      <label class="switch">Automatisch abgleichen<input type="checkbox" id="auto-${g.id}" data-auto ${g.auto && TK.raw('checked')}></label>
      <p class="hint">Läuft verschlüsselt über mehrere unabhängige öffentliche Server (Nostr-Relays). Sie können weder Namen noch Tauben lesen, sehen aber IP-Adresse und Zeitpunkt. Gelöschtes verschwindet dort in der Regel, garantieren lässt es sich nicht.</p>
      <h3>Ohne automatischen Abgleich</h3><div class="btns"><button class="btn small" data-act="send-file">${icon(TK.canShareFiles() ? 'share' : 'down')}Gruppendatei ${TK.canShareFiles() ? 'senden' : 'speichern'}</button><button class="btn small" data-act="import">${icon('up')}Datei einlesen</button>
        ${TK.canFolder() && h`<button class="btn small" data-act="sync-folder">${icon('folder')}${folder ? `Mit „${folder}“ abgleichen` : 'Cloud-Ordner verbinden'}</button>`}<button class="btn small quiet" data-act="relays">Server ändern</button></div>
      <button class="link danger-text" data-act="leave">Gruppe verlassen</button></div></details>`;
  const groupPanel = (g, folder) => {
    if (g.status === 'draussen') {
      return h`<section class="panel" data-group="${g.id}"><h2>${g.name}</h2><p>Du gehörst nicht mehr zu dieser Gruppe. Deine Zahlen werden zurückgezogen, deine eigenen Daten hier bleiben unverändert.</p><button class="btn" data-act="forget">Aus der Liste entfernen</button></section>`;
    }
    if (g.status === 'wartet') {
      return h`<section class="panel" data-group="${g.id}"><h2>${g.name}</h2><p>Deine Anfrage ist unterwegs. Sobald eine Admin-Person dich aufnimmt, erscheint die Gruppe hier von selbst.</p>
        <p class="hint">Dauert es länger, gib kurz Bescheid oder bitte um einen neuen Link. Nach einem Ausschluss gelten alte Links nicht mehr.</p>${syncLine(g)}${moreWays(g, folder)}</section>`;
    }
    const st = TK.groupState(g);
    const admin = TK.canManage(g);
    const packs = new Map(S.packages.filter((p) => p.groupId === g.id).map((p) => [p.senderId, p]));
    const people = [...st.members].filter(([pk]) => !packs.get(pk)?.left);
    const asks = S.asks[g.id] || [];
    return h`<section class="panel group" data-group="${g.id}"><header><h2>${g.name}</h2>${admin && h`<button class="round" data-act="rename-group" aria-label="Gruppe umbenennen">${icon('edit')}</button>`}</header>${syncLine(g)}
      ${asks.length > 0 && (admin ? asks.map((a) => h`<div class="ask"><p><b>${a.name}</b> möchte in die Gruppe.${a.known && ' Dieses Gerät wurde schon einmal ausgetragen.'}</p><p class="hint">Nimm nur auf, wen du kennst. Den Namen kann jede Person frei wählen, frag im Zweifel kurz nach.</p>
        <div class="btns"><button class="btn primary" data-act="accept" data-pk="${a.pk}">Aufnehmen</button><button class="btn" data-act="decline" data-pk="${a.pk}">Ablehnen</button></div></div>`)
    : h`<p class="hint">${plural(asks.length, 'Eine Person wartet', 'Personen warten')} auf die Aufnahme durch eine Admin-Person.</p>`)}
      ${TK.twinCounts(g) && h`<p class="note">Gerade zählen hier die Tauben eines anderen Geräts mit deiner Kennung, vermutlich aus demselben Backup. Es gilt immer das Gerät, auf dem zuletzt etwas geändert wurde. Nutze Gruppen am besten nur auf einem. <button class="link" data-act="claim">Dieses Gerät zählen</button></p>`}
      ${TK.groupSummary(g.id)}
      <button class="btn primary" data-act="invite">${icon('plus')}Jemanden einladen</button>
      <h3>${plural(people.length, '1 Pflegestelle', 'Pflegestellen')}</h3><ul class="people">${people.map(([pk, first]) => {
    const p = packs.get(pk);
    const n = p ? p.birds.length + p.anon.length : 0;
    const name = pk === S.me ? S.settings.memberName : p?.senderName || first;
    return h`<li><div><b>${name}</b>${pk === S.me && ' (du)'}${roleOf(st, pk) && h`<span class="role">${roleOf(st, pk)}</span>`}<small>${pk === S.me ? 'dieses Gerät' : n ? `trägt zur Statistik bei, Stand ${TK.fmtTime(p.createdAt)}` : 'noch keine Zahlen'}</small></div>
        ${admin && pk !== S.me && h`<button class="btn small" data-act="member" data-pk="${pk}" aria-label="${name} verwalten">Verwalten</button>`}</li>`;
  })}</ul>
      ${[...packs.values()].filter((p) => p.birds.length && !p.left).map((p) => h`<div class="member"><h3>Tauben von ${p.senderName}</h3><div class="cards small">${p.birds.map((b) => TK.card(b, `#gast-${p.id}.${b.id}`))}</div></div>`)}
      ${admin && !g.demoSk && S.birds.some((b) => b.demo) && h`<button class="link" data-act="demo-member">Mit einem Beispielmitglied ausprobieren</button>`}
      ${moreWays(g, folder)}</section>`;
  };
  TK.views.gruppen = async (el, _, live) => {
    const folders = await Promise.all(S.groups.map((g) => TK.folderName(TK.groupFolderKey(g))));
    if (!live()) return;
    const { full, anon, over } = TK.shareSets();
    const hidden = S.birds.filter((b) => !b.demo).length - full.length - anon.length - over;
    const opened = TK.$$('.group details[open], [data-group] details[open]').map((d) => d.closest('[data-group]').dataset.group);
    el.innerHTML = frame('gruppen', h`<h1>Gruppen</h1>
      ${!S.groups.length && h`<p class="lead">Seht gemeinsam, wie viele Tauben ihr aufgenommen habt und was ihnen fehlte. Eine Person gründet die Gruppe und verschickt einen Link. Danach gleichen sich die Geräte von selbst ab, ohne Konto und ohne zentralen Server.</p>`}
      ${S.groups.map((g, i) => groupPanel(g, folders[i]))}
      <div class="btns"><button class="btn ${!S.groups.length && 'primary'}" data-act="new-group">${icon('plus')}Gruppe gründen</button><button class="btn" data-act="join-group">${icon('group')}Einladung annehmen</button></div>
      <section class="panel"><header><h2>Was du teilst</h2><a class="btn small" href="#privatsphaere">Ändern</a></header>
        <ul class="share-sum">${TK.FEATURES.steckbriefe && h`<li>${icon('group')}<b>${full.length}</b> mit Steckbrief</li>`}<li>${icon('chart')}<b>${anon.length}</b> in der Gruppenstatistik</li><li>${icon('lock')}<b>${hidden}</b> privat</li></ul>
        ${over > 0 && h`<p class="note">Je Pflegestelle zählen höchstens ${TK.num(TK.MAX_SHARE)} Tauben, die zuletzt aufgenommenen zuerst. ${over === 1 ? 'Eine ältere fehlt' : `${TK.num(over)} ältere fehlen`} deshalb in der Gruppenstatistik.</p>`}
        <p class="hint">Gilt für alle deine Gruppen. Namen, Fotos und Fundorte deiner Tauben bleiben auf deinem Gerät. Beispieltauben zählen nicht mit.</p></section>`);
    TK.$$('[data-group]', el).forEach((p) => { if (opened.includes(p.dataset.group)) p.querySelector('details')?.setAttribute('open', ''); });
    TK.$$('[data-auto]', el).forEach((x) => x.addEventListener('change', () => run(async () => { await TK.updateGroup(group(x).id, { auto: x.checked }); x.blur(); TK.render(); })));
  };

  // Name und Freigabe werden einmal beim Gründen oder Beitreten gefragt
  // In der ersten Gruppe ist Mitzählen vorausgewählt, danach gilt die bisherige Wahl.
  const suggested = () => (!S.groups.length && S.settings.privacy.level === 'privat' ? 'statistik' : S.settings.privacy.level);
  const setupFields = () => h`<label class="field">Name deiner Pflegestelle (sieht die Gruppe)<input id="g-me" name="me" maxlength="60" value="${S.settings.memberName}" placeholder="Ein Spitzname genügt"></label>
    <fieldset><legend>Was darf die Gruppe von deinen Tauben wissen?</legend><div class="levels">${[...(TK.FEATURES.steckbriefe ? [['gruppe', 'Steckbriefe', 'Mit Stadtteil, aber ohne genaue Fundstelle']] : []), ['statistik', 'Zahlen ohne Namen', 'Aufnahmen, Befunde und Ausgänge für die gemeinsame Statistik, ohne Namen, Fotos und Orte der Tauben. Angezeigt werden nur Summen, technisch bleibt erkennbar, was von dir kommt'], ['privat', 'Vorerst nichts', 'Du siehst nur die Zahlen der anderen']].map(([k, l, t]) => h`<label class="level"><input type="radio" name="level" value="${k}" ${k === suggested() && TK.raw('checked')}><span><b>${l}</b><small>${t}</small></span></label>`)}</div></fieldset>
    <p class="hint">Lässt sich jederzeit ändern, auch für einzelne Tauben. Der Abgleich läuft Ende-zu-Ende-verschlüsselt über öffentliche Server, die nichts davon lesen können. Sie sehen aber deine IP-Adresse und den Zeitpunkt. <a href="#datenschutz">Mehr zum Datenschutz</a></p>`;
  const saveSetup = async (fd) => {
    const memberName = TK.str(fd.get('me'), 60);
    if (!memberName) return 'Bitte einen Namen für deine Pflegestelle angeben.';
    const level = fd.get('level');
    await TK.store.saveSettings({ memberName, ...(level !== S.settings.privacy.level && { privacy: TK.cleanPrivacy({ ...S.settings.privacy, level }) }) });
    return '';
  };
  const hosted = () => location.protocol.startsWith('http') && self === top;
  const inviteText = (g) => (hosted() ? `${location.origin}${location.pathname}#beitritt-${TK.inviteCode(g)}` : `TK2-${TK.inviteCode(g)}`);
  const qr = (text) => {
    const q = qrcode(0, 'L');
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return TK.raw(`<svg class="qr" viewBox="-4 -4 ${n + 8} ${n + 8}" role="img" aria-label="QR-Code der Einladung" shape-rendering="crispEdges"><path d="M-4-4h${n + 8}v${n + 8}h-${n + 8}z" fill="#fff"/><path d="${d}" fill="#111"/></svg>`);
  };
  const invite = (g) => {
    const text = inviteText(g);
    return TK.sheet({
      title: `In „${g.name}“ einladen`,
      body: h`${hosted() && h`<p>Neben dir? Einfach mit der Handykamera scannen.</p>${qr(text)}<p>Woanders? Schick den Link per Messenger.</p>`}
        ${!hosted() && h`<p>Dieser Code wird unter „Einladung annehmen“ eingefügt. Einen Link zum Antippen und einen QR-Code gibt es, sobald die App unter einer Webadresse läuft.</p>`}
        <textarea id="invite" class="code" readonly rows="3" aria-label="Einladung">${text}</textarea>
        <div class="btns">${typeof navigator.share === 'function' && h`<button type="button" class="btn primary" data-act="share-invite">${icon('share')}Senden</button>`}<button type="button" class="btn" data-act="copy-invite">${icon('copy')}Kopieren</button></div>
        <p class="hint">Der Link allein öffnet nichts: Eine Admin-Person muss jede Anfrage bestätigen.</p>`,
    });
  };
  const joinWith = async (g, fd) => {
    if (S.groups.some((x) => x.id === g.id && x.status === 'aktiv')) return 'In dieser Gruppe bist du schon.';
    const err = await saveSetup(fd);
    if (err) return err;
    await TK.askToJoin(g);
    return '';
  };
  TK.views.beitritt = (el, code) => {
    let g;
    try { g = TK.readInvite(`TK2-${code}`); } catch (e) { el.innerHTML = h`<div class="wrap empty"><h2>Einladung nicht lesbar</h2><p>${e.message}</p><a class="btn" href="#gruppen">Zu den Gruppen</a></div>`; return; }
    if (S.groups.some((x) => x.id === g.id && x.status === 'aktiv')) { TK.go('gruppen', true); return; }
    el.innerHTML = h`<form class="wrap narrow" id="join-form" novalidate><div class="brand"><span class="lens" aria-hidden="true"></span><h1>Einladung in „${g.name}“</h1></div>
      <p class="lead">Der Taubenkodex ist ein Pflegebuch für Taubenpflegestellen. Deine Einträge liegen auf deinem Gerät, ein Konto brauchst du nicht.</p>
      <section class="panel">${setupFields()}</section><p class="form-error" role="alert"></p><button class="btn primary">Beitritt anfragen</button>
      <p class="hint">Hast du die App schon auf dem Startbildschirm? Dann öffne sie dort und füge den Link unter Gruppen bei „Einladung annehmen“ ein. Auf dem iPhone haben Browser und installierte App getrennte Speicher.</p></form>`;
    $('#join-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#join-form .btn');
      if (btn.disabled) return;
      btn.disabled = true;
      const err = await joinWith(g, new FormData(e.target)).catch((x) => x.message);
      if (!e.target.isConnected) return; // schon auf einer anderen Seite
      if (err) { btn.disabled = false; $('#join-form .form-error').textContent = err; return; }
      TK.go('gruppen', true);
    });
  };

  // Nimmt Gruppendateien und Backups an, egal von welcher Stelle aus.
  let restoring = false;
  TK.importFile = async (file) => {
    const o = await TK.readFile(file);
    if (o.kind === 'gruppe') {
      const { g, any } = await TK.importGroupFile(o);
      TK.toast(any ? `Neues für „${g.name}“ eingelesen` : 'Alles war schon auf dem neuesten Stand');
      TK.render();
      return;
    }
    await openBackup(o);
  };
  const openBackup = async (o) => {
    if (restoring) { TK.toast('Ein Backup wird gerade schon eingespielt.'); return null; }
    let data = o;
    const lock = o.enc && await TK.auto.lock();
    if (lock?.salt === o.enc?.salt && lock) data = await TK.openBackup(o, lock); // eigenes Backup: Schlüssel ist schon da
    else if (o.enc) {
      data = null;
      await TK.sheet({
        title: 'Backup ist geschützt', submit: 'Entsperren',
        body: h`<label class="field">Passwort<input id="b-unlock" type="password" name="pass" autocomplete="off"></label>`,
        onSubmit: async (fd) => { data = await TK.openBackup(o, fd.get('pass')); },
      });
      if (!data) return;
    }
    const n = Array.isArray(data.birds) ? data.birds.length : 0;
    const tasks = Array.isArray(data.tasks) ? data.tasks.length : 0;
    const nTasks = (x) => (x === 1 ? '1 Aufgabe' : `${x} Aufgaben`);
    let mode;
    const ok = await TK.sheet({
      title: 'Backup einspielen', submit: 'Einspielen',
      body: h`<p>${n === 1 ? '1 Taube' : `${n} Tauben`}${tasks > 0 && ` und ${nTasks(tasks)}`}, gesichert am ${TK.fmtTime(Number(data.createdAt) || 0)}.</p>
        <div class="levels"><label class="level"><input type="radio" name="mode" value="merge" checked><span><b>Zusammenführen</b><small>Vorhandenes bleibt. Bei derselben Taube gilt der neuere Stand, bei Aufgaben je Termin die spätere Änderung. Gruppen und Einstellungen kommen nicht mit.</small></span></label>
        <label class="level"><input type="radio" name="mode" value="replace"><span><b>Alles ersetzen</b><small>Löscht zuerst die ${S.birds.length} Tauben auf diesem Gerät. Bringt auch deine Gruppen mit, zum Beispiel aufs neue Handy. Das alte Gerät sollte danach nicht mehr in den Gruppen mitmachen.</small></span></label></div>`,
      onSubmit: (fd) => { mode = fd.get('mode'); },
    });
    if (!ok) return null;
    restoring = true;
    try {
      TK.toast('Backup wird eingespielt, bitte die App offen lassen');
      const gaps = () => [
        data.missing && (data.missing === 1 ? 'ein Foto fehlt' : `${data.missing} Fotos fehlen`),
        data.missingFiles && (data.missingFiles === 1 ? 'eine Datei fehlt' : `${data.missingFiles} Dateien fehlen`),
      ].filter(Boolean).join(' und ');
      const done = await TK.restoreBackup(data, mode, () => TK.confirm('Das Backup ist unvollständig',
        `In der Datei ist nicht alles lesbar: ${gaps()}. ${TK.FEATURES.autoBackup ? 'Bei automatischen Backups liegen Fotos und Dateien einzeln daneben.' : 'Vielleicht wurde sie nur teilweise übertragen.'} ${mode === 'merge'
          ? 'Fotos und Dateien, die schon auf diesem Gerät sind, bleiben erhalten. Spielst du später das vollständige Backup ein, kommt der Rest dazu.'
          : 'Beim Ersetzen wird trotzdem alles auf diesem Gerät gelöscht, auch Fotos und Dateien, die hier noch in Ordnung sind. Besser zuerst ein vollständiges Backup besorgen.'}`, 'Trotzdem einspielen', mode === 'replace'));
      if (done === null) { TK.toast('Nicht eingespielt. Auf diesem Gerät ist alles wie vorher.'); return null; }
      if (data.missing || data.missingFiles) {
        TK.toast(`Übernommen, aber ${gaps()}.`, true);
      } else TK.toast(done ? `${done === 1 ? '1 Taube' : `${done} Tauben`} übernommen${data.renumbered ? `, ${data.renumbered} mit neuer Nummer, weil die alte schon vergeben war` : ''}${tasks && data.tasksChanged ? `, dazu ${nTasks(data.tasksChanged)}` : ''}` : data.tasksChanged ? `${nTasks(data.tasksChanged)} übernommen` : 'Alles war schon auf dem neuesten Stand');
      TK.render();
      const lid = [...Object.values(data.photoFiles || {}), ...Object.values(data.docFiles || {})].map((f) => /-(?:foto|datei)-.+-([0-9a-f]{8})\.json$/.exec(String(f))?.[1]).find(Boolean);
      return { mode, lock: o.enc && data.key ? { id: lid || TK.uuid().slice(0, 8), key: data.key, salt: o.enc.salt, iterations: Number(o.enc.iterations) } : null };
    } finally { restoring = false; }
  };

  const onlyAdmin = (g) => { const st = TK.groupState(g); return st?.admins.length === 1 && st.admins[0] === S.me && st.members.size > 1; };
  // Zieht die eigenen Zahlen zurück und meldet ab. ok: false, wenn gerade kein Server erreichbar ist
  const withdraw = async (g) => {
    const bye = await TK.sayGoodbye(g.id);
    const ok = !bye.length || await TK.sync.farewell(g, bye);
    if (!ok) TK.stay(g.id);
    return { ok, bye };
  };

  Object.assign(TK.actions, {
    'new-group': async () => {
      let g;
      await TK.sheet({
        title: 'Gruppe gründen', submit: 'Gründen',
        body: h`<label class="field">Name der Gruppe<input id="g-name" name="name" maxlength="60" placeholder="z. B. Stadttauben Nord"></label>${setupFields()}`,
        onSubmit: async (fd) => {
          const name = TK.str(fd.get('name'), 60);
          if (!name) return 'Bitte einen Namen für die Gruppe angeben.';
          const err = await saveSetup(fd);
          if (err) return err;
          g = await TK.foundGroup(name);
        },
      });
      if (g) { TK.render(); invite(g); }
    },
    'join-group': async () => {
      if (await TK.sheet({
        title: 'Einladung annehmen', submit: 'Beitritt anfragen',
        body: h`<label class="field">Link oder Code aus der Einladung<textarea id="g-code" name="code" class="code" rows="3" autocomplete="off" placeholder="Hier einfügen"></textarea></label>${setupFields()}`,
        onSubmit: async (fd) => { const err = await joinWith(TK.readInvite(fd.get('code')), fd); if (err) return err; },
      })) TK.render();
    },
    invite: (el) => { const g = group(el); if (g) invite(g); },
    'copy-invite': async () => {
      const t = $('#invite');
      try { await navigator.clipboard.writeText(t.value); TK.toast('Einladung kopiert'); } catch { t.select(); TK.toast('Bitte den markierten Text von Hand kopieren'); }
    },
    'share-invite': () => run(() => navigator.share({ title: 'Einladung in den Taubenkodex', text: `Komm in unsere Gruppe im Taubenkodex: ${$('#invite').value}` })),
    accept: (el) => run(async () => {
      const g = group(el);
      const a = g && S.asks[g.id]?.find((x) => x.pk === el.dataset.pk);
      if (!a) { TK.render(); return; }
      await TK.groupAct(g.id, { t: 'aufnahme', m: a.pk, n: a.name });
      TK.toast(`${a.name} ist jetzt dabei`);
      TK.render();
    }),
    decline: (el) => run(async () => { const g = group(el); if (!g) return; await TK.declineAsk(g.id, el.dataset.pk); TK.render(); }),
    claim: (el) => run(async () => { const g = group(el); if (!g) return; await TK.claimGroup(g.id); TK.toast('Jetzt zählen die Tauben auf diesem Gerät'); TK.render(); }),
    'demo-member': (el) => run(async () => { const g = group(el); if (!g) return; await TK.demoMember(g.id); TK.render(); }),
    'rename-group': async (el) => {
      const g = group(el);
      if (!g) return;
      if (await TK.sheet({
        title: 'Gruppe umbenennen', submit: 'Speichern', body: h`<label class="field">Name<input id="g-rename" name="name" maxlength="60" value="${g.name}"></label>`,
        onSubmit: async (fd) => { const n = TK.str(fd.get('name'), 60); if (!n) return 'Bitte einen Namen angeben.'; await TK.groupAct(g.id, { t: 'name', n }); },
      })) TK.render();
    },
    member: async (el) => {
      const g = group(el); if (!g) return; const { pk } = el.dataset;
      const st = TK.groupState(g); if (!st?.members.has(pk)) { TK.render(); return; }
      const name = S.packages.find((p) => p.groupId === g.id && p.senderId === pk)?.senderName || st.members.get(pk);
      const isAdmin = st.admins.includes(pk);
      const mayRemove = !isAdmin || st.admins.indexOf(S.me) < st.admins.indexOf(pk);
      let act = null;
      await TK.sheet({
        title: name,
        body: h`${!isAdmin && h`<div><button type="button" class="btn" data-do="admin">Zur Admin-Person machen</button><p class="hint">Darf dann auch aufnehmen, ausschließen und weitere Admins ernennen.</p></div>`}
          ${isAdmin && mayRemove && h`<button type="button" class="btn" data-do="kein-admin">Admin-Rechte entziehen</button>`}
          ${mayRemove ? h`<button type="button" class="btn danger" data-do="ausschluss">Aus der Gruppe ausschließen</button>`
    : h`<p>${name} ist länger Admin als du. Entziehen oder ausschließen kann nur, wer in der Gruppe früher Admin wurde.</p>`}`,
        onOpen: (d) => d.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b) { act = b.dataset.do; d.close(); } }),
      });
      if (!act) return;
      if (act === 'ausschluss' && !await TK.confirm(`${name} ausschließen?`, 'Alles Neue wird ab jetzt mit einem anderen Schlüssel gesichert, und alte Einladungslinks gelten nicht mehr. Was schon auf dem anderen Gerät liegt, lässt sich nicht zurückholen.', 'Ausschließen')) return;
      await TK.groupAct(g.id, { t: act, m: pk });
      TK.toast({ admin: `${name} ist jetzt Admin`, 'kein-admin': 'Admin-Rechte entzogen', ausschluss: `${name} ist ausgeschlossen` }[act]);
      TK.render();
    },
    leave: async (el) => {
      const g = group(el);
      if (!g) return;
      const manual = !g.auto ? 'Der automatische Abgleich ist aus; die anderen erfahren hierdurch nicht von deinem Austritt. ' : '';
      if (!await TK.confirm(`„${g.name}“ verlassen?`, `${onlyAdmin(g) ? 'Du bist die einzige Admin-Person. Ohne dich kann niemand mehr aufnehmen oder ausschließen, ernenne besser vorher jemanden. ' : ''}${manual}Deine Zahlen werden aus der Gruppenstatistik zurückgezogen. Deine eigenen Tauben bleiben hier erhalten.`, 'Verlassen')) return;
      if (!(await withdraw(g)).ok && g.auto && !await TK.confirm('Keine Verbindung', 'Die anderen können gerade nicht informiert werden. Deine Zahlen bleiben dann bei ihnen in der Statistik.', 'Trotzdem verlassen')) return;
      await TK.dropGroup(g.id);
      TK.render();
    },
    forget: async (el) => { const g = group(el); if (!g) return; await TK.dropGroup(g.id); TK.render(); },
    relays: async (el) => {
      const g = group(el);
      if (!g) return;
      if (await TK.sheet({
        title: 'Server für den Abgleich', submit: 'Speichern',
        body: h`<label class="field">Eine Adresse pro Zeile<textarea id="g-relays" name="relays" class="code" rows="5">${g.relays.join('\n')}</textarea></label><p class="hint">Alle in der Gruppe brauchen mindestens eine gemeinsame Adresse. Neue Einladungen enthalten deine Liste. Leer lassen für die Voreinstellung.</p>`,
        onSubmit: async (fd) => {
          const lines = [...new Set(fd.get('relays').split(/\s+/).filter(Boolean))];
          if (lines.length > 8 || lines.some((u) => !TK.validRelay(u))) return 'Adressen müssen mit wss:// beginnen, höchstens acht.';
          await TK.updateGroup(g.id, { relays: TK.cleanRelays(lines) });
        },
      })) TK.render();
    },
    'send-file': (el) => run(async () => {
      const g = group(el); if (!g) return;
      const f = await TK.groupFile(g);
      if (TK.canShareFiles()) await TK.shareFile(f.name, f.text); else { await TK.saveFile(f.name, f.text); TK.toast('Gruppendatei gespeichert'); }
    }),
    'sync-folder': (el) => run(async () => {
      const g = group(el); if (!g) return;
      const r = await TK.syncGroupFolder(g);
      TK.toast(`Mit „${r.dir}“ abgeglichen, ${r.fresh ? 'es gab Neues' : 'nichts Neues'}`);
      TK.render();
    }),
    import: () => run(async () => { const file = await TK.pickFile(); if (file) await TK.importFile(file); }),
  });

  // ---------- Privatsphäre ----------
  TK.views.privatsphaere = (el) => {
    const own = S.birds.filter((b) => b.privacy);
    el.innerHTML = frame('privatsphaere', h`<h1>Privatsphäre</h1>
      <p class="lead">Dein Standard für alle Tauben. Im Formular jeder Taube kannst du davon abweichen.</p>
      <form id="privacy-form"><section class="panel"><label class="field">Name deiner Pflegestelle (sieht die Gruppe)<input id="p-me" name="me" maxlength="60" value="${S.settings.memberName}"></label></section>
      <section class="panel"><h2>Standard-Freigabe</h2>${TK.privacyFields(S.settings.privacy)}</section></form>
      ${own.length > 0 && h`<section class="panel"><h2>Tauben mit eigener Einstellung</h2><ul class="lines">${own.map((b) => h`<li><a href="#bearbeiten-${b.id}">${TK.nr(b.nr)} ${TK.birdName(b)}</a><span>${TK.LEVELS[b.privacy.level].label}</span></li>`)}</ul></section>`}`);
    $('#privacy-form').addEventListener('submit', (e) => e.preventDefault());
    $('#privacy-form').addEventListener('change', (e) => run(async () => {
      const fd = new FormData(e.currentTarget);
      // Nur was gerade geändert wurde: Das andere kann ein zweiter Tab inzwischen umgestellt haben
      await TK.store.saveSettings(e.target.name === 'me' ? { memberName: TK.str(fd.get('me'), 60) } : (s) => ({ privacy: TK.readPrivacy(fd, s.privacy) }));
      TK.toast('Gespeichert');
    }));
  };

  // ---------- Backup ----------
  const label = () => TK.PROVIDERS[S.auto.provider].label;
  const autoPanel = () => {
    const x = S.auto;
    if (x) {
      const status = !x.ready ? 'Verbunden, aber noch nicht eingerichtet.' : x.need ? 'Pausiert, bis du die Verbindung kurz bestätigst.' : x.error ? `${x.error} Die App versucht es weiter.` : x.pending ? 'Neue Änderungen werden gleich gesichert.' : x.last ? 'Alles gesichert.' : 'Startet, sobald du die erste eigene Taube einträgst.';
      return h`<section class="panel auto"><h2>Automatisches Backup</h2><p class="sync ${x.ready && !x.need && !x.error ? 'on' : ''}">${label()}: ${status}</p>
        <p class="hint">${x.locked ? 'Mit Passwort verschlüsselt.' : x.ready ? 'Ohne Passwort gesichert.' : ''} Gesichert wird kurz nach jeder Änderung, solange die App offen ist, sonst beim nächsten Öffnen. Es bleiben die letzten 10 Sicherungstage und je ein Stand der letzten 6 Monate.</p>
        <div class="btns">${!x.ready ? h`<button class="btn primary" data-act="cloud-protect">Einrichtung abschließen</button>` : x.need ? h`<button class="btn primary" data-act="cloud-again">Verbindung bestätigen</button>` : h`<button class="btn primary" data-act="cloud-now">${icon('cloud')}Jetzt sichern</button>`}
          ${x.ready && h`<button class="btn quiet" data-act="cloud-protect">Passwort ändern</button>`}<button class="btn quiet" data-act="cloud-off">Beenden</button></div></section>`;
    }
    const usable = (p) => (p === 'ordner' ? TK.canFolder() : TK.canCloud() && TK.cloudId(p));
    const why = (p) => (p === 'ordner' ? 'Geht in Chrome und Edge am Computer' : TK.canCloud() ? 'Noch nicht freigeschaltet' : 'Geht nur in der App unter ihrer eigenen https-Adresse');
    return h`<section class="panel auto"><h2>Automatisches Backup</h2><p>Einmal verbinden, danach sichert die App deine Tauben und Fotos von allein. Sie sieht dort nur ihre eigenen Dateien.</p>
      <div class="clouds">${Object.entries(TK.PROVIDERS).map(([k, p]) => h`<button class="cloud" data-act="cloud-connect" data-p="${k}" ${!usable(k) && TK.raw('disabled')}>${icon(k === 'ordner' ? 'folder' : 'cloud')}<span><b>${p.label}</b><small>${usable(k) ? p.hint : why(k)}</small></span></button>`)}</div></section>`;
  };
  const protect = async () => {
    const ok = await TK.sheet({
      title: 'Backup schützen', submit: 'Fertig',
      body: h`<p>Dein Backup enthält Fundorte und die Schlüssel deiner Gruppen. Mit Passwort kann es auch der Cloud-Anbieter nicht lesen.</p>
        <label class="field">Passwort (mindestens 8 Zeichen)<input id="c-pass" name="pass" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <p class="hint">Schreib es dir auf. Auf einem neuen Gerät kommst du ohne das Passwort nicht mehr an das Backup, und niemand kann es zurücksetzen.</p>
        <label class="check"><input type="checkbox" name="open">Ohne Passwort sichern</label>`,
      onSubmit: async (fd) => {
        const pass = fd.get('pass');
        if (fd.get('open') ? pass : pass.length < 8) return fd.get('open') ? 'Bitte entweder ein Passwort eingeben oder ohne Passwort sichern.' : 'Bitte mindestens 8 Zeichen eingeben oder „Ohne Passwort sichern“ wählen.';
        await TK.auto.protect(pass);
      },
    });
    TK.render();
    if (!ok) return;
    if (await TK.auto.run(true)) TK.toast('Eingerichtet und gesichert');
    TK.render();
  };
  const restore = async () => {
    const list = await TK.auto.versions();
    if (!list.length) { TK.toast('Hier liegt noch kein Backup.'); return null; }
    let pick;
    if (!await TK.sheet({
      title: 'Welcher Stand?', submit: 'Weiter',
      body: h`<label class="field">Gesicherte Stände<select id="c-version" name="v">${list.map((v, i) => h`<option value="${i}">${TK.fmt(v.date)}, ${v.mine ? 'dieses Gerät' : 'anderes Gerät'}</option>`)}</select></label>`,
      onSubmit: async (fd) => { pick = await list[fd.get('v')].open(); },
    })) return null;
    return openBackup(pick);
  };
  // Nach der Anmeldung: neues Gerät bekommt zuerst das vorhandene Backup angeboten
  TK.afterLogin = () => run(async () => {
    if (S.auto.ready) { await TK.auto.run(true); TK.toast(`${label()} verbunden, alles gesichert`); TK.render(); return; }
    TK.render();
    let got = null;
    if (!S.birds.some((b) => !b.demo) && (await TK.auto.versions()).length) got = await restore();
    if (got?.mode === 'replace' && got.lock) {
      await TK.auto.protect(got.lock);
      await TK.auto.run(true);
      TK.toast('Automatisches Backup übernommen');
      TK.render();
      return;
    }
    await protect();
  });

  const marked = async () => { await TK.store.saveSettings({ lastBackup: Date.now() }); TK.render(); };
  // null: abgebrochen. Fehlt auf dem Gerät selbst etwas, lässt sich der Rest trotzdem sichern.
  const file = async () => {
    const f = await TK.makeBackup($('#b-pass').value);
    if (!f.lost.length) return f;
    const names = f.lost.length > 5 ? `${f.lost.slice(0, 5).join(', ')} und ${f.lost.length - 5} weitere` : f.lost.join(', ');
    return await TK.confirm('Im Backup fehlt etwas', `Auf diesem Gerät nicht mehr lesbar: ${names}. Alles andere wird gesichert. Hast du ein älteres Backup, spiele es zuerst mit „Zusammenführen“ ein, das ergänzt die Lücken. Fehlt es auch dort, lösche den Eintrag bei der Taube. Bis dahin gilt das Backup als unvollständig.`, 'Trotzdem sichern', false) ? f : null;
  };
  const kept = async (f, text) => { if (f.lost.length) TK.toast('Unvollständiges Backup gesichert. Die App erinnert dich weiter daran.', true); else { await marked(); if (text) TK.toast(text); } };
  TK.views.backup = async (el, _, live) => {
    const est = await navigator.storage?.estimate?.().catch(() => null);
    const kept = await navigator.storage?.persisted?.().catch(() => false);
    if (!live()) return;
    const { lastBackup, remindDays } = S.settings;
    el.innerHTML = frame('backup', h`<h1>Backup</h1>
      <p class="lead">${lastBackup ? `Zuletzt gesichert: ${TK.fmtTime(lastBackup)}.` : 'Noch nie gesichert.'} Alles liegt nur in diesem Browser. Geht das Gerät verloren oder werden Browserdaten gelöscht, hilft nur ein Backup.</p>
      ${TK.FEATURES.autoBackup && autoPanel()}
      <section class="panel"><h2>Als Datei sichern</h2><label class="field">Passwort (empfohlen, vor allem für Cloud-Speicher)<input id="b-pass" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Leer lassen für ein offenes Backup"></label>
        <p class="hint">Das Passwort wird nirgends gespeichert. Ohne es lässt sich das Backup nicht mehr öffnen. Ein offenes Backup enthält auch Fundorte und die Schlüssel deiner Gruppen im Klartext.</p>
        <div class="btns"><button class="btn primary" data-act="b-save">${icon('down')}Herunterladen</button>
          ${TK.canShareFiles() && h`<button class="btn" data-act="b-share">${icon('share')}Teilen oder in Cloud-App ablegen</button>`}</div></section>
      <section class="panel"><h2>Wiederherstellen</h2><p>Liest Backups und Gruppendateien. Vor dem Einspielen siehst du, was drin ist.</p><div class="btns">${S.auto && h`<button class="btn" data-act="cloud-restore">${icon('cloud')}Aus ${S.auto.provider === 'ordner' ? 'dem Ordner' : label()} holen</button>`}<button class="btn" data-act="import">${icon('up')}Datei auswählen</button></div></section>
      <section class="panel"><h2>${S.auto?.ready ? 'Speicher' : 'Erinnerung und Speicher'}</h2>${!S.auto?.ready && h`<label class="field">An Backups erinnern<select id="b-remind">${[[7, 'Jede Woche'], [14, 'Alle zwei Wochen'], [30, 'Jeden Monat'], [0, 'Nicht erinnern']].map(([v, l]) => h`<option value="${v}" ${v === remindDays && TK.raw('selected')}>${l}</option>`)}</select></label>`}
        <p class="hint">${est?.usage != null && `Belegt: ${TK.bytes(est.usage)}. `}${kept ? 'Der Browser behält die Daten dauerhaft.' : 'Bei knappem Speicher könnte der Browser Daten aufräumen. Als installierte App ist das unwahrscheinlicher.'}</p></section>
      <section class="panel"><h2>Alles löschen</h2><p>Entfernt sämtliche Tauben, Fotos, Dateien, Aufgaben, Gruppen und Einstellungen von diesem Gerät.</p><button class="btn quiet danger-text" data-act="wipe">${icon('trash')}Alle Daten löschen</button></section>`);
    $('#b-remind')?.addEventListener('change', (e) => run(async () => { await TK.store.saveSettings({ remindDays: Number(e.target.value) }); TK.toast('Gespeichert'); }));
  };
  const busy = (fn) => (el) => run(async () => { el.disabled = true; try { await fn(el); } finally { el.disabled = false; } });
  Object.assign(TK.actions, {
    'b-save': busy(async () => { const f = await file(); if (!f) return; await TK.saveFile(f.name, f.data); await kept(f, 'Backup heruntergeladen'); }),
    'b-share': busy(async () => { const f = await file(); if (f && await TK.shareFile(f.name, f.data)) await kept(f); }),
    'cloud-connect': (el) => run(async () => { if (await TK.auto.connect(el.dataset.p)) await TK.afterLogin(); }),
    'cloud-again': () => run(async () => { if (await TK.auto.connect(S.auto.provider)) await TK.afterLogin(); }),
    'cloud-protect': () => protect(),
    'cloud-now': busy(async () => { await TK.auto.run(true); TK.toast('Gesichert'); TK.render(); }),
    'cloud-restore': busy(() => restore()),
    'cloud-off': async () => {
      if (!await TK.confirm('Automatisches Backup beenden?', 'Bereits gesicherte Stände bleiben im Speicher liegen und lassen sich weiter einspielen.', 'Beenden')) return;
      await TK.auto.disconnect(); TK.render();
    },
    wipe: async () => {
      await TK.store.reload(); await TK.loadGroups(); // auch Gruppen, die ein anderer Tab gerade angelegt hat
      const groups = S.groups.filter((g) => g.status !== 'draussen');
      const alone = groups.filter(onlyAdmin).map((g) => `„${g.name}“`);
      let choice;
      // Ohne Vorauswahl: Wer umzieht, würde sich sonst samt neuem Gerät abmelden, beide haben denselben Schlüssel.
      if (!await TK.sheet({
        title: 'Wirklich alles löschen?', submit: 'Alles löschen', danger: true,
        body: h`<p>Das lässt sich nicht rückgängig machen. Ohne Backup sind alle Einträge verloren.</p>
          ${groups.length > 0 && h`<fieldset><legend>Was passiert mit deinen Gruppen?</legend><div class="levels">
            <label class="level"><input type="radio" name="groups" value="austreten"><span><b>Austreten</b><small>Zieht deine Zahlen aus der Gruppenstatistik zurück und meldet dich ab.${alone.length > 0 && ` In ${alone.join(', ')} bist du die einzige Admin-Person, ohne dich kann dort niemand mehr aufnehmen oder ausschließen.`}</small></span></label>
            <label class="level"><input type="radio" name="groups" value="bleiben"><span><b>Mitglied bleiben</b><small>Nur wenn du mit einem Backup auf ein anderes Gerät umgezogen bist. Deine Zahlen bleiben in der Statistik.</small></span></label></div></fieldset>`}`,
        onSubmit: (fd) => { choice = fd.get('groups'); return groups.length && !choice ? 'Bitte wähle, was mit deinen Gruppen passieren soll.' : null; },
      })) return;
      if (choice === 'austreten') {
        TK.toast('Deine Zahlen werden zurückgezogen …');
        const missed = [];
        for (const g of groups) {
          const { ok, bye } = await withdraw(g);
          const byHand = !g.auto && TK.groupState(g)?.members.size > 1; // ohne automatischen Abgleich kommt nichts von selbst an
          if (ok && !byHand) await TK.dropGroup(g.id); else if (g.auto || byHand) missed.push({ g, bye });
        }
        if (missed.length && !await TK.sheet({
          title: 'Abmeldung noch nicht angekommen', submit: 'Trotzdem löschen', danger: true,
          body: h`${missed.map(({ g }, i) => h`<p>${g.auto ? `Keine Verbindung: „${g.name}“ lässt sich gerade nicht erreichen.` : `„${g.name}“ gleichst du von Hand ab, die anderen erfahren nicht von selbst davon.`}</p>
            <button type="button" class="btn" data-bye="${i}">${icon('down')}Abmeldung für „${g.name}“ sichern</button>`)}
            <p class="hint">Bis die anderen deine Abmeldung einlesen, zählen sie deine Tauben weiter mit. Gib ihnen die Datei wie sonst die Gruppendatei. Nach dem Löschen lässt sie sich nicht mehr erstellen.</p>`,
          onOpen: (d) => d.addEventListener('click', (e) => run(async () => {
            const btn = e.target.closest('[data-bye]');
            if (!btn) return;
            const { g, bye } = missed[btn.dataset.bye];
            if (await TK.saveGoodbye(g, bye)) TK.toast(`Abmeldung für „${g.name}“ gesichert`);
          })),
        })) { TK.render(); return; }
      }
      for (const g of [...S.groups]) await TK.dropGroup(g.id);
      await TK.store.write(['birds', 'photos', 'files', 'groups', 'events', 'tasks', 'kv'].map((s) => [s, 'clear']));
      TK.clearGroupCaches();
      await TK.auto.disconnect();
      S.settings = null;
      await TK.store.reload();
      await TK.store.saveSettings({ seeded: true });
      await TK.loadGroups();
      TK.toast('Alle Daten gelöscht');
      TK.go('pflege');
    },
  });
}
