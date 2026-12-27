// Gruppen, Privatsphäre-Standard und Backup.
{
  const { h, $, icon } = TK;
  const S = TK.state;
  const TABS = { gruppen: 'Gruppen', privatsphaere: 'Privatsphäre', backup: 'Backup' };
  const frame = (tab, body) => h`<div class="wrap narrow"><nav class="tabs" aria-label="Gruppen, Privatsphäre und Backup">${Object.entries(TABS).map(([k, l]) => h`<a href="#${k}" ${k === tab && TK.raw('aria-current="page"')}>${l}</a>`)}</nav>${body}</div>`;
  const run = async (fn) => { try { await fn(); } catch (e) { if (e.name !== 'AbortError') TK.toast(e.message || 'Das hat nicht geklappt.', true); } };
  const group = (el) => S.groups.find((g) => g.id === el.closest('[data-group]').dataset.group);

  // ---------- Gruppen ----------
  const groupPanel = (g, folder) => {
    const packs = S.packages.filter((p) => p.groupId === g.id);
    const care = packs.reduce((n, p) => n + [...p.birds, ...p.anon].filter((b) => b.status === 'pflege').length, 0);
    return h`<section class="panel group" data-group="${g.id}"><header><h2>${g.name}</h2><button class="btn small" data-act="invite">${icon('plus')}Einladen</button></header>
      <p>${packs.length ? `${packs.length === 1 ? '1 weitere Pflegestelle' : `${packs.length} weitere Pflegestellen`}, dort ${care === 1 ? 'ist 1 Taube' : `sind ${care} Tauben`} in Pflege.` : 'Noch keine Pakete von anderen Pflegestellen.'}</p>
      <div class="btns"><button class="btn primary" data-act="send-pack">${icon(TK.canShareFiles() ? 'share' : 'down')}Mein Paket ${TK.canShareFiles() ? 'senden' : 'speichern'}</button><button class="btn" data-act="import">${icon('up')}Paket einlesen</button>
        ${TK.canFolder() && h`<button class="btn" data-act="sync-folder">${icon('folder')}${folder ? `Mit „${folder}“ abgleichen` : 'Geteilten Ordner verbinden'}</button>`}</div>
      ${packs.map((p) => h`<div class="member"><h3>${p.senderName}</h3><p class="hint">Stand ${TK.fmtTime(p.createdAt)}${p.anon.length > 0 && `, dazu ${p.anon.length} anonym nur für die Statistik`}</p>
        ${p.birds.length > 0 && h`<div class="cards small">${p.birds.map((b) => TK.card(b, `#gast-${p.id}.${b.id}`))}</div>`}</div>`)}
      ${!packs.length && S.birds.some((b) => b.demo) && h`<button class="link" data-act="demo-pack">Mit einem Beispielpaket ausprobieren</button>`}
      <button class="link danger-text" data-act="leave">Gruppe verlassen</button></section>`;
  };
  TK.views.gruppen = async (el, _, live) => {
    const folders = await Promise.all(S.groups.map((g) => TK.folderName(TK.groupFolderKey(g))));
    if (!live()) return;
    const { full, anon } = TK.shareSets();
    const hidden = S.birds.length - full.length - anon.length;
    el.innerHTML = frame('gruppen', h`<h1>Gruppen</h1>
      <p class="lead">Pflegestellen tauschen verschlüsselte Pakete aus, per Messenger oder über einen gemeinsamen Cloud-Ordner. Lesen kann sie nur, wer den Einladungscode hat.</p>
      <div class="btns"><button class="btn primary" data-act="new-group">${icon('plus')}Gruppe gründen</button><button class="btn" data-act="join-group">${icon('group')}Mit Code beitreten</button></div>
      <section class="panel"><header><h2>Was du gerade teilst</h2><a class="btn small" href="#privatsphaere">Ändern</a></header>
        <ul class="share-sum"><li>${icon('group')}<b>${full.length}</b> mit Steckbrief</li><li>${icon('chart')}<b>${anon.length}</b> nur anonym</li><li>${icon('lock')}<b>${hidden}</b> privat</li></ul>
        <p class="hint">Gilt für alle deine Gruppen. Es wird nur etwas übertragen, wenn du ein Paket sendest oder abgleichst.</p></section>
      ${S.groups.map((g, i) => groupPanel(g, folders[i]))}`);
  };

  const askName = h`<label class="field">Name deiner Pflegestelle (sieht die Gruppe)<input id="g-me" name="me" maxlength="60" value=""></label>`;
  const nameField = () => (S.settings.memberName ? '' : askName);
  const saveName = async (fd) => {
    if (S.settings.memberName) return '';
    const me = TK.str(fd.get('me'), 60);
    if (!me) return 'Bitte einen Namen für deine Pflegestelle angeben. Ein Spitzname genügt.';
    await TK.store.saveSettings({ memberName: me });
    return '';
  };
  const invite = (g) => TK.sheet({
    title: `In „${g.name}“ einladen`,
    body: h`<p>Schick diesen Code nur über einen vertrauenswürdigen Weg, etwa Signal oder persönlich. Wer ihn hat, kann alle Pakete der Gruppe lesen.</p>
      <textarea id="invite" class="code" readonly rows="4" aria-label="Einladungscode">${TK.inviteCode(g)}</textarea><button type="button" class="btn primary" data-act="copy-invite">${icon('copy')}Code kopieren</button>
      <p class="hint">Ein einzelnes Mitglied lässt sich nicht nachträglich ausschließen. Dafür gründet ihr eine neue Gruppe mit neuem Code.</p>`,
  });

  // Nimmt Gruppenpakete und Backups an, egal von welcher Stelle aus.
  TK.importFile = async (file) => {
    const o = TK.parseFile(await file.text());
    if (o.kind === 'paket') {
      const { pack, state } = await TK.importPackage(o);
      TK.toast({ neu: `Paket von ${pack.senderName} eingelesen`, eigen: 'Das ist dein eigenes Paket', alt: `Von ${pack.senderName} ist schon ein gleicher oder neuerer Stand da` }[state]);
      if (state === 'neu') TK.render();
      return;
    }
    let data = o;
    if (o.enc) {
      data = null;
      await TK.sheet({
        title: 'Backup ist geschützt', submit: 'Entsperren',
        body: h`<label class="field">Passwort<input id="b-unlock" type="password" name="pass" autocomplete="off"></label>`,
        onSubmit: async (fd) => { data = await TK.openBackup(o, fd.get('pass')); },
      });
      if (!data) return;
    }
    const n = Array.isArray(data.birds) ? data.birds.length : 0;
    let mode;
    const ok = await TK.sheet({
      title: 'Backup einspielen', submit: 'Einspielen',
      body: h`<p>${n === 1 ? '1 Taube' : `${n} Tauben`}, gesichert am ${TK.fmtTime(Number(data.createdAt) || 0)}.</p>
        <div class="levels"><label class="level"><input type="radio" name="mode" value="merge" checked><span><b>Zusammenführen</b><small>Vorhandenes bleibt. Bei derselben Taube gilt der neuere Stand.</small></span></label>
        <label class="level"><input type="radio" name="mode" value="replace"><span><b>Alles ersetzen</b><small>Löscht zuerst die ${S.birds.length} Tauben auf diesem Gerät.</small></span></label></div>`,
      onSubmit: (fd) => { mode = fd.get('mode'); },
    });
    if (!ok) return;
    const done = await TK.restoreBackup(data, mode);
    TK.toast(done ? `${done === 1 ? '1 Taube' : `${done} Tauben`} übernommen` : 'Alles war schon auf dem neuesten Stand');
    TK.render();
  };

  Object.assign(TK.actions, {
    'new-group': () => TK.sheet({
      title: 'Gruppe gründen', submit: 'Gründen',
      body: h`<label class="field">Name der Gruppe<input id="g-name" name="name" maxlength="60" placeholder="z. B. Stadttauben Nord"></label>${nameField()}`,
      onSubmit: async (fd) => {
        const name = TK.str(fd.get('name'), 60);
        if (!name) return 'Bitte einen Namen angeben.';
        const err = await saveName(fd);
        if (err) return err;
        const g = TK.newGroup(name);
        await TK.store.write([['groups', 'put', g]]);
        await TK.store.reload();
        TK.render();
        setTimeout(() => invite(g));
      },
    }),
    'join-group': () => TK.sheet({
      title: 'Gruppe beitreten', submit: 'Beitreten',
      body: h`<label class="field">Einladungscode<textarea id="g-code" name="code" class="code" rows="4" autocomplete="off" placeholder="TK1.…"></textarea></label>${nameField()}`,
      onSubmit: async (fd) => {
        const g = TK.readInvite(fd.get('code'));
        if (S.groups.some((x) => x.id === g.id)) return 'In dieser Gruppe bist du schon.';
        const err = await saveName(fd);
        if (err) return err;
        await TK.store.write([['groups', 'put', g]]);
        await TK.store.reload();
        TK.toast(`Du bist jetzt in „${g.name}“`);
        TK.render();
      },
    }),
    invite: (el) => { invite(group(el)); },
    'copy-invite': async () => {
      const t = $('#invite');
      try { await navigator.clipboard.writeText(t.value); TK.toast('Code kopiert'); } catch { t.select(); TK.toast('Bitte den markierten Code von Hand kopieren'); }
    },
    leave: async (el) => {
      const g = group(el);
      if (!await TK.confirm(`„${g.name}“ verlassen?`, 'Der Gruppenschlüssel und alle eingelesenen Pakete werden von diesem Gerät gelöscht. Bereits verschickte Pakete bleiben bei den anderen.', 'Verlassen')) return;
      await TK.store.write([['groups', 'delete', g.id], ['kv', 'delete', TK.groupFolderKey(g)], ...S.packages.filter((p) => p.groupId === g.id).map((p) => ['packages', 'delete', p.id])]);
      await TK.store.reload();
      TK.render();
    },
    'send-pack': (el) => run(async () => {
      const g = group(el);
      const { full, anon } = TK.shareSets();
      if (!full.length && !anon.length) throw new Error('Alle deine Tauben sind privat. Gib zuerst unter Privatsphäre etwas frei.');
      const p = await TK.makePackage(g);
      if (TK.canShareFiles()) await TK.shareFile(p.name, p.text); else { await TK.saveFile(p.name, p.text); TK.toast('Paket gespeichert'); }
    }),
    'sync-folder': (el) => run(async () => {
      const r = await TK.syncGroupFolder(group(el));
      TK.toast(`Mit „${r.dir}“ abgeglichen, ${r.fresh === 1 ? '1 neues Paket' : `${r.fresh} neue Pakete`}`);
      TK.render();
    }),
    'demo-pack': (el) => run(async () => { await TK.importPackage(await TK.demoPackage(group(el))); TK.render(); }),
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
      await TK.store.saveSettings({ memberName: TK.str(fd.get('me'), 60), privacy: TK.readPrivacy(fd) });
      TK.toast('Gespeichert');
    }));
  };

  // ---------- Backup ----------
  const marked = async () => { await TK.store.saveSettings({ lastBackup: Date.now() }); TK.render(); };
  const file = () => TK.makeBackup($('#b-pass').value);
  TK.views.backup = async (el, _, live) => {
    const est = await navigator.storage?.estimate?.().catch(() => null);
    const kept = await navigator.storage?.persisted?.().catch(() => false);
    const folder = await TK.folderName('backup');
    if (!live()) return;
    const { lastBackup, remindDays, driveClientId } = S.settings;
    el.innerHTML = frame('backup', h`<h1>Backup</h1>
      <p class="lead">${lastBackup ? `Zuletzt gesichert: ${TK.fmtTime(lastBackup)}.` : 'Noch nie gesichert.'} Alles liegt nur in diesem Browser. Geht das Gerät verloren oder werden Browserdaten gelöscht, hilft nur ein Backup.</p>
      <section class="panel"><h2>Jetzt sichern</h2><label class="field">Passwort (empfohlen, vor allem für Cloud-Speicher)<input id="b-pass" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Leer lassen für ein offenes Backup"></label>
        <p class="hint">Das Passwort wird nirgends gespeichert. Ohne es lässt sich das Backup nicht mehr öffnen. Ein offenes Backup enthält auch Fundorte und Gruppenschlüssel im Klartext.</p>
        <div class="btns"><button class="btn primary" data-act="b-save">${icon('down')}Herunterladen</button>
          ${TK.canShareFiles() && h`<button class="btn" data-act="b-share">${icon('share')}Teilen oder in Cloud-App ablegen</button>`}
          ${TK.canFolder() && h`<button class="btn" data-act="b-folder">${icon('folder')}${folder ? `In „${folder}“ sichern` : 'In Ordner sichern'}</button>`}
          ${TK.canFolder() && folder && h`<button class="btn quiet" data-act="b-folder" data-pick="1">Anderer Ordner</button>`}</div></section>
      <section class="panel"><h2>Wiederherstellen</h2><p>Liest Backups und Gruppenpakete. Vor dem Einspielen siehst du, was drin ist.</p><button class="btn" data-act="import">${icon('up')}Datei auswählen</button></section>
      <section class="panel"><h2>Cloud-Speicher</h2>
        <h3>Dropbox, OneDrive, iCloud, Nextcloud</h3><p>Am Smartphone das Backup über „Teilen“ in der Cloud-App ablegen. Am Computer den synchronisierten Ordner des Anbieters als Sicherungsordner wählen${TK.canFolder() ? '' : ' (geht in Chrome und Edge) oder die Datei dort speichern'}.</p>
        <h3>Google Drive direkt</h3><p>${driveClientId ? 'Verbunden über deine eigene Client-ID. Die App sieht nur Dateien, die sie selbst angelegt hat.' : 'Vorbereitet, braucht einmalig eine eigene Google-OAuth-Client-ID. Die Schritte stehen in der README.'}</p>
        <div class="btns">${driveClientId && [h`<button class="btn" data-act="d-up">${icon('cloud')}Zu Drive sichern</button>`, h`<button class="btn" data-act="d-down">${icon('up')}Letztes von Drive holen</button>`]}<button class="btn quiet" data-act="d-setup">${driveClientId ? 'Client-ID ändern' : 'Client-ID eintragen'}</button></div></section>
      <section class="panel"><h2>Erinnerung und Speicher</h2><label class="field">An Backups erinnern<select id="b-remind">${[[7, 'Jede Woche'], [14, 'Alle zwei Wochen'], [30, 'Jeden Monat'], [0, 'Nicht erinnern']].map(([v, l]) => h`<option value="${v}" ${v === remindDays && TK.raw('selected')}>${l}</option>`)}</select></label>
        <p class="hint">${est?.usage != null && `Belegt: ${TK.bytes(est.usage)}. `}${kept ? 'Der Browser behält die Daten dauerhaft.' : 'Bei knappem Speicher könnte der Browser Daten aufräumen. Als installierte App ist das unwahrscheinlicher.'}</p></section>
      <section class="panel"><h2>Alles löschen</h2><p>Entfernt sämtliche Tauben, Fotos, Gruppen und Einstellungen von diesem Gerät.</p><button class="btn quiet danger-text" data-act="wipe">${icon('trash')}Alle Daten löschen</button></section>`);
    $('#b-remind').addEventListener('change', (e) => run(async () => { await TK.store.saveSettings({ remindDays: Number(e.target.value) }); TK.toast('Gespeichert'); }));
  };
  const busy = (fn) => (el) => run(async () => { el.disabled = true; try { await fn(el); } finally { el.disabled = false; } });
  Object.assign(TK.actions, {
    'b-save': busy(async () => { const f = await file(); await TK.saveFile(f.name, f.text); await marked(); TK.toast('Backup heruntergeladen'); }),
    'b-share': busy(async () => { const f = await file(); if (await TK.shareFile(f.name, f.text)) await marked(); }),
    'b-folder': busy(async (el) => { const pass = $('#b-pass').value; const dir = await TK.backupToFolder(() => TK.makeBackup(pass), !!el.dataset.pick); await marked(); TK.toast(`In „${dir}“ gesichert`); }),
    'd-setup': () => TK.sheet({
      title: 'Google Drive einrichten', submit: 'Speichern',
      body: h`<label class="field">OAuth-Client-ID<input id="d-id" name="id" autocomplete="off" value="${S.settings.driveClientId}" placeholder="….apps.googleusercontent.com"></label><p class="hint">Erst wenn du danach auf „Zu Drive sichern“ tippst, wird eine Verbindung zu Google aufgebaut.</p>`,
      onSubmit: async (fd) => {
        const id = fd.get('id').trim();
        if (id && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) return 'Die Client-ID endet auf .apps.googleusercontent.com.';
        await TK.store.saveSettings({ driveClientId: id });
        TK.render();
      },
    }),
    'd-up': busy(async () => { const pass = $('#b-pass').value; await TK.driveUpload(() => TK.makeBackup(pass)); await marked(); TK.toast('In Google Drive gesichert'); }),
    'd-down': busy(async () => { const text = await TK.driveLatest(); await TK.importFile(new Blob([text])); }),
    wipe: async () => {
      if (!await TK.confirm('Wirklich alles löschen?', 'Das lässt sich nicht rückgängig machen. Ohne Backup sind alle Einträge verloren.', 'Alles löschen')) return;
      await TK.store.write(['birds', 'photos', 'groups', 'packages', 'kv'].map((s) => [s, 'clear']));
      S.settings = null;
      await TK.store.reload();
      await TK.store.saveSettings({ seeded: true });
      TK.toast('Alle Daten gelöscht');
      TK.go('kodex');
    },
  });
}
