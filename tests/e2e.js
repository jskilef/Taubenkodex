// End-to-End-Test im echten Browser. Aufruf: node tests/e2e.js (braucht Playwright mit Chromium)
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => {
  const f = path.join(ROOT, q.url.split('?')[0].replace(/\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f));
});

(async () => {
  await new Promise((r) => { server.listen(0, r); });
  const URL_ = `http://localhost:${server.address().port}/`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kodex-'));
  const browser = await chromium.launch();
  const problems = [];
  const device = async (opts = {}) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'de-DE', acceptDownloads: true, ...opts });
    const p = await c.newPage();
    p.on('pageerror', (e) => problems.push(e.message));
    p.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
    await p.goto(URL_);
    await p.waitForSelector('.hero');
    return p;
  };
  const go = async (p, r) => { await p.evaluate((x) => { location.hash = x; }, r); await p.waitForFunction((x) => document.body.dataset.route === x.split('-')[0], r); await p.waitForTimeout(80); };
  const sheet = (p, name) => p.locator('dialog footer').getByRole('button', { name }).click();
  const gone = (p) => p.waitForSelector('dialog', { state: 'detached' });
  const download = async (p, click) => { const [d] = await Promise.all([p.waitForEvent('download'), click()]); const f = path.join(tmp, `${Date.now()}-${d.suggestedFilename()}`); await d.saveAs(f); return f; };
  const upload = async (p, click, file) => { const [c] = await Promise.all([p.waitForEvent('filechooser'), click()]); await c.setFiles(file); };
  const step = async (name, fn) => { await fn(); console.log('ok  ', name); };
  const id = () => a.evaluate(() => TK.state.birds.find((b) => b.name === 'Test <b>Taube</b>').id);

  const a = await device();
  // Testfoto mit GPS-artigem Marker im EXIF-Block
  const jpeg = Buffer.from(await a.evaluate(() => { const c = document.createElement('canvas'); c.width = 3000; c.height = 2000; const x = c.getContext('2d'); for (let i = 0; i < 400; i++) { x.fillStyle = `hsl(${i * 7} 60% 60%)`; x.fillRect((i * 137) % 3000, (i * 91) % 2000, 300, 200); } return c.toDataURL('image/jpeg', 0.95).split(',')[1]; }), 'base64');
  const exif = Buffer.from('Exif\0\0GEHEIMER-STANDORT');
  const photo = path.join(tmp, 'foto.jpg');
  fs.writeFileSync(photo, Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, exif.length + 2]), exif, jpeg.subarray(2)]));

  await step('Demo-Tauben beim ersten Start', async () => assert.equal(await a.locator('.card').count(), 3));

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

  await step('Foto verkleinert und ohne EXIF gespeichert', async () => {
    const r = await a.evaluate(async () => { const [p] = await TK.store.all('photos'); const b = await createImageBitmap(p.full); return { w: b.width, size: p.full.size, text: await p.full.text() }; });
    assert.equal(r.w, 1280);
    assert(r.size < fs.statSync(photo).size);
    assert(!r.text.includes('GEHEIMER'));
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
    await a.fill('#e-text', 'Schlag Süd');
    await sheet(a, 'Speichern'); await gone(a);
    assert.match(await a.textContent('.facts'), /Pflegedauer\s*10 Tage[\s\S]*Schlag Süd/);
    await a.click('[data-act=reopen]'); await sheet(a, 'Wieder aufnehmen'); await gone(a);
    assert.match(await a.textContent('.title'), /In Pflege/);
    await a.click('[data-act=med-edit]'); await a.click('#m-del'); await gone(a);
    assert.match(await a.textContent('.facts'), /Keine Behandlung eingetragen/);
  });

  await step('Suche und Filter', async () => {
    await go(a, 'kodex');
    await a.fill('#q', 'hafen'); assert.equal(await a.locator('.card').count(), 1);
    await a.fill('#q', '#001'); assert.equal(await a.locator('.card').count(), 1);
    await a.fill('#q', '');
    await a.click('[data-act=status][data-key=verstorben]'); assert.equal(await a.locator('.card').count(), 1);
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
    assert.deepEqual(k.map((x) => x.replace(/\s/g, ' ')), ['2', '4', '50 %', '16Tage']);
    const s = await a.evaluate(() => TK.stats([
      { intakeDate: '2024-01-10', status: 'entlassen', releaseDate: '2024-01-20', tags: ['PMV'] },
      { intakeDate: '2024-02-28', status: 'entlassen', releaseDate: '2024-03-01', tags: ['PMV'] },
      { intakeDate: '2023-05-01', status: 'verstorben', deathDate: '', tags: [] }], { year: '2024' }));
    assert.equal(s.total, 2); assert.equal(s.rate, 1); assert.equal(s.avgDays, 6); assert.equal(s.series.length, 12); assert.equal(s.tags[0].n, 2);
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
  await step('Gruppe: gründen, beitreten, Paket austauschen, Privates bleibt privat', async () => {
    await go(a, 'gruppen');
    await a.click('[data-act=new-group]'); await a.fill('#g-name', 'Nord'); await a.fill('#g-me', 'Station A'); await sheet(a, 'Gründen');
    const code = await a.inputValue('#invite');
    await a.locator('dialog footer .btn').last().click(); await gone(a);
    // Testtaube: Gruppe, Ort nur Stadtteil, Ring verborgen, Befunde aus
    await a.evaluate(async (i) => { const x = TK.store.bird(i); const p = TK.cleanPrivacy({ level: 'gruppe', ort: 'stadtteil', felder: { befunde: false } }); await TK.store.saveBird({ ...x, privacy: p }); }, await id());
    const pack = await download(a, () => a.click('[data-act=send-pack]'));
    assert.doesNotMatch(fs.readFileSync(pack, 'utf8'), /Test|Hafen/);
    await go(c, 'gruppen');
    await c.click('[data-act=join-group]'); await c.fill('#g-code', `Hier der Code: ${code}`); await c.fill('#g-me', 'Station C'); await sheet(c, 'Beitreten'); await gone(c);
    await upload(c, () => c.click('[data-act=import]'), pack);
    await c.waitForSelector('.member');
    const got = await c.evaluate(() => JSON.stringify(TK.state.packages));
    assert.match(got, /Station A[\s\S]*Hafen/); assert.match(got, /data:image\/jpeg/);
    assert.doesNotMatch(got, /Geheimgasse|RING-42|Eigenbefund|Pünktchen|Bahnhofsviertel/);
    await c.locator('.member .card', { hasText: 'Test' }).click();
    await c.waitForSelector('.detail'); assert.match(await c.textContent('.detail'), /Geteilt von Station A/);
    await go(c, 'statistik'); await c.selectOption('#s-scope', { index: 1 });
    // c teilt selbst 2 + 1 Demo-Tauben, dazu 3 + 1 aus dem Paket
    assert.equal(await c.locator('.kpi b').nth(1).textContent(), '7');
  });
  await step('Fremdes Paket ohne Gruppenschlüssel wird abgelehnt', async () => {
    const other = await b.evaluate(async () => { const g = TK.newGroup('Fremd'); const o = await TK.demoPackage(g); return JSON.stringify(o); });
    const f = path.join(tmp, 'fremd.json'); fs.writeFileSync(f, other);
    await go(c, 'gruppen'); await upload(c, () => c.locator('[data-act=import]').first().click(), f);
    await c.waitForSelector('#toast.error'); assert.match(await c.textContent('#toast'), /noch nicht beigetreten/);
  });

  await step('Manipulierter Import führt keinen Code aus', async () => {
    const evil = { app: 'taubenkodex', kind: 'backup', version: 1, createdAt: 1, birds: [{ id: '"><img src=x onerror=window.HACK=1>', name: '<img src=x onerror=window.HACK=1>', status: '__proto__', tags: ['<script>window.HACK=1</script>'], intakeDate: '2026-99-99', photoId: 'p', meds: 'x', nr: '1e9' }], photos: { p: { full: 'data:image/svg+xml;base64,PHN2Zy8+' } }, groups: [{ id: 'x', secret: 'kurz' }] };
    const f = path.join(tmp, 'evil.json'); fs.writeFileSync(f, JSON.stringify(evil));
    await go(c, 'backup'); await upload(c, () => c.click('[data-act=import]'), f);
    await c.waitForSelector('[name=mode]', { state: 'attached' }); await sheet(c, 'Einspielen'); await gone(c);
    await go(c, 'kodex'); await c.waitForTimeout(200);
    assert.equal(await c.evaluate(() => window.HACK), undefined);
    assert.equal(await c.evaluate(() => TK.state.groups.length), 1);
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

  await step('Ordner-Abgleich zwischen zwei Mitgliedern', async () => {
    // Der System-Dialog lässt sich nicht fernsteuern, daher das echte Dateisystem-API des Browsers (OPFS) als Ordner.
    const r = await a.evaluate(async () => {
      const root = await navigator.storage.getDirectory(); const dir = await root.getDirectoryHandle('gruppe', { create: true });
      dir.queryPermission = async () => 'granted'; window.showDirectoryPicker = async () => dir;
      const [g] = TK.state.groups; const get = TK.store.get;
      const h = await dir.getFileHandle('taubenpaket-nord-x.json', { create: true }); const w = await h.createWritable(); await w.write(JSON.stringify(await TK.demoPackage(g))); await w.close();
      const out = await TK.syncGroupFolder(g, true); const names = []; for await (const e of dir.keys()) names.push(e);
      return { ...out, n: names.length, packs: TK.state.packages.length, get: !!get };
    });
    assert.deepEqual([r.fresh, r.n, r.packs], [1, 2, 1]);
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
    for (const r of ['kodex', 'neu', 'statistik', 'gruppen', 'privatsphaere', 'backup']) { await go(s, r); assert.equal(await s.evaluate(() => document.documentElement.scrollWidth), 360, r); }
  });

  problems.splice(0, problems.length, ...problems.filter((p) => !/net::ERR_INTERNET_DISCONNECTED/.test(p)));
  assert.deepEqual(problems, []);
  console.log('Alle Schritte bestanden.');
  await browser.close(); server.close(); fs.rmSync(tmp, { recursive: true });
})().catch((e) => { console.error(e); process.exit(1); });
