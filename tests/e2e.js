// End-to-End-Test im echten Browser. Aufruf: node tests/e2e.js [allein|zahlen|gruppen] (braucht Playwright mit Chromium)
// Teile: allein (Pflegebuch), zahlen (Gruppenstatistik), gruppen (Admins, Abgleich und die zurückgestellten
// Steckbriefe, dafür schaltet der Testserver die Funktion ein). Ohne Angabe laufen alle gleichzeitig.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');

const PART = process.argv[2];
if (!PART) {
  const { spawn } = require('child_process');
  const runs = ['allein', 'zahlen', 'gruppen'].map((p) => new Promise((r) => {
    let out = '';
    const c = spawn(process.execPath, [__filename, p]);
    c.stdout.on('data', (x) => { out += x; }); c.stderr.on('data', (x) => { out += x; });
    c.on('close', (code) => { console.log(`--- ${p}\n${out}`); r(code); });
  }));
  Promise.all(runs).then((codes) => process.exit(codes.some(Boolean) ? 1 : 0));
}

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => {
  const f = path.join(ROOT, q.url.split('?')[0].replace(/\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }).end(PART === 'gruppen' && f.endsWith('model.js') ? fs.readFileSync(f, 'utf8').replace('steckbriefe: false', 'steckbriefe: true') : fs.readFileSync(f));
});

// Nachgebautes Nostr-Relay (NIP-01, ersetzbare Ereignisse) je Adresse
const relays = new Map();
const relayDown = new Set();
const mockRelay = (ws) => {
  const url = ws.url().replace(/\/$/, '');
  if (relayDown.has(url)) { ws.close(); return; }
  if (!relays.has(url)) relays.set(url, { events: new Map(), clients: new Set(), log: [] });
  const r = relays.get(url);
  const subs = new Map();
  const fits = (f, e) => (!f['#t'] || f['#t'].includes(e.tags.find((t) => t[0] === 't')[1])) && (!f.since || e.created_at >= f.since) && (!f.until || e.created_at <= f.until);
  const client = { offer: (e) => { for (const [id, f] of subs) if (fits(f, e)) ws.send(JSON.stringify(['EVENT', id, e])); } };
  r.clients.add(client);
  ws.onClose(() => r.clients.delete(client));
  ws.onMessage((m) => {
    r.log.push(m);
    assert(m.length < 65536, 'Nachricht zu groß');
    const [type, a, f] = JSON.parse(m);
    if (type === 'CLOSE') subs.delete(a);
    if (type === 'REQ') {
      subs.set(a, f);
      [...r.events.values()].filter((e) => fits(f, e)).sort((x, y) => y.created_at - x.created_at).slice(0, 60).forEach((e) => ws.send(JSON.stringify(['EVENT', a, e])));
      ws.send(JSON.stringify(['EOSE', a]));
    }
    if (type === 'EVENT') {
      const k = a.pubkey + a.tags[0][1]; const old = r.events.get(k);
      if (old && old.created_at >= a.created_at) { ws.send(JSON.stringify(['OK', a.id, false, 'replaced: have newer event'])); return; }
      r.events.set(k, a);
      ws.send(JSON.stringify(['OK', a.id, true, '']));
      r.clients.forEach((c) => c.offer(a));
    }
  });
};

if (PART) (async () => {
  await new Promise((r) => { server.listen(0, r); });
  const URL_ = `http://localhost:${server.address().port}/`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kodex-'));
  const browser = await chromium.launch();
  const problems = [];
  const device = async ({ hash = '', ...opts } = {}) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'de-DE', acceptDownloads: true, ...opts });
    await c.routeWebSocket(/^wss:/, mockRelay);
    const p = await c.newPage();
    p.on('pageerror', (e) => problems.push(e.message));
    p.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
    await p.goto(URL_ + hash);
    await p.waitForSelector(hash ? '#join-form' : '.hero');
    return p;
  };
  const go = async (p, r) => { await p.evaluate((x) => { location.hash = x; }, r); await p.waitForFunction((x) => document.body.dataset.route === x.split('-')[0], r); await p.waitForTimeout(80); };
  const sheet = (p, name) => p.locator('dialog footer').getByRole('button', { name }).click();
  const gone = (p) => p.waitForSelector('dialog', { state: 'detached' });
  const download = async (p, click) => { const [d] = await Promise.all([p.waitForEvent('download'), click()]); const f = path.join(tmp, `${Date.now()}-${d.suggestedFilename()}`); await d.saveAs(f); return f; };
  const upload = async (p, click, file) => { const [c] = await Promise.all([p.waitForEvent('filechooser'), click()]); await c.setFiles(file); };
  const step = async (name, fn) => { await fn(); console.log('ok  ', name); };
  // Marker aller Metadaten-Segmente vor den Bilddaten
  const segments = (b) => { const out = []; for (let i = 2; b[i] === 0xff && b[i + 1] !== 0xda; i += 2 + b.readUInt16BE(i + 2)) out.push(b[i + 1].toString(16)); return out; };
  const assertClean = (url, what) => { const b = Buffer.from(url.split(',')[1], 'base64'); assert.equal(b.readUInt16BE(0), 0xffd8, what); assert(!b.includes('GEHEIMER') && !segments(b).some((s) => ['e1', 'ed', 'fe'].includes(s)), `${what}: ${segments(b)}`); };
  const id = () => a.evaluate(() => TK.state.birds.find((b) => b.name === 'Test <b>Taube</b>').id);

  const a = await device();
  // Testfoto mit GPS-artigem Marker im EXIF-Block
  const jpeg = Buffer.from(await a.evaluate(() => { const c = document.createElement('canvas'); c.width = 3000; c.height = 2000; const x = c.getContext('2d'); for (let i = 0; i < 400; i++) { x.fillStyle = `hsl(${i * 7} 60% 60%)`; x.fillRect((i * 137) % 3000, (i * 91) % 2000, 300, 200); } return c.toDataURL('image/jpeg', 0.95).split(',')[1]; }), 'base64');
  const exif = Buffer.from('Exif\0\0GEHEIMER-STANDORT');
  const photo = path.join(tmp, 'foto.jpg');
  fs.writeFileSync(photo, Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, exif.length + 2]), exif, jpeg.subarray(2)]));

  await step('Startseite zeigt nur Tauben in Pflege, der Kodex alle', async () => {
    assert.equal(await a.locator('.card').count(), 1); assert.match(await a.textContent('.hero'), /1 Taube in Pflege, 1 mit laufender Behandlung/);
    assert.equal(await a.locator('.status-row').count(), 0);
    await go(a, 'kodex'); assert.equal(await a.locator('.card').count(), 3);
    assert.doesNotMatch(await a.textContent('.status-row'), /Verstorben/);
    await a.click('.card:has-text("Frieda")'); await a.waitForSelector('.portrait');
    assert.equal(await a.locator('#nav [aria-current]').getAttribute('data-nav'), 'kodex');
    await a.click('.topbar a'); await a.waitForSelector('.status-row');
    await go(a, 'pflege'); await a.click('.card'); await a.waitForSelector('.portrait'); await a.click('.topbar a'); await a.waitForSelector('.hero:has-text("in Pflege")');
    assert.equal(await a.locator('.status-row').count(), 0);
  });

  await step('Anlegen mit Foto, Tag und Mittel; HTML im Namen bleibt Text', async () => {
    await a.click('#nav .new');
    await a.fill('#f-name', 'Test <b>Taube</b>');
    await a.setInputFiles('#f-camera', photo);
    await a.waitForSelector('#photo-view img');
    await a.fill('#f-area', 'Hafen');
    await a.fill('#f-exact', 'Geheimgasse 7');
    await a.fill('#f-ring', 'RING-42');
    await a.locator('.chip', { hasText: 'PMV' }).first().click();
    await a.fill('#new-tag', 'Eigenbefund');
    await a.click('#tag-add');
    await a.click('#med-new');
    await a.fill('#m-name', 'Elektrolyte');
    await sheet(a, 'Speichern'); await gone(a);
    await a.click('.savebar .btn');
    await a.waitForSelector('.portrait');
    assert.equal(await a.textContent('h1'), 'Test <b>Taube</b>');
    assert.match(await a.textContent('.facts'), /Geheimgasse 7[\s\S]*PMV[\s\S]*Eigenbefund[\s\S]*Elektrolyte/);
  });

  if (PART === 'allein') {
  await step('Foto verkleinert und ohne EXIF gespeichert', async () => {
    const r = await a.evaluate(async () => { const [p] = await TK.store.all('photos'); const b = await createImageBitmap(p.full); return { w: b.width, size: p.full.size, text: await p.full.text() }; });
    assert.equal(r.w, 1280);
    assert(r.size < fs.statSync(photo).size);
    assert(!r.text.includes('GEHEIMER'));
    assert(segments(fs.readFileSync(photo)).includes('e1')); // das Original hat EXIF
    const urls = await a.evaluate(async () => { const [p] = await TK.store.all('photos'); return [await TK.blobToDataURL(p.full), await TK.blobToDataURL(p.thumb)]; });
    urls.forEach((u, i) => assertClean(u, ['groß', 'klein'][i]));
  });

  await step('Neuladen behält alles', async () => { await a.reload(); await a.waitForSelector('.portrait .art img'); });

  await step('Bearbeiten, doppelte Nummer und Verwerfen-Schutz', async () => {
    await a.click('.quick .primary');
    await a.fill('#f-nr', '1');
    await a.click('.savebar .btn');
    assert.match(await a.textContent('.savebar .form-error'), /gehört schon zu Frieda/);
    await a.goBack();
    await a.waitForSelector('dialog');
    await sheet(a, 'Abbrechen'); await gone(a);
    assert.equal(await a.inputValue('#f-nr'), '1');
    await a.fill('#f-nr', '77');
    await a.fill('#f-in', await a.evaluate(() => TK.daysAgo(10)));
    await a.click('.savebar .btn');
    await a.waitForSelector('.portrait');
    assert.equal(await a.textContent('.portrait .nr'), '#077');
  });

  await step('Entlassen, wieder aufnehmen, Mittel bearbeiten und löschen', async () => {
    await a.click('[data-to=entlassen]');
    await a.locator('dialog .chip', { hasText: 'Betreuter Schlag' }).click(); await a.fill('#e-text', 'Schlag Süd');
    await sheet(a, 'Speichern'); await gone(a);
    assert.match(await a.textContent('.facts'), /Pflegedauer\s*10 Tage[\s\S]*Situation\s*Betreuter Schlag[\s\S]*Schlag Süd/);
    await a.click('[data-act=reopen]'); await sheet(a, 'Wieder aufnehmen'); await gone(a);
    assert.match(await a.textContent('.title'), /In Pflege/);
    await a.click('[data-act=med-edit]'); await a.click('#m-del'); await gone(a);
    assert.match(await a.textContent('.facts'), /Keine Behandlung eingetragen/);
  });

  await step('Haustaube: verlässt die Pflege, Pflegedauer endet beim Einzug, auch nach dem Tod', async () => {
    const n = () => a.evaluate(() => TK.state.birds.filter((x) => x.status === 'pflege').length);
    const before = await n(); const [d4, d1] = await a.evaluate(() => [TK.daysAgo(4), TK.daysAgo(1)]);
    if (process.env.SHOTS) { await a.evaluate(() => scrollTo(0, 0)); await a.screenshot({ path: `${process.env.SHOTS}/h1.png` }); }
    await a.click('[data-to=haustaube]'); await a.fill('#e-date', d4); await a.locator('dialog .chip', { hasText: 'Bei mir' }).click(); await a.fill('#e-text', 'Wohnzimmer'); await sheet(a, 'Speichern'); await gone(a);
    assert.equal(await n(), before - 1);
    assert.match(await a.textContent('.facts'), /Pflegedauer\s*6 Tage[\s\S]*Bei mir[\s\S]*Haustaube seit[\s\S]*Wohnzimmer/);
    await go(a, 'kodex'); await a.click('[data-act=status][data-key=haustaube]'); assert.equal(await a.locator('.card').count(), 1);
    if (process.env.SHOTS) await a.screenshot({ path: `${process.env.SHOTS}/h2.png` });
    await a.click('[data-act=status][data-key=""]');
    await go(a, `bearbeiten-${await id()}`); assert.equal(await a.inputValue('#f-homep'), 'Wohnzimmer');
    if (process.env.SHOTS) { await a.locator('.two-rows').scrollIntoViewIfNeeded(); await a.screenshot({ path: `${process.env.SHOTS}/h3.png` }); }
    await a.click('.savebar .btn'); await a.waitForSelector('.portrait');
    await a.click('[data-to=verstorben]'); await a.fill('#e-date', await a.evaluate(() => TK.daysAgo(5))); await sheet(a, 'Speichern'); await a.waitForSelector('text=vor dem Einzug');
    await a.fill('#e-date', d1); await sheet(a, 'Speichern'); await gone(a);
    assert.match(await a.textContent('.facts'), /Pflegedauer\s*6 Tage[\s\S]*Als Haustaube gestorben[\s\S]*Verstorben am/);
    await a.click('[data-act=reopen]'); await sheet(a, 'Wieder aufnehmen'); await gone(a);
    assert.equal(await a.evaluate((i) => TK.store.bird(i).homeDate, await id()), '');
  });

  await step('Suche und Filter', async () => {
    await go(a, 'kodex');
    await a.fill('#q', 'hafen'); assert.equal(await a.locator('.card').count(), 1);
    await a.fill('#q', '#001'); assert.equal(await a.locator('.card').count(), 1);
    await a.fill('#q', '');
    await a.click('#filter-btn'); await a.selectOption('#f-status', 'verstorben'); await sheet(a, 'Anwenden'); await gone(a); assert.equal(await a.locator('#results > .chips').innerText(), 'Verstorben'); assert.equal(await a.locator('.card').count(), 1);
    await a.click('[data-act=status][data-key=""]');
    await a.click('#filter-btn'); await a.locator('dialog .chip', { hasText: 'Trichomonaden' }).click(); await sheet(a, 'Anwenden'); await gone(a);
    assert.equal(await a.locator('.card').count(), 1);
    await a.click('[data-act=unfilter]');
    await a.click('#filter-btn'); await a.selectOption('#f-age', 'adult'); await a.fill('#f-from', await a.evaluate(() => TK.daysAgo(80))); await a.fill('#f-to', await a.evaluate(() => TK.daysAgo(70))); await sheet(a, 'Anwenden'); await gone(a);
    assert.equal(await a.locator('.card').count(), 1);
    assert.equal(await a.locator('#results > .chips .chip').count(), 3);
    await a.evaluate(() => TK.actions['reset-filter']());
  });

  await step('Statistik rechnet richtig', async () => {
    await go(a, 'statistik');
    const k = await a.locator('.kpi b').allTextContents();
    assert.deepEqual(k.map((x) => x.replace(/\s/g, ' ')), ['2', '4', '16Tage']);
    const s = await a.evaluate(() => TK.stats([
      { intakeDate: '2024-01-10', status: 'entlassen', situation: 'schlag', releaseDate: '2024-01-20', tags: ['PMV'] },
      { intakeDate: '2024-02-28', status: 'entlassen', releaseDate: '2024-03-01', tags: ['PMV'] },
      { intakeDate: '2023-05-01', status: 'verstorben', deathDate: '', tags: [] }], { year: '2024' }));
    assert.equal(s.total, 2); assert.equal(s.outcomes[1].n, 2); assert.equal(s.avgDays, 6); assert.equal(s.series.length, 12); assert.deepEqual(s.outcomes[1].parts.map((p) => p.n), [0, 1, 0, 0, 0, 1]); assert.equal(s.series[0].count.entlassen, 1);
    assert.doesNotMatch(await a.textContent('.stats'), /Erfolgsquote/); assert.equal(await a.locator('.stackbar i').count(), 4); assert.equal(s.tags[0].n, 2);
    await a.selectOption('#s-year', { index: 1 }); assert(await a.locator('#s-month').isEnabled());
    await a.selectOption('#s-year', '');
  });

  let plain; let locked;
  await step('Backup offen und mit Passwort', async () => {
    await go(a, 'backup');
    plain = await download(a, () => a.click('[data-act=b-save]'));
    await a.waitForSelector('text=Zuletzt gesichert');
    await a.fill('#b-pass', 'gurr gurr');
    locked = await download(a, () => a.click('[data-act=b-save]'));
    assert.match(fs.readFileSync(plain, 'utf8'), /Geheimgasse/);
    assert.doesNotMatch(fs.readFileSync(locked, 'utf8'), /Geheimgasse|Frieda/);
  });

  const b = await device();
  await step('Zweites Gerät: falsches Passwort abgelehnt, Wiederherstellung mit Foto', async () => {
    await go(b, 'backup');
    await upload(b, () => b.click('[data-act=import]'), locked);
    await b.fill('#b-unlock', 'falsch'); await sheet(b, 'Entsperren');
    await b.waitForSelector('text=Das Passwort passt nicht');
    await b.fill('#b-unlock', 'gurr gurr'); await sheet(b, 'Entsperren');
    await b.waitForSelector('[name=mode]'); await b.locator('.level', { hasText: 'Alles ersetzen' }).click();
    await sheet(b, 'Einspielen'); await gone(b);
    assert.deepEqual(await b.evaluate(async () => [TK.state.birds.length, (await TK.store.all('photos')).length]), [4, 1]);
  });
  await step('Zusammenführen überschreibt neuere Stände nicht', async () => {
    await b.evaluate(async () => { const x = TK.state.birds.find((y) => y.name === 'Frieda'); await TK.store.saveBird({ ...x, name: 'Frieda neu' }); });
    await upload(b, () => b.click('[data-act=import]'), plain);
    await b.waitForSelector('[name=mode]', { state: 'attached' }); await sheet(b, 'Einspielen'); await gone(b);
    assert.deepEqual(await b.evaluate(() => [TK.state.birds.length, TK.state.birds.some((y) => y.name === 'Frieda neu')]), [4, true]);
  });

  const c = await device();
  await step('Manipulierter Import führt keinen Code aus', async () => {
    const evil = { app: 'taubenkodex', kind: 'backup', version: 1, createdAt: 1, birds: [{ id: '"><img src=x onerror=window.HACK=1>', name: '<img src=x onerror=window.HACK=1>', status: '__proto__', tags: ['<script>window.HACK=1</script>'], intakeDate: '2026-99-99', photoId: 'p', meds: 'x', nr: '1e9' }], photos: { p: { full: 'data:image/svg+xml;base64,PHN2Zy8+' } }, groups: [{ id: 'x', secret: 'kurz' }] };
    const f = path.join(tmp, 'evil.json'); fs.writeFileSync(f, JSON.stringify(evil));
    await go(c, 'backup'); await upload(c, () => c.click('[data-act=import]'), f);
    await c.waitForSelector('[name=mode]', { state: 'attached' }); await sheet(c, 'Einspielen'); await gone(c);
    await go(c, 'kodex'); await c.waitForTimeout(200);
    assert.equal(await c.evaluate(() => window.HACK), undefined);
    assert.equal(await c.evaluate(() => TK.state.groups.length), 0);
  });

  await step('Fotos aus Backups verlieren EXIF, saubere bleiben unverändert', async () => {
    const dirty = `data:image/jpeg;base64,${fs.readFileSync(photo).toString('base64')}`;
    const r = await c.evaluate(async (x) => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 50; const png = cv.toDataURL('image/png');
      const ok = cv.toDataURL('image/jpeg');
      const mk = (n) => ({ id: `exif-${n}`, name: n, nr: 1, photoId: n });
      await TK.restoreBackup({ birds: ['dirty', 'png', 'ok', 'kaputt'].map(mk), photos: { dirty: { full: x, thumb: x }, png: { full: png, thumb: png }, ok: { full: ok, thumb: ok }, kaputt: { full: 'data:image/jpeg;base64,AAAA' } } }, 'merge');
      const out = { same: ok };
      for (const n of ['dirty', 'png', 'ok', 'kaputt']) { const p = await TK.store.get('photos', TK.store.bird(`exif-${n}`).photoId || '-'); out[n] = p ? [await TK.blobToDataURL(p.full), await TK.blobToDataURL(p.thumb)] : null; }
      return out;
    }, dirty);
    for (const n of ['dirty', 'png', 'ok']) r[n].forEach((u) => assertClean(u, n));
    assert.equal(r.ok[0], r.same); assert.equal(r.kaputt, null);
  });

  await step('Google Drive (simuliert): hochladen und zurückholen', async () => {
    let stored = ''; let meta = '';
    await b.context().route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.google={accounts:{oauth2:{initTokenClient:(o)=>({requestAccessToken:()=>o.callback({access_token:"T",expires_in:3600})})}}}' }));
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': 'Location' };
    await b.context().route('https://www.googleapis.com/**', (r) => {
      const q = r.request(); const u = q.url();
      if (q.method() === 'POST') { meta = q.postData(); return r.fulfill({ headers: { ...cors, Location: 'https://www.googleapis.com/upload/session' } }); }
      if (q.method() === 'PUT') { stored = q.postDataBuffer(); return r.fulfill({ headers: cors, json: {} }); }
      if (u.includes('alt=media')) return r.fulfill({ headers: cors, body: stored });
      return r.fulfill({ headers: cors, json: { files: [{ id: '1', name: 'x' }] } });
    });
    await go(b, 'backup');
    await b.click('[data-act=d-setup]'); await b.fill('#d-id', '123-abc.apps.googleusercontent.com'); await sheet(b, 'Speichern'); await gone(b);
    await b.click('[data-act=d-up]'); await b.waitForSelector('#toast.show:has-text("Google Drive gesichert")');
    assert.match(meta, /taubenkodex-backup/); assert(stored.length > 1000);
    await b.click('[data-act=d-down]'); await b.waitForSelector('[name=mode]', { state: 'attached' }); await sheet(b, 'Abbrechen'); await gone(b);
  });

  await step('Offline nutzbar über Service Worker', async () => {
    await a.evaluate(() => navigator.serviceWorker.ready); await a.waitForTimeout(500);
    await a.context().setOffline(true); await go(a, 'kodex'); await a.reload(); await a.waitForSelector('.card'); assert.equal(await a.locator('.card').count(), 4);
    await a.context().setOffline(false);
  });

  await step('Löschen, Beispiele entfernen, alles löschen', async () => {
    await go(a, `taube-${await id()}`);
    await a.click('[data-act=delete-bird]'); await sheet(a, 'Löschen'); await gone(a);
    assert.equal(await a.evaluate(async () => (await TK.store.all('photos')).length), 0);
    await a.waitForSelector('[data-act=remove-demo]'); await a.click('[data-act=remove-demo]'); await sheet(a, 'Entfernen'); await gone(a);
    await a.waitForSelector('text=Noch keine Taube im Kodex');
    await go(b, 'backup'); await b.click('[data-act=wipe]'); await sheet(b, 'Alles löschen'); await gone(b); await b.waitForSelector('text=Noch keine Taube im Kodex');
    await b.reload(); await b.waitForSelector('text=Noch keine Taube im Kodex');
  });

  await step('Kein seitliches Scrollen bei 360 px', async () => {
    const s = await device({ viewport: { width: 360, height: 740 } });
    for (const r of ['pflege', 'kodex', 'neu', 'statistik', 'gruppen', 'privatsphaere', 'backup']) { await go(s, r); assert.equal(await s.evaluate(() => document.documentElement.scrollWidth), 360, r); }
  });

  } else if (PART === 'zahlen') {
  await step('Gruppe sieht nur zusammengezählte Statistik, keine Steckbriefe', async () => {
    const wait = (p, fn, arg) => p.waitForFunction(fn, arg, { timeout: 15000 });
    await go(a, 'gruppen'); await a.click('[data-act=new-group]');
    assert.equal(await a.locator('dialog [name=level]').count(), 2);
    await a.fill('#g-name', 'Nord'); await a.fill('#g-me', 'Station A'); await sheet(a, 'Gründen');
    const link = await a.inputValue('#invite'); await a.locator('dialog footer .btn').last().click(); await gone(a);
    const c = await device({ hash: link.slice(link.indexOf('#')) });
    await c.fill('#g-me', 'Station C'); await c.click('#join-form .btn');
    await a.waitForSelector('.ask'); await a.click('[data-act=accept]');
    await wait(c, () => TK.state.packages[0]?.anon.length === 1);
    await c.evaluate(() => TK.store.saveBird(TK.cleanBird({ nr: 1, name: 'Lotte', area: 'Kai', status: 'verstorben', situation: 'eingeschlaefert', deathDate: TK.today(), tags: ['PMV', 'Geheimtag'] })));
    // Freigabe aus der Vorversion zählt nur anonym
    await c.evaluate(() => TK.store.saveBird({ ...TK.cleanBird({ nr: 2, name: 'Alt', area: 'Kai' }), privacy: { level: 'gruppe' } }));
    await c.evaluate(() => TK.store.saveBird({ ...TK.cleanBird({ nr: 3, name: 'Privat' }), privacy: TK.cleanPrivacy({ level: 'privat' }) }));
    await wait(a, () => TK.state.packages[0]?.anon.length === 2);
    const got = await a.evaluate(() => JSON.stringify(TK.state.packages));
    assert.doesNotMatch(got, /Lotte|Kai|Alt|Privat|Geheimtag/);
    assert.match(got, /"birds":\[\]/);
    await wait(a, () => /3aufgenommen/.test(document.querySelector('.sums')?.textContent)); // Testtaube + zwei von C
    assert.match(await a.textContent('.group'), /Eingeschläfert[\s\S]*PMV/); assert.equal(await a.locator('.group .card').count(), 0);
    if (process.env.SHOTS) await a.screenshot({ path: `${process.env.SHOTS}/s1.png`, fullPage: true });
    await a.click('[data-act=group-stats]'); await a.waitForSelector('.stats');
    assert.equal(await a.locator('.kpi b').nth(1).textContent(), '3');
    await go(a, 'privatsphaere'); assert.equal(await a.locator('[name=p_level]').count(), 2); assert.equal(await a.locator('.when-group').count(), 0);
    assert.equal(await a.locator('[name=p_level]:checked').getAttribute('value'), 'statistik');
  });
  } else {
  const b = await device();
  let link; let c; let d; let gid;
  const wait = (p, fn, arg) => p.waitForFunction(fn, arg, { timeout: 15000 });
  const act = (p, body) => p.evaluate(([i, x]) => TK.groupAct(i, x), [gid, body]);
  const pk = (p) => p.evaluate(() => TK.state.me);
  const join = async (name) => {
    const p = await device({ hash: link.slice(link.indexOf('#')) });
    assert.equal(await p.evaluate(() => TK.state.birds.length), 0); // keine Beispiele für Eingeladene
    await p.fill('#g-me', name); await p.locator('.level', { hasText: 'Steckbriefe' }).click();
    await p.click('#join-form .btn');
    await p.waitForSelector('text=Deine Anfrage ist unterwegs');
    return p;
  };

  await step('Gruppe gründen und per Link beitreten, Aufnahme durch Admin', async () => {
    await a.evaluate(async (i) => { const x = TK.store.bird(i); await TK.store.saveBird({ ...x, privacy: TK.cleanPrivacy({ level: 'gruppe', ort: 'stadtteil', felder: { befunde: false } }) }); }, await id());
    await go(a, 'gruppen');
    await a.click('[data-act=new-group]'); await a.fill('#g-name', 'Nord'); await a.fill('#g-me', 'Station A'); await sheet(a, 'Gründen');
    link = await a.inputValue('#invite');
    assert.equal(await a.locator('.qr').count(), 1);
    gid = await a.evaluate(() => TK.state.groups[0].id);
    c = await join('Station C');
    await wait(a, () => TK.stale); // Sheet ist offen, daher erst danach sichtbar
    await a.locator('dialog footer .btn').last().click(); await gone(a);
    await a.waitForSelector('.ask:has-text("Station C")');
    assert(await a.locator('#nav .dot').count());
    await c.waitForTimeout(300); assert.equal(await c.locator('.people').count(), 0); // Link allein genügt nicht
    await a.click('[data-act=accept]');
    await c.waitForSelector('.member .card:has-text("Test")');
  });
  await step('Automatisch geteilt wird nur Freigegebenes, das Relay sieht nur Verschlüsseltes', async () => {
    const got = await c.evaluate(() => JSON.stringify(TK.state.packages));
    assert.match(got, /Station A[\s\S]*Hafen/); assertClean(got.match(/data:image\/jpeg;base64,[^"]+/)[0], 'in der Gruppe');
    assert.doesNotMatch(got, /Geheimgasse|RING-42|Eigenbefund|Pünktchen|Krümel/);
    const wire = [...relays.values()].flatMap((r) => r.log).join('\n');
    assert(relays.size === 4 && wire.length > 5000);
    assert.doesNotMatch(wire, /Station|Hafen|Nord|Taube|jpeg/);
    await c.locator('.member .card', { hasText: 'Test' }).click();
    await c.waitForSelector('.detail'); assert.match(await c.textContent('.detail'), /Geteilt von Station A/);
    await go(c, 'gruppen');
  });
  await step('Änderungen erscheinen live, Zurückgezogenes verschwindet überall', async () => {
    await c.evaluate(() => TK.store.saveBird(TK.cleanBird({ nr: 5, name: 'Lotte', tags: ['PMV'] })));
    await a.waitForSelector('.member .card:has-text("Lotte")');
    await c.evaluate(async () => { const x = TK.state.birds.find((y) => y.name === 'Lotte'); await TK.store.saveBird({ ...x, privacy: TK.cleanPrivacy({ level: 'privat' }) }); });
    await wait(a, () => !TK.state.packages.some((p) => p.birds.length));
    await c.evaluate(async () => { const x = TK.state.birds.find((y) => y.name === 'Lotte'); await TK.store.saveBird({ ...x, privacy: null }); });
    await a.waitForSelector('.member .card:has-text("Lotte")');
  });
  await step('Viele Einträge kommen trotz gekürzter Relay-Antworten vollständig an', async () => {
    await c.evaluate(async () => { const ops = []; for (let i = 0; i < 130; i++) ops.push(['birds', 'put', TK.cleanBird({ nr: 100 + i, name: `Masse ${i}` })]); await TK.store.write(ops); await TK.store.reload(); await TK.touchGroups(); });
    await wait(a, () => TK.state.packages[0]?.birds.length === 131);
  });
  await step('Zweites Mitglied, Admin ernennen, Rangfolge der Admins', async () => {
    d = await join('Station D');
    await a.waitForSelector('.ask:has-text("Station D")'); await a.click('[data-act=accept]');
    await wait(d, () => TK.state.packages.some((p) => p.birds.length === 131) && TK.state.packages.length === 2);
    assert.equal(await d.locator('[data-act=member]').count(), 0);
    await assert.rejects(act(d, { t: 'ausschluss', m: await pk(c) })); // ohne Rechte
    await a.click(`[data-act=member][data-pk="${await pk(c)}"]`); await a.click('[data-do=admin]');
    await wait(c, () => TK.canManage(TK.state.groups[0]));
    await assert.rejects(act(c, { t: 'ausschluss', m: await pk(a) })); // Gründung steht höher
    await assert.rejects(act(c, { t: 'kein-admin', m: await pk(a) }));
  });
  await step('Ausschluss: neuer Schlüssel, nichts Neues mehr lesbar, alter Link ungültig', async () => {
    const pkD = await pk(d);
    await a.waitForSelector(`[data-act=member][data-pk="${pkD}"]`);
    await a.click(`[data-act=member][data-pk="${pkD}"]`); await a.click('[data-do=ausschluss]');
    await a.locator('dialog footer').getByRole('button', { name: 'Ausschließen' }).click(); await gone(a);
    await d.waitForSelector('text=Du gehörst nicht mehr zu dieser Gruppe');
    assert.equal(await d.evaluate(() => TK.state.packages.length), 0);
    await wait(c, () => TK.groupState(TK.state.groups[0]).members.size === 2);
    await c.evaluate(() => TK.store.saveBird(TK.cleanBird({ nr: 900, name: 'Nach dem Ausschluss' })));
    await wait(a, () => TK.state.packages.some((p) => p.birds.some((b) => b.name === 'Nach dem Ausschluss')));
    // Selbst ein veränderter Client: Keiner der Schlüssel von D passt auf aktuelle Inhalte der anderen
    const keysD = await d.evaluate(() => Object.keys(TK.state.groups[0].keys));
    const keyNow = await c.evaluate(() => TK.groupState(TK.state.groups[0]).keyId);
    assert(!keysD.includes(keyNow));
    await wait(c, () => TK.sync.status().online > 0); await c.waitForTimeout(1500);
    const [p0, p1] = [await pk(a), await pk(c)];
    const live = [...relays.get('wss://nos.lol').events.values()].filter((e) => [p0, p1].includes(e.pubkey) && e.content && !e.content.startsWith('{'));
    assert(live.length > 100); assert(live.every((e) => e.content.startsWith(`${keyNow}.`)));
    const late = await join('Mit altem Link'); await a.waitForTimeout(800);
    assert.equal(await a.locator('.ask').count(), 0); await late.context().close();
  });
  await step('Wiederaufnahme nach Ausschluss mit neuem Link', async () => {
    const fresh = await a.evaluate(() => TK.inviteCode(TK.state.groups[0]));
    await go(d, 'gruppen'); await d.click('[data-act=join-group]'); await d.fill('#g-code', `TK2-${fresh}`); await sheet(d, 'Beitritt anfragen'); await gone(d);
    await a.waitForSelector('.ask:has-text("schon einmal ausgetragen")'); /*SHOT*/ await a.click('[data-act=accept]');
    await wait(d, () => TK.state.groups[0].status === 'aktiv' && TK.state.packages.some((p) => p.birds.some((x) => x.name === 'Nach dem Ausschluss')));
    await act(a, { t: 'ausschluss', m: await pk(d) });
    await wait(d, () => TK.state.groups[0].status === 'draussen');
    await wait(c, () => TK.groupState(TK.state.groups[0]).members.size === 2);
  });
  await step('Entmachteter Admin kann den Entzug nicht durch einen Seitenzweig umgehen', async () => {
    const pkC = await pk(c); const before = await c.evaluate(() => TK.state.groups[0].log.length);
    relays.forEach((_, u) => relayDown.add(u));
    // C handelt offline weiter, während A die Rechte entzieht
    await c.context().route('**', (r) => r.continue());
    await c.evaluate(async (g) => { await TK.updateGroup(g, { auto: false }); }, gid); await c.waitForTimeout(400);
    await act(a, { t: 'kein-admin', m: pkC });
    await act(c, { t: 'name', n: 'Gekapert 1' }); await act(c, { t: 'name', n: 'Gekapert 2' }); await act(c, { t: 'name', n: 'Gekapert 3' });
    assert(before + 3 === await c.evaluate(() => TK.state.groups[0].log.length));
    const file = async (p) => JSON.parse((await p.evaluate(() => TK.groupFile(TK.state.groups[0]))).text);
    const [fa, fc] = [await file(a), await file(c)];
    await a.evaluate((o) => TK.importGroupFile(o), fc); await c.evaluate((o) => TK.importGroupFile(o), fa);
    for (const p of [a, c]) assert.deepEqual(await p.evaluate((x) => { const s = TK.groupState(TK.state.groups[0]); return [s.name, s.admins.includes(x)]; }, pkC), ['Nord', false]);
    relayDown.clear();
  });
  await step('Gleichzeitige Schritte zweier Admins gehen beide auf', async () => {
    const pkC = await pk(c);
    await act(a, { t: 'admin', m: pkC });
    const file = async (p) => JSON.parse((await p.evaluate(() => TK.groupFile(TK.state.groups[0]))).text);
    await c.evaluate((o) => TK.importGroupFile(o), await file(a));
    const [x, y] = ['1'.repeat(64), '2'.repeat(64)];
    const other = await b.evaluate(() => { const s = TK.newSecret(); return TK.publicKey(s); });
    const more = await b.evaluate(() => { const s = TK.newSecret(); return TK.publicKey(s); });
    assert(x !== y);
    await act(a, { t: 'aufnahme', m: other, n: 'E' }); await act(c, { t: 'aufnahme', m: more, n: 'F' }); await act(c, { t: 'ausschluss', m: more });
    await act(c, { t: 'aufnahme', m: more, n: 'F' });
    await c.evaluate((o) => TK.importGroupFile(o), await file(a)); await a.evaluate((o) => TK.importGroupFile(o), await file(c));
    const st = (p) => p.evaluate(() => { const s = TK.groupState(TK.state.groups[0]); return [s.tip, [...s.members.values()].sort().join()]; });
    assert.deepEqual(await st(a), await st(c)); assert.match((await st(a))[1], /E,F/);
    await act(a, { t: 'ausschluss', m: other }); await act(a, { t: 'ausschluss', m: more });
    await c.evaluate((g) => TK.updateGroup(g, { auto: true }), gid);
    await wait(c, () => TK.groupState(TK.state.groups[0]).members.size === 2);
  });
  await step('Gruppe übersteht Neustart und Umzug per Backup', async () => {
    await a.reload(); await a.waitForSelector('.people'); await wait(a, () => TK.sync.status().online === 4);
    const text = await c.evaluate(async () => (await TK.makeBackup('')).text);
    const e = await device();
    await e.evaluate(async (t) => { await TK.restoreBackup(TK.parseFile(t), 'replace'); }, text);
    assert.deepEqual(await e.evaluate(() => [TK.state.groups[0].status, TK.state.me, TK.state.packages.length]), ['aktiv', await pk(c), 1]);
    await e.context().close();
  });
  await step('Verlassen zieht Geteiltes zurück und trägt automatisch aus', async () => {
    await go(c, 'gruppen'); await c.click('[data-group] summary'); await c.click('[data-act=leave]'); await sheet(c, 'Verlassen');
    await wait(c, () => !TK.state.groups.length);
    await wait(a, () => TK.groupState(TK.state.groups[0]).members.size === 1 && !TK.state.packages.length);
  });
  await step('Beispielmitglied zum Ausprobieren: aufnehmen und ausschließen', async () => {
    await go(a, 'gruppen'); await a.click('[data-act=demo-member]'); await a.click('[data-act=accept]');
    await a.waitForSelector('.member .card:has-text("Olga")');
    await go(a, 'statistik'); await a.selectOption('#s-scope', { index: 1 });
    assert.equal(await a.locator('.kpi b').nth(1).textContent(), '4'); // eigene Testtaube + Olga + 2 anonyme
    await go(a, 'gruppen'); await a.click('[data-act=member]'); await a.click('[data-do=ausschluss]'); await a.locator('dialog footer').getByRole('button', { name: 'Ausschließen' }).click(); await gone(a);
    await wait(a, () => !TK.state.packages.length);
  });
  await step('Gefälschte Ereignisse und fremde Gruppendateien werden verworfen', async () => {
    const r = await a.evaluate(async (g) => {
      const n = (await TK.store.all('events')).length; const [e] = TK.ownEvents(TK.state.groups[0]);
      await TK.receive(g, [{ ...e, content: 'x', created_at: e.created_at + 9 }, null, { tags: 'x' }, { ...e, pubkey: '0'.repeat(64) }]);
      let msg = ''; try { await TK.importGroupFile({ groupId: 'x', events: [] }); } catch (x) { msg = x.message; }
      return [(await TK.store.all('events')).length - n, msg];
    }, gid);
    assert.equal(r[0], 0); assert.match(r[1], /noch nicht beigetreten/);
  });

  await step('Ordner-Abgleich ohne Relays', async () => {
    // Der System-Dialog lässt sich nicht fernsteuern, daher das echte Dateisystem-API des Browsers (OPFS) als Ordner.
    const r = await a.evaluate(async () => {
      const root = await navigator.storage.getDirectory(); const dir = await root.getDirectoryHandle('gruppe', { create: true });
      dir.queryPermission = async () => 'granted'; window.showDirectoryPicker = async () => dir;
      const [g] = TK.state.groups; await TK.updateGroup(g.id, { auto: false });
      const f = await TK.groupFile(g);
      const h = await dir.getFileHandle('taubengruppe-nord-x.json', { create: true }); const w = await h.createWritable(); await w.write(f.text); await w.close();
      const out = await TK.syncGroupFolder(g, true); const names = []; for await (const e of dir.keys()) names.push(e);
      return { ...out, n: names.length };
    });
    assert.deepEqual([r.dir, r.fresh, r.n], ['gruppe', 0, 2]);
  });

  }

  problems.splice(0, problems.length, ...problems.filter((p) => !/net::ERR_INTERNET_DISCONNECTED/.test(p)));
  assert.deepEqual(problems, []);
  console.log('Alle Schritte bestanden.');
  await browser.close(); server.close(); fs.rmSync(tmp, { recursive: true });
})().catch((e) => { console.error(e); process.exit(1); });
