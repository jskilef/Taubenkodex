// End-to-End-Test im echten Browser. Aufruf: node tests/e2e.js [allein|heute|schutz|cloud|zahlen|stoerung|gruppen] (braucht Playwright mit Chromium)
// Teile: allein (Pflegebuch), heute (Tagesübersicht und Aufgaben), schutz (kein Datenverlust bei Backups, zwei Tabs, Mitternacht), cloud (automatisches Backup), zahlen (Gruppenstatistik),
// stoerung (große Gruppen, ablehnende Server, alles löschen), gruppen (Admins, Abgleich und die zurückgestellten
// Steckbriefe). Zurückgestelltes (Steckbriefe, automatisches Backup) schaltet der Testserver dafür ein. Ohne Angabe laufen alle gleichzeitig.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');

const PART = process.argv[2];
if (!PART) {
  const { spawn } = require('child_process');
  const runs = ['allein', 'heute', 'schutz', 'cloud', 'zahlen', 'stoerung', 'gruppen'].map((p) => new Promise((r) => {
    let out = '';
    const c = spawn(process.execPath, [__filename, p]);
    c.stdout.on('data', (x) => { out += x; }); c.stderr.on('data', (x) => { out += x; });
    c.on('close', (code) => { console.log(`--- ${p}\n${out}`); r(code); });
  }));
  Promise.all(runs).then((codes) => process.exit(codes.some(Boolean) ? 1 : 0));
}

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const CLOUD_HOSTS = /^\/\/( https:\/\/.*)$/m.exec(fs.readFileSync(path.join(ROOT, 'js/cloud.js'), 'utf8'))[1];
let release = ''; // simuliert eine neue Version: andere Nummer, Kennzeichen in der ersten und der letzten Datei, die letzte kommt sehr langsam
const server = http.createServer((q, r) => {
  if (release && /js\/(version|util|app)\.js$/.test(q.url)) {
    const js = fs.readFileSync(path.join(ROOT, q.url), 'utf8').replace(/TK_VERSION = '[^']+'/, `TK_VERSION = '${release}'`);
    setTimeout(() => r.writeHead(200, { 'Content-Type': 'text/javascript' }).end(`${js}\n(self.NEU ||= []).push('${release}');`), q.url.endsWith('app.js') ? 3500 : 0);
    return;
  }
  const f = path.join(ROOT, q.url.split('?')[0].replace(/\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }).end(PART === 'gruppen' && f.endsWith('model.js') ? fs.readFileSync(f, 'utf8').replace('steckbriefe: false', 'steckbriefe: true') : PART === 'stoerung' && f.endsWith('groups.js') ? fs.readFileSync(f, 'utf8').replace('MAX_CONTENT = 57000', 'MAX_CONTENT = 5000') : PART === 'cloud' && f.endsWith('model.js') ? fs.readFileSync(f, 'utf8').replace('autoBackup: false', 'autoBackup: true') : PART === 'cloud' && f.endsWith('index.html') ? fs.readFileSync(f, 'utf8').replace("connect-src 'self' wss:", `connect-src 'self' wss:${CLOUD_HOSTS}`) : PART === 'cloud' && f.endsWith('config.js') ? "TK.CLOUD_IDS = { dropbox: 'dbx', google: 'goo', onedrive: 'one' };" : fs.readFileSync(f));
});

// Nachgebautes Nostr-Relay (NIP-01, ersetzbare Ereignisse) je Adresse
const relays = new Map();
const relayDown = new Set();
const relayMode = { refuse: '', delay: 0 }; // refuse: lehnt alles mit dieser Begründung ab · delay: antwortet verzögert
const mockRelay = (ws) => {
  const url = ws.url().replace(/\/$/, '');
  if (relayDown.has(url)) { ws.close(); return; }
  if (!relays.has(url)) relays.set(url, { events: new Map(), clients: new Set(), log: [] });
  const r = relays.get(url);
  const subs = new Map();
  const fits = (f, e) => (!f['#t'] || f['#t'].includes(e.tags.find((t) => t[0] === 't')[1])) && (!f.since || e.created_at >= f.since) && (!f.until || e.created_at <= f.until);
  const client = { offer: (e) => { for (const [id, f] of subs) if (fits(f, e)) ws.send(JSON.stringify(['EVENT', id, e])); }, endSubs: () => { for (const id of subs.keys()) ws.send(JSON.stringify(['CLOSED', id, 'error: idle'])); subs.clear(); } };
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
    if (type === 'EVENT' && relayMode.refuse) { ws.send(JSON.stringify(['OK', a.id, false, relayMode.refuse])); return; }
    if (type === 'EVENT') {
      const k = a.pubkey + a.tags[0][1]; const old = r.events.get(k);
      if (old && old.created_at >= a.created_at) { ws.send(JSON.stringify(['OK', a.id, false, 'replaced: have newer event'])); return; }
      r.events.set(k, a);
      setTimeout(() => ws.send(JSON.stringify(['OK', a.id, true, ''])), relayMode.delay);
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
  const device = async ({ hash = '', skew = 0, ...opts } = {}) => { // skew: so viele Minuten geht die Uhr vor
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'de-DE', acceptDownloads: true, ...opts });
    await c.routeWebSocket(/^wss:/, mockRelay);
    if (skew) await c.addInitScript((ms) => { const D = Date; window.Date = class extends D { constructor(...x) { if (x.length) super(...x); else super(D.now() + ms); } static now() { return D.now() + ms; } }; }, skew * 60000);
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
  // waitForFunction wartet auf asynchrone Bedingungen nicht: Schon das Promise gilt dort als erfüllt
  const settled = async (p, fn) => { for (const end = Date.now() + 30000; !await p.evaluate(fn);) { assert(Date.now() < end, `Nicht eingetreten: ${fn}`); await new Promise((r) => { setTimeout(r, 30); }); } };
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
    assert.match(await a.textContent('.status-row'), /Entlassen[\s\S]*Haustaube[\s\S]*Verstorben/);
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
    await a.waitForSelector('.crop img'); await sheet(a, 'Übernehmen'); await gone(a);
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
    const r = await a.evaluate(async () => { const [p] = await TK.store.all('photos'); const b = await createImageBitmap(p.full); return { w: b.width, h: b.height, size: p.full.size, text: await p.full.text() }; });
    assert.deepEqual([r.w, r.h], [1280, 1280]);
    assert(r.size < fs.statSync(photo).size);
    assert(!r.text.includes('GEHEIMER'));
    assert(segments(fs.readFileSync(photo)).includes('e1')); // das Original hat EXIF
    const urls = await a.evaluate(async () => { const [p] = await TK.store.all('photos'); return [await TK.blobToDataURL(p.full), await TK.blobToDataURL(p.thumb)]; });
    urls.forEach((u, i) => assertClean(u, ['groß', 'klein'][i]));
  });

  await step('Fotos sind quadratisch, der Ausschnitt ist frei wählbar', async () => {
    const p = await device(); await go(p, 'neu');
    // Drei Quadrate nebeneinander: rot, grün, blau. Gedreht (EXIF-Ausrichtung 6) liegen sie untereinander.
    const strip = Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 400; const x = c.getContext('2d'); ['#f00', '#0f0', '#00f'].forEach((f, i) => { x.fillStyle = f; x.fillRect(i * 400, 0, 400, 400); }); return c.toDataURL('image/jpeg', 0.95).split(',')[1]; }), 'base64');
    const tiff = Buffer.from('4578696600004d4d002a000000080001011200030000000100060000' + '00000000', 'hex');
    const file = (name, data) => { const f = path.join(tmp, name); fs.writeFileSync(f, data); return f; };
    const flat = file('streifen.jpg', strip); const turned = file('gedreht.jpg', Buffer.concat([strip.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, tiff.length + 2]), tiff, strip.subarray(2)]));
    const color = (el) => p.evaluate(async (q) => { const i = document.querySelector(q); await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const at = (u, v) => { const d = x.getImageData(Math.floor(u * (c.width - 1)), Math.floor(v * (c.height - 1)), 1, 1).data; return ['r', 'g', 'b'][[...d].slice(0, 3).indexOf(Math.max(d[0], d[1], d[2]))]; }; return [c.width, c.height, at(0.02, 0.02) + at(0.5, 0.5) + at(0.98, 0.98)]; }, el);
    const open = async (f) => { await p.setInputFiles('#f-gallery', f); await p.waitForSelector('.crop img'); };
    const take = async () => { await sheet(p, 'Übernehmen'); await gone(p); await p.waitForFunction(() => /Verkleinert von/.test(document.querySelector('#photo-info').textContent)); return color('#photo-view img'); };
    const keys = async (k, n) => { await p.locator('.crop').focus(); for (let i = 0; i < n; i++) await p.keyboard.press(k); };
    // Abbrechen ändert nichts, danebentippen schließt nicht
    await open(flat); await p.mouse.click(10, 10); assert.equal(await p.locator('.crop').count(), 1); await sheet(p, 'Abbrechen'); await gone(p); assert.equal(await p.locator('#photo-view img').count(), 0); assert(await p.locator('#photo-crop').isHidden());
    await open(flat); assert.deepEqual(await take(), [400, 400, 'ggg']); // Vorgabe: Mitte
    // Neu zuschneiden beginnt beim letzten Ausschnitt und kennt noch das ganze Foto
    await p.click('#photo-crop'); await p.waitForSelector('.crop img'); await keys('ArrowLeft', 20); assert.deepEqual(await take(), [400, 400, 'rrr']);
    await p.click('#photo-crop'); await p.waitForSelector('.crop img'); const r = await p.locator('.crop').boundingBox();
    assert(Math.abs(r.width - r.height) < 1); await p.mouse.move(r.x + r.width - 5, r.y + 50); await p.mouse.down(); await p.mouse.move(r.x + 5, r.y + 50, { steps: 4 }); await p.mouse.move(r.x + 5 - r.width * 1.5, r.y + 50, { steps: 4 }); await p.mouse.up();
    assert.deepEqual(await take(), [400, 400, 'bbb']);
    // Vergrößern per Regler und mit zwei Fingern, nie über das Bild hinaus
    await p.click('#photo-crop'); await p.waitForSelector('.crop img'); await p.locator('#crop-zoom').focus(); await p.keyboard.press('End'); await keys('ArrowRight', 30); assert.deepEqual(await take(), [200, 200, 'bbb']);
    await open(flat); await p.evaluate(() => { const b = document.querySelector('.crop'); b.setPointerCapture = () => {}; const q = b.getBoundingClientRect(); const f = (t, id, u) => b.dispatchEvent(new PointerEvent(t, { pointerId: id, clientX: q.left + u * q.width, clientY: q.top + q.height / 2, bubbles: true })); f('pointerdown', 1, 0.4); f('pointerdown', 2, 0.6); f('pointermove', 1, 0.35); f('pointermove', 2, 0.65); f('pointerup', 1, 0.35); f('pointerup', 2, 0.65); });
    const pinched = await take(); assert(Math.abs(pinched[0] - 267) <= 2 && pinched[0] === pinched[1] && pinched[2] === 'ggg', String(pinched));
    // Hochkant aufgenommen: Der Ausschnitt gilt für das Bild, wie man es sieht
    await open(turned); await keys('ArrowUp', 20); assert.deepEqual(await take(), [400, 400, 'rrr']); await p.click('#photo-crop'); await p.waitForSelector('.crop img'); await keys('ArrowDown', 40); assert.deepEqual(await take(), [400, 400, 'bbb']);
    await p.fill('#f-name', 'Quadrat'); await p.click('.savebar .btn'); await p.waitForSelector('.portrait .art img');
    // Älteres Foto im Querformat: quadratisch gezeigt, unverändert gespeichert, später zuschneidbar
    await p.evaluate(async (b64) => { const full = TK.dataURLToBlob(`data:image/jpeg;base64,${b64}`); await TK.store.saveBird(TK.cleanBird({ id: 'quer', nr: 60, name: 'Quer' }), { full, thumb: full }); }, strip.toString('base64'));
    await go(p, 'taube-quer'); const shown = await p.evaluate(() => { const i = document.querySelector('.portrait .art img'); const q = i.getBoundingClientRect(); return [Math.round(q.width - q.height), getComputedStyle(i).objectFit, i.naturalWidth]; }); assert.deepEqual(shown, [0, 'cover', 1200]);
    await go(p, 'bearbeiten-quer'); await p.click('#photo-crop'); await p.waitForSelector('.crop img'); await keys('ArrowRight', 20); assert.deepEqual(await take(), [400, 400, 'bbb']); await p.click('.savebar .btn'); await p.waitForSelector('.portrait .art img'); assert.deepEqual(await color('.portrait .art img'), [400, 400, 'bbb']);
    // Schon quadratisch und unverändert übernommen: kein erneutes Speichern mit Qualitätsverlust
    await go(p, 'bearbeiten-quer'); await p.click('#photo-crop'); await p.waitForSelector('.crop img'); await sheet(p, 'Übernehmen'); await gone(p); await p.waitForTimeout(200); assert.equal(await p.evaluate(() => TK.dirty), false);
    await p.context().close();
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
    await a.click('[data-act=reopen]'); await sheet(a, 'Wieder aufnehmen'); await gone(a); await a.waitForSelector('.title:has-text("In Pflege")');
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
    await a.click('[data-act=reopen]'); await sheet(a, 'Wieder aufnehmen'); await gone(a); await a.waitForSelector('.title:has-text("In Pflege")');
    assert.equal(await a.evaluate((i) => TK.store.bird(i).homeDate, await id()), '');
  });

  await step('Altersstufen und Schieberegler für das geschätzte Alter', async () => {
    const p = await device(); const chips = p.locator('fieldset:has(> legend:text-is("Altersstufe")) .chip');
    const age = () => p.evaluate(() => [document.querySelector('#age-out').textContent, document.querySelector('#f-age').getAttribute('aria-valuetext'), document.querySelector('[name=ageEst]').value]);
    const slide = (text) => p.evaluate((t) => { const x = document.querySelector('#f-age'); x.value = TK.AGE_STEPS.findIndex((s) => s.text === t); x.dispatchEvent(new Event('input', { bubbles: true })); }, text);
    await go(p, 'neu'); assert.deepEqual(await chips.allTextContents(), ['Gelbling', 'Küken', 'Jungtaube', 'Adult', 'Unbekannt']);
    assert.deepEqual(await age(), ['Keine Angabe', 'Keine Angabe', '']);
    await p.click('[data-age="-1"]'); assert.equal((await age())[0], 'Keine Angabe'); await p.click('[data-age="1"]'); assert.deepEqual(await age(), ['etwa 1 Tag', 'etwa 1 Tag', 'etwa 1 Tag']);
    await p.locator('#f-age').focus(); await p.keyboard.press('End'); assert.equal((await age())[0], 'über 15 Jahre');
    for (const t of ['etwa 14 Tage', 'etwa 28 Tage', 'etwa 5 Wochen', 'etwa 12 Wochen', 'etwa 4 Monate', 'etwa 1 Jahr']) { await slide(t); assert.equal((await age())[2], t); }
    await slide('etwa 28 Tage'); await p.click('[data-age="1"]'); assert.equal((await age())[0], 'etwa 5 Wochen'); // lückenlos, ohne „4 Wochen“ doppelt
    assert.deepEqual(await p.evaluate(() => ['etwa 2 Wochen', 'etwa 3 Wochen', 'etwa 4 Wochen'].map((t) => TK.AGE_STEPS[TK.ageStep(t)].text)), ['etwa 14 Tage', 'etwa 21 Tage', 'etwa 28 Tage']); // Angaben aus 0.10.0
    // Reihenfolge stimmt über die Grenzen der Einheiten hinweg
    assert(await p.evaluate(() => TK.AGE_STEPS.every((s, i, l) => !i || s.days > l[i - 1].days)));
    await slide('etwa 9 Tage'); await chips.filter({ hasText: 'Gelbling' }).click(); await p.fill('#f-name', 'Flaum'); await p.click('.savebar .btn'); await p.waitForSelector('h1:has-text("Flaum")');
    assert.match(await p.textContent('.facts'), /AlterGelbling\s*Geschätzt bei Aufnahmeetwa 9 Tage/);
    const edit = async (name) => { await go(p, `bearbeiten-${await p.evaluate((n) => TK.state.birds.find((b) => b.name === n).id, name)}`); await p.waitForSelector('#f-age'); };
    await edit('Flaum'); assert.equal((await age())[0], 'etwa 9 Tage'); assert(await chips.filter({ hasText: 'Gelbling' }).locator('input').isChecked());
    // Einträge aus früheren Versionen: „Ästling“ wird zu Küken, freie Angaben bleiben, bis jemand den Regler bewegt
    await p.evaluate(async () => { const old = (n, nr, x) => ['birds', 'put', { ...TK.cleanBird({ id: n, nr, name: n }), ...x }]; await TK.store.write([old('alt1', 50, { ageClass: 'aestling', ageEst: 'ca. 3 Monate' }), old('alt2', 51, { ageClass: 'aestling', ageEst: 'laut Praxis mehrjährig' })]); });
    await p.reload(); await p.waitForSelector('#f-age'); assert.deepEqual(await p.evaluate(() => ['alt1', 'alt2'].map((n) => TK.store.bird(n).ageClass)), ['kueken', 'kueken']);
    assert.equal(await p.evaluate(() => TK.cleanBird({ ageClass: 'aestling' }).ageClass), 'kueken');
    await edit('alt1'); assert.equal((await age())[0], 'ca. 3 Monate'); assert.equal(await p.evaluate(() => TK.AGE_STEPS[document.querySelector('#f-age').value].text), 'etwa 12 Wochen');
    await edit('alt2'); assert.equal((await age())[0], 'laut Praxis mehrjährig'); await p.fill('#f-area', 'Hafen'); await p.click('.savebar .btn'); await p.waitForSelector('.facts');
    assert.match(await p.textContent('.facts'), /laut Praxis mehrjährig/);
    await go(p, 'kodex'); await p.click('#filter-btn'); await p.selectOption('#f-age', 'gelbling'); await sheet(p, 'Anwenden'); await gone(p); assert.equal(await p.locator('.card').count(), 1);
    await p.context().close();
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
    assert.equal(await a.locator('.auto, .clouds, [data-act^=cloud]').count(), 0); assert.doesNotMatch(await a.textContent('#view'), /Dropbox|Google|OneDrive|Automatisches Backup/);
    plain = await download(a, () => a.click('[data-act=b-save]'));
    await a.waitForSelector('text=Zuletzt gesichert');
    await a.fill('#b-pass', 'gurr gurr');
    locked = await download(a, () => a.click('[data-act=b-save]'));
    assert.match(fs.readFileSync(plain, 'utf8'), /Geheimgasse/);
    // Version 3: Ältere Apps lehnen das Backup ab, statt Aufgaben und Wiege-Erinnerungen still wegzulassen. Gruppendateien bleiben für alle lesbar.
    for (const f of [plain, locked]) assert.equal(JSON.parse(fs.readFileSync(f, 'utf8').split('\n')[0]).version, 3);
    assert.deepEqual(await a.evaluate(() => [['backup', 1], ['backup', 2], ['backup', 3], ['backup', 4], ['gruppe', 1], ['gruppe', 2]].map(([kind, version]) => { try { TK.parseFile(JSON.stringify({ app: 'taubenkodex', kind, version })); return true; } catch { return false; } })), [true, true, true, false, true, false]);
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
    await sheet(b, 'Einspielen'); await gone(b); await b.waitForSelector('#toast:has-text("4 Tauben übernommen")');
    assert.deepEqual(await b.evaluate(async () => [TK.state.birds.length, (await TK.store.all('photos')).length]), [4, 1]);
  });
  await step('Zusammenführen überschreibt neuere Stände nicht', async () => {
    await b.evaluate(async () => { const x = TK.state.birds.find((y) => y.name === 'Frieda'); await TK.store.saveBird({ ...x, name: 'Frieda neu' }); });
    await upload(b, () => b.click('[data-act=import]'), plain);
    await b.waitForSelector('[name=mode]', { state: 'attached' }); await sheet(b, 'Einspielen'); await gone(b); await b.waitForSelector('#toast:has-text("Alles war schon auf dem neuesten Stand")');
    assert.deepEqual(await b.evaluate(() => [TK.state.birds.length, TK.state.birds.some((y) => y.name === 'Frieda neu')]), [4, true]);
  });

  await step('Backup-Datei: Größengrenze des Browsers, Gegenprobe, alte und beschädigte Dateien', async () => {
    const photoId = await a.evaluate(() => TK.state.birds.find((x) => x.photoId).photoId);
    const r = await a.evaluate(async (pid) => {
      const { btoa } = window; const last = TK.state.settings.lastBackup;
      // Echte Browser geben ab rund 512 MB ohne Fehler einen leeren Text zurück, hier schon ab 100 KB
      window.btoa = (x) => (x.length > 1e5 ? '' : btoa(x));
      const { data } = await TK.makeBackup('gurr gurr');
      const text = await data.text(); const o = await TK.openBackup(await TK.readFile(data), 'gurr gurr');
      const photo = JSON.parse(await (await TK.readFile((await TK.makeBackup('')).data)).fetchPhoto(1));
      // Lässt sich die Datei nicht wieder öffnen, darf nichts als gesichert gelten
      window.btoa = () => ''; let err = '';
      document.querySelector('#toast').textContent = ''; await TK.actions['b-save'](document.querySelector('[data-act=b-save]')); err = document.querySelector('#toast').textContent;
      window.btoa = btoa;
      return { lines: text.split('\n').length, birds: o.birds.length, same: photo.full === await TK.blobToDataURL((await TK.store.get('photos', pid)).full), err, unmarked: TK.state.settings.lastBackup === last, text, plain: await (await TK.makeBackup('')).data.text() };
    }, photoId);
    assert.deepEqual([r.lines, r.birds, r.same, r.unmarked], [2, 4, true, true]); assert.match(r.err, /unvollständig und wurde nicht gespeichert/);
    assert.doesNotMatch(r.text, /Geheimgasse|Frieda|data:image/);
    const b64 = await a.evaluate(() => [0, 1, 2, 3, 32765, 32766, 32767, 65533, 100000].every((n) => { const x = crypto.getRandomValues(new Uint8Array(Math.min(n, 65536))); const y = new Uint8Array(n); y.set(x); const z = TK.fromB64(TK.toB64(y)); return z.length === n && z.every((v, i) => v === y[i]); }));
    assert(b64);
    const restored = async (text) => b.evaluate(async (t) => { const o = await TK.readFile(new Blob([t])); await TK.restoreBackup(o, 'replace', () => true); return [TK.state.birds.length, (await TK.store.all('photos')).length, o.missing]; }, text);
    const [head, line] = r.plain.split('\n'); const { photoFiles, ...old } = JSON.parse(head);
    const v090 = { ...old, photos: { [photoId]: JSON.parse(line) } };
    assert.deepEqual(await restored(JSON.stringify(v090)), [4, 1, 0]); // Aufbau bis 0.9.0
    assert.deepEqual(await restored(JSON.stringify(v090, null, 2)), [4, 1, 0]);
    assert.deepEqual(await restored(r.plain.replace(/\n/g, '\r\n')), [4, 1, 0]);
    assert.deepEqual(await restored(r.plain.slice(0, -500)), [4, 0, 1]); // abgebrochene Übertragung: Tauben ja, Foto gemeldet
    assert.deepEqual(await restored(r.plain), [4, 1, 0]);
    await b.evaluate(() => TK.store.saveBird({ ...TK.state.birds.find((y) => y.name === 'Frieda'), name: 'Frieda neu' }));
  });
  await step('Sicherheitsregeln: eingeschleuste Skripte laufen nicht', async () => {
    const p = await (await browser.newContext()).newPage(); await p.goto(URL_); await p.waitForSelector('.hero');
    assert.equal(await p.evaluate(async () => { const d = document.createElement('div'); d.innerHTML = '<img src="data:x" onerror="window.HACK=1">'; document.body.append(d); const s = document.createElement('script'); s.textContent = 'window.HACK=2'; document.body.append(s); await new Promise((z) => { setTimeout(z, 300); }); return window.HACK; }), undefined);
    await p.context().close();
  });

  const c = await device();
  await step('Manipulierter Import führt keinen Code aus', async () => {
    const evil = { app: 'taubenkodex', kind: 'backup', version: 1, createdAt: 1, birds: [{ id: '"><img src=x onerror=window.HACK=1>', name: '<img src=x onerror=window.HACK=1>', status: '__proto__', tags: ['<script>window.HACK=1</script>'], intakeDate: '2026-99-99', photoId: 'p', meds: 'x', nr: '1e9' }], photos: { p: { full: 'data:image/svg+xml;base64,PHN2Zy8+' } }, groups: [{ id: 'x', secret: 'kurz' }] };
    const f = path.join(tmp, 'evil.json'); fs.writeFileSync(f, JSON.stringify(evil));
    await go(c, 'backup'); await upload(c, () => c.click('[data-act=import]'), f);
    await c.waitForSelector('[name=mode]', { state: 'attached' }); await sheet(c, 'Einspielen'); await sheet(c, 'Trotzdem einspielen'); await gone(c); await c.waitForSelector('#toast:has-text("Übernommen, aber ein Foto fehlt")');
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

  await step('Versionsnummer stimmt überall', async () => {
    const v = await a.evaluate(() => TK_VERSION);
    assert.equal(/^## (\S+)/m.exec(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'))[1], v);
    await go(a, 'backup'); assert((await a.textContent('.about')).includes(`Taubenkodex ${v}`));
    await a.evaluate(() => navigator.serviceWorker.ready); assert.deepEqual(await a.evaluate(() => caches.keys()), [`taubenkodex-${v}`]);
  });

  await step('Impressum, Datenschutz und Nutzungshinweise: überall verlinkt, Angaben aus js/config.js, auch ohne Datenbank', async () => {
    const p = await device();
    for (const r of ['pflege', 'medikamente', 'aufgaben', 'kodex', 'statistik', 'gruppen', 'privatsphaere', 'backup', 'impressum']) { await go(p, r); assert.equal(await p.locator('#legal a:visible').count(), 3, r); }
    await go(p, 'neu'); assert.equal(await p.locator('#legal a:visible').count(), 0); await go(p, 'pflege');
    // Fehlen Angaben, steht das dort, statt ein halbes Impressum zu zeigen
    await p.evaluate(() => { TK.OPERATOR = { name: 'Nur Name' }; }); await p.click('#legal a:has-text("Impressum")'); await p.waitForSelector('h1:has-text("Impressum")');
    assert.match(await p.textContent('#view'), /noch keine Angaben zum Anbieter/); assert.doesNotMatch(await p.textContent('#view'), /Nur Name/);
    assert.equal(await p.title(), 'Impressum · Taubenkodex'); assert.equal(await p.locator('#nav [aria-current]').count(), 0); assert.equal(await p.textContent('#legal [aria-current]'), 'Impressum');
    await p.evaluate(() => { TK.OPERATOR = { name: 'Verein <b>Test</b> e. V.', street: 'Musterweg 1', city: '12345 Musterstadt', email: 'post@example.org', represented: 'Erika Muster', register: 'Amtsgericht Musterstadt, VR 1' }; TK.render(); });
    assert.match(await p.textContent('#view'), /Verein <b>Test<\/b> e\. V\.Musterweg 112345 Musterstadt[\s\S]*Vertreten durch: Erika Muster[\s\S]*Amtsgericht Musterstadt, VR 1/);
    await go(p, 'datenschutz'); const text = await p.textContent('#view'); assert.match(text, /Musterweg 1/); assert.equal(await p.getAttribute('a[href^=mailto]', 'href'), 'mailto:post@example.org');
    // Der Text nennt genau die voreingestellten Server und das Ablaufdatum, das die App wirklich setzt
    for (const u of await p.evaluate(() => TK.RELAYS)) assert(text.includes(u.replace('wss://', '')), u);
    assert.match(fs.readFileSync(path.join(ROOT, 'js/groups.js'), 'utf8'), /'expiration', String\(at \+ 90 \* DAY\)/); assert.match(text, /Ablaufdatum von 90 Tagen/);
    // Zurück führt dorthin, wo man war, auch von Text zu Text
    await go(p, 'statistik'); await p.click('#legal a:has-text("Datenschutz")'); await p.click('#legal a:has-text("Nutzung")'); await p.waitForSelector('h1:has-text("Nutzungshinweise")'); await p.click('.topbar a'); await p.waitForFunction(() => document.body.dataset.route === 'statistik');
    // Lässt sich die Datenbank nicht öffnen, bleiben die Texte erreichbar
    await p.evaluate(() => new Promise((r) => { const q = indexedDB.open('taubenkodex', 99); q.onsuccess = () => { q.result.close(); r(); }; }));
    await p.reload(); await p.waitForSelector('h2:has-text("lassen sich gerade nicht laden")');
    for (const [name, title] of [['Impressum', 'Impressum'], ['Datenschutz', 'Datenschutz'], ['Nutzung', 'Nutzungshinweise']]) { await p.click(`#legal a:has-text("${name}")`); await p.waitForSelector(`h1:has-text("${title}")`); }
    await p.context().close();
  });

  await step('Offline nutzbar über Service Worker', async () => {
    await a.evaluate(() => navigator.serviceWorker.ready); await a.waitForTimeout(500);
    await a.context().setOffline(true); await go(a, 'kodex'); await a.reload(); await a.waitForSelector('.card'); assert.equal(await a.locator('.card').count(), 4);
    await a.context().setOffline(false);
  });

  await step('Update auf langsamer Leitung: nie alte und neue Dateien gemischt, gilt ab dem nächsten Öffnen', async () => {
    const p = await device(); await p.evaluate(() => navigator.serviceWorker.ready); const old = await p.evaluate(() => TK_VERSION);
    const seen = () => p.evaluate(() => [TK_VERSION, (self.NEU || []).length]);
    release = '99.0.0'; await p.reload(); await p.waitForSelector('.hero'); assert.deepEqual(await seen(), [old, 0]);
    for (let i = 0; i < 100 && await p.evaluate(async () => (await caches.keys()).join()) !== 'taubenkodex-99.0.0'; i++) await p.waitForTimeout(150);
    assert.deepEqual(await seen(), [old, 0]);
    await p.reload(); await p.waitForSelector('.hero'); assert.deepEqual(await seen(), ['99.0.0', 3]);
    release = ''; await p.context().close();
  });

  await step('Zusammenführen: doppelte Nummern neu vergeben, gutes Foto bleibt bei beschädigtem Backup', async () => {
    const p = await device();
    const r = await p.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = c.height = 40; c.getContext('2d').fillRect(0, 0, 9, 9); const url = c.toDataURL('image/jpeg'); const photo = { full: url, thumb: url };
      const nrs = () => Object.fromEntries(TK.state.birds.map((b) => [b.name, b.nr]));
      const demos = Object.keys(nrs()).length;
      await TK.restoreBackup({ birds: [{ id: 'eigene', name: 'Eigene', nr: 7, photoId: 'f', updatedAt: 1000 }], photos: { f: photo } }, 'merge');
      const o = { birds: [{ id: 'eigene', name: 'Eigene neu', nr: 7, photoId: 'f', updatedAt: 2000 }, { id: 'x', name: 'Fremde', nr: 7, updatedAt: 1 }, { id: 'y', name: 'Auf Beispielplatz', nr: 1, updatedAt: 1 }, { id: 'z', name: 'Frei', nr: 20, updatedAt: 1 }], photos: { f: { full: 'data:image/jpeg;base64,AAAA' } } };
      await TK.restoreBackup(o, 'merge');
      const after = nrs(); const all = Object.values(after); const kept = await TK.store.get('photos', TK.store.bird('eigene').photoId || '-');
      return { demos, own: after['Eigene neu'], moved: after.Fremde, onDemo: after['Auf Beispielplatz'], free: after.Frei, count: all.length, unique: new Set(all).size === all.length, renumbered: o.renumbered, missing: o.missing, photo: kept?.full.size > 100 };
    });
    assert.deepEqual(r, { demos: 3, own: 7, moved: 21, onDemo: 1, free: 20, count: 7, unique: true, renumbered: 1, missing: 1, photo: true });
    await p.context().close();
  });

  await step('Farben ohne light-dark(), hell und dunkel', async () => {
    assert(!/light-dark\(#/.test(fs.readFileSync(path.join(ROOT, 'css/style.css'), 'utf8')));
    for (const [colorScheme, theme, want] of [['light', '', 'rgb(227, 234, 223)'], ['dark', '', 'rgb(20, 28, 34)'], ['dark', 'light', 'rgb(227, 234, 223)'], ['light', 'dark', 'rgb(20, 28, 34)']]) {
      const p = await device({ colorScheme }); if (theme) await p.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      assert.equal(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), want); await p.context().close();
    }
  });

  await step('Löschen, Beispiele entfernen, alles löschen', async () => {
    await go(a, `taube-${await id()}`);
    await a.click('[data-act=delete-bird]'); await sheet(a, 'Löschen'); await gone(a); await a.waitForSelector('#toast:has-text("Taube gelöscht")');
    assert.equal(await a.evaluate(async () => (await TK.store.all('photos')).length), 0);
    await a.waitForSelector('[data-act=remove-demo]'); await a.click('[data-act=remove-demo]'); await sheet(a, 'Entfernen'); await gone(a);
    await a.waitForSelector('text=Noch keine Taube im Kodex');
    await go(b, 'backup'); await b.click('[data-act=wipe]'); await sheet(b, 'Alles löschen'); await gone(b); await b.waitForSelector('text=Noch keine Taube im Kodex');
    await b.reload(); await b.waitForSelector('text=Noch keine Taube im Kodex');
  });

  await step('Tagebuch: Gewicht, Fütterung und Kot mit Kurve, bleibt auf dem Gerät', async () => {
    const p = await device({ viewport: { width: 360, height: 740 } });
    // Datensatz aus einer Version ohne Tagebuch
    await p.evaluate(async () => { const t = await TK.store.saveBird(TK.cleanBird({ id: 'patient', nr: 80, name: 'Patient' })); const alt = { ...t }; delete alt.diary; await new Promise((ok, no) => { const q = indexedDB.open('taubenkodex'); q.onerror = no; q.onsuccess = () => { const x = q.result.transaction('birds', 'readwrite'); x.objectStore('birds').put(alt); x.oncomplete = () => { q.result.close(); ok(); }; x.onerror = no; }; }); });
    await p.reload(); await go(p, 'taube-patient'); assert.match(await p.textContent('.diary'), /Noch keine Einträge/); assert.equal(await p.locator('.weight').count(), 0);
    const at = (n, time) => p.evaluate(([d, t]) => `${TK.daysAgo(d)}T${t}`, [n, time]);
    const error = () => p.textContent('dialog .form-error');
    await p.click('[data-act=diary-add]'); await p.waitForSelector('#d-weight');
    await sheet(p, 'Speichern'); assert.match(await error(), /mindestens eine Angabe/);
    for (const w of ['viel', '-5', '0', '2001', '1.234,5']) { await p.fill('#d-weight', w); await sheet(p, 'Speichern'); assert.match(await error(), /Gewicht in Gramm/, w); }
    await p.fill('#d-weight', '32,5 g'); await p.fill('#d-at', await at(-1, '08:00')); await sheet(p, 'Speichern'); assert.match(await error(), /Zukunft/);
    await p.fill('#d-at', ''); await sheet(p, 'Speichern'); assert.match(await error(), /Datum und Uhrzeit/);
    await p.fill('#d-at', await at(4, '08:00'));
    for (const c of ['Handfütterung', 'Breiig', 'Grünlich', 'Matt']) await p.locator('dialog .chip', { hasText: c }).click();
    await p.fill('#d-food', '5 ml Brei'); await p.fill('#d-note', '<img src=x onerror="window.xss=1">'); await sheet(p, 'Speichern'); await gone(p);
    const first = await p.textContent('.diary'); assert.match(first, /32,5 g[\s\S]*gewogen am/); assert.match(first, /08:00[\s\S]*Fütterung\s*Handfütterung, 5 ml Brei[\s\S]*Kot\s*Breiig, Grünlich[\s\S]*Zustand\s*Matt/); assert(first.includes('<img src=x')); assert.equal(await p.evaluate(() => window.xss), undefined); assert.equal(await p.locator('.curve').count(), 0);
    // Nachgetragenes ordnet sich nach dem Zeitpunkt ein, nicht nach dem Eintippen
    for (const [n, w] of [[0, '40'], [2, '30']]) { await p.click('[data-act=diary-add]'); await p.fill('#d-weight', w); await p.fill('#d-at', await at(n, '00:00')); await sheet(p, 'Speichern'); await gone(p); }
    assert.match(await p.textContent('.weight'), /^40 g\+10 g seit \d\d\.\d\d\. · \+7,5 g seit/);
    assert.deepEqual(await p.evaluate(() => TK.store.bird('patient').diary.map((e) => e.weight)), [32.5, 30, 40]);
    const pts = await p.evaluate(() => document.querySelector('.plot polyline').getAttribute('points').split(' ').map((x) => x.split(',').map(Number))); assert(pts[0][0] === 0 && pts[2][0] === 100 && Math.abs(pts[1][0] - 45.45) < 2 && pts[1][1] > pts[0][1] && pts[0][1] > pts[2][1], JSON.stringify(pts));
    // Der Punkt sitzt auf der Linie, der Wert erscheint beim Antippen und mit der Tastatur
    const off = await p.evaluate(([x, y]) => { const q = document.querySelector('.plot').getBoundingClientRect(); const i = document.querySelectorAll('.hit i')[1].getBoundingClientRect(); return [i.left + 5 - q.left - (x / 100) * q.width, i.top + 5 - q.top - (y / 100) * q.height].map(Math.abs); }, pts[1]); assert(Math.max(...off) < 1, String(off));
    await p.locator('.hit').nth(1).hover(); assert.match(await p.textContent('#tip'), /00:00 Uhr: 30 g/); await p.locator('.hit').nth(2).focus(); assert.match(await p.textContent('#tip'), /Heute, 00:00 Uhr: 40 g/);
    // Ändern und Löschen; das Formular der Taube lässt das Tagebuch in Ruhe
    await p.locator('[data-act=diary-edit]').last().click(); assert.deepEqual(await p.evaluate(() => [document.querySelector('#d-weight').value, document.querySelector('[name=feeding]:checked').value, [...document.querySelectorAll('[name=droppings]:checked')].map((x) => x.value).join()]), ['32,5', 'hand', 'breiig,gruen']);
    await p.fill('#d-weight', ''); await sheet(p, 'Speichern'); await gone(p); assert.deepEqual(await p.evaluate(() => TK.store.bird('patient').diary.map((e) => e.weight)), [null, 30, 40]);
    await p.locator('[data-act=diary-edit]').first().click(); await p.click('#d-del'); await gone(p); assert.deepEqual(await p.evaluate(() => TK.store.bird('patient').diary.map((e) => e.weight)), [null, 30]);
    await go(p, 'bearbeiten-patient'); await p.fill('#f-name', 'Patient neu'); await p.click('.savebar .btn'); await p.waitForSelector('.diary'); assert.equal(await p.evaluate(() => TK.store.bird('patient').diary.length), 2);
    // Gruppe sieht nichts davon, auch nicht bei voller Freigabe; das eigene Backup enthält alles
    const seen = await p.evaluate(() => { const b = TK.store.bird('patient'); const felder = new Proxy({}, { get: () => true }); return JSON.stringify([TK.shareView(b, { level: 'gruppe', ort: 'genau', felder }), TK.anonView(b)]); }); assert.doesNotMatch(seen, /diary|Brei|onerror/);
    await go(p, 'backup'); const file = await download(p, () => p.click('[data-act=b-save]')); assert.match(fs.readFileSync(file, 'utf8'), /5 ml Brei/);
    const q = await device(); await go(q, 'backup'); await upload(q, () => q.click('[data-act=import]'), file); await q.waitForSelector('[name=mode]', { state: 'attached' }); await q.locator('.level', { hasText: 'Alles ersetzen' }).click(); await sheet(q, 'Einspielen'); await gone(q); await q.waitForFunction(() => TK.store.bird('patient')?.diary.length === 2);
    await q.context().close();
    // Unsinn aus Dateien wird verworfen, sehr lange Tagebücher bleiben flott und schmal
    assert.deepEqual(await p.evaluate(() => [{}, null, { at: '2026-02-30T08:00' }, { at: '2026-02-01T24:00' }, { at: 5 }].map(TK.cleanEntry)), [null, null, null, null, null]);
    assert.deepEqual(await p.evaluate(() => { const { id, ...e } = TK.cleanEntry({ at: '2026-02-01T08:00', weight: 'x', feeding: 'constructor', droppings: ['breiig', 'toString', 7, 'breiig'], condition: {}, note: 3 }); return e; }), { at: '2026-02-01T08:00', weight: null, feeding: '', food: '', droppings: ['breiig'], condition: '', note: '3' });
    await p.evaluate(async () => { await TK.store.saveBird({ ...TK.store.bird('patient'), diary: Array.from({ length: 1500 }, (_, i) => ({ at: `${TK.daysAgo(Math.floor(i / 3) + 1)}T0${7 + (i % 3)}:00`, weight: 300 + (i % 40), food: 'W'.repeat(120) })) }); });
    const ms = await p.evaluate(async () => { const t = performance.now(); location.hash = 'taube-patient'; await new Promise((r) => { const w = () => (document.querySelector('.diary .curve.many') ? r() : setTimeout(w, 5)); w(); }); document.querySelector('.diary details').open = true; document.body.getBoundingClientRect(); return performance.now() - t; });
    assert(ms < 4000, `${ms} ms`); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 360);
    await p.evaluate(async () => { await TK.store.saveBird({ ...TK.store.bird('patient'), meds: [{ name: 'M'.repeat(120), dose: 'D'.repeat(200) }] }); TK.render(); }); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 360);
    await p.context().close();
  });

  await step('Kein seitliches Scrollen bei 360 px', async () => {
    const s = await device({ viewport: { width: 360, height: 740 } });
    for (const r of ['pflege', 'medikamente', 'kodex', 'neu', 'statistik', 'gruppen', 'privatsphaere', 'backup', 'impressum', 'datenschutz', 'nutzung']) { await go(s, r); assert.equal(await s.evaluate(() => document.documentElement.scrollWidth), 360, r); }
    await s.context().close();
  });

  await step('Prüfungen aus dem Audit: Pakete, Fotos, Base64, Relays, Rückkehr und Barrierefreiheit', async () => {
    const p = await device();
    // 1. cleanPackage umgeht cleanAnon nicht mehr; ungültige Monate/careDays/Tags werden bereinigt
    const pkg = await p.evaluate(() => {
      const x = TK.cleanPackage({ groupId: 'g1', senderId: 's1', anon: [
        { anon: true, status: 'bogus', intakeDate: null, tags: ['Geheim'] },
        { anon: true, month: '2026-05', status: 'entlassen', careDays: '', tags: ['PMV', 'Eigen'] },
        { month: '2026-06', status: 'pflege', careDays: false, tags: ['PMV'] },
      ] });
      const st = TK.stats(x.anon);
      return { n: x.anon.length, tags: x.anon.map((b) => b.tags), days: x.anon.map((b) => b.careDays), total: st.total };
    });
    assert.deepEqual(pkg, { n: 2, tags: [['PMV', 'Sonstiges'], ['PMV']], days: [null, null], total: 2 });

    // 2. cleanPhoto weist gefälschte JPEGs, angehängte Daten, MPF-APP2 und übergroße Bilder sauber ab bzw. zeichnet neu
    const imgRes = await p.evaluate(async () => {
      const fake = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x00])], { type: 'image/jpeg' });
      const fakeOut = await TK.cleanPhoto(fake, 480);
      const cv = document.createElement('canvas'); cv.width = 600; cv.height = 600; cv.getContext('2d').fillRect(0, 0, 600, 600);
      const big = await new Promise((ok) => { cv.toBlob(ok, 'image/jpeg', 0.9); });
      const bigOut = await TK.cleanPhoto(big, 300);
      const bigBmp = await createImageBitmap(bigOut);
      const raw = new Uint8Array(await big.arrayBuffer());
      const trailing = new Blob([raw, new TextEncoder().encode('GEHEIM')], { type: 'image/jpeg' });
      const trailingOut = await TK.cleanPhoto(trailing, 800);
      const mpf = new Uint8Array([0xff, 0xe2, 0x00, 0x08, 0x4d, 0x50, 0x46, 0x00, 0x01, 0x02]);
      const withMpf = new Blob([raw.subarray(0, 2), mpf, raw.subarray(2)], { type: 'image/jpeg' });
      const mpfOut = await TK.cleanPhoto(withMpf, 800);
      // JFIF APP0 mit eingebetteter 1x1-Vorschau (len=19, Xthumb=1, Ythumb=1 + 3 RGB-Bytes)
      const jfifThumb = new Uint8Array([0xff, 0xe0, 0x00, 0x13, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0xde, 0xad, 0xbe]);
      const withJfifThumb = new Blob([raw.subarray(0, 2), jfifThumb, raw.subarray(2)], { type: 'image/jpeg' });
      const jfifOut = await TK.cleanPhoto(withJfifThumb, 800);
      return {
        fakeNull: fakeOut === null,
        bigMax: Math.max(bigBmp.width, bigBmp.height),
        trailingClean: !(await trailingOut.text()).includes('GEHEIM'),
        mpfStripped: !(await mpfOut.text()).includes('MPF\0'),
        jfifThumbStripped: jfifOut !== null && jfifOut !== withJfifThumb,
      };
    });
    assert.deepEqual(imgRes, { fakeNull: true, bigMax: 300, trailingClean: true, mpfStripped: true, jfifThumbStripped: true });

    // 3. Defektes Base64, defektes Backup-Salt, unverschlüsselte Fotozeile im geschützten Backup und ungültige Zeilennummern
    const b64Err = await p.evaluate(async () => {
      const badBlob = TK.dataURLToBlob('data:image/jpeg;base64,A');
      let saltErr = '';
      try { await TK.openBackup({ enc: { iterations: 600000, salt: '!' } }, 'pw'); } catch (e) { saltErr = e.message; }
      const cv = document.createElement('canvas'); cv.width = cv.height = 40; cv.getContext('2d').fillRect(0, 0, 10, 10);
      const url = cv.toDataURL('image/jpeg');
      const full = TK.dataURLToBlob(url);
      const bird = await TK.store.saveBird(TK.cleanBird({ id: 'enc1', nr: 95, name: 'Geschützt' }), { full, thumb: full });
      const rawText = await (await TK.makeBackup('geheim123')).data.text();
      const [head] = rawText.split('\n');
      const plainPhoto = JSON.stringify({ app: 'taubenkodex', kind: 'foto', version: 1, id: bird.photoId, full: url, thumb: url });
      const tampered = await TK.openBackup(await TK.readFile(new Blob([`${head}\n${plainPhoto}`])), 'geheim123');
      tampered.birds.find((x) => x.id === 'enc1').updatedAt += 1000;
      await TK.restoreBackup(tampered, 'merge'); // älteres Foto bleibt, unverschlüsselte Zeile zählt als fehlend
      const badIdx = await TK.readFile(new Blob([JSON.stringify({ app: 'taubenkodex', kind: 'backup', version: 1, birds: [{ id: 'bi', nr: 96, photoId: 'p1' }], photoFiles: { p1: 'toString' } })]));
      await TK.restoreBackup(badIdx, 'merge');
      return [badBlob, saltErr, tampered.missing, badIdx.missing];
    });
    assert.equal(b64Err[0], null); assert.match(b64Err[1], /beschädigt/); assert.deepEqual(b64Err.slice(2), [1, 1]);

    // 4. Zukunftsmonate werden von cleanAnon abgelehnt; auch rohe Zukunftsdaten dehnen die Zeitreihe nicht
    const fut = await p.evaluate(() => {
      const rejected = TK.cleanAnon({ month: '9999-12', status: 'pflege' }) === null && TK.cleanAnon({ month: '1980-01', status: 'pflege' }) === null;
      const real = [40, 20, 0].map((n) => ({ intakeDate: TK.daysAgo(n), status: 'pflege', tags: [] }));
      const late = { intakeDate: '9999-12-01', status: 'pflege', tags: [] };
      const sum = (l) => { const { series } = TK.stats(l); return [series.reduce((n, s) => n + s.value, 0), series.at(-1).key === TK.today().slice(0, 7)]; };
      const cleanEdge = [
        TK.cleanEntry({ at: '2026-12-01T08:00', weight: true }).weight,
        Number.isFinite(TK.cleanBird({ createdAt: Infinity, updatedAt: Infinity }).updatedAt),
      ];
      return { rejected, withReal: sum([...real, late]), onlyLate: sum([late]), cleanEdge };
    });
    assert.deepEqual(fut, { rejected: true, withReal: [3, true], onlyLate: [0, true], cleanEdge: [null, true] });

    // 5. Relay-Prüfung lehnt 4 ungültige Adressen ab (kein stilles Zurücksetzen auf Standard)
    await p.evaluate(() => TK.foundGroup('RelayTest'));
    await go(p, 'gruppen'); await p.click('[data-group] summary'); await p.click('[data-act=relays]');
    await p.fill('#g-relays', 'http://a.example\nhttp://b.example\nhttp://c.example\nhttp://d.example');
    await sheet(p, 'Speichern');
    await p.waitForSelector('dialog .form-error:has-text("wss://")');
    await sheet(p, 'Abbrechen'); await gone(p);

    // 6. Verstorbene Haustaube: Einzugsdatum vor Aufnahme oder in der Zukunft abgelehnt; leerbar; freie Altersangabe bleibt am Anschlag
    await p.evaluate(async () => {
      await TK.store.saveBird(TK.cleanBird({ id: 'vh1', nr: 99, name: 'Hanna', status: 'verstorben', intakeDate: TK.daysAgo(10), homeDate: TK.daysAgo(5), deathDate: '', ageEst: 'laut Praxis alt' }));
    });
    await go(p, 'bearbeiten-vh1'); assert.equal(await p.locator('#f-vhome').count(), 1);
    await p.click('[data-age="-1"]'); assert.equal(await p.textContent('#age-out'), 'laut Praxis alt');
    await p.fill('#f-vhome', await p.evaluate(() => TK.daysAgo(-2))); await p.click('.savebar .btn'); await p.waitForSelector('text=liegt in der Zukunft'); assert.equal(await p.evaluate(() => document.activeElement.id), 'f-vhome');
    await p.fill('#f-vhome', await p.evaluate(() => TK.daysAgo(11))); await p.click('.savebar .btn'); await p.waitForSelector('text=liegt vor der Aufnahme'); assert.equal(await p.evaluate(() => document.activeElement.id), 'f-vhome');
    await p.fill('#f-vhome', ''); await p.click('.savebar .btn'); await p.waitForSelector('.portrait');
    assert.equal(await p.evaluate(() => TK.store.bird('vh1').homeDate), '');

    // 6b. Tagebuch lehnt Gewichte unter 0,1 g ab; laufende Dialog-Aktionen schließen nicht bei Escape; Toast liegt im Top Layer
    await p.click('[data-act=diary-add]'); await p.fill('#d-weight', '0,01'); await sheet(p, 'Speichern');
    await p.waitForSelector('dialog .form-error:has-text("Gewicht in Gramm")');
    await sheet(p, 'Abbrechen'); await gone(p);
    const uiGuards = await p.evaluate(async () => {
      let release;
      const done = TK.sheet({ title: 'Wartet', submit: 'Los', body: TK.h`<p>Test</p>`, onSubmit: () => new Promise((r) => { release = r; }) });
      const d = document.querySelector('dialog');
      d.querySelector('form').requestSubmit();
      await new Promise((r) => setTimeout(r, 20));
      d.dispatchEvent(new Event('cancel', { cancelable: true }));
      const stillOpen = d.open;
      TK.toast('Im Vordergrund');
      const toastTop = document.querySelector('#toast').matches(':popover-open');
      release(null);
      await done;
      return { stillOpen, toastTop };
    });
    assert.deepEqual(uiGuards, { stillOpen: true, toastTop: true });

    // 7. Barrierefreiheit: Tooltip verschwindet bei focusout und Escape, Diagrammpunkte haben aria-label
    await go(p, 'statistik');
    const a11y = await p.evaluate(() => {
      const seg = document.querySelector('.stackbar i');
      seg.focus();
      const shown = !document.querySelector('#tip').hidden;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      const hiddenAfterEsc = document.querySelector('#tip').hidden;
      seg.focus();
      seg.blur();
      return { hasLabel: !!seg.getAttribute('aria-label'), shown, hiddenAfterEsc, hiddenAfterBlur: document.querySelector('#tip').hidden };
    });
    assert.deepEqual(a11y, { hasLabel: true, shown: true, hiddenAfterEsc: true, hiddenAfterBlur: true });

    // Mit dem Finger bleibt der Wert stehen, auch wenn derselbe Punkt noch einmal angetippt wird
    await p.evaluate(() => TK.store.saveBird(TK.cleanBird({ id: 'tipp', nr: 98, diary: [3, 2, 1].map((n, i) => ({ at: `${TK.daysAgo(n)}T08:00`, weight: 250 + i * 5 })) })));
    await go(p, 'taube-tipp'); await p.locator('.curve').scrollIntoViewIfNeeded(); await p.waitForTimeout(100);
    for (const [i, w] of [[1, '255 g'], [1, '255 g'], [2, '260 g']]) { const q = await p.locator('.hit').nth(i).boundingBox(); await p.touchscreen.tap(q.x + q.width / 2, q.y + q.height / 2); await p.waitForTimeout(100); assert(await p.locator('#tip').isVisible(), w); assert((await p.textContent('#tip')).endsWith(w)); }

    // 8. Rückkehr zur Startseite ohne Hash lädt Daten neu; Relays werden auch im Formular geweckt; ?state= wird ignoriert
    const p2 = await device();
    await p2.goto(`${URL_}?state=fremd`); await p2.waitForSelector('.hero');
    assert.equal(await p2.evaluate(() => location.hash), '');
    const reloaded = await p2.evaluate(async () => {
      let n = 0; let retried = 0;
      const orig = TK.store.reload; TK.store.reload = async (...args) => { n++; return orig(...args); };
      const origRetry = TK.sync.retryNow; TK.sync.retryNow = () => { retried++; return origRetry(); };
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 100));
      location.hash = 'neu';
      await new Promise((r) => setTimeout(r, 80));
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 80));
      TK.store.reload = orig; TK.sync.retryNow = origRetry;
      return [n, retried];
    });
    assert.deepEqual(reloaded, [1, 2]);
    // settleNumbers läuft auch bei Nummer 999999 nicht über 1e6 hinaus
    const maxNrOk = await p2.evaluate(async () => {
      await TK.restoreBackup({ birds: [{ id: 'max1', nr: 999999, name: 'A' }, { id: 'max2', nr: 999999, name: 'B' }] }, 'merge');
      const [a, b] = [TK.store.bird('max1').nr, TK.store.bird('max2').nr];
      return a > 0 && a < 1e6 && b > 0 && b < 1e6 && a !== b;
    });
    assert.equal(maxNrOk, true);
    await p2.context().close();
    await p.context().close();
  });

  await step('Hexamiten als vorgegebene Erkrankung in Formular und Gruppenstatistik', async () => {
    const p = await device();
    await go(p, 'neu');
    assert(await p.locator('#tag-chips .chip', { hasText: 'Hexamiten' }).isVisible());
    await p.fill('#f-name', 'Hexa');
    await p.locator('#tag-chips .chip', { hasText: 'Hexamiten' }).click();
    await p.click('.savebar .btn');
    await p.waitForSelector('.portrait');
    assert.match(await p.textContent('.facts'), /Hexamiten/);
    const anon = await p.evaluate(() => TK.anonView(TK.state.birds.find((b) => b.name === 'Hexa')));
    assert.deepEqual(anon.tags, ['Hexamiten']);
    await p.context().close();
  });

  await step('Impfpass: Impfungen, Zweitimpfungs-Erinnerung, Filter, Kalender-Export und Privatsphäre', async () => {
    const p = await device({ viewport: { width: 360, height: 740 } });
    // Altdatensatz ohne vaccines-Feld und zusätzliche Tauben in verschiedenen Status
    await p.evaluate(async () => {
      const pf = await TK.store.saveBird(TK.cleanBird({ id: 'vac-pf', nr: 201, name: 'Impfpflege', status: 'pflege', intakeDate: TK.daysAgo(30) }));
      const alt = { ...pf }; delete alt.vaccines;
      await new Promise((ok, no) => { const q = indexedDB.open('taubenkodex'); q.onerror = no; q.onsuccess = () => { const x = q.result.transaction('birds', 'readwrite'); x.objectStore('birds').put(alt); x.oncomplete = () => { q.result.close(); ok(); }; x.onerror = no; }; });
      await TK.store.saveBird(TK.cleanBird({ id: 'vac-ht', nr: 202, name: 'Impfhaus', status: 'haustaube', intakeDate: TK.daysAgo(60), homeDate: TK.daysAgo(40), vaccines: [{ against: 'PMV', date: TK.daysAgo(16), nextDate: TK.addDays(TK.today(), 5), nextKind: 'zweit', product: 'Colombovac', vet: 'Praxis Nord' }] }));
      await TK.store.saveBird(TK.cleanBird({ id: 'vac-ent', nr: 203, name: 'EntlassenV', status: 'entlassen', intakeDate: TK.daysAgo(40), releaseDate: TK.daysAgo(10), vaccines: [{ against: 'PMV', date: TK.daysAgo(35), nextDate: TK.daysAgo(5), nextKind: 'zweit' }] }));
      await TK.store.saveBird(TK.cleanBird({ id: 'vac-tot', nr: 204, name: 'VerstorbenV', status: 'verstorben', intakeDate: TK.daysAgo(40), deathDate: TK.daysAgo(10), vaccines: [{ against: 'Pocken', date: TK.daysAgo(35), nextDate: TK.daysAgo(5), nextKind: 'auffrischung' }] }));
    });
    await p.reload();
    await go(p, 'taube-vac-pf');
    assert.match(await p.textContent('.vaccines'), /Noch keine Impfung eingetragen/);

    // Validierungen im Impf-Sheet
    const err = () => p.textContent('dialog .form-error');
    await p.click('[data-act=vac-add]'); await p.waitForSelector('#v-against');
    await sheet(p, 'Speichern'); assert.match(await err(), /wogegen geimpft/);
    await p.locator('[data-vac-pick="PMV"]').click();
    await p.fill('#v-date', await p.evaluate(() => TK.addDays(TK.today(), 2)));
    await sheet(p, 'Speichern'); assert.match(await err(), /Zukunft/);
    const d25 = await p.evaluate(() => TK.daysAgo(25));
    await p.fill('#v-date', d25);
    await p.fill('#v-next', await p.evaluate(() => TK.daysAgo(30)));
    await sheet(p, 'Speichern'); assert.match(await err(), /vor dem Impfdatum/);

    // Schnellwahl Zweitimpfung (+3 Wo.) relativ zu d25 -> vor 4 Tagen (überfällig)
    await p.locator('[data-vac-next="zweit:21"]').click();
    assert.equal(await p.inputValue('#v-next'), await p.evaluate((d) => TK.addDays(d, 21), d25));
    assert.equal(await p.inputValue('#v-nextkind'), 'zweit');
    await p.fill('#v-product', 'RP Vacc'); await p.fill('#v-batch', 'CH-42'); await p.fill('#v-vet', 'Praxis Süd');
    await p.fill('#v-notes', '<img src=x onerror="window.vacXss=1"> gut vertragen');
    await sheet(p, 'Speichern'); await gone(p);

    const vacText = await p.textContent('.vaccines');
    assert.match(vacText, /Zweitimpfung: PMV[\s\S]*überfällig seit 4 Tagen/);
    assert.match(vacText, /RP Vacc · Charge CH-42 · Praxis Süd/);
    assert(vacText.includes('<img src=x'));
    assert.equal(await p.evaluate(() => window.vacXss), undefined);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 360);

    // Kalender-Export (.ics)
    const icsPath = await download(p, () => p.click('[data-act=vac-ics]'));
    const ics = fs.readFileSync(icsPath, 'utf8');
    assert.match(ics, /^BEGIN:VCALENDAR\r\n[\s\S]*BEGIN:VEVENT\r\n[\s\S]*DTSTART;VALUE=DATE:\d{8}\r\n[\s\S]*SUMMARY:Zweitimpfung PMV[\s\S]*Impfpflege[\s\S]*BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT15H\r\n[\s\S]*END:VCALENDAR\r\n$/);

    // Zeilen höchstens 75 Bytes, kein Zeichen zerteilt; eine Kombi-Impfung erledigt auch die einzelne, umgekehrt nicht
    const long = await p.evaluate(() => TK.vaccineIcs({ name: `${'🕊️'.repeat(20)}ü`, nr: 7 }, { id: 'l', against: 'PMV', date: TK.today(), nextDate: TK.today(), nextKind: 'zweit', notes: 'ä🕊️'.repeat(150) }));
    assert(long.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)); assert(long.replace(/\r\n /g, '').includes(`Notizen: ${'ä🕊️'.repeat(150)}`));
    assert.deepEqual(await p.evaluate(() => { const v = (...l) => TK.openVaccines({ vaccines: l.map((x, i) => ({ id: `${i}`, against: x, date: TK.daysAgo(9 - i), nextDate: i ? '' : TK.today() })) }).length; return [v('PMV', 'PMV + Rota'), v('PMV + Rota', 'pmv'), v('PMV + Rota', 'PMV', 'Rota'), v('PMV', 'Pocken')]; }), [0, 1, 0, 1]);

    // Hinweis auf Startseite und im Kodex: zeigt Pflege- und Haustaube, ignoriert Entlassen/Verstorben
    await go(p, 'pflege');
    const note = await p.textContent('.vac-note');
    assert.match(note, /2 Impfungen stehen an/);
    assert.match(note, /Impfpflege \(PMV, überfällig\)/);
    assert.match(note, /Impfhaus \(PMV, in 5 Tagen\)/);
    assert.doesNotMatch(note, /EntlassenV|VerstorbenV/);
    assert(await p.locator('.vac-note.warn').isVisible());
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 360);

    // Filter „Nur mit fälliger Impfung“ im Kodex und Suche nach Impfstoff
    await go(p, 'kodex');
    await p.click('#filter-btn');
    await p.locator('dialog .check', { hasText: 'Nur mit fälliger Impfung' }).click();
    await sheet(p, 'Anwenden'); await gone(p);
    assert.equal(await p.locator('.card').count(), 2);
    assert.match(await p.textContent('#results'), /Impfpflege[\s\S]*Impfhaus|Impfhaus[\s\S]*Impfpflege/);
    await p.click('[data-act=unfilter][data-key=vacDue]');
    await p.fill('#q', 'Colombovac');
    assert.equal(await p.locator('.card').count(), 1);
    await p.fill('#q', '');

    // Zweitimpfung direkt über „Jetzt eintragen“ dokumentieren -> übernimmt Daten & schlägt Auffrischung +1 Jahr vor; alter Hinweis verschwindet
    await go(p, 'taube-vac-pf');
    await p.click('[data-act=vac-followup]'); await p.waitForSelector('#v-against');
    assert.equal(await p.inputValue('#v-against'), 'PMV');
    assert.equal(await p.inputValue('#v-product'), 'RP Vacc');
    assert.equal(await p.inputValue('#v-vet'), 'Praxis Süd');
    assert.equal(await p.inputValue('#v-nextkind'), 'auffrischung');
    assert.equal(await p.inputValue('#v-next'), await p.evaluate(() => TK.addYears(TK.today(), 1)));
    await sheet(p, 'Speichern'); await gone(p);
    assert.equal(await p.locator('.vac-due.over').count(), 0);
    assert.match(await p.textContent('.vaccines'), /Auffrischung: PMV/);
    assert.match(await p.textContent('.vaccines'), /Zweitimpfung vom .* erledigt/);

    // Formular-Speichern lässt Impfpass in Ruhe; Privatsphäre hält ihn lokal; Backup nimmt ihn vollständig mit
    await go(p, 'bearbeiten-vac-pf'); await p.fill('#f-area', 'Park'); await p.click('.savebar .btn'); await p.waitForSelector('.vaccines');
    assert.equal(await p.evaluate(() => TK.store.bird('vac-pf').vaccines.length), 2);
    const leaked = await p.evaluate(() => { const b = TK.store.bird('vac-pf'); const felder = new Proxy({}, { get: () => true }); return JSON.stringify([TK.shareView(b, { level: 'gruppe', ort: 'genau', felder }), TK.anonView(b)]); });
    assert.doesNotMatch(leaked, /vaccines|RP Vacc|CH-42|Praxis Süd/);

    await go(p, 'backup');
    const bFile = await download(p, () => p.click('[data-act=b-save]'));
    assert.match(fs.readFileSync(bFile, 'utf8'), /RP Vacc/);
    const q = await device();
    await go(q, 'backup'); await upload(q, () => q.click('[data-act=import]'), bFile);
    await q.waitForSelector('[name=mode]', { state: 'attached' }); await q.locator('.level', { hasText: 'Alles ersetzen' }).click();
    await sheet(q, 'Einspielen'); await gone(q);
    await q.waitForFunction(() => TK.store.bird('vac-pf')?.vaccines.length === 2);
    await q.context().close();

    // Bearbeiten, Löschen und ungültige Impf-Einträge bereinigen
    await go(p, 'taube-vac-pf');
    await p.locator('[data-act=vac-edit]').first().click(); await p.click('#v-del'); await gone(p);
    assert.equal(await p.evaluate(() => TK.store.bird('vac-pf').vaccines.length), 1);
    assert.deepEqual(await p.evaluate(() => [{}, null, { against: 'PMV', date: '2026-02-30' }, { against: '', date: '2026-02-01' }].map(TK.cleanVaccine)), [null, null, null, null]);
    assert.deepEqual(await p.evaluate(() => { const { id, ...x } = TK.cleanVaccine({ against: 'PMV', date: '2026-05-10', nextDate: '2026-05-01', nextKind: 'bogus' }); return x; }), { against: 'PMV', product: '', date: '2026-05-10', nextDate: '', nextKind: '', batch: '', vet: '', notes: '' });
    await p.context().close();
  });

  await step('Medikamenten-Checkliste: tägliche Gaben (1×/2×/3×), Tageswechsel, Synchronisation und Privatsphäre', async () => {
    const p = await device({ viewport: { width: 360, height: 740 } });
    // Beispiele entfernen und eigene Tauben anlegen (Pflege, Haustaube, Entlassen)
    await p.evaluate(async () => {
      await TK.store.removeDemo();
      await TK.store.saveBird(TK.cleanBird({ id: 'mc-pf', nr: 301, name: 'MedPflege', status: 'pflege', intakeDate: TK.daysAgo(10) }));
      await TK.store.saveBird(TK.cleanBird({ id: 'mc-ht', nr: 302, name: 'MedHaus', status: 'haustaube', intakeDate: TK.daysAgo(20), homeDate: TK.daysAgo(10), meds: [{ id: 'm-ht', name: 'Augentropfen', dose: '1 Tropfen', times: 1, from: TK.daysAgo(3) }] }));
      await TK.store.saveBird(TK.cleanBird({ id: 'mc-ent', nr: 303, name: 'MedEntlassen', status: 'entlassen', intakeDate: TK.daysAgo(20), releaseDate: TK.daysAgo(1), meds: [{ id: 'm-ent', name: 'AltMittel', from: TK.daysAgo(5) }] }));
    });
    // Auf Steckbrief von MedPflege ein 2× tägliches Mittel eintragen
    await go(p, 'taube-mc-pf');
    await p.click('[data-act=med-add]'); await p.waitForSelector('#m-name');
    await p.fill('#m-name', 'Ronidazol'); await p.fill('#m-dose', '0,5 ml');
    await p.locator('dialog .segment label', { hasText: '2× täglich' }).click();
    await p.fill('#m-from', await p.evaluate(() => TK.daysAgo(2)));
    await sheet(p, 'Speichern'); await gone(p);
    assert.match(await p.textContent('.facts'), /Ronidazol2× täglichläuft/);
    assert.equal(await p.locator('[data-act=med-toggle]').count(), 2);

    // Startseite zeigt kompakte Medikamenten-Leiste (0 von 3 Gaben, 2 Tauben offen)
    await go(p, 'pflege');
    assert.match(await p.textContent('.todo-bar'), /Medikamente heute[\s\S]*0 von 3 Gaben · 2 Tauben offen/);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 360);

    // Checkliste öffnen: Pflege + Haustaube sichtbar, Entlassen ausgeschlossen
    await p.click('.todo-bar'); await p.waitForFunction(() => document.body.dataset.route === 'medikamente');
    assert.equal(await p.locator('.med-group').count(), 2);
    assert.doesNotMatch(await p.textContent('#view'), /MedEntlassen/);
    assert.match(await p.textContent('.med-summary'), /0 von 3 Gaben[\s\S]*2 Tauben noch offen/);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 360);

    // Erste Gabe für MedPflege (Morgens) und einzige Gabe für MedHaus abhaken
    await p.locator('[data-act=med-toggle][data-bird=mc-pf][data-slot="0"]').click();
    await p.waitForSelector('[data-act=med-toggle][data-bird=mc-pf][data-slot="0"][aria-pressed=true]');
    await p.locator('[data-act=med-toggle][data-bird=mc-ht][data-slot="0"]').click();
    await p.waitForSelector('.med-group.done');
    assert.match(await p.textContent('.med-summary'), /2 von 3 Gaben[\s\S]*1 Taube noch offen/);
    // Erledigte Taube rutscht nach unten
    assert.match(await p.locator('.med-group').first().textContent(), /MedPflege/);
    assert.match(await p.locator('.med-group').last().textContent(), /MedHaus/);

    // Synchronisation mit dem Steckbrief: Morgens abgehakt, Abends noch offen; dort Abends abhaken -> alles erledigt
    await p.locator('.med-bird-link', { hasText: 'MedPflege' }).click();
    await p.waitForSelector('.portrait');
    assert.equal(await p.locator('[data-act=med-toggle][data-slot="0"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await p.locator('[data-act=med-toggle][data-slot="2"]').getAttribute('aria-pressed'), 'false');
    await p.locator('[data-act=med-toggle][data-slot="2"]').click();
    await p.waitForSelector('[data-act=med-toggle][data-slot="2"][aria-pressed=true]');

    // Bearbeiten des Mittels behält den Abhak-Verlauf bei
    await p.click('[data-act=med-edit]'); await p.fill('#m-notes', 'Nach dem Fressen'); await sheet(p, 'Speichern'); await gone(p);
    assert.equal(await p.locator('[data-act=med-toggle][data-slot="0"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await p.locator('[data-act=med-toggle][data-slot="2"]').getAttribute('aria-pressed'), 'true');

    // Auf Startseite „Alles erledigt“
    await go(p, 'pflege');
    assert.match(await p.textContent('.todo-bar.done'), /3 von 3 Gaben · Alles erledigt/);

    // Tageswechsel zu Gestern und zurück zu Heute
    await go(p, 'medikamente');
    assert.equal(await p.locator('[data-act=med-day][data-dir="1"]').isDisabled(), true);
    await p.click('[data-act=med-day][data-dir="-1"]');
    assert.match(await p.textContent('.med-day-label'), /Gestern/);
    assert.match(await p.textContent('.med-summary'), /0 von 3 Gaben/);
    await p.locator('[data-act=med-toggle][data-bird=mc-pf][data-slot="0"]').click();
    await p.waitForSelector('.med-summary:has-text("1 von 3 Gaben")');
    await p.click('[data-act=med-day][data-dir="0"]');
    assert.match(await p.textContent('.med-day-label'), /Heute/);
    assert.match(await p.textContent('.med-summary'), /3 von 3 Gaben[\s\S]*Alles erledigt/);

    // Ändert sich die Zahl der Gaben, bleibt der Verlauf vollständig und jede Gabe behält ihre Tageszeit
    const t = await device(); const given = () => t.evaluate(() => TK.store.bird('mc-v').meds[0].given);
    const old = await t.evaluate(async () => {
      await TK.store.removeDemo(); const g = [3, 2, 1].flatMap((n) => [0, 1, 2].map((i) => `${TK.daysAgo(n)}:${i}`));
      await TK.store.saveBird(TK.cleanBird({ id: 'mc-v', nr: 304, name: 'Verlauf', status: 'pflege', intakeDate: TK.daysAgo(5), meds: [{ id: 'm-v', name: 'Schleicht aus', times: 3, from: TK.daysAgo(5), given: g }] })); return g;
    });
    const times = async (n) => { await go(t, 'taube-mc-v'); await t.click('[data-act=med-edit]'); await t.locator('dialog .segment label', { hasText: `${n}× täglich` }).click(); await sheet(t, 'Speichern'); await gone(t); };
    const labels = async () => (await t.locator('[data-act=med-toggle]').allTextContents()).join();
    const yesterday = async () => { await go(t, 'medikamente'); await t.click('[data-act=med-day][data-dir="-1"]'); await t.waitForSelector('.med-day-label:has-text("Gestern")'); };
    await times(2); assert.deepEqual(await given(), old); assert.equal(await labels(), 'Morgens,Abends');
    await t.click('[data-act=med-toggle][data-slot="2"]'); await t.waitForSelector('[data-slot="2"][aria-pressed=true]'); const plus = await given(); assert.equal(plus.length, 10); // heute abends
    await times(1); assert.deepEqual(await given(), plus); assert.equal(await labels(), 'Morgens,Abends'); // was heute schon abgehakt ist, bleibt sichtbar
    await yesterday(); assert.equal(await labels(), 'Morgens,Mittags,Abends'); assert.match(await t.textContent('.med-summary'), /3 von 3 Gaben/);
    await t.click('[data-act=med-toggle][data-slot="1"]'); await t.waitForSelector('.med-summary:has-text("2 von 3 Gaben")'); // auch Altes lässt sich berichtigen, der Plan von damals bleibt
    await times(3); assert.equal((await given()).length, 9); assert.equal(await labels(), 'Morgens,Mittags,Abends');
    // Mehr Gaben ab heute: Die Tage davor bleiben erledigt. Ohne Verlauf war die alte Zahl nur ein Tippfehler.
    assert.deepEqual(await t.evaluate(() => {
      const m = TK.cleanMed({ name: 'x', times: 1, from: TK.daysAgo(5), given: [`${TK.daysAgo(1)}:0`] }); const n = TK.cleanMed(TK.medReplan(m, { ...m, times: 3 }));
      const k = { ...m, given: [`${TK.today()}:0`] }; const count = (x, d) => TK.medSlots(x, TK.daysAgo(d)).length;
      return [count(n, 1), count(n, 0), count(TK.medReplan(n, { ...n, times: 2 }), 1), count(TK.medReplan(k, { ...k, times: 3 }), 1), TK.medReplan(n, { ...n, notes: 'y' }).was.length];
    }), [1, 3, 1, 3, 1]);
    // Einmal täglich ohne Verlauf heißt schlicht „Gegeben“; mehrere Jahre Verlauf passen hinein
    assert.deepEqual(await t.evaluate(() => { const g = Array.from({ length: 1200 }, (_, n) => [0, 1, 2].map((i) => `${TK.daysAgo(n)}:${i}`)).flat(); return [TK.medSlots(TK.cleanMed({ name: 'x' })).map((x) => x.label), TK.cleanMed({ name: 'x', times: 1, given: g }).given.length]; }), [['Gegeben'], 3600]);
    await t.context().close();

    // Privatsphäre: given wird nicht in shareView geteilt, bleibt aber im Backup erhalten
    const shared = await p.evaluate(() => { const b = TK.store.bird('mc-pf'); const felder = new Proxy({}, { get: () => true }); return JSON.stringify(TK.shareView(b, { level: 'gruppe', ort: 'genau', felder })); });
    assert.doesNotMatch(shared, /"given"/);
    assert.match(shared, /"times":2/);

    await go(p, 'backup');
    const mFile = await download(p, () => p.click('[data-act=b-save]'));
    const q = await device();
    await go(q, 'backup'); await upload(q, () => q.click('[data-act=import]'), mFile);
    await q.waitForSelector('[name=mode]', { state: 'attached' }); await q.locator('.level', { hasText: 'Alles ersetzen' }).click();
    await sheet(q, 'Einspielen'); await gone(q);
    await q.waitForFunction(() => TK.store.bird('mc-pf')?.meds[0]?.given?.length === 3);
    await q.context().close();
    await p.context().close();
  });

  await step('Dateien pro Taube: PDF, Bild ohne EXIF, Text, Vorschau, Download, Suche, Privatsphäre und Backup', async () => {
    const p = await device({ viewport: { width: 360, height: 740 } });
    // Altdatensatz ohne files-Feld
    await p.evaluate(async () => {
      const b = await TK.store.saveBird(TK.cleanBird({ id: 'doc-1', nr: 401, name: 'Befundtaube', status: 'pflege', intakeDate: TK.daysAgo(5) }));
      const alt = { ...b }; delete alt.files;
      await new Promise((ok, no) => { const q = indexedDB.open('taubenkodex'); q.onerror = no; q.onsuccess = () => { const x = q.result.transaction('birds', 'readwrite'); x.objectStore('birds').put(alt); x.oncomplete = () => { q.result.close(); ok(); }; x.onerror = no; }; });
    });
    await p.reload();
    await go(p, 'taube-doc-1');
    assert.match(await p.textContent('.docs'), /Noch keine Dateien hinterlegt/);

    // Testdateien erzeugen: echtes PDF, gefälschtes PDF, unsicheres HTML, Text mit XSS-Versuch
    const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8');
    const pdfFile = path.join(tmp, 'Laborbefund_Kotprobe.pdf');
    const fakePdf = path.join(tmp, 'kaputt.pdf');
    const evilHtml = path.join(tmp, 'seite.html');
    const txtFile = path.join(tmp, 'Rechnung_Notiz.txt');
    fs.writeFileSync(pdfFile, pdfBytes);
    fs.writeFileSync(fakePdf, '<html>kein pdf</html>');
    fs.writeFileSync(evilHtml, '<script>window.docXss=1</script>');
    fs.writeFileSync(txtFile, 'Tierarzt-Rechnung <img src=x onerror="window.docXss=1"> 42,50 EUR');

    // Ungültige Dateien werden abgewiesen (HTML und gefälschtes PDF)
    await p.click('[data-act=file-add]'); await p.waitForSelector('#doc-input');
    await sheet(p, 'Speichern'); assert.match(await p.textContent('dialog .form-error'), /unterstützte Datei/);
    await p.setInputFiles('#doc-input', evilHtml);
    assert.match(await p.textContent('#doc-picked'), /nicht unterstützt/);
    await sheet(p, 'Speichern'); assert.match(await p.textContent('dialog .form-error'), /unterstützte Datei/);
    await p.setInputFiles('#doc-input', fakePdf);
    await sheet(p, 'Speichern'); await p.waitForSelector('dialog .form-error:has-text("kein gültiges PDF")');

    // Gültiges PDF hochladen -> Art wird automatisch als Laborbefund erkannt
    await p.setInputFiles('#doc-input', pdfFile);
    assert.equal(await p.inputValue('#doc-name'), 'Laborbefund_Kotprobe');
    assert(await p.locator('dialog [name=kind][value=befund]').isChecked());
    await p.fill('#doc-notes', 'Hexamiten negativ');
    await sheet(p, 'Speichern'); await gone(p);
    assert.match(await p.textContent('.docs'), /Laborbefund_Kotprobe[\s\S]*PDF[\s\S]*Laborbefund[\s\S]*Hexamiten negativ/);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 360);

    // JPEG mit EXIF-Standort anhängen -> EXIF wird beim Speichern entfernt; Vorschau im Dialog
    await p.click('[data-act=file-add]'); await p.waitForSelector('#doc-input');
    await p.setInputFiles('#doc-input', photo);
    await p.fill('#doc-name', 'Rechnung Tierklinik');
    await p.locator('dialog .chip', { hasText: 'Rechnung' }).click();
    await sheet(p, 'Speichern'); await gone(p);
    const imgUrl = await p.evaluate(async () => {
      const f = TK.store.bird('doc-1').files.find((x) => x.name === 'Rechnung Tierklinik');
      const rec = await TK.store.get('files', f.id);
      return TK.blobToDataURL(rec.blob);
    });
    assertClean(imgUrl, 'Angehängtes Bild');
    await p.locator('[data-act=file-open]', { hasText: 'Rechnung Tierklinik' }).click();
    await p.waitForSelector('dialog .doc-img');
    await sheet(p, 'Schließen'); await gone(p);

    // Textdatei anhängen -> Vorschau maskiert HTML, kein Skript läuft
    await p.click('[data-act=file-add]'); await p.waitForSelector('#doc-input');
    await p.setInputFiles('#doc-input', txtFile);
    assert(await p.locator('dialog [name=kind][value=rechnung]').isChecked());
    // Eine selbst gewählte Art bleibt, wenn danach noch eine andere Datei gewählt wird
    await p.locator('dialog .chip', { hasText: 'Arztbrief' }).click(); await p.setInputFiles('#doc-input', pdfFile); await p.setInputFiles('#doc-input', txtFile);
    assert(await p.locator('dialog [name=kind][value=arztbrief]').isChecked()); await p.locator('dialog .chip', { hasText: 'Rechnung' }).click();
    await sheet(p, 'Speichern'); await gone(p);
    await p.locator('[data-act=file-open]', { hasText: 'Rechnung_Notiz' }).click();
    await p.waitForSelector('dialog .doc-text');
    assert((await p.textContent('dialog .doc-text')).includes('<img src=x'));
    assert.equal(await p.evaluate(() => window.docXss), undefined);
    await sheet(p, 'Schließen'); await gone(p);

    // PDF herunterladen -> Inhalt bytegenau gleich, Endung .pdf ergänzt
    const dlPath = await download(p, () => p.locator('.doc-item', { hasText: 'Laborbefund_Kotprobe' }).locator('[data-act=file-save]').click());
    assert(dlPath.endsWith('Laborbefund_Kotprobe.pdf'), dlPath);
    assert.deepEqual(fs.readFileSync(dlPath), pdfBytes);

    // Bearbeiten und Volltextsuche im Kodex; Bearbeiten-Formular lässt Dateien in Ruhe
    await p.locator('.doc-item', { hasText: 'Laborbefund_Kotprobe' }).locator('[data-act=file-edit]').click();
    await p.fill('#doc-name', 'Laborbefund Sammelkot');
    await sheet(p, 'Speichern'); await gone(p);
    await go(p, 'bearbeiten-doc-1'); await p.fill('#f-area', 'West'); await p.click('.savebar .btn'); await p.waitForSelector('.docs');
    assert.equal(await p.evaluate(() => TK.store.bird('doc-1').files.length), 3);
    await go(p, 'kodex');
    await p.fill('#q', 'Sammelkot');
    assert.equal(await p.locator('.card').count(), 1);
    await p.fill('#q', '');

    // Privatsphäre: Dateien verlassen das Gerät nie über Gruppe/Statistik
    const leaked = await p.evaluate(() => { const b = TK.store.bird('doc-1'); const felder = new Proxy({}, { get: () => true }); return JSON.stringify([TK.shareView(b, { level: 'gruppe', ort: 'genau', felder }), TK.anonView(b)]); });
    assert.doesNotMatch(leaked, /files|Sammelkot|Tierklinik|Hexamiten negativ/);

    // Verschlüsseltes Backup -> Dateien im Klartext nicht sichtbar, Wiederherstellung auf zweitem Gerät vollständig
    await go(p, 'backup');
    await p.fill('#b-pass', 'geheim-dateien');
    const encFile = await download(p, () => p.click('[data-act=b-save]'));
    const encRaw = fs.readFileSync(encFile, 'utf8');
    assert.doesNotMatch(encRaw, /Sammelkot|Tierarzt-Rechnung|%PDF-1\.4/);
    const q = await device();
    await go(q, 'backup'); await upload(q, () => q.click('[data-act=import]'), encFile);
    await q.fill('#b-unlock', 'geheim-dateien'); await sheet(q, 'Entsperren');
    await q.waitForSelector('[name=mode]'); await q.locator('.level', { hasText: 'Alles ersetzen' }).click();
    await sheet(q, 'Einspielen'); await gone(q);
    await q.waitForFunction(() => TK.store.bird('doc-1')?.files?.length === 3);
    const restoredPdf = await q.evaluate(async () => {
      const f = TK.store.bird('doc-1').files.find((x) => x.name === 'Laborbefund Sammelkot');
      const rec = await TK.store.get('files', f.id);
      return rec ? await rec.blob.text() : '';
    });
    assert.equal(restoredPdf, pdfBytes.toString('utf8'));

    // Sicherheitsprüfung: unverschlüsselte Dateizeile im verschlüsselten Backup wird abgelehnt; unvollständiger Merge löscht lokale Datei nicht
    const sec = await q.evaluate(async () => {
      const b = TK.store.bird('doc-1');
      const f = b.files[0];
      const before = (await TK.store.get('files', f.id))?.blob.size;
      const partial = { birds: [{ ...b, updatedAt: Date.now() + 5000 }] };
      await TK.restoreBackup(partial, 'merge');
      const after = (await TK.store.get('files', f.id))?.blob.size;
      const enc = await TK.makeBackup('pass1234');
      const rawText = await enc.data.text();
      const peek = await TK.openBackup(await TK.readFile(new Blob([rawText])), 'pass1234');
      const lines = rawText.split('\n');
      lines[peek.docFiles[f.id]] = JSON.stringify({ app: 'taubenkodex', kind: 'datei', version: 1, id: f.id, type: 'text/plain', data: TK.toB64(new TextEncoder().encode('klartext')) });
      const o = await TK.openBackup(await TK.readFile(new Blob([lines.join('\n')])), 'pass1234');
      await TK.restoreBackup(o, 'replace');
      return { keptOnMerge: before > 0 && after === before, rejectedPlainInEnc: o.missingFiles === 1 };
    });
    assert.deepEqual(sec, { keptOnMerge: true, rejectedPlainInEnc: true });

    // „Alle Daten löschen“ leert auch den files-Store
    await go(q, 'backup'); await q.click('[data-act=wipe]'); await sheet(q, 'Alles löschen'); await gone(q);
    assert.equal(await q.evaluate(async () => (await TK.store.all('files')).length), 0);
    await q.context().close();

    // Einzelne Datei löschen und Taube löschen entfernen zugehörige Blobs aus IndexedDB
    await go(p, 'taube-doc-1');
    await p.locator('.doc-item', { hasText: 'Rechnung_Notiz' }).locator('[data-act=file-edit]').click();
    await p.click('#doc-del'); await gone(p);
    assert.equal(await p.evaluate(async () => [TK.store.bird('doc-1').files.length, (await TK.store.all('files')).length].join(',')), '2,2');
    await p.click('[data-act=delete-bird]'); await sheet(p, 'Löschen'); await gone(p);
    assert.equal(await p.evaluate(async () => (await TK.store.all('files')).length), 0);
    await p.context().close();
  });

  await step('Stadtteile: hinterlegte Auswahl neben freier Eingabe sowie Filter in Listen und Statistik', async () => {
    const p = await device({ viewport: { width: 360, height: 740 } });
    // Beispiele entfernen und erste Taube mit frei eingegebenem Stadtteil anlegen
    await p.evaluate(() => TK.store.removeDemo());
    await go(p, 'neu');
    assert.equal(await p.locator('#area-chips').count(), 0);
    await p.fill('#f-name', 'Südtaube');
    await p.fill('#f-area', 'Südstadt');
    await p.click('.savebar .btn');
    await p.waitForSelector('.portrait');
    assert.deepEqual(await p.evaluate(() => TK.state.settings.areas), ['Südstadt']);

    // Zweite Taube: Südstadt ist direkt als Chip auswählbar (Toggle + Live-Sync); freien zweiten Stadtteil anlegen
    await go(p, 'neu');
    assert(await p.locator('#area-chips [data-area-pick="Südstadt"]').isVisible());
    await p.locator('#area-chips [data-area-pick="Südstadt"]').click();
    assert.equal(await p.inputValue('#f-area'), 'Südstadt');
    assert.equal(await p.locator('#area-chips [data-area-pick="Südstadt"]').getAttribute('aria-pressed'), 'true');
    // Nochmal antippen hebt die Auswahl wieder auf
    await p.locator('#area-chips [data-area-pick="Südstadt"]').click();
    assert.equal(await p.inputValue('#f-area'), '');
    // Freie Eingabe synchronisiert Chip (auch bei anderer Groß-/Kleinschreibung)
    await p.fill('#f-area', 'südstadt');
    assert.equal(await p.locator('#area-chips [data-area-pick="Südstadt"]').getAttribute('aria-pressed'), 'true');
    await p.fill('#f-name', 'Westtaube');
    await p.fill('#f-area', 'Westend');
    await p.click('.savebar .btn');
    await p.waitForSelector('.portrait');

    // Dritte Taube per Chip-Klick demselben Stadtteil zuordnen
    await go(p, 'neu');
    await p.fill('#f-name', 'Südtaube 2');
    await p.locator('#area-chips [data-area-pick="Südstadt"]').click();
    await p.click('.savebar .btn');
    await p.waitForSelector('.portrait');

    // Auch nach dem Löschen der einzigen Westend-Taube bleibt „Westend“ für künftige Eingaben hinterlegt
    const westId = await p.evaluate(() => TK.state.birds.find((b) => b.name === 'Westtaube').id);
    await go(p, `taube-${westId}`);
    await p.click('[data-act=delete-bird]'); await sheet(p, 'Löschen'); await gone(p);
    await go(p, 'neu');
    assert(await p.locator('#area-chips [data-area-pick="Westend"]').isVisible());
    assert(await p.locator('#area-chips [data-area-pick="Südstadt"]').isVisible());
    // Wieder eine Westend-Taube anlegen für die Filter-Tests
    await p.fill('#f-name', 'Westtaube 2');
    await p.locator('#area-chips [data-area-pick="Westend"]').click();
    await p.click('.savebar .btn');
    await p.waitForSelector('.portrait');
    // Und eine weitere Taube in einem dritten Stadtteil
    await p.evaluate(() => TK.store.saveBird(TK.cleanBird({ id: 'area-ost', nr: 505, name: 'Osttaube', status: 'entlassen', intakeDate: TK.daysAgo(8), releaseDate: TK.daysAgo(2), area: 'Ostviertel' })));

    // Filter nach Stadtteil im Kodex (einzeln und mehrfach per ODER) + Entfernen des Filter-Chips
    await go(p, 'kodex');
    assert.equal(await p.locator('.card').count(), 4);
    await p.click('#filter-btn');
    await p.locator('dialog fieldset:has(> legend:text-is("Stadtteil / Fundort")) .chip', { hasText: 'Südstadt (2)' }).click();
    await sheet(p, 'Anwenden'); await gone(p);
    assert.equal(await p.locator('.card').count(), 2);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 360);
    // Zweiten Stadtteil dazu wählen -> ODER-Filter liefert 3 Tauben
    await p.click('#filter-btn');
    await p.locator('dialog fieldset:has(> legend:text-is("Stadtteil / Fundort")) .chip', { hasText: 'Ostviertel (1)' }).click();
    await sheet(p, 'Anwenden'); await gone(p);
    assert.equal(await p.locator('.card').count(), 3);
    await p.click('[data-act=unfilter][data-key="area:Südstadt"]');
    assert.equal(await p.locator('.card').count(), 1);
    await p.click('[data-act=unfilter][data-key="area:Ostviertel"]');
    assert.equal(await p.locator('.card').count(), 4);

    // Filter nach Stadtteil auf der Startseite (#pflege)
    await go(p, 'pflege');
    assert.equal(await p.locator('.card').count(), 3);
    await p.click('#filter-btn');
    await p.locator('dialog fieldset:has(> legend:text-is("Stadtteil / Fundort")) .chip', { hasText: 'Westend (1)' }).click();
    await sheet(p, 'Anwenden'); await gone(p);
    assert.equal(await p.locator('.card').count(), 1);
    await p.click('[data-act=unfilter][data-key="area:Westend"]');

    // Filter nach Stadtteil in der eigenen Statistik (#statistik)
    await go(p, 'statistik');
    assert.equal(await p.locator('.kpi b').nth(1).textContent(), '4');
    await p.selectOption('#s-area', 'Südstadt');
    assert.equal(await p.locator('.kpi b').nth(1).textContent(), '2');
    assert.equal(await p.locator('.kpi b').nth(0).textContent(), '2');
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 360);
    await p.selectOption('#s-area', 'Ostviertel');
    assert.equal(await p.locator('.kpi b').nth(0).textContent(), '0');
    assert.equal(await p.locator('.kpi b').nth(1).textContent(), '1');
    await p.selectOption('#s-area', '');
    assert.equal(await p.locator('.kpi b').nth(1).textContent(), '4');

    // Hinterlegte Stadtteile bleiben auch im Backup erhalten
    await go(p, 'backup');
    const aFile = await download(p, () => p.click('[data-act=b-save]'));
    const q = await device();
    await go(q, 'backup'); await upload(q, () => q.click('[data-act=import]'), aFile);
    await q.waitForSelector('[name=mode]', { state: 'attached' }); await q.locator('.level', { hasText: 'Alles ersetzen' }).click();
    await sheet(q, 'Einspielen'); await gone(q);
    await q.waitForFunction(() => TK.state.settings.areas.includes('Südstadt') && TK.state.settings.areas.includes('Westend'));
    await q.context().close();
    await p.context().close();
  });

  await step('Dauert Löschen oder Speichern länger, holt es niemanden von der nächsten Seite zurück', async () => {
    const p = await device();
    await p.evaluate(async () => {
      for (const n of [1, 2]) await TK.store.saveBird(TK.cleanBird({ id: `weg${n}`, nr: 20 + n, name: `Weg ${n}`, status: 'pflege' }));
      for (const k of ['deleteBird', 'saveBird']) { const o = TK.store[k]; TK.store[k] = async (...x) => { await new Promise((ok) => { window.weiter = ok; }); const r = await o(...x); window.fertig = k; return r; }; }
    });
    await go(p, 'taube-weg1'); await p.click('[data-act=delete-bird]'); await sheet(p, 'Löschen'); await gone(p);
    await go(p, 'neu'); await p.fill('#f-name', 'getippt'); await p.evaluate(() => window.weiter()); await p.waitForFunction(() => window.fertig === 'deleteBird'); await p.waitForTimeout(150);
    assert.deepEqual(await p.evaluate(() => [location.hash, document.querySelectorAll('dialog').length, document.querySelector('#f-name').value, TK.dirty, !TK.store.bird('weg1')]), ['#neu', 0, 'getippt', true, true]);
    // Formular während des Speicherns verlassen und ein neues begonnen: Das neue bleibt offen und geschützt
    await p.evaluate(() => { TK.dirty = false; }); await go(p, 'bearbeiten-weg2'); await p.fill('#f-notes', 'x'); await p.click('.savebar .btn'); await p.evaluate(() => { TK.dirty = false; });
    await go(p, 'neu'); await p.fill('#f-name', 'zweites'); await p.evaluate(() => window.weiter()); await p.waitForFunction(() => window.fertig === 'saveBird'); await p.waitForTimeout(150);
    assert.deepEqual(await p.evaluate(() => [location.hash, document.querySelector('#f-name').value, TK.dirty, TK.store.bird('weg2').notes]), ['#neu', 'zweites', true, 'x']);
    await p.evaluate(() => { TK.dirty = false; }); await p.context().close();
  });

  await step('Eingaben gehen nicht verloren: Fenster, zweiter Tab, Obergrenzen und unzugängliche Datenbank', async () => {
    const p = await device({ viewport: { width: 900, height: 900 }, isMobile: false, hasTouch: false });
    await p.evaluate(async () => { await TK.store.removeDemo(); await TK.store.saveBird(TK.cleanBird({ id: 'tab', nr: 1, name: 'Tab', status: 'pflege', intakeDate: TK.daysAgo(9), area: 'Westend', meds: [{ id: 'tm', name: 'Mittel', times: 1, from: TK.daysAgo(9) }] })); });
    // Text markieren und erst neben dem Fenster loslassen schließt es nicht, daneben klicken schon
    await go(p, 'taube-tab'); await p.click('[data-act=diary-add]'); await p.fill('#d-weight', '285');
    const r = await p.locator('#d-weight').boundingBox();
    await p.mouse.move(r.x + 40, r.y + 10); await p.mouse.down(); await p.mouse.move(5, 5, { steps: 4 }); await p.mouse.up();
    assert.equal(await p.inputValue('#d-weight'), '285');
    await p.mouse.click(5, 5); await gone(p);
    // Während gespeichert wird, bleibt das Fenster auch bei mehrfachem Esc offen
    await p.click('[data-act=diary-add]'); await p.fill('#d-weight', '285');
    await p.evaluate(() => { const o = TK.store.saveBird; TK.store.saveBird = async (...x) => { TK.store.saveBird = o; await new Promise((ok) => { window.weiter = ok; }); return o(...x); }; });
    await p.locator('dialog footer .primary').click(); await p.waitForFunction(() => window.weiter);
    for (let i = 0; i < 3; i++) await p.keyboard.press('Escape');
    await p.waitForTimeout(300); assert.equal(await p.locator('dialog[open]').count(), 1); await p.evaluate(() => window.weiter()); await gone(p);
    assert.equal(await p.evaluate(() => TK.store.bird('tab').diary.length), 1);

    // Ein offenes Formular überschreibt nicht, was inzwischen in einem zweiten Tab eingetragen wurde
    const q = await p.context().newPage(); q.on('pageerror', (e) => problems.push(e.message)); await q.goto(URL_); await q.waitForSelector('.hero');
    await go(p, 'bearbeiten-tab'); await p.fill('#f-notes', 'aus Tab 1');
    await p.click('#form-meds [data-act=form-med]'); await p.fill('#m-dose', '1 ml'); await sheet(p, 'Speichern'); await gone(p);
    await q.evaluate(async () => {
      const b = TK.store.bird('tab'); const d = TK.today();
      await TK.store.saveBird({ ...b, vaccines: [{ against: 'PMV', date: d }], diary: [...b.diary, { at: `${d}T00:01`, note: 'aus Tab 2' }], meds: [{ ...b.meds[0], given: [`${d}:0`] }, { id: 'tm2', name: 'Zweites', from: d }] });
      await TK.store.addFile('tab', { name: 'Befund', type: 'text/plain', size: 3 }, new Blob(['abc'], { type: 'text/plain' }));
      await TK.store.saveSettings({ memberName: 'Aus Tab 2' });
    });
    await p.click('.savebar .btn'); await p.waitForSelector('.portrait');
    assert.deepEqual(await p.evaluate(async () => { const b = TK.store.bird('tab'); return [b.notes, b.vaccines.length, b.files.length, b.diary.length, b.meds.map((m) => `${m.name}|${m.dose}|${m.given.length}`), (await TK.store.all('files')).length]; }), ['aus Tab 1', 1, 1, 2, ['Mittel|1 ml|1', 'Zweites||0'], 1]);
    await p.evaluate(() => TK.store.saveSettings({ remindDays: 7 }));
    assert.deepEqual(await p.evaluate(async () => { const s = await TK.store.get('kv', 'settings'); return [s.memberName, s.remindDays]; }), ['Aus Tab 2', 7]);
    // Abhaken gilt, wie man es sieht: Hat der andere Tab dieselbe Gabe schon abgehakt, bleibt sie abgehakt
    await go(p, 'taube-tab'); await q.evaluate(async () => { const b = await TK.store.fresh('tab'); await TK.store.saveBird({ ...b, meds: b.meds.map((m) => (m.id === 'tm2' ? { ...m, given: [`${TK.today()}:0`] } : m)) }); });
    await p.click('[data-act=med-toggle][data-med=tm2]'); await p.waitForSelector('[data-act=med-toggle][data-med=tm2][aria-pressed=true]');
    // Im anderen Tab gelöscht: Speichern legt die Taube nicht halb wieder an
    await go(p, 'bearbeiten-tab'); await p.fill('#f-notes', 'zu spät'); await q.evaluate(() => TK.store.deleteBird('tab'));
    await p.click('.savebar .btn'); await p.waitForSelector('.form-error:has-text("gibt es nicht mehr")');
    assert.equal(await p.evaluate(async () => (await TK.store.all('birds')).length), 0); await p.evaluate(() => { TK.dirty = false; });

    // Obergrenzen melden sich, statt still etwas wegzuwerfen
    const full = await q.evaluate(async () => {
      const files = Array.from({ length: TK.MAX_FILES }, (_, i) => ({ id: `d${i}`, name: `D${i}`, type: 'text/plain', size: 3, date: TK.today() }));
      await TK.store.saveBird(TK.cleanBird({ id: 'voll', nr: 2, status: 'pflege', files }));
      const err = (x) => x.then(() => '', (e) => e.message);
      const one = await err(TK.store.addFile('voll', { name: 'neu', type: 'text/plain', size: 3, date: TK.daysAgo(5) }, new Blob(['abc'], { type: 'text/plain' })));
      const two = await err(TK.store.saveBird({ ...TK.store.bird('voll'), tags: Array.from({ length: 41 }, (_, i) => `t${i}`) }));
      return [one, two, TK.store.bird('voll').files.length, (await TK.store.all('files')).length];
    });
    assert.match(full[0], /Mehr als 200 Dateien/); assert.match(full[1], /Mehr als 40 Befunde/); assert.deepEqual(full.slice(2), [200, 0]);

    // Berichtigter Stadtteil verschwindet aus den Vorschlägen, ein benutzter oder nur gelöschter nicht
    assert.deepEqual(await q.evaluate(async () => {
      const put = async (o) => { await TK.store.saveBird(TK.cleanBird({ ...TK.store.bird(o.id), ...o })); return TK.state.settings.areas.join(); };
      return [await put({ id: 'o1', nr: 5, area: 'Sudstadt' }), await put({ id: 'o1', area: 'Südstadt' }), await put({ id: 'o2', nr: 6, area: 'südstadt' }), await put({ id: 'o1', area: 'Nord' })];
    }), ['Westend,Sudstadt', 'Westend,Südstadt', 'Westend,Südstadt', 'Westend,Südstadt,Nord']);

    // Daten einer neueren Version: klare Meldung statt leerer App mit Beispielen; ebenso, wenn eine alte Version noch offen ist
    await p.close();
    await q.evaluate(() => new Promise((ok, no) => { const o = indexedDB.open('taubenkodex', 99); o.onsuccess = () => { o.result.close(); ok(); }; o.onerror = no; }));
    await q.goto(`${URL_}#pflege`); await q.reload(); await q.waitForSelector('text=neueren Version'); assert.equal(await q.locator('.card').count(), 0);
    await q.evaluate(() => { location.hash = 'neu'; }); await q.waitForTimeout(100); assert.equal(await q.locator('#bird-form').count(), 0);
    await q.context().close();
    const c = await browser.newContext({ locale: 'de-DE' }); const old = await c.newPage(); await old.goto(`${URL_}css/style.css`);
    await old.evaluate(() => new Promise((ok) => { const o = indexedDB.open('taubenkodex', 2); o.onupgradeneeded = () => o.result.createObjectStore('birds', { keyPath: 'id' }); o.onsuccess = () => { window.db = o.result; ok(); }; }));
    const next = await c.newPage(); await next.goto(URL_); await next.waitForSelector('text=ältere Version der App ist noch offen'); await old.close();
    await next.click('[data-act=reload]'); await next.waitForSelector('.hero'); await c.close();
  });

  } else if (PART === 'heute') {
  // Gerät mit fester Uhr und ohne Beispiele. seed läuft im Browser
  const at = async (time, seed, opts) => {
    const p = await device(opts); await p.clock.install({ time: new Date(time) }); await p.reload(); await p.waitForSelector('.hero');
    await p.evaluate(() => TK.store.removeDemo()); if (seed) await p.evaluate(seed); await p.evaluate(() => TK.render()); return p;
  };
  const choose = (p, name) => p.locator('dialog .choices').getByRole('button', { name }).click();
  const flat = (x) => x.replace(/\s+/g, ' ').trim();
  const sum = async (p) => flat(await p.innerText('.dash-sum'));
  const count = async (p, k) => flat(await p.innerText(`[data-group=${k}] .dash-n`));
  const row = (p, text) => p.locator('#dash .dash-item', { hasText: text });
  const tick = (p, text) => p.locator('#view .dash-item', { hasText: text }).locator('[data-act=task-done]');
  const task = (p, title) => p.evaluate(async (t) => (await TK.store.all('tasks')).find((x) => x.title === t), title);

  await step('Übersicht mit Beispielen und neu angelegter Taube, Liste, Suche und Filter bleiben darunter', async () => {
    await go(a, 'pflege'); assert.match(await a.textContent('.hero'), /2 Tauben in Pflege/); assert.match(await a.textContent('.hero'), new RegExp(new Date().toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })));
    assert.equal(await a.locator('#dash .med').count(), 2); assert.match(await a.textContent('#dash'), /Test <b>Taube<\/b>/); assert.equal(await sum(a), '0 von 2 Aufgaben erledigt');
    // Keine Flut nach dem Update: Wiegen und fehlende Einträge melden sich nicht von selbst
    assert.equal(await a.locator('[data-dash=achtung] .dash-item, [data-group=weigh], [data-group=tasks]').count(), 0);
    assert.equal(await a.locator('.card').count(), 2); await a.fill('#q', 'Krümel'); await a.waitForFunction(() => document.querySelectorAll('.card').length === 1); assert.equal(await a.locator('#dash .med').count(), 2); await a.fill('#q', '');
    assert(await a.evaluate(() => document.querySelector('#dash').compareDocumentPosition(document.querySelector('.searchbar')) & Node.DOCUMENT_POSITION_FOLLOWING));
    await a.click('#filter-btn'); await a.waitForSelector('dialog'); await a.keyboard.press('Escape'); await gone(a);
  });

  await step('Leerer Zustand: ohne Tauben keine Übersicht, ohne Aufgaben ein ruhiger Satz', async () => {
    const p = await at('2026-05-04T09:00'); assert.equal(await p.locator('#dash').count(), 0); assert.match(await p.textContent('#view'), /Noch keine Taube/);
    await p.evaluate(async () => { await TK.store.saveBird(TK.cleanBird({ id: 'ruhig', nr: 1, name: 'Ruhig', intakeDate: '2026-05-01' })); TK.render(); });
    assert.equal(await sum(p), 'Für heute steht nichts an.'); assert.equal(await p.locator('.dash-group, #dash [role=progressbar], [data-dash=achtung] *, [data-dash=demnaechst] *').count(), 0); assert(await p.locator('[data-dash=achtung]').isHidden());
    assert.match(await p.textContent('.hero'), /Montag, 4\. Mai/); await p.context().close();
  });

  await step('Wiederholungen: Monatsende, Schaltjahr, Sommerzeit und Zeitzonen', async () => {
    for (const timezoneId of ['Europe/Berlin', 'America/Los_Angeles', 'Pacific/Auckland']) {
      const p = await device({ timezoneId });
      const r = await p.evaluate(() => {
        const t = (o) => TK.cleanTask({ title: 'x', ...o }); const days = (o, from, to) => TK.taskOccurrences(t(o), from, to).map((x) => x.key.slice(2)).join(' ');
        return [
          days({ date: '2027-10-31', unit: 'monat', every: 1 }, '2027-10-01', '2028-04-30'), // 29. Februar 2028, danach wieder der 31.
          days({ date: '2028-02-29', unit: 'monat', every: 12 }, '2028-01-01', '2032-12-31'),
          days({ date: '2026-03-27', unit: 'tag', every: 1 }, '2026-03-27', '2026-03-31'), days({ date: '2026-10-23', unit: 'tag', every: 2 }, '2026-10-01', '2026-10-31'),
          days({ date: '2026-03-23', unit: 'woche', every: 1, until: '2026-04-06' }, '2026-01-01', '2026-12-31'), days({ date: '2026-05-04' }, '2026-01-01', '2026-12-31'),
          [TK.addDays('2026-03-28', 1), TK.addDays('2026-10-24', 2), TK.days('2026-03-28', '2026-03-30'), TK.addMonths('2026-12-31', 2)].join(' '),
          TK.cleanTask({ title: '', date: '2026-01-01' }), TK.cleanTask({ title: 'x', date: '2026-02-30' }), TK.cleanTask({ title: 'x', date: '2026-01-01', unit: 'tag', every: -5, log: { quatsch: {}, '2026-01-01': { s: 'komisch' } } }).every,
        ];
      });
      assert.deepEqual(r, ['27-10-31 27-11-30 27-12-31 28-01-31 28-02-29 28-03-31 28-04-30', '28-02-29 29-02-28 30-02-28 31-02-28 32-02-29', '26-03-27 26-03-28 26-03-29 26-03-30 26-03-31', '26-10-23 26-10-25 26-10-27 26-10-29 26-10-31',
        '26-03-23 26-03-30 26-04-06', '26-05-04', '2026-03-29 2026-10-26 2 2027-02-28', null, null, 1], timezoneId);
      await p.context().close();
    }
  });

  await step('Überfälliges: Serien nur mit dem letzten Termin, Verschobenes bleibt, Planwechsel behält den Verlauf', async () => {
    const r = await a.evaluate(() => {
      const t = (o) => TK.cleanTask({ id: 'x', title: 'x', ...o }); const late = (x, day) => TK.overdueOccurrences(x, day).map((o) => `${o.key}>${o.date}`).join(' ');
      const daily = t({ date: '2026-01-01', unit: 'tag', every: 1 }); const weekly = t({ date: '2026-05-04', unit: 'woche', every: 1 });
      const moved = TK.taskMove(weekly, '2026-05-04', '2026-05-06');
      const done = TK.taskSetState(weekly, '2026-05-04', 'erledigt', '2026-05-05');
      const v = { title: 'Neu', birdId: '', date: '2026-05-05', time: '', notes: '', important: false, unit: 'tag', every: 2, until: '' };
      const changed = TK.cleanTask(TK.taskEditAll(done, v, '2026-05-04', '2026-05-12'));
      const ended = TK.taskEnd(weekly, '2026-05-13');
      const a1 = { ...weekly, updatedAt: 5, title: 'alt', log: { '2026-05-04': { s: 'erledigt', on: '2026-05-04', to: '', at: 9 } } }; const b1 = { ...weekly, updatedAt: 7, title: 'neu', log: { '2026-05-04': { s: '', on: '', to: '', at: 3 }, '2026-05-11': { s: 'ausgelassen', on: '', to: '', at: 4 } } };
      const m = TK.mergeTask(a1, b1); const m2 = TK.mergeTask(b1, a1);
      return [late(daily, '2026-05-20'), late(weekly, '2026-05-13'), late(moved, '2026-05-13'), TK.taskOccurrences(moved, '2026-05-01', '2026-05-07').map((o) => o.date).join(),
        TK.taskHistory(changed).map((o) => `${o.key} ${o.title} ${o.on}`).join(), TK.taskOccurrences(changed, '2026-05-12', '2026-05-16').map((o) => o.key).join(' '), late(changed, '2026-05-12'),
        late(ended, '2026-05-20'), TK.nextOccurrence(ended, '2026-05-13'), [m.title, m.log['2026-05-04'].s, m.log['2026-05-11'].s].join(), JSON.stringify(m) === JSON.stringify(m2)];
    });
    assert.deepEqual(r, ['', '2026-05-11>2026-05-11', '2026-05-04>2026-05-06 2026-05-11>2026-05-11', '2026-05-06', '2026-05-04 x 2026-05-05', '2026-05-13 2026-05-15', '', '', null, 'neu,erledigt,ausgelassen', true]);
  });

  await step('Medikamente: direkt abhaken, gleicher Stand in Checkliste und Steckbrief, schnelles Tippen zählt einmal', async () => {
    const p = await at('2026-05-04T09:00', async () => {
      const m = (id, o) => ({ id, name: id, from: '2026-05-01', ...o });
      await TK.store.saveBird(TK.cleanBird({ id: 'eins', nr: 1, name: 'Eins', status: 'pflege', intakeDate: '2026-05-01', meds: [m('Drei', { times: 3 }), m('Vorbei', { to: '2026-05-03' }), m('Kommt', { from: '2026-05-05' }), m('Letzter', { to: '2026-05-04' })] }));
      await TK.store.saveBird(TK.cleanBird({ id: 'weg', nr: 2, name: 'Weg', status: 'entlassen', releaseDate: '2026-05-02', intakeDate: '2026-05-01', meds: [m('Alt')] }));
    });
    const dose = (n) => p.locator('#dash .dose', { hasText: n });
    assert.equal(await sum(p), '0 von 4 Aufgaben erledigt'); assert.doesNotMatch(await p.textContent('[data-group=meds]'), /Vorbei|Kommt|Alt/); assert.equal(await count(p, 'meds'), '4 offen');
    await dose('Morgens').click(); await p.waitForSelector('#dash .dose[aria-pressed=true]'); assert.equal(await sum(p), '1 von 4 Aufgaben erledigt'); assert.equal(await p.getAttribute('#dash [role=progressbar]', 'aria-valuenow'), '1');
    await p.waitForFunction(() => /1 von 4 erledigt/.test(document.querySelector('#dash-live').textContent));
    await go(p, 'medikamente'); assert.match(await p.textContent('.med-summary'), /1 von 4/); await p.click('.dose:has-text("Mittags")'); await p.waitForFunction(() => /2 von 4/.test(document.querySelector('.med-summary').textContent));
    await go(p, 'taube-eins'); assert.equal(await p.locator('.dose[aria-pressed=true]').count(), 2); await go(p, 'pflege'); assert.equal(await sum(p), '2 von 4 Aufgaben erledigt');
    // Doppelt getippt, bevor sich die Anzeige erneuert: gilt einmal
    await p.evaluate(() => { const b = document.querySelector('#dash .dose[data-slot="2"]'); b.click(); b.click(); b.click(); }); await p.waitForFunction(() => /3 von 4/.test(document.querySelector('.dash-sum').textContent));
    assert.deepEqual(await p.evaluate(async () => (await TK.store.get('birds', 'eins')).meds[0].given), ['2026-05-04:0', '2026-05-04:1', '2026-05-04:2']);
    await dose('Gegeben').click(); await p.waitForSelector('.dash-all-done:has-text("Alles geschafft für heute")'); assert.equal(await count(p, 'meds'), 'Erledigt'); await dose('Gegeben').click(); await p.waitForSelector('.dash-all-done', { state: 'detached' });
    assert.match(await p.textContent('[data-dash=achtung]'), /Behandlung endet heute[\s\S]*Letzter/); await p.context().close();
  });

  const pigeon = async () => { await TK.store.saveBird(TK.cleanBird({ id: 'w', nr: 1, name: 'Waage', status: 'pflege', intakeDate: '2026-05-01', diary: [{ at: '2026-05-02T08:00', weight: 300 }], weigh: { every: 1, from: '2026-05-04' } })); };
  const diary = (p) => p.evaluate(async () => (await TK.store.get('birds', 'w')).diary.map((e) => `${e.at} ${e.weight}`));

  await step('Wiegen: Eintrag im Tagebuch erledigt die Erinnerung, Verschieben und Auslassen erfinden kein Gewicht', async () => {
    const p = await at('2026-05-04T09:00', pigeon); assert.match(await row(p, 'Waage').first().textContent(), /Zuletzt 300 g am 02\.05\.2026/); assert.equal(await count(p, 'weigh'), '1 offen');
    // Auslassen, zurücknehmen
    await p.click('[data-act=weigh-menu]'); await choose(p, 'Heute auslassen'); await p.waitForSelector('#dash .flag:has-text("ausgelassen")'); assert.equal(await sum(p), '1 ausgelassen'); assert.deepEqual(await diary(p), ['2026-05-02T08:00 300']);
    await p.click('[data-act=weigh-menu]'); await choose(p, 'Doch noch wiegen'); await p.waitForFunction(() => /0 von 1/.test(document.querySelector('.dash-sum').textContent));
    // Schnelleintrag: ein Tipp, Zahl, Speichern
    await p.click('[data-act=weigh-now]'); assert.equal(await p.evaluate(() => document.activeElement.id), 'd-weight'); await sheet(p, 'Speichern'); assert.match(await p.textContent('.form-error'), /Bitte das Gewicht eintragen/);
    await p.fill('#d-weight', '305,5'); await sheet(p, 'Speichern'); await gone(p); await p.waitForSelector('.dash-all-done'); assert.equal(await sum(p), '1 von 1 Aufgabe erledigt'); assert.match(await row(p, 'Waage').textContent(), /Heute 305,5 g/);
    assert.deepEqual(await diary(p), ['2026-05-02T08:00 300', '2026-05-04T09:00 305.5']);
    // Gelöschter Messwert öffnet die Erinnerung wieder, ein normaler Tagebucheintrag erledigt sie auch
    await p.evaluate(async () => { const b = await TK.store.fresh('w'); await TK.store.saveBird({ ...b, diary: b.diary.slice(0, 1) }); await TK.refresh(); }); assert.equal(await sum(p), '0 von 1 Aufgabe erledigt');
    await p.click('[data-act=weigh-menu]'); await choose(p, 'Verschieben'); await p.fill('#t-to', '2026-05-04'); await sheet(p, 'Verschieben'); assert.match(await p.textContent('.form-error'), /ab morgen/); await p.locator('.chip', { hasText: 'Übermorgen' }).click(); await sheet(p, 'Verschieben'); await gone(p);
    await p.waitForSelector('[data-group=weigh]', { state: 'detached' }); assert.match(flat(await p.innerText('[data-dash=demnaechst]')), /Übermorgen Wiegen · Waage/); assert.deepEqual(await diary(p), ['2026-05-02T08:00 300']);
    await go(p, 'taube-w'); await p.click('[data-act=diary-add]'); await p.fill('#d-weight', '301'); await sheet(p, 'Speichern'); await gone(p);
    const st = (day) => p.evaluate((d) => { const { state, due, next, late } = TK.weighState(TK.store.bird('w'), d); return [state, due, next, late].join(' ').trim(); }, day);
    assert.equal(await st('2026-05-05'), 'offen 2026-05-05  0'); assert.equal(await st('2026-05-08'), 'offen 2026-05-05  3'); // tatsächlich gewogen: das Verschieben ist hinfällig
    // Rhythmus ändern und abschalten
    await p.click('[data-act=weigh-plan]'); await p.locator('.chip', { hasText: 'Eigener Abstand' }).click(); await p.fill('#w-days', '0'); await sheet(p, 'Speichern'); assert.match(await p.textContent('.form-error'), /1 bis 365/); await p.fill('#w-days', '5'); await sheet(p, 'Speichern'); await gone(p);
    assert.match(await p.textContent('.weigh-line'), /alle 5 Tage/); assert.equal(await st('2026-05-09'), 'offen 2026-05-09  0'); await p.click('[data-act=weigh-plan]'); await p.locator('.chip', { hasText: 'Aus' }).first().click(); await sheet(p, 'Speichern'); await gone(p);
    assert.equal(await p.evaluate(() => TK.weighState(TK.store.bird('w'))), null); await p.context().close();
  });

  await step('Gewichtsverlauf: Betrag, Prozent, Zeitraum und einstellbare Schwelle', async () => {
    const r = await a.evaluate(() => {
      const f = (rows, dash, day = '2026-05-10') => { const t = TK.weightTrend({ diary: rows.map(([d, w], i) => ({ id: `e${i}`, at: d.length > 10 ? d : `${d}T08:00`, weight: w })) }, TK.cleanDash(dash), day); return t && `${t.diff} ${t.pct} ${t.days} ${t.alert}`; };
      return [
        f([['2026-05-09', 285], ['2026-05-10', 262]]), f([['2026-05-09', 285], ['2026-05-10', 262]], { weightPct: 9 }), f([['2026-05-09', 300], ['2026-05-10', 290]]), f([['2026-05-09', 300], ['2026-05-10', 290]], { weightPct: 3 }),
        f([['2026-04-01', 400], ['2026-05-10', 262]]), f([['2026-04-01', 400], ['2026-04-02', 262]]), f([['2026-05-10', 262]]), f([]), // zu weit auseinander, zu lange her, zu wenig Werte
        f([['2026-05-10T08:00', 300], ['2026-05-10T18:00', 260]]), // am selben Tag nicht vergleichbar
        f([['2026-05-05', 300], ['2026-05-07', 290], ['2026-05-08', 280], ['2026-05-10', 270]]), // langsames Abnehmen
        f([['2026-05-09', 250], ['2026-05-10', 300]]), f([['2026-05-09', 250], ['2026-05-10', 300]], { weightGain: true }), f([['2026-05-09', null], ['2026-05-10', 300]]),
        TK.cleanDash({ weightPct: 'x', weightDays: 999, ahead: 5, gapHours: -1, order: ['demnaechst', 'quatsch'], hidden: 'heute' }),
      ];
    });
    assert.deepEqual(r.slice(0, -1), ['-23 -8.1 1 true', '-23 -8.1 1 false', '-10 -3.3 1 false', '-10 -3.3 1 true', null, null, null, null, null, '-30 -10 5 true', '50 20 1 false', '50 20 1 true', null]);
    const c = r.at(-1); assert.deepEqual([c.weightPct, c.weightDays, c.ahead, c.gapHours, c.order.join(), c.hidden.length], [8, 7, 7, 0, 'demnaechst,heute,achtung', 0]);
  });

  await step('Übersicht anpassen: Schwelle, Reihenfolge, Abschnitte und fehlende Einträge, bleibt nach dem Neuladen', async () => {
    const p = await at('2026-05-04T09:00', async () => { await TK.store.saveBird(TK.cleanBird({ id: 'w', nr: 1, name: 'Waage', status: 'pflege', intakeDate: '2026-05-01', diary: [{ at: '2026-05-01T08:00', weight: 300 }, { at: '2026-05-02T08:00', weight: 285 }] })); });
    const open = async () => { await p.click('[data-act=dash-settings]'); await p.waitForSelector('#o-pct'); };
    assert(await p.locator('[data-dash=achtung]').isHidden()); await open(); await p.fill('#o-pct', '0'); await sheet(p, 'Speichern'); assert.match(await p.textContent('.form-error'), /1 bis 50 Prozent/);
    assert.match(await p.textContent('dialog'), /kein medizinischer Grenzwert/); await p.fill('#o-pct', '5'); await p.selectOption('#o-gap', '48'); await p.click('[data-sec=demnaechst] [data-move="-1"]'); await p.click('[data-sec=demnaechst] [data-move="-1"]'); await p.selectOption('#o-ahead', '14'); await sheet(p, 'Speichern'); await gone(p);
    assert.match(flat(await p.innerText('[data-dash=achtung]')), /−15 g \(−5 %\) vom 01\.05\. bis 02\.05\. 300 g → 285 g Seit 2 Tagen kein Eintrag/);
    const order = () => p.evaluate(() => [...document.querySelectorAll('[data-dash]')].map((x) => x.dataset.dash).join()); assert.equal(await order(), 'demnaechst,heute,achtung');
    await p.reload(); await p.waitForSelector('#dash'); assert.equal(await order(), 'demnaechst,heute,achtung'); assert.match(await p.textContent('[data-dash=achtung]'), /−5 %/);
    await open(); await p.selectOption('#o-gap', 'eigen'); await p.fill('#o-hours', '50'); await p.locator('[data-sec=demnaechst] [name=show]').uncheck(); await p.locator('[data-sec=heute] [name=open]').uncheck(); await sheet(p, 'Speichern'); await gone(p);
    assert.equal(await order(), 'heute,achtung'); assert(await p.locator('#dash-in-heute').isHidden()); assert.doesNotMatch(await p.textContent('[data-dash=achtung]'), /kein Eintrag/); // 49 von 50 Stunden
    await p.clock.fastForward(61 * 60000); await p.evaluate(() => TK.render()); assert.match(await p.textContent('[data-dash=achtung]'), /Seit 2 Tagen kein Eintrag/);
    await open(); await p.locator('[name=weight]').uncheck(); await p.selectOption('#o-gap', '0'); await sheet(p, 'Speichern'); await gone(p); assert(await p.locator('[data-dash=achtung]').isHidden()); await p.context().close();
  });

  await step('Fehlende Einträge: Stunden wie auf der Uhr, auch über die Zeitumstellung, Haustauben auf Wunsch', async () => {
    const r = await a.evaluate(() => {
      const b = (o) => TK.cleanBird({ id: 'x', nr: 1, status: 'pflege', intakeDate: '2026-03-20', diary: [{ at: '2026-03-28T12:00', note: 'x' }], ...o });
      const f = (bird, now, o) => TK.attentionAlerts([bird], [], TK.cleanDash({ gapHours: 24, ...o }), now.slice(0, 10), now).map((x) => x.title).join();
      return [f(b(), '2026-03-29T11:59'), f(b(), '2026-03-29T12:00'), f(b(), '2026-03-30T12:00', { gapHours: 72 }), f(b({ status: 'haustaube' }), '2026-03-31T12:00'), f(b({ status: 'haustaube' }), '2026-03-31T12:00', { pets: false }), f(b({ status: 'entlassen' }), '2026-03-31T12:00'), f(b({ diary: [] }), '2026-03-31T12:00'), f(b(), '2026-03-31T12:00', { gapHours: 0 })];
    });
    assert.deepEqual(r, ['', 'Seit 24 Stunden kein Eintrag', '', 'Seit 3 Tagen kein Eintrag', '', '', 'Noch kein Tagebucheintrag', '']);
  });

  await step('Eigene Aufgaben: anlegen, prüfen, erledigen, wieder öffnen, verschieben, auslassen, in den Kalender', async () => {
    const p = await at('2026-05-04T09:00', async () => { await TK.store.saveBird(TK.cleanBird({ id: 'k', nr: 7, name: 'Kira', status: 'pflege', intakeDate: '2026-05-01' })); });
    await p.click('[data-act=task-add]'); await sheet(p, 'Speichern'); assert.match(await p.textContent('.form-error'), /was zu tun ist/); await p.fill('#t-title', '<b>Verband</b>'); await p.fill('#t-date', ''); await sheet(p, 'Speichern'); assert.match(await p.textContent('.form-error'), /gültiges Datum/);
    await p.fill('#t-date', '2026-05-04'); await p.fill('#t-time', '10:30'); await p.selectOption('#t-bird', 'k'); await p.selectOption('#t-plan', 'eigen'); await p.fill('#t-every', '2'); await p.fill('#t-until', '2026-05-01'); await sheet(p, 'Speichern'); assert.match(await p.textContent('.form-error'), /Ende liegt vor/);
    await p.fill('#t-until', '2026-05-20'); await p.locator('dialog [name=important]').check(); await p.fill('#t-notes', 'Schere mitnehmen'); await p.evaluate(() => { const b = document.querySelector('dialog footer .primary'); b.click(); b.click(); }); await gone(p); // doppelt getippt
    assert.equal((await p.evaluate(() => TK.state.tasks.length)), 1); assert.match(flat(await row(p, 'Verband').innerText()), /<b>Verband<\/b> Wichtig 10:30 Uhr · Kira · alle 2 Tage bis 20\.05\.2026 Schere mitnehmen/);
    await tick(p, 'Verband').click(); await p.waitForSelector('.done-btn[aria-pressed=true]'); assert.equal(await sum(p), '1 von 1 Aufgabe erledigt'); assert.match(await p.getAttribute('.done-btn', 'aria-label'), /Verband.*Kira: erledigt/);
    assert.match(flat(await p.innerText('[data-dash=demnaechst]')), /Übermorgen 10:30 Uhr · <b>Verband<\/b> · Kira/);
    await tick(p, 'Verband').click(); await p.waitForSelector('.done-btn[aria-pressed=false]'); assert.equal(await sum(p), '0 von 1 Aufgabe erledigt');
    const menu = async (name) => { await p.locator('[data-dash=heute] [data-act=task-menu]').click(); if (name) await choose(p, name); };
    await menu('Auslassen'); await p.waitForSelector('#dash .flag:has-text("ausgelassen")'); assert.equal(await sum(p), '1 ausgelassen'); assert.equal(await p.locator('.dash-all-done').count(), 0); // nie als erledigt gezählt
    await menu('Wieder öffnen'); await p.waitForSelector('[data-dash=heute] .flag:has-text("ausgelassen")', { state: 'detached' });
    await menu(); const ics = fs.readFileSync(await download(p, () => choose(p, 'In den Kalender')), 'utf8'); assert.match(ics, /BEGIN:VCALENDAR[\s\S]*20260504T103000[\s\S]*Kira/);
    await menu('Verschieben'); await p.locator('.chip', { hasText: 'Morgen' }).first().click(); await sheet(p, 'Verschieben'); await gone(p); await p.waitForSelector('[data-group=tasks]', { state: 'detached' }); assert.equal(await sum(p), 'Für heute steht nichts an.');
    assert.match(flat(await p.innerText('[data-dash=demnaechst]')), /Morgen 10:30 Uhr · <b>Verband/); assert.equal((await task(p, '<b>Verband</b>')).log['2026-05-04'].to, '2026-05-05');
    await go(p, 'taube-k'); assert.match(flat(await p.innerText('.panel.tasks')), /Verband.*Morgen/); await p.context().close();
  });

  await step('Serien: nur ein Termin oder alle, Löschen in drei Stufen, Verlauf bleibt', async () => {
    const p = await at('2026-05-06T09:00', async () => {
      await TK.store.editTask('f', () => ({ title: 'Fütterung', date: '2026-05-04', unit: 'tag', every: 1, log: { '2026-05-04': { s: 'erledigt', on: '2026-05-04', at: 1 }, '2026-05-05': { s: 'ausgelassen', at: 1 } } }));
    });
    const menu = async (name) => { await p.locator('[data-dash=heute] [data-act=task-menu]').first().click(); await choose(p, name); };
    await menu('Nur diesen Termin ändern'); assert.equal(await p.locator('#t-plan, #t-bird').count(), 0); await p.fill('#t-title', 'Fütterung mit Brei'); await sheet(p, 'Speichern'); await gone(p);
    assert.match(await p.textContent('[data-group=tasks]'), /Fütterung mit Brei/); assert.match(flat(await p.innerText('[data-dash=demnaechst]')), /Morgen Fütterung(?! mit)/); let t = await task(p, 'Fütterung'); assert.equal(t.log['2026-05-06'].edit.title, 'Fütterung mit Brei');
    await tick(p, 'Brei').click(); await p.waitForSelector('.done-btn.on');
    // Ganze Serie: neuer Titel und Rhythmus gelten ab heute, Erledigtes behält den damaligen Titel
    await menu('Ganze Serie ändern'); await p.fill('#t-title', 'Handfütterung'); await p.selectOption('#t-plan', 'woche'); await sheet(p, 'Speichern'); await gone(p);
    await go(p, 'aufgaben'); await p.click('summary'); const past = flat(await p.innerText('details')); assert.match(past, /Verlauf \([23]\)/); assert.match(past, /Fütterung ausgelassen/); assert.match(flat(await p.innerText('#view')), /Demnächst Handfütterung Montag, 11\. Mai/);
    t = await task(p, 'Handfütterung'); assert.deepEqual(Object.entries(t.log).map(([k, l]) => `${k} ${l.s}`), ['2026-05-04 erledigt', '2026-05-05 ausgelassen', '2026-05-06 erledigt']); assert.equal(t.log['2026-05-04'].was.title, 'Fütterung');
    // Löschen: nur ein Termin, ab heute beenden, alles
    const del = async (title, how) => { await p.locator('.dash-main', { hasText: title }).first().click(); await choose(p, 'Löschen'); await choose(p, how); };
    await del('Handfütterung', /Nur den Termin am 11\.05\.2026/); await p.waitForSelector('.dash-item:has-text("Montag, 18. Mai")'); assert.equal((await task(p, 'Handfütterung')).log['2026-05-11'].s, 'weg');
    await del('Handfütterung', /Serie ab heute beenden/); await p.waitForSelector('#toast:has-text("Serie beendet")'); assert.equal(await p.locator('.panel:has(h2:has-text("Demnächst"))').count(), 0); assert.equal(Object.values((await task(p, 'Handfütterung')).log).filter((l) => l.s === 'erledigt').length, 2);
    await del('Fütterung', /Ganze Serie samt Verlauf/); await p.waitForSelector('text=Noch keine Aufgaben'); assert.equal(await p.evaluate(async () => (await TK.store.all('tasks')).length), 0);
    await p.context().close();
  });

  await step('Fortschritt: einzelne Gaben zählen, Überfälliges getrennt, Nachgeholtes als erledigt', async () => {
    const p = await at('2026-05-06T09:00', async () => {
      await TK.store.saveBird(TK.cleanBird({ id: 'b', nr: 1, name: 'Berta', status: 'pflege', intakeDate: '2026-05-01', diary: [{ at: '2026-05-02T08:00', weight: 300 }], weigh: { every: 2, from: '2026-05-02' }, meds: [{ id: 'm', name: 'Mittel', times: 2, from: '2026-05-06' }] }));
      const T = (id, o) => TK.store.editTask(id, () => ({ title: id, date: '2026-05-06', ...o })); await T('Heute'); await T('Alt', { date: '2026-05-03' }); await T('Lassen', { log: { '2026-05-06': { s: 'ausgelassen', at: 1 } } }); await T('Bald', { date: '2026-05-08' });
    });
    assert.equal(await sum(p), '0 von 3 Aufgaben erledigt 2 überfällig · 1 ausgelassen'); assert.match(await p.getAttribute('#dash [role=progressbar]', 'aria-valuetext'), /0 von 3 Aufgaben erledigt, 2.überfällig/);
    assert.match(flat(await p.innerText('[data-dash=achtung]')), /Alt seit 3 Tagen überfällig.*Wiegen seit 2 Tagen überfällig/); assert.equal(await p.locator('[data-dash=demnaechst] li').count(), 1); // nichts doppelt
    await tick(p, 'Alt').click(); await p.waitForFunction(() => /1 von 4/.test(document.querySelector('.dash-sum').textContent)); assert.equal(await sum(p), '1 von 4 Aufgaben erledigt 1 überfällig · 1 ausgelassen'); assert.equal((await task(p, 'Alt')).log['2026-05-03'].on, '2026-05-06');
    assert.doesNotMatch(await p.textContent('[data-dash=achtung]'), /Alt seit/); await tick(p, 'Heute').click(); await p.waitForFunction(() => /2 von 4/.test(document.querySelector('.dash-sum').textContent));
    for (const s of [0, 2]) { await p.click(`#dash .dose[data-slot="${s}"]`); await p.waitForSelector(`#dash .dose[data-slot="${s}"][aria-pressed=true]`); }
    await p.waitForSelector('.dash-all-done:has-text("Was heute dran war, ist geschafft.")'); await p.context().close();
  });

  await step('Impfungen: überfällig, heute und bald, Folgetermin direkt eintragen', async () => {
    const p = await at('2026-05-06T09:00', async () => {
      const v = (id, name, nextDate) => TK.store.saveBird(TK.cleanBird({ id, nr: id.length, name, status: 'pflege', intakeDate: '2026-04-01', vaccines: [{ id: `v-${id}`, against: 'PMV', date: '2026-04-10', nextDate, nextKind: 'zweit' }] }));
      await v('a', 'Anna', '2026-05-01'); await v('bb', 'Bert', '2026-05-06'); await v('ccc', 'Cora', '2026-05-09'); await v('dddd', 'Dora', '2026-08-01');
    });
    assert.equal(await count(p, 'vaccines'), '1 fällig · 1 überfällig'); assert.match(flat(await p.innerText('.vac-note')), /Anna \(PMV, überfällig\).*Bert \(PMV, heute\).*Demnächst: Cora \(PMV, in 3 Tagen\)/); assert.doesNotMatch(await p.textContent('#dash'), /Dora/);
    assert.match(await p.textContent('[data-dash=achtung]'), /Impfung PMV seit 5 Tagen überfällig/); assert.match(flat(await p.innerText('[data-dash=demnaechst]')), /Samstag, 9\. Mai Zweitimpfung PMV · Cora/);
    const ics = fs.readFileSync(await download(p, () => p.click('[data-dash=demnaechst] [data-act=vac-ics]')), 'utf8'); assert.match(ics, /20260509/);
    await p.click('[data-act=vac-followup][data-bird=a]'); assert.equal(await p.inputValue('#v-against'), 'PMV'); assert.equal(await p.inputValue('#v-date'), '2026-05-06'); await sheet(p, 'Speichern'); await gone(p);
    await p.waitForFunction(() => /1 von 2/.test(document.querySelector('.dash-sum').textContent)); assert.equal(await count(p, 'vaccines'), '1 fällig'); assert(await p.locator('[data-dash=achtung]').isHidden()); assert.equal(await p.evaluate(() => TK.store.bird('a').vaccines.length), 2); await p.context().close();
  });

  await step('Hinweise ausblenden: bis morgen oder bis sich etwas ändert, die Einträge bleiben unberührt', async () => {
    const p = await at('2026-05-06T09:00', async () => { await TK.store.saveBird(TK.cleanBird({ id: 'h', nr: 1, name: 'Hella', status: 'pflege', intakeDate: '2026-05-01', diary: [{ at: '2026-05-05T08:00', weight: 300 }, { at: '2026-05-06T08:00', weight: 260 }] })); });
    const box = p.locator('[data-dash=achtung]'); const before = await p.evaluate(async () => JSON.stringify(await TK.store.get('birds', 'h')));
    await p.click('[data-act=alert-hide]'); await choose(p, 'Bis morgen ausblenden'); await p.waitForSelector('[data-dash=achtung]', { state: 'hidden' }); await p.reload(); await p.waitForSelector('#dash'); assert(await box.isHidden());
    await p.clock.fastForward(24 * 36e5); await p.evaluate(() => TK.render()); assert(await box.isVisible()); await p.click('[data-act=alert-hide]'); await choose(p, 'Zur Kenntnis genommen'); await p.waitForSelector('[data-dash=achtung]', { state: 'hidden' });
    assert.equal(await p.evaluate(async () => JSON.stringify(await TK.store.get('birds', 'h'))), before); await p.evaluate(async () => { const b = await TK.store.fresh('h'); await TK.store.saveBird({ ...b, diary: [...b.diary, { at: '2026-05-07T08:00', weight: 250 }] }); await TK.refresh(); });
    assert.match(await box.textContent(), /260 g → 250 g|300 g → 250 g/); await p.context().close();
  });

  await step('Mitternacht: neuer Tag ohne Neuladen, eine alte Gabe landet nie ungefragt auf dem falschen Tag', async () => {
    const p = await at('2026-03-28T23:59:00+01:00', async () => { // in dieser Nacht beginnt die Sommerzeit
      await TK.store.saveBird(TK.cleanBird({ id: 'n', nr: 1, name: 'Nacht', status: 'pflege', intakeDate: '2026-03-20', weigh: { every: 1, from: '2026-03-28' }, meds: [{ id: 'm', name: 'Mittel', times: 1, from: '2026-03-20' }] })); await TK.store.editTask('t', () => ({ title: 'Täglich', date: '2026-03-20', unit: 'tag', every: 1 }));
    }, { timezoneId: 'Europe/Berlin' });
    const given = () => p.evaluate(async () => (await TK.store.get('birds', 'n')).meds[0].given.join());
    await tick(p, 'Täglich').click(); await p.click('#dash .dose'); await p.waitForFunction(() => /2 von 3/.test(document.querySelector('.dash-sum').textContent)); assert.match(await p.textContent('.hero'), /Samstag, 28\. März/);
    await p.clock.runFor(90000); await p.waitForFunction(() => /Sonntag, 29\. März/.test(document.querySelector('.hero').textContent)); assert.equal(await sum(p), '0 von 2 Aufgaben erledigt 1 überfällig'); assert.match(await p.textContent('#toast'), /Ein neuer Tag/);
    assert.equal(await given(), '2026-03-28:0'); await p.click('#dash .dose'); await p.waitForSelector('#dash .dose[aria-pressed=true]'); assert.equal(await given(), '2026-03-28:0,2026-03-29:0');
    // Getippt, bevor sich die Anzeige erneuert hat
    await p.evaluate(() => { TK.today = () => '2026-03-30'; document.querySelector('#dash .dose').click(); }); await p.waitForSelector('dialog:has-text("noch vom 29.03.2026")'); await sheet(p, 'Abbrechen'); await gone(p); await p.waitForSelector('#dash .dose[data-day="2026-03-30"][aria-pressed=false]'); assert.equal(await given(), '2026-03-28:0,2026-03-29:0');
    // Menü vor Mitternacht geöffnet, danach getippt: Ausgelassen ist der gezeigte Tag
    await p.click('[data-act=weigh-menu]'); await p.evaluate(() => { TK.today = () => '2026-03-31'; }); await choose(p, 'Heute auslassen'); await settled(p, async () => (await TK.store.get('birds', 'n')).weigh.skip); assert.equal(await p.evaluate(async () => (await TK.store.get('birds', 'n')).weigh.skip), '2026-03-30'); await p.evaluate(() => { TK.today = () => '2026-03-30'; TK.render(); });
    // Aufgabe von gestern: der Termin bleibt der von gestern, erledigt ist sie heute
    await p.evaluate(() => { TK.today = () => '2026-03-31'; document.querySelector('#dash [data-act=task-done]').click(); }); await settled(p, async () => (await TK.store.get('tasks', 't')).log['2026-03-30']); assert.equal((await task(p, 'Täglich')).log['2026-03-30'].on, '2026-03-31'); assert(!(await task(p, 'Täglich')).log['2026-03-31']);
    await p.context().close();
  });

  await step('Zwei Tabs: gleichzeitige Häkchen, Aufgaben und Einstellungen überschreiben sich nicht', async () => {
    const p = await device(); const q = await p.context().newPage(); q.on('pageerror', (e) => problems.push(e.message)); await q.goto(URL_); await q.waitForSelector('.hero');
    await p.evaluate(async () => { await TK.store.removeDemo(); await TK.store.saveBird(TK.cleanBird({ id: 'z', nr: 1, name: 'Zwei', status: 'pflege', intakeDate: TK.daysAgo(3), meds: [{ id: 'm', name: 'Mittel', times: 3, from: TK.today() }] })); await TK.store.editTask('t', () => ({ title: 'Serie', date: TK.daysAgo(5), unit: 'tag', every: 1 })); });
    for (const x of [p, q]) await x.evaluate(async () => { await TK.store.reload(); TK.render(); });
    await Promise.all([p.click('#dash .dose[data-slot="0"]'), q.click('#dash .dose[data-slot="1"]')]); for (const x of [p, q]) await x.waitForSelector('#dash .dose[aria-pressed=true]');
    await Promise.all([p, q].map((x, i) => x.evaluate((n) => Promise.all([1, 2].map((k) => TK.store.editTask('t', (t) => TK.taskSetState(t, TK.daysAgo(n * 2 + k), 'erledigt', TK.today())))), i)));
    await Promise.all([p.evaluate(() => TK.store.saveSettings((s) => ({ dash: TK.cleanDash({ ...s.dash, weightPct: 12 }) }))), q.evaluate(() => TK.store.saveSettings({ remindDays: 30 }))]);
    assert.deepEqual(await p.evaluate(async () => { const s = await TK.store.get('kv', 'settings'); return [(await TK.store.get('birds', 'z')).meds[0].given.length, Object.keys((await TK.store.get('tasks', 't')).log).length, s.dash.weightPct, s.remindDays]; }), [2, 4, 12, 30]);
    // Dort gelöscht, hier noch zu sehen: verständliche Meldung statt stiller Neuanlage
    await q.evaluate(() => TK.store.deleteTask('t')); await tick(p, 'Serie').first().click(); await p.waitForSelector('#toast:has-text("gibt es nicht mehr")'); assert.equal(await p.evaluate(async () => (await TK.store.all('tasks')).length), 0);
    assert(problems.some((m) => /gibt es nicht mehr/.test(m))); problems.splice(0, problems.length, ...problems.filter((m) => !/gibt es nicht mehr/.test(m))); await p.context().close();
  });

  await step('Fehlgeschlagenes Speichern sieht nie wie ein Erfolg aus', async () => {
    const p = await at('2026-05-06T09:00', async () => { await TK.store.saveBird(TK.cleanBird({ id: 'v', nr: 1, name: 'Voll', status: 'pflege', intakeDate: '2026-05-01', weigh: { every: 1, from: '2026-05-06' }, meds: [{ id: 'm', name: 'Mittel', times: 1, from: '2026-05-01' }] })); await TK.store.editTask('t', () => ({ title: 'Putzen', date: '2026-05-06' })); });
    // Voller Speicher: Der Browser bricht den Vorgang ab, nachdem put schon angenommen war
    await p.evaluate(() => { const put = IDBObjectStore.prototype.put; window.heil = () => { IDBObjectStore.prototype.put = put; }; IDBObjectStore.prototype.put = function (...x) { const r = put.apply(this, x); this.transaction.abort(); return r; }; });
    await p.click('#dash .dose'); await p.waitForSelector('#toast:has-text("Speichern fehlgeschlagen")'); assert.equal(await p.getAttribute('#dash .dose', 'aria-pressed'), 'false');
    await tick(p, 'Putzen').click(); await p.waitForTimeout(200); assert.equal(await p.getAttribute('[data-act=task-done]', 'aria-pressed'), 'false');
    await p.click('[data-act=weigh-now]'); await p.fill('#d-weight', '300'); await sheet(p, 'Speichern'); await p.waitForSelector('.form-error:has-text("Speichern fehlgeschlagen")'); assert.equal(await p.inputValue('#d-weight'), '300');
    await p.evaluate(() => window.heil()); await sheet(p, 'Speichern'); await gone(p); await tick(p, 'Putzen').click(); await p.click('#dash .dose'); await p.waitForSelector('.dash-all-done'); assert.equal(await sum(p), '3 von 3 Aufgaben erledigt');
    assert(problems.length); problems.splice(0, problems.length, ...problems.filter((m) => !/Speichern fehlgeschlagen/.test(m))); await p.context().close();
  });

  await step('Entlassen, verstorben, zurück in Pflege, gelöscht: Aufgaben ruhen, leben auf, verschwinden', async () => {
    const p = await at('2026-05-06T09:00', async () => {
      await TK.store.saveBird(TK.cleanBird({ id: 'e', nr: 1, name: 'Emil', status: 'pflege', intakeDate: '2026-05-01', weigh: { every: 1, from: '2026-05-02' }, meds: [{ id: 'm', name: 'Mittel', times: 1, from: '2026-05-01' }], vaccines: [{ against: 'PMV', date: '2026-04-01', nextDate: '2026-05-04' }] })); await TK.store.editTask('t', () => ({ title: 'Nachsorge', birdId: 'e', date: '2026-05-06', unit: 'tag', every: 1 }));
    });
    const set = (o) => p.evaluate(async (x) => { await TK.store.saveBird({ ...await TK.store.fresh('e'), ...x }); TK.render(); }, o);
    assert.equal(await p.locator('.dash-group').count(), 4); for (const o of [{ status: 'entlassen', releaseDate: '2026-05-06' }, { status: 'verstorben', deathDate: '2026-05-06' }]) { await set(o); assert.equal(await sum(p), 'Für heute steht nichts an.'); assert.equal(await p.locator('.dash-group, [data-dash=achtung] *, [data-dash=demnaechst] *').count(), 0); }
    await go(p, 'aufgaben'); assert.match(await p.textContent('#view'), /Ruhende Aufgaben \(1\)/); await go(p, 'pflege'); await set({ status: 'haustaube', homeDate: '2026-05-06' });
    assert.match(await p.textContent('.hero'), /1.Haustaube/); assert.match(await p.textContent('#dash'), /Nachsorge/); assert.equal(await count(p, 'weigh'), '1 offen'); // beginnt heute neu, nicht mit vier Tagen Rückstand
    await go(p, 'taube-e'); await p.click('[data-act=delete-bird]'); assert.match(await p.textContent('dialog'), /Aufgabe/); await sheet(p, 'Löschen'); await gone(p); assert.deepEqual(await p.evaluate(async () => [(await TK.store.all('birds')).length, (await TK.store.all('tasks')).length]), [0, 0]); await p.context().close();
  });

  const full = async () => {
    await TK.store.removeDemo(); await TK.store.saveBird(TK.cleanBird({ id: 's', nr: 1, name: 'Sicher', status: 'pflege', intakeDate: '2026-05-01', weigh: { every: 3, from: '2026-05-02' }, privacy: { level: 'statistik' } }));
    await TK.store.editTask('t', () => ({ title: 'GEHEIMAUFGABE', birdId: 's', date: '2026-05-04', unit: 'woche', every: 1, notes: 'GEHEIMNOTIZ', log: { '2026-05-04': { s: 'erledigt', on: '2026-05-05', at: 10 } } })); await TK.store.saveSettings({ dash: TK.cleanDash({ weightPct: 11, order: ['achtung'], gapHours: 77 }) });
  };
  const state = (p) => p.evaluate(async () => { await TK.store.reload(); const [t] = TK.state.tasks; const d = TK.state.settings.dash; return [TK.state.tasks.length, t?.title, t?.birdId, t && Object.entries(t.log).map(([k, l]) => `${k}:${l.s}`).join(), TK.store.bird('s')?.weigh?.every, d.weightPct, d.order[0], d.gapHours]; });
  const all = [1, 'GEHEIMAUFGABE', 's', '2026-05-04:erledigt', 3, 11, 'achtung', 77];

  await step('Backup mit und ohne Passwort: Aufgaben, Wiegen und Einstellungen kommen mit, Zusammenführen verliert kein Häkchen', async () => {
    const p = await device(); await p.evaluate(full); const [plain, locked] = await p.evaluate(async () => [await (await TK.makeBackup('')).data.text(), await (await TK.makeBackup('gurr gurr')).data.text()]);
    assert.doesNotMatch(locked, /GEHEIM/); const n = await device();
    const load = (d, t, mode, pass) => d.evaluate(async ([x, m, w]) => { let o = await TK.readFile(new Blob([x])); if (w) o = await TK.openBackup(o, w); await TK.restoreBackup(o, m); await TK.store.reload(); return o.tasksChanged; }, [t, mode, pass]);
    await load(n, plain, 'replace'); assert.deepEqual(await state(n), all); await n.evaluate(() => TK.store.deleteTask('t')); await load(n, locked, 'replace', 'gurr gurr'); assert.deepEqual(await state(n), all);
    // Beide Geräte haken Verschiedenes ab. Zusammengeführt ist beides da, zweimal einspielen ändert nichts
    await n.evaluate(() => TK.store.editTask('t', (t) => TK.taskSetState(t, '2026-05-11', 'erledigt', '2026-05-11'))); await p.evaluate(() => TK.store.editTask('t', (t) => ({ ...TK.taskSetState(t, '2026-05-18', 'ausgelassen'), title: 'Neuer Titel' })));
    const newer = await p.evaluate(async () => (await TK.makeBackup('')).data.text()); assert.equal(await load(n, newer, 'merge'), 1); assert.deepEqual((await state(n)).slice(0, 4), [1, 'Neuer Titel', 's', '2026-05-04:erledigt,2026-05-11:erledigt,2026-05-18:ausgelassen']); assert.equal(await load(n, newer, 'merge'), 0);
    // Ältere Backups: ohne Aufgaben. Zusammenführen lässt die hiesigen in Ruhe, Ersetzen räumt sie weg
    const [head, ...rest] = plain.split('\n'); const { tasks, ...o } = JSON.parse(head); assert.equal(tasks.length, 1); delete o.settings.dash; o.birds.forEach((b) => { delete b.weigh; });
    for (const version of [1, 2]) {
      const old = [JSON.stringify({ ...o, version }), ...rest].join('\n'); const d = await device(); await d.evaluate(full); await load(d, old, 'merge'); assert.deepEqual((await state(d)).slice(0, 5), all.slice(0, 5)); await load(d, old, 'replace'); assert.deepEqual(await state(d), [0, undefined, undefined, undefined, undefined, 8, 'heute', 0]); await d.context().close();
    }
    // Kaputte Angaben schaden nicht
    await n.evaluate(async () => { await TK.restoreBackup({ birds: [], tasks: [null, 5, { title: 'ohne Datum' }, { id: '../x', title: 'Gut', date: '2026-05-05', birdId: 'fehlt' }] }, 'replace'); }); assert.deepEqual((await state(n)).slice(0, 3), [1, 'Gut', '']);
    // Alles löschen
    await go(p, 'backup'); await p.click('[data-act=wipe]'); await sheet(p, 'Alles löschen'); await p.waitForSelector('text=Noch keine Taube im Kodex'); assert.deepEqual(await p.evaluate(async () => [(await TK.store.all('tasks')).length, TK.state.settings.dash.weightPct]), [0, 8]);
    await p.context().close(); await n.context().close();
  });

  await step('Umstieg von 0.12: vorhandene Datenbank bekommt den neuen Bereich, alles andere bleibt', async () => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE' }); await c.routeWebSocket(/^wss:/, mockRelay); const p = await c.newPage(); p.on('pageerror', (e) => problems.push(e.message)); await p.goto(`${URL_}css/style.css`);
    await p.evaluate(() => new Promise((res, rej) => {
      const r = indexedDB.open('taubenkodex', 3); r.onupgradeneeded = () => { for (const [s, k] of [['birds', 'id'], ['photos', 'id'], ['files', 'id'], ['kv', 'k'], ['groups', 'id'], ['events', 'key']]) r.result.createObjectStore(s, { keyPath: k }); };
      r.onerror = () => rej(r.error); r.onsuccess = () => { const t = r.result.transaction(['birds', 'kv'], 'readwrite'); t.objectStore('birds').put({ id: 'alt', nr: 4, name: 'Altbestand', status: 'pflege', intakeDate: '2024-01-01', tags: [], meds: [{ id: 'm', name: 'Seit Langem', from: '2024-01-01' }], diary: [{ id: 'd', at: '2024-01-02T08:00', weight: 300, droppings: [] }], updatedAt: 1, createdAt: 1 }); t.objectStore('kv').put({ k: 'settings', seeded: true, remindDays: 7, memberName: 'Vorher' }); t.oncomplete = () => { r.result.close(); res(); }; };
    }));
    await p.goto(URL_); await p.waitForSelector('#dash'); assert.equal(await sum(p), '0 von 1 Aufgabe erledigt'); assert(await p.locator('[data-dash=achtung]').isHidden()); // zwei Jahre ohne Eintrag und Häkchen: trotzdem keine Mahnungen
    assert.deepEqual(await p.evaluate(() => [TK.state.settings.memberName, TK.state.settings.remindDays, TK.store.bird('alt').weigh, TK.store.bird('alt').diary[0].weight]), ['Vorher', 7, null, 300]);
    await p.evaluate(() => TK.store.editTask('t', () => ({ title: 'Geht', date: TK.today() }))); await p.reload(); await p.waitForSelector('#dash:has-text("Geht")'); await c.close();
  });

  await step('Gruppen sehen nichts davon, und nichts wird übertragen', async () => {
    const p = await device(); const sent = []; p.on('request', (r) => { if (!r.url().startsWith(URL_) && !/^(data|blob):/.test(r.url())) sent.push(r.url()); }); await p.evaluate(full);
    const text = await p.evaluate(async () => {
      const b = TK.store.bird('s'); await TK.store.saveBird({ ...b, diary: [{ at: '2026-05-04T08:00', weight: 287, note: 'GEHEIMTAGEBUCH' }] }); await TK.store.saveSettings({ memberName: 'Ich', privacy: TK.cleanPrivacy({ level: 'statistik' }) }); const g = await TK.foundGroup('Nord'); const n = TK.store.bird('s');
      return JSON.stringify([TK.shareView(n, TK.cleanPrivacy({ level: 'gruppe' })), TK.anonView(n), TK.shareSets(), await TK.groupFile(TK.state.groups.find((x) => x.id === g.id))]);
    });
    assert.match(text, /anon/); assert.doesNotMatch(text, /GEHEIM|"weigh|gapHours|"dash"|"tasks"/); await p.waitForTimeout(300); assert.deepEqual(sent, []);
    const relayText = [...relays.values()].flatMap((r) => r.log).join(''); assert.doesNotMatch(relayText, /GEHEIM/); await p.context().close();
  });

  await step('Offline: Übersicht, Häkchen und Aufgaben ohne Netz', async () => {
    const p = await device(); await p.evaluate(() => navigator.serviceWorker.ready); await settled(p, async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat().filter((u) => /(tasks|dashboard)\.js$/.test(u)).length === 4);
    await p.reload(); await p.waitForSelector('#dash'); await p.context().setOffline(true); await p.reload(); await p.waitForSelector('#dash .dose'); await p.click('#dash .dose'); await p.waitForSelector('#dash .dose[aria-pressed=true]');
    await p.click('[data-act=task-add]'); await p.fill('#t-title', 'Ohne Netz'); await sheet(p, 'Speichern'); await gone(p); await p.reload(); await p.waitForSelector('#dash:has-text("Ohne Netz")'); assert.equal(await p.locator('#dash .dose[aria-pressed=true]').count(), 1);
    await p.context().setOffline(false); await p.context().close();
  });

  await step('320, 360 und 390 px, hell und dunkel: nichts läuft über, alles groß genug und beschriftet', async () => {
    await Promise.all([[320, 'light'], [320, 'dark'], [360, 'light'], [390, 'dark'], [1280, 'light']].map(async ([width, colorScheme]) => {
      const p = await at('2026-05-06T09:00', async () => {
        await TK.store.saveBird(TK.cleanBird({ id: 'l', nr: 1234, name: 'Donaudampfschifffahrtsgesellschaftskapitänstaube', status: 'pflege', intakeDate: '2026-05-01', diary: [{ at: '2026-05-02T08:00', weight: 300 }, { at: '2026-05-03T08:00', weight: 250 }], weigh: { every: 1, from: '2026-05-02' }, meds: [{ id: 'm', name: 'Mittel', dose: 'laut Praxis', times: 3, from: '2026-05-01', to: '2026-05-07' }], vaccines: [{ against: 'PMV + Rota', date: '2026-04-01', nextDate: '2026-05-04' }] }));
        const T = (id, o) => TK.store.editTask(id, () => ({ title: id, date: '2026-05-06', ...o })); await T('Sammelkotprobenröhrchenbeschriftung', { birdId: 'l', important: true, notes: 'x'.repeat(200) }); await T('Verspätet', { date: '2026-05-01' }); await T('Kommt', { date: '2026-05-08', time: '14:30' });
      }, { viewport: { width, height: 800 }, colorScheme, isMobile: width < 500, hasTouch: width < 500 });
      const check = async (where) => {
        const r = await p.evaluate(() => {
          const box = document.querySelector('dialog') || document.querySelector('#view'); const vis = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'; const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
          const bg = (e) => { for (let x = e; x; x = x.parentElement) { const c = getComputedStyle(x).backgroundColor; if (!/, 0\)|transparent/.test(c)) return c; } return 'rgb(255, 255, 255)'; };
          return {
            wide: document.documentElement.scrollWidth - innerWidth, out: [...box.querySelectorAll('button, a, .flag, .dash-item')].filter(vis).filter((e) => { const q = e.getBoundingClientRect(); return q.right > innerWidth + 1 || q.left < -1; }).map((e) => e.outerHTML.slice(0, 90)),
            small: [...box.querySelectorAll('#dash button, #dash .round, .dash-item button, dialog button')].filter(vis).filter((e) => { const q = e.getBoundingClientRect(); return q.height < 43.5 || q.width < 43.5; }).map((e) => `${e.outerHTML.slice(0, 90)} ${e.getBoundingClientRect().width}x${e.getBoundingClientRect().height}`),
            mute: [...box.querySelectorAll('button, input, select, textarea')].filter(vis).filter((e) => !(e.getAttribute('aria-label') || e.textContent.trim() || e.labels?.length)).map((e) => e.outerHTML.slice(0, 90)),
            pale: [...box.querySelectorAll('.dash b, .dash small, .dash-n, .flag, .dash-sum, .dash-sum span, .alert-line, .dash-day h3')].filter(vis).filter((e) => { const x = lum(getComputedStyle(e).color); const y = lum(bg(e)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) < 4.5; }).map((e) => e.outerHTML.slice(0, 90)),
          };
        });
        assert.deepEqual(r, { wide: 0, out: [], small: [], mute: [], pale: [] }, `${width} ${colorScheme} ${where}`);
      };
      await check('Startseite'); for (const x of ['diary-quick', 'dash-settings', 'task-add', 'task-menu', 'weigh-now', 'weigh-menu', 'alert-hide']) { await p.locator(`[data-act=${x}]`).first().click(); await p.waitForSelector('dialog'); await check(x); await p.keyboard.press('Escape'); await gone(p); }
      await go(p, 'aufgaben'); await check('Aufgaben'); await go(p, 'taube-l'); assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await p.context().close();
    }));
  });

  await step('Tastatur und Vorlesen: Aufklappen, Abhaken und Fokus, die Stelle auf dem Bildschirm bleibt', async () => {
    const p = await at('2026-05-06T09:00', async () => {
      for (let i = 1; i < 8; i++) await TK.store.saveBird(TK.cleanBird({ id: `b${i}`, nr: i, name: `Taube ${i}`, status: 'pflege', intakeDate: '2026-05-01' })); for (let i = 1; i < 7; i++) await TK.store.editTask(`t${i}`, () => ({ title: `Aufgabe ${i}`, date: '2026-05-06' }));
    });
    const active = () => p.evaluate(() => { const e = document.activeElement; return [e.dataset.act, e.dataset.key || e.dataset.task].join(); });
    const head = p.locator('[data-act=dash-toggle][data-key=tasks]'); await head.focus(); await p.keyboard.press('Enter'); assert.equal(await head.getAttribute('aria-expanded'), 'false'); assert(await p.locator('#dash-in-tasks').isHidden()); assert.equal(await active(), 'dash-toggle,tasks'); await p.keyboard.press('Space'); assert(await p.locator('#dash-in-tasks').isVisible());
    assert.equal(await p.locator('[data-group=tasks] .dash-item').count(), 4); await p.click('[data-act=dash-all][data-key=tasks]'); assert.equal(await p.locator('[data-group=tasks] .dash-item').count(), 6);
    // Abhaken verschiebt nichts unter dem Finger, baut die Seite nicht neu auf und behält den Fokus
    await p.evaluate(() => { document.querySelector('#results').dataset.gleich = 'ja'; document.querySelector('[data-task=t3][data-act=task-done]').scrollIntoView({ block: 'center' }); }); const y = () => p.evaluate(() => Math.round(document.querySelector('[data-task=t3][data-act=task-done]').getBoundingClientRect().top)); const y0 = await y();
    await p.locator('[data-task=t3][data-act=task-done]').focus(); await p.keyboard.press('Space'); await p.waitForSelector('[data-task=t3][aria-pressed=true]'); assert(Math.abs(await y() - y0) <= 1); assert.equal(await active(), 'task-done,t3'); assert.equal(await p.getAttribute('#results', 'data-gleich'), 'ja');
    assert.equal(await p.textContent('#dash-live'), '1 von 6 erledigt'); assert.equal(await p.getAttribute('#dash-live', 'role'), 'status');
    await p.locator('[data-task=t2][data-act=task-menu]').focus(); await p.keyboard.press('Enter'); await p.waitForSelector('dialog'); await p.keyboard.press('Escape'); await gone(p); await p.waitForFunction(() => document.activeElement.dataset.task === 't2');
    // Zurück aus dem Steckbrief: gleiche Stelle
    await p.evaluate(() => scrollTo(0, 500)); await p.waitForTimeout(100); await p.evaluate(() => { location.hash = 'taube-b1'; }); await p.waitForSelector('.portrait'); await p.goBack(); await p.waitForSelector('#dash'); await p.waitForFunction(() => Math.abs(scrollY - 500) < 5);
    // Zwei Häkchen kurz nacheinander: Wird das erste gespeichert, während der Finger auf dem zweiten liegt, zählen beide
    await p.evaluate(() => scrollTo(0, 0)); const q = await p.locator('[data-task=t5][data-act=task-done]').boundingBox(); await p.mouse.move(q.x + 20, q.y + 20); await p.mouse.down();
    await p.evaluate(async () => { await TK.store.editTask('t4', (t) => TK.taskSetState(t, '2026-05-06', 'erledigt', '2026-05-06')); await TK.refresh(); }); assert.equal(await p.textContent('#dash-live'), '2 von 6 erledigt'); await p.mouse.up(); await p.waitForSelector('[data-task=t5][aria-pressed=true]');
    // Reihenfolge in den Einstellungen geht ohne Ziehen
    await p.locator('[data-act=dash-settings]').focus(); await p.keyboard.press('Enter'); await p.locator('[data-sec=heute] [data-move="1"]').focus(); await p.keyboard.press('Enter'); assert.equal(await p.evaluate(() => [...document.querySelectorAll('[data-sec]')].map((x) => x.dataset.sec).join()), 'achtung,heute,demnaechst'); assert.equal(await p.evaluate(() => document.activeElement.dataset.move), '1');
    await p.context().close();
  });

  // --- Befunde der Prüfung von 0.13.0 ---
  // Zweiter Tab desselben Geräts
  const tab = async (p, hash = '') => { const q = await p.context().newPage(); q.on('pageerror', (e) => problems.push(e.message)); await q.goto(URL_ + hash); await q.waitForSelector(hash ? '.portrait' : '#dash'); return q; };
  const two = async () => {
    await TK.store.saveBird(TK.cleanBird({ id: 'anna', nr: 1, name: 'Anna', status: 'pflege', intakeDate: '2026-05-01', meds: [{ id: 'm', name: 'Mittel A', dose: 'Plan A', times: 1, from: '2026-05-01' }] })); await TK.store.saveBird(TK.cleanBird({ id: 'bert', nr: 2, name: 'Bert', status: 'pflege', intakeDate: '2026-05-01' }));
    await TK.store.editTask('t', () => ({ title: 'Kontrolle', birdId: 'anna', date: '2026-05-01', unit: 'tag', every: 1, notes: 'Alt', since: '2026-05-06' }));
  };
  const open = async (p, name) => { await p.locator('[data-dash=heute] [data-act=task-menu]').first().click(); await choose(p, name); await p.waitForSelector('#t-title'); };

  await step('Gabe und Aufgabe: angehakt wird nur, was zu sehen war, nach einer Änderung anderswo erst auf Nachfrage', async () => {
    const p = await at('2026-05-06T09:00', two); const q = await tab(p, '#taube-anna'); const given = () => p.evaluate(async () => (await TK.store.get('birds', 'anna')).meds.map((m) => `${m.name} ${m.given.join()}`).join());
    const change = async (name) => { await q.click('[data-act=med-edit]'); await q.fill('#m-name', name); await sheet(q, 'Speichern'); await gone(q); };
    await change('Mittel B'); await p.click('#dash .dose'); await p.waitForSelector('dialog:has-text("inzwischen geändert")'); assert.match(await p.textContent('dialog'), /Anna steht hier jetzt: Mittel B, Plan A, 1× täglich/); assert.match(await p.textContent('#dash .med'), /Mittel B/);
    await sheet(p, 'Abbrechen'); await gone(p); assert.equal(await given(), 'Mittel B '); await change('Mittel C'); await p.click('#dash .dose'); await sheet(p, 'Als gegeben eintragen'); await gone(p); await p.waitForSelector('#dash .dose[aria-pressed=true]'); assert.equal(await given(), 'Mittel C 2026-05-06:0');
    // Unverändertes fragt nicht, zwei Gaben zugleich in zwei Tabs zählen beide, eine beendete Behandlung bucht nichts
    await p.click('#dash .dose'); await p.waitForSelector('#dash .dose[aria-pressed=false]'); await p.evaluate(async () => { await TK.store.editBird('anna', (b) => ({ ...b, meds: b.meds.map((m) => ({ ...m, times: 3 })) })); TK.render(); }); await q.evaluate(async () => { await TK.store.reload(); TK.render(); });
    await Promise.all([p.click('#dash .dose[data-slot="0"]'), q.click('.dose[data-slot="2"]')]); await settled(p, async () => (await TK.store.get('birds', 'anna')).meds[0].given.length === 2); assert.equal(await p.locator('dialog').count(), 0);
    await q.evaluate(() => TK.store.editBird('anna', (b) => ({ ...b, meds: b.meds.map((m) => ({ ...m, to: '2026-05-05' })) }))); await p.click('#dash .dose[data-slot="1"]'); await p.waitForSelector('#toast:has-text("nicht mehr vorgesehen")'); assert.equal(await p.locator('#dash .dose').count(), 0); assert.match(await given(), /:0,2026-05-06:2$/);
    // Aufgabe: anderer Titel, dann neu geplant
    await q.evaluate(() => TK.store.editTask('t', (t) => ({ ...t, title: 'Etwas anderes' }))); await tick(p, 'Kontrolle').click(); await p.waitForSelector('dialog:has-text("„Etwas anderes“, Anna")'); await sheet(p, 'Abbrechen'); await gone(p); assert.deepEqual((await task(p, 'Etwas anderes')).log, {});
    await q.evaluate(() => TK.store.editTask('t', (t) => ({ ...t, date: '2026-05-08' }))); await tick(p, 'Etwas anderes').click(); await p.waitForSelector('#toast:has-text("Diesen Termin gibt es nicht mehr")'); assert.deepEqual((await task(p, 'Etwas anderes')).log, {}); await p.context().close();
  });

  await step('Andere Taube für eine Serie: Erledigtes bleibt bei der bisherigen, auch nach Backup und Löschen', async () => {
    const p = await at('2026-05-06T09:00', two); await tick(p, 'Kontrolle').click(); await p.waitForSelector('.done-btn.on');
    await open(p, 'Ganze Serie ändern'); assert(await p.locator('#t-over').isHidden()); await p.selectOption('#t-bird', 'bert'); assert(await p.locator('#t-over').isVisible()); await p.fill('#t-notes', 'Neu'); await sheet(p, 'Speichern'); await gone(p);
    const rows = async (x) => (await x.locator('[data-group=tasks] .dash-item').evaluateAll((l) => l.map((e) => `${e.innerText.replace(/\s+/g, ' ')}|${e.querySelector('.done-btn').getAttribute('aria-pressed')}`))).map((r) => r.replace(/^.*?(Anna|Bert).*?(Alt|Neu)?\|/, '$1 $2 ')).sort().join(); const want = 'Anna Alt true,Bert Neu false';
    assert.equal(await rows(p), want); await p.reload(); await p.waitForSelector('#dash'); assert.equal(await rows(p), want); assert.equal(await p.evaluate(() => TK.state.tasks.filter((t) => TK.nextOccurrence(t, TK.today())).length), 1);
    await p.evaluate(async () => { const text = await (await TK.makeBackup('')).data.text(); for (const mode of ['replace', 'merge']) await TK.restoreBackup(await TK.readFile(new Blob([text])), mode); await TK.store.reload(); TK.render(); }); assert.equal(await rows(p), want);
    await p.evaluate(async () => { await TK.store.deleteBird('anna'); TK.render(); }); assert.equal(await rows(p), 'Bert Neu false');
    const r = await p.evaluate(() => {
      const v = (t, o) => ({ title: t.title, birdId: t.birdId, date: t.date, time: t.time, notes: t.notes, important: t.important, unit: t.unit, every: t.every, until: t.until, ...o }); const late = (t) => TK.overdueOccurrences(t, '2026-05-13').map((o) => o.key).join();
      // Wöchentlich und überfällig: Das Überfällige geht mit, nichts Erledigtes taucht wieder als offen auf
      const w = TK.cleanTask({ id: 'w', title: 'W', birdId: 'a', date: '2026-04-20', unit: 'woche', every: 1, log: { '2026-04-20': { s: '', to: '2026-04-22', at: 1 }, '2026-04-27': { s: 'erledigt', at: 1 }, '2026-05-04': { s: 'erledigt', at: 1 }, '2026-05-11': { s: 'erledigt', at: 1 } } }); const [o, n] = TK.taskHandOver(w, v(w, { birdId: 'b' }), '2026-05-11', '2026-05-13', 'n').map(TK.cleanTask);
      // Ohne Verlauf zieht die Aufgabe einfach um. Uhrzeit und Notiz des Erledigten bleiben, wie sie waren
      const s = TK.cleanTask({ id: 's', title: 'S', time: '08:00', notes: 'alt', date: '2026-05-11', unit: 'tag', every: 1, log: { '2026-05-11': { s: 'erledigt', at: 1 } } }); const e = TK.cleanTask(TK.taskEditAll(s, v(s, { time: '', notes: 'neu' }), '2026-05-11', '2026-05-13')); const x = TK.taskOccurrence(e, '2026-05-11'); const again = TK.taskOccurrence(TK.taskSetState(e, '2026-05-11', '', '2026-05-13'), '2026-05-11');
      return [late(o), late(n), TK.taskHistory(o).length, TK.taskHistory(n).length, TK.nextOccurrence(o, '2026-05-13'), TK.nextOccurrence(n, '2026-05-13').key, TK.taskHandOver({ ...w, log: {} }, v(w, { birdId: 'b' }), '', '2026-05-13', 'n'), `${x.time} ${x.notes}`, `${again.time}${again.notes}`];
    });
    assert.deepEqual(r, ['', '2026-04-20', 3, 0, null, '2026-05-18', null, '08:00 alt', 'neu']); await p.context().close();
  });

  await step('Älteres Backup zusammenführen: Verschobenes aus einem alten Plan kommt nicht zurück', async () => {
    const p = await at('2026-05-06T09:00', async () => { await TK.store.editTask('t', () => ({ title: 'Prüfen', date: '2026-05-06', unit: 'tag', every: 1 })); });
    const r = await p.evaluate(async () => {
      const [d, m] = ['2026-05-06', '2026-05-07']; const make = async () => (await TK.makeBackup('')).data.text(); const merge = async (t) => { const o = await TK.readFile(new Blob([t])); await TK.restoreBackup(o, 'merge'); return o.tasksChanged; }; const dates = () => TK.taskOccurrences(TK.state.tasks[0], d, m).map((o) => `${o.date.slice(8)}${o.state}`).join();
      await TK.store.editTask('t', (t) => TK.taskMove(TK.taskSetState(t, '2026-05-05', 'erledigt', '2026-05-05'), d, m)); const old = await make(); await new Promise((z) => { setTimeout(z, 5); });
      await TK.store.editTask('t', (t) => TK.taskEditAll(t, { title: t.title, date: d, unit: 'woche', every: 1 }, d, d)); const fresh = await make(); const out = [dates(), await merge(old), dates(), await merge(old), dates()];
      await TK.restoreBackup(await TK.readFile(new Blob([old])), 'replace'); out.push(dates(), await merge(fresh), dates(), await merge(fresh), Object.values(TK.state.tasks[0].log).filter((l) => l.s === 'erledigt').length); return out;
    });
    assert.deepEqual(r, ['06', 0, '06', 0, '06', '07,07', 1, '06', 0, 1]); await p.context().close();
  });

  await step('Zwei Fenster für dieselbe Aufgabe oder Übersicht: nur Geändertes zählt, Widersprüche fragen nach', async () => {
    for (const first of ['p', 'q']) {
      const p = await at('2026-05-06T09:00', two); const q = await tab(p); for (const x of [p, q]) await open(x, 'Ganze Serie ändern'); await p.fill('#t-notes', 'Neu'); await q.fill('#t-time', '11:30'); for (const x of first === 'p' ? [p, q] : [q, p]) { await sheet(x, 'Speichern'); await gone(x); }
      const t = await task(p, 'Kontrolle'); assert.deepEqual([t.notes, t.time, t.unit, t.birdId, t.since], ['Neu', '11:30', 'tag', 'anna', '2026-05-06']);
      for (const x of [p, q]) { await x.evaluate(async () => { await TK.store.reload(); TK.render(); }); await x.click('[data-act=dash-settings]'); } await p.selectOption('#o-ahead', '14'); await p.locator('[data-sec=achtung] [name=open]').uncheck(); await q.fill('#o-pct', '4'); await q.locator('[data-sec=heute] [name=open]').uncheck();
      for (const x of first === 'p' ? [p, q] : [q, p]) { await sheet(x, 'Speichern'); await gone(x); } assert.deepEqual(await p.evaluate(async () => { const { dash: d } = await TK.store.get('kv', 'settings'); return [d.ahead, d.weightPct, [...d.closed].sort().join()]; }), [14, 4, 'achtung,heute']); await p.context().close();
    }
    // Dasselbe Feld verschieden
    const p = await at('2026-05-06T09:00', two); const q = await tab(p); for (const x of [p, q]) await open(x, 'Nur diesen Termin ändern'); await q.fill('#t-title', 'Dort'); await sheet(q, 'Speichern'); await gone(q); await p.fill('#t-title', 'Hier'); await sheet(p, 'Speichern'); await p.waitForSelector('dialog:has-text("auch dort geändert: Titel.")');
    await p.locator('dialog').last().locator('footer').getByRole('button', { name: 'Abbrechen' }).click(); await p.waitForSelector('.form-error:has-text("Noch nicht gespeichert")'); assert.equal(await p.inputValue('#t-title'), 'Hier'); assert.equal((await task(p, 'Kontrolle')).log['2026-05-06'].edit.title, 'Dort'); await sheet(p, 'Speichern'); await sheet(p, 'Meine Eingaben speichern'); await gone(p); assert.equal((await task(p, 'Kontrolle')).log['2026-05-06'].edit.title, 'Hier');
    for (const x of [p, q]) await x.click('[data-act=dash-settings]'); await q.fill('#o-pct', '4'); await sheet(q, 'Speichern'); await gone(q); await p.fill('#o-pct', '6'); await sheet(p, 'Speichern'); await p.waitForSelector('dialog:has-text("auch dort geändert: Prozent.")'); await sheet(p, 'Meine Eingaben speichern'); await gone(p); assert.equal(await p.evaluate(() => TK.state.settings.dash.weightPct), 6); await p.context().close();
  });

  await step('Beispiele entfernen: eigene Aufgaben werden genannt, auch wenn sie erst während der Nachfrage entstehen', async () => {
    const p = await device(); const ids = await p.evaluate(async () => { const [f, k] = ['Frieda', 'Krümel'].map((n) => TK.state.birds.find((b) => b.name === n).id); await TK.store.editTask('k', () => ({ title: 'Transport', birdId: k, date: TK.today() })); TK.render(); return [f, k]; });
    const names = () => p.evaluate(async () => [(await TK.store.all('birds')).map((b) => b.name).sort().join(), (await TK.store.all('tasks')).length]);
    await p.click('[data-act=remove-demo]'); assert.match(await p.textContent('dialog'), /Krümel behalten \(1 Aufgabe\)/); assert.doesNotMatch(await p.textContent('dialog'), /Frieda/); const q = await tab(p); await q.evaluate(async (f) => { await TK.store.editTask('f', () => ({ title: 'Nachfrage', birdId: f, date: TK.today() })); }, ids[0]);
    await sheet(p, 'Entfernen'); await p.waitForSelector('dialog:has-text("Frieda behalten (1 Aufgabe)")'); assert.deepEqual(await names(), ['Frieda,Krümel,Pünktchen', 2]); await p.locator(`dialog [value="${ids[0]}"]`).uncheck(); await sheet(p, 'Entfernen'); await gone(p); await p.waitForSelector('[data-act=remove-demo]', { state: 'detached' }); assert.deepEqual(await names(), ['Krümel', 1]); await p.context().close();
  });

  await step('Serie beenden lässt nichts Überfälliges zurück, wieder Geöffnetes bleibt erreichbar', async () => {
    const r = await a.evaluate(() => ['tag', 'woche'].flatMap((unit) => {
      const t = TK.cleanTask({ id: 'x', title: 'x', date: '2026-04-29', unit, every: 1 }); const day = '2026-05-06'; const e = TK.cleanTask(TK.taskEnd(t, day)); // beide mit Termin genau heute
      const back = TK.cleanTask(TK.taskSetState(TK.taskSetState(t, '2026-04-29', 'erledigt', '2026-04-29'), '2026-04-29', '', day)); const keys = (x, d = day) => TK.overdueOccurrences(x, d).map((o) => o.key.slice(5)).join(); const again = TK.cleanTask(TK.taskSetState(back, '2026-04-29', 'erledigt', day));
      return [keys(e), TK.taskHistory(e).length, keys(e, '2026-06-01'), keys(back).includes('04-29'), keys(back, '2026-06-01').includes('04-29'), keys(again).includes('04-29'), keys(TK.taskEnd(back, day))];
    }));
    assert.deepEqual(r, ['', 0, '', true, true, false, '', '', 0, '', true, true, false, '']);
    const p = await at('2026-05-06T09:00', async () => { await TK.store.editTask('t', () => ({ title: 'Nachsehen', date: '2026-05-01', unit: 'tag', every: 1, log: { '2026-05-05': { s: 'erledigt', on: '2026-05-05', at: 1 } } })); });
    await go(p, 'aufgaben'); await p.click('summary'); await p.click('[data-act=task-menu][data-occ="2026-05-05"]'); await choose(p, 'Wieder öffnen'); await p.waitForSelector('.panel:has(h2:text-is("Überfällig")) [data-occ="2026-05-05"]'); await p.reload(); await p.locator('[data-act=task-done][data-occ="2026-05-05"]').click(); await p.waitForSelector('.panel:has(h2:text-is("Überfällig"))', { state: 'detached' });
    await p.locator('[data-act=task-menu]').first().click(); await choose(p, 'Löschen'); await choose(p, /Serie ab heute beenden/); await p.waitForFunction(() => TK.state.tasks[0].until); await go(p, 'pflege'); assert.equal(await p.locator('[data-group=tasks] [aria-pressed=false], [data-dash=achtung] .dash-item').count(), 0); await p.context().close();
  });

  await step('Wiegen über Mitternacht fragt nach dem Tag, ein selbst gewählter Zeitpunkt gilt', async () => {
    for (const [how, want] of [['neu', '2026-05-07T00:01'], ['alt', '2026-05-06T23:55'], ['selbst', '2026-05-06T22:00']]) {
      const p = await at('2026-05-06T23:55:00', async () => { await TK.store.saveBird(TK.cleanBird({ id: 'w', nr: 1, name: 'Waage', status: 'pflege', intakeDate: '2026-05-01', weigh: { every: 1, from: '2026-05-06' } })); });
      await p.click('[data-act=weigh-now]'); assert.match(await p.textContent('#d-when'), /heute, 06\.05\.2026, 23:55 Uhr/); await p.fill('#d-weight', '285'); if (how === 'selbst') { await p.click('dialog summary'); await p.fill('#d-at', '2026-05-06T22:00'); assert.match(await p.textContent('#d-when'), /22:00/); }
      await p.clock.fastForward(6 * 60000); await sheet(p, 'Speichern');
      if (how !== 'selbst') { await p.waitForSelector('dialog:has-text("Ein neuer Tag hat begonnen")'); if (how === 'neu') { await p.keyboard.press('Escape'); await p.waitForSelector('.form-error:has-text("den Tag wählen")'); await sheet(p, 'Speichern'); } await choose(p, how === 'neu' ? /07\.05\.2026/ : /06\.05\.2026/); }
      await gone(p); assert.equal((await p.evaluate(async () => (await TK.store.get('birds', 'w')).diary.map((e) => e.at).join())).slice(0, how === 'neu' ? 11 : 16), how === 'neu' ? want.slice(0, 11) : want); await p.waitForFunction((n) => new RegExp(`${n} von 1`).test(document.querySelector('.dash-sum').textContent), how === 'neu' ? 1 : 0); await p.context().close();
    }
  });

  await step('Bleibt die Übersicht offen, erscheint ein fehlender Eintrag zur richtigen Zeit, aber nie mitten in einer Eingabe', async () => {
    const p = await at('2026-05-06T11:58:30', async () => { await TK.store.saveBird(TK.cleanBird({ id: 'g', nr: 1, name: 'Lücke', status: 'pflege', intakeDate: '2026-05-01', diary: [{ at: '2026-05-05T12:00', note: 'x' }] })); await TK.store.saveSettings({ dash: TK.cleanDash({ gapHours: 24 }) }); });
    const n = () => p.locator('.alert-line').count(); await p.clock.runFor(30000); assert.equal(await n(), 0); await p.click('[data-act=task-add]'); await p.fill('#t-title', 'Halb'); await p.clock.runFor(120000); assert.equal(await n(), 0); assert.equal(await p.inputValue('#t-title'), 'Halb'); await sheet(p, 'Abbrechen'); await gone(p); await p.clock.runFor(6000); assert.equal(await n(), 1); await p.context().close();
  });

  await step('Backup mit sehr vielen Aufgaben: Was gesichert ist, kommt vollständig zurück', async () => {
    const p = await device(); assert.deepEqual(await p.evaluate(async () => { const out = []; for (const n of [19999, 20001]) { await TK.store.write([['tasks', 'clear'], ...Array.from({ length: n }, (_, i) => ['tasks', 'put', TK.cleanTask({ id: `n${i}`, title: `T${i}`, date: '2026-05-06' })])]); const o = await TK.readFile((await TK.makeBackup('')).data); await TK.restoreBackup(o, 'replace'); out.push(o.tasks.length, (await TK.store.keys('tasks')).length); } return out; }), [19999, 19999, 20001, 20001]); await p.context().close();
  });

  await step('Vorab Erledigtes zählt an dem Tag, an dem es erledigt wurde, und nur dort', async () => {
    const r = await a.evaluate(() => { const f = (o, key, on) => { const t = TK.cleanTask({ id: 'x', title: 'x', ...o, log: { [key]: { s: 'erledigt', on, at: 1 } } }); return ['2026-05-06', '2026-05-07'].map((d) => { const x = TK.dailyTasks([], [t], TK.cleanDash(), d); return `${x.done}/${x.total}`; }).join(' '); }; return [f({ date: '2026-05-07' }, '2026-05-07', '2026-05-06'), f({ date: '2026-05-06', unit: 'tag', every: 1 }, '2026-05-07', '2026-05-06'), f({ date: '2026-05-01' }, '2026-05-01', '2026-05-06')]; });
    assert.deepEqual(r, ['1/1 0/0', '1/2 0/0', '1/1 0/0']);
    const p = await at('2026-05-07T09:00', async () => { await TK.store.editTask('t', () => ({ title: 'Termin', date: '2026-05-07', log: { '2026-05-07': { s: 'erledigt', on: '2026-05-06', at: 1 } } })); }); assert.equal(await sum(p), 'Was heute anstand, ist schon erledigt.'); assert.match(await p.textContent('[data-group=tasks]'), /bereits am 06\.05\.2026 erledigt/); await p.context().close();
  });

  await step('Aufgaben sind auch ohne Tauben und bei ausgeblendetem „Heute“ erreichbar', async () => {
    const p = await at('2026-05-06T09:00'); await p.click('[data-act=task-add]'); await p.fill('#t-title', 'Käfig putzen'); await sheet(p, 'Speichern'); await gone(p); await p.waitForSelector('#dash:has-text("Käfig putzen")'); await p.evaluate(async () => { await TK.store.deleteTask(TK.state.tasks[0].id); await TK.store.saveBird(TK.cleanBird({ id: 'x', nr: 1, name: 'X', intakeDate: '2026-05-01' })); await TK.store.saveSettings({ dash: TK.cleanDash({ hidden: ['heute'] }) }); TK.render(); });
    const links = () => p.locator('a[href="#aufgaben"]').count(); assert.equal(await links(), 0); await p.click('#dash-extra [data-act=task-add]'); await p.fill('#t-title', 'Weit weg'); await p.fill('#t-date', '2032-05-22'); await sheet(p, 'Speichern'); await gone(p); await p.waitForSelector('a[href="#aufgaben"]'); assert.equal(await links(), 1); await p.context().close();
  });

  await step('Gestern vergessene Gaben: Hinweis und Steckbrief führen direkt zum richtigen Tag, danach gilt wieder heute', async () => {
    const p = await at('2026-05-06T09:00', async () => {
      const med = (o) => ({ id: 'm', name: 'Tropfen', times: 2, from: '2026-05-01', ...o });
      for (const b of [{ id: 'v', nr: 1, name: 'Vera', meds: [med({ given: ['2026-05-04:0', '2026-05-04:2', '2026-05-05:0'] })] }, { id: 'e', nr: 2, name: 'Ende', meds: [med({ id: 'n', name: 'Salbe', times: 1, to: '2026-05-05' })] }, { id: 'o', nr: 3, name: 'Neu', meds: [med({ id: 'k', from: '2026-05-06' })] }]) await TK.store.saveBird(TK.cleanBird({ status: 'pflege', intakeDate: '2026-05-01', ...b }));
    });
    const given = (id) => p.evaluate(async (x) => (await TK.store.get('birds', x)).meds[0].given.slice().sort().join(), id); const label = () => p.textContent('.med-day-label'); const link = (n) => p.locator('[data-dash=achtung] .dash-item', { hasText: n }).locator('.alert-do');
    assert.equal(await p.locator('.alert-do').count(), 2); await link('Vera').click(); await p.waitForSelector('.med-day-label:has-text("Gestern")'); assert.match(await label(), /05\.05\.2026/); assert.equal(await p.locator('.med-group').count(), 2);
    await p.click('.dose[data-bird=v][data-slot="2"]'); await p.waitForSelector('.dose[data-bird=v][data-slot="2"][aria-pressed=true]'); assert.equal(await p.locator('dialog').count(), 0); assert.equal(await given('v'), '2026-05-04:0,2026-05-04:2,2026-05-05:0,2026-05-05:2');
    // Neu laden und Zurück vom Steckbrief behalten den Tag, „Medikamente heute“ zeigt immer heute
    await p.reload(); await p.waitForSelector('.med-day-label'); assert.match(await label(), /Gestern/); await p.locator('.med-bird-link', { hasText: 'Vera' }).click(); await p.waitForSelector('.portrait'); await p.goBack(); await p.waitForSelector('.med-day-label'); assert.match(await label(), /Gestern/);
    await p.click('.topbar a'); await p.waitForSelector('#dash'); assert.equal(await p.locator('.alert-do').count(), 1); await p.click('.todo-bar'); await p.waitForSelector('.med-day-label'); assert.match(await label(), /Heute\s*06\.05\.2026/);
    // Schon beendete Behandlung über den Steckbrief, heute bleibt unberührt. Ohne Behandlung am Vortag gibt es den Link nicht
    await go(p, 'taube-e'); await p.click('.med-past'); await p.waitForSelector('.med-day-label:has-text("Gestern")'); await p.click('.dose[data-bird=e]'); await p.waitForSelector('.dose[data-bird=e][aria-pressed=true]'); assert.equal(await given('e'), '2026-05-05:0');
    await p.click('[data-act=med-day][data-dir="1"]'); assert.match(await label(), /Heute/); assert.equal(await p.evaluate(() => location.hash), '#medikamente'); await go(p, 'taube-o'); await p.waitForSelector('.dose'); assert.equal(await p.locator('.med-past').count(), 0);
    // Künftiges oder Ungültiges in der Adresse zeigt heute
    for (const x of ['2026-05-07', '2026-05-06', '2026-02-31']) { await go(p, `medikamente-${x}`); await p.waitForSelector('.med-day-label'); assert.match(await label(), /Heute\s*06\.05\.2026/); }
    await go(p, 'pflege'); assert.equal(await p.locator('.alert-do').count(), 0); await p.context().close();
  });

  await step('Schnelleintrag auf der Startseite: Taube antippen, eintragen, fertig, immer bei der richtigen Taube', async () => {
    const p = await at('2026-05-06T09:00'); assert.equal(await p.locator('[data-act=diary-quick]').count(), 0); // ohne Tauben kein Knopf
    const add = (list) => p.evaluate(async (l) => { for (const b of l) await TK.store.saveBird(TK.cleanBird({ status: 'pflege', intakeDate: '2026-05-01', ...b })); TK.render(); }, list);
    const quick = async () => { await p.click('[data-act=diary-quick]'); await p.waitForSelector('dialog'); }; const pick = (n) => p.locator('dialog [data-pick]', { hasText: n }); const diary = (id) => p.evaluate(async (x) => (await TK.store.get('birds', x)).diary.map((e) => `${e.at} ${e.weight ?? ''} ${e.feeding} ${e.note}`), id);
    // Nur eine Taube da: gleich zum Eintrag. Entlassene stehen nicht zur Wahl
    await add([{ id: 'a', nr: 5, name: 'Anna', diary: [{ at: '2026-05-05T10:00', note: 'x' }] }, { id: 'weg', nr: 1, name: 'Weg', status: 'entlassen', releaseDate: '2026-05-02' }]);
    await quick(); assert.match(await p.textContent('dialog h2'), /^Anna #005: neuer Eintrag$/); await sheet(p, 'Speichern'); await p.waitForSelector('.form-error:has-text("mindestens eine Angabe")'); await sheet(p, 'Abbrechen'); await gone(p); assert.equal((await diary('a')).length, 1);
    // Mehrere: Pflege vor Haustaube, mit letztem Eintrag
    await add([{ id: 'h', nr: 2, name: 'Heimo', status: 'haustaube', homeDate: '2026-05-02' }, { id: 'b', nr: 9, name: 'Bert', weigh: { every: 1, from: '2026-05-06' } }]);
    await quick(); assert.deepEqual((await p.locator('dialog [data-pick]').allInnerTexts()).map(flat), ['Anna #005 Zuletzt gestern', 'Bert #009 Noch kein Eintrag', 'Heimo #002 Noch kein Eintrag']); assert.equal(await p.locator('#d-find').count(), 0);
    await p.keyboard.press('Escape'); await gone(p); await quick(); await pick('Bert').click(); await p.waitForSelector('dialog h2:has-text("Bert #009: neuer Eintrag")'); await p.fill('#d-weight', '285'); await p.locator('dialog .chip', { hasText: 'Handfütterung' }).click(); await p.fill('#d-note', 'munter'); await sheet(p, 'Speichern'); await gone(p);
    await p.waitForSelector('#toast:has-text("Ins Tagebuch von Bert #009 eingetragen")'); assert.deepEqual(await diary('b'), ['2026-05-06T09:00 285 hand munter']); assert.equal((await diary('a')).length, 1); assert.equal((await diary('h')).length, 0); assert.equal(await p.evaluate(() => document.body.dataset.route), 'pflege');
    await p.waitForSelector('.dash-sum:has-text("1 von 1")'); await quick(); assert.match(flat(await pick('Bert').innerText()), /Heute um 09:00 Uhr/); await p.keyboard.press('Escape'); await gone(p); // das Gewicht erledigt auch das Wiegen
    // Während der Auswahl in einem anderen Tab gelöscht
    const q = await tab(p); await quick(); await pick('Heimo').click(); await p.fill('#d-note', 'zu spät'); await q.evaluate(() => TK.store.deleteBird('h')); await sheet(p, 'Speichern'); await p.waitForFunction(() => /\S/.test(document.querySelector('dialog .form-error').textContent)); await sheet(p, 'Abbrechen'); await gone(p);
    assert.equal(await p.evaluate(async () => !!(await TK.store.get('birds', 'h'))), false); await q.close();
    // Viele Tauben: suchen, Eingabetaste nimmt nur einen eindeutigen Treffer
    await add(Array.from({ length: 8 }, (_, i) => ({ id: `v${i}`, nr: 20 + i, name: i ? `Viele ${i}` : '<b>Null</b>' }))); await quick(); await p.fill('#d-find', 'viele'); assert.equal(await p.locator('dialog [data-pick]:visible').count(), 7); await p.press('#d-find', 'Enter'); await p.waitForSelector('.form-error:has-text("eine Taube antippen")');
    await p.fill('#d-find', 'gibtsnicht'); await p.waitForSelector('#d-none:has-text("Keine Taube passt")'); await p.fill('#d-find', '#020'); await p.press('#d-find', 'Enter'); await p.waitForSelector('dialog h2:has-text("<b>Null</b> #020: neuer Eintrag")'); await p.fill('#d-note', 'per Suche'); await sheet(p, 'Speichern'); await gone(p); assert.deepEqual(await diary('v0'), ['2026-05-06T09:00   per Suche']);
    // Auch bei ausgeblendetem „Heute“, aber nicht im Kodex
    await p.evaluate(async () => { await TK.store.saveSettings({ dash: TK.cleanDash({ hidden: ['heute', 'achtung', 'demnaechst'] }) }); TK.render(); }); assert(await p.locator('[data-act=diary-quick]').isVisible()); await go(p, 'kodex'); assert.equal(await p.locator('[data-act=diary-quick]').count(), 0); await p.context().close();
  });

  // --- Befunde der Prüfung von 0.14.0 ---
  const flock = (p, list) => p.evaluate(async (l) => { for (const [nr, name] of l) await TK.store.saveBird(TK.cleanBird({ id: `b${nr}`, nr, name, status: 'pflege', intakeDate: '2026-05-01' })); TK.render(); }, list);
  const written = (p) => p.evaluate(async () => (await TK.store.all('birds')).filter((b) => b.diary.length).map((b) => `${b.nr}:${b.diary.map((e) => e.note || e.weight).join()}`).sort().join(' '));

  await step('Schnelleintrag: Nummern treffen nur genau, gleiche Namen bleiben unterscheidbar', async () => {
    const p = await at('2026-05-06T09:00'); await flock(p, [[5, 'Pia'], [512, 'Pia'], [40, 'Nummer 7'], ...[11, 12, 13, 14, 15, 16].map((n) => [n, `Vogel ${String.fromCharCode(54 + n)}`]), [333, '']]);
    const find = async (q) => { await p.click('[data-act=diary-quick]'); await p.fill('#d-find', q); const seen = await p.locator('dialog [data-pick]:visible').count(); await p.press('#d-find', 'Enter'); await p.waitForFunction(() => document.querySelector('#d-note') || /\S/.test(document.querySelector('dialog .form-error')?.textContent || '')); const t = await p.locator('#d-note').count() ? (await p.innerText('dialog h2')).replace(': neuer Eintrag', '') : ''; await p.locator('dialog [data-close]').first().click(); await gone(p); return `${seen} ${t}`.trim(); };
    const out = []; for (const q of ['#5', '5', '#005', '005', 'pia #5', 'PIA # 512', '#51', '51', '#7', '7', 'pia', 'vogel a', 'taube #333', '333', 'pia #333', '#', '']) out.push(await find(q));
    assert.deepEqual(out, ['3 Pia #005', '3 Pia #005', '1 Pia #005', '1 Pia #005', '2 Pia #005', '1 Pia #512', '1', '1', '0', '1 Nummer 7 #040', '2', '1 Vogel A #011', '1 Taube #333', '1 Taube #333', '0', '10', '10']);
    await p.click('[data-act=diary-quick]'); await p.fill('#d-find', '#5'); await p.press('#d-find', 'Enter'); await p.waitForSelector('dialog h2:has-text("Pia #005: neuer Eintrag")'); await p.fill('#d-note', 'fünf'); await sheet(p, 'Speichern'); await gone(p); await p.waitForSelector('#toast:has-text("Ins Tagebuch von Pia #005 eingetragen")'); assert.equal(await written(p), '5:fünf'); await p.context().close();
  });

  await step('Tagebuch: Wird die Taube während der Eingabe anderswo geändert, fragt die App nach', async () => {
    const p = await at('2026-05-06T09:00'); await flock(p, [[2, 'Anna'], [3, 'Bert']]); const q = await tab(p); const change = (o) => q.evaluate(async (x) => { const b = await TK.store.fresh('b2'); await TK.store.saveBird({ ...b, ...x }); }, o);
    const start = async (note) => { await p.click('[data-act=diary-quick]'); await p.click('[data-pick=b2]'); await p.fill('#d-note', note); };
    await start('eins'); await change({ name: 'Else', nr: 99, status: 'entlassen', releaseDate: '2026-05-06' }); await sheet(p, 'Speichern'); await p.waitForSelector('dialog:has-text("Aus Anna #002 (In Pflege) ist geworden: Else #099 (Entlassen)")');
    await p.locator('dialog').last().locator('footer').getByRole('button', { name: 'Abbrechen' }).click(); await p.waitForSelector('.form-error:has-text("Noch nicht gespeichert")'); assert.equal(await p.inputValue('#d-note'), 'eins'); assert.equal(await written(p), ''); await sheet(p, 'Abbrechen'); await gone(p);
    await p.waitForFunction(() => !/Anna|Else/.test(document.querySelector('#view').textContent)); // die Startseite zeigt jetzt den neuen Stand
    // Bestätigt: gespeichert mit neuem Namen. Unwichtige Änderungen fragen nicht und bleiben erhalten
    await change({ status: 'pflege', releaseDate: '' }); await p.evaluate(async () => { await TK.store.reload(); TK.render(); }); await start('zwei'); await change({ name: 'Anna' }); await sheet(p, 'Speichern'); await sheet(p, 'Fortfahren'); await gone(p); await p.waitForSelector('#toast:has-text("Ins Tagebuch von Anna #099 eingetragen")'); assert.equal(await written(p), '99:zwei');
    await start('drei'); await change({ notes: 'neu' }); await sheet(p, 'Speichern'); await gone(p); assert.equal(await written(p), '99:zwei,drei'); assert.equal(await p.evaluate(async () => (await TK.store.get('birds', 'b2')).notes), 'neu');
    // Dasselbe beim Bearbeiten und Löschen im Steckbrief
    await go(p, 'taube-b2'); await p.locator('[data-act=diary-edit]').first().click(); await change({ nr: 7 }); await p.click('#d-del'); await p.waitForSelector('dialog:has-text("Anna #007")'); await p.locator('dialog').last().locator('footer').getByRole('button', { name: 'Abbrechen' }).click(); await p.waitForSelector('.form-error:has-text("Noch nicht gespeichert")'); assert.equal(await written(p), '7:zwei,drei'); await sheet(p, 'Abbrechen'); await gone(p); await p.context().close();
  });

  await step('Schnelleintrag: anderswo gelöschte Taube verschwindet nach dem Abbrechen, auch beim Wiegen', async () => {
    for (const act of ['diary-quick', 'weigh-now']) {
      const p = await at('2026-05-06T09:00', async () => { await TK.store.saveBird(TK.cleanBird({ id: 'b3', nr: 3, name: 'Bert', status: 'pflege', intakeDate: '2026-05-01', weigh: { every: 1, from: '2026-05-06' } })); }); const q = await tab(p);
      await p.click(`[data-act=${act}]`); await p.fill('#d-weight', '280'); await q.evaluate(() => TK.store.deleteBird('b3')); await sheet(p, 'Speichern'); await p.waitForSelector('.form-error:has-text("gibt es nicht mehr")'); await sheet(p, 'Abbrechen'); await gone(p);
      await p.waitForSelector('[data-act=diary-quick]', { state: 'detached' }); assert.equal(await p.locator('#results .card').count(), 0); assert.equal(await p.evaluate(async () => (await TK.store.all('birds')).length), 0); await p.context().close();
    }
  });

  await step('Lange Namen laufen bei 320 px weder in Fenstern noch in Meldungen über', async () => {
    const p = await at('2026-05-06T09:00', async () => { await TK.store.saveBird(TK.cleanBird({ id: 'l', nr: 1, name: 'Donaudampfschifffahrtsgesellschaftskapitänstaube', status: 'pflege', intakeDate: '2026-05-01', weigh: { every: 1, from: '2026-05-06' } })); }); await p.setViewportSize({ width: 320, height: 800 }); const fits = async (s) => assert(await p.locator(s).evaluate((el) => el.scrollWidth <= el.clientWidth + 1), s);
    await p.click('[data-act=weigh-menu]'); await fits('dialog h2'); await p.keyboard.press('Escape'); await gone(p); await p.click('[data-act=diary-quick]'); await fits('dialog h2'); await fits('dialog .sheet-body'); await p.fill('#d-note', 'x');
    const q = await tab(p); await q.evaluate(async () => { const b = await TK.store.fresh('l'); await TK.store.saveBird({ ...b, nr: 2 }); }); await sheet(p, 'Speichern'); await p.waitForSelector('dialog:has-text("ist geworden")'); await fits('dialog:last-of-type .sheet-body'); await sheet(p, 'Fortfahren'); await gone(p); await p.waitForSelector('#toast:has-text("eingetragen")'); await fits('#toast'); await p.context().close();
  });
  // --- Befunde der Prüfung von 0.14.1 ---
  const top = async (p, name) => { await p.waitForFunction(() => document.querySelectorAll('dialog').length === 2); await p.locator('dialog').last().locator('footer').getByRole('button', { name }).click(); };

  await step('Tagebuch: Zwei Tabs am selben Eintrag, nichts geht verloren, Gelöschtes kommt nie ungefragt zurück', async () => {
    const p = await at('2026-05-06T09:00', async () => { await TK.store.saveBird(TK.cleanBird({ id: 'z', nr: 1, name: 'Zwei', status: 'pflege', intakeDate: '2026-05-01', diary: [{ id: 'e', at: '2026-05-05T08:00', weight: 280, food: 'Brei', note: 'Zeile 1\nZeile 2' }, { id: 'x', at: '2026-05-04T08:00', note: 'bleibt' }] })); });
    const q = await tab(p); await go(p, 'taube-z');
    const other = (o) => q.evaluate(async (x) => { const b = await TK.store.fresh('z'); await TK.store.saveBird({ ...b, diary: x ? b.diary.map((e) => (e.id === 'e' ? { ...e, ...x } : e)) : b.diary.filter((e) => e.id !== 'e') }); }, o);
    const get = () => q.evaluate(async () => { const { diary } = await TK.store.get('birds', 'z'); if (!diary.some((e) => e.id === 'x')) throw new Error('anderer Eintrag fehlt'); const e = diary.find((x) => x.id === 'e'); return e ? [e.at.slice(8), e.weight, e.food, e.note] : diary.length; });
    const edit = () => p.click('[data-act=diary-edit][data-entry=e]');
    // Verschiedene Felder: beides bleibt, ohne Nachfrage
    await edit(); await other({ weight: 305 }); await p.fill('#d-note', 'neu'); await sheet(p, 'Speichern'); await gone(p); assert.deepEqual(await get(), ['05T08:00', 305, 'Brei', 'neu']); await p.waitForSelector('.diary:has-text("305 g")');
    // Nichts geändert und trotzdem gespeichert: der neuere Stand bleibt
    await edit(); await other({ weight: 306, at: '2026-05-05T10:00' }); await sheet(p, 'Speichern'); await gone(p); assert.deepEqual(await get(), ['05T10:00', 306, 'Brei', 'neu']);
    // Dasselbe Feld: nachfragen. Abbrechen behält Eingabe und fremden Stand, auch eine weitere Änderung während der Rückfrage zählt
    await edit(); await other({ weight: 310 }); await p.fill('#d-weight', '290'); await sheet(p, 'Speichern'); await p.waitForSelector('dialog:has-text("auch dort geändert: Gewicht.")'); await top(p, 'Abbrechen'); await p.waitForSelector('.form-error:has-text("Noch nicht gespeichert")'); assert.equal(await p.inputValue('#d-weight'), '290'); assert.equal((await get())[1], 310);
    await sheet(p, 'Speichern'); await p.waitForSelector('dialog:has-text("auch dort geändert: Gewicht.")'); await other({ weight: 311, food: 'Körner' }); await top(p, 'Meine Eingaben speichern'); await p.waitForFunction(() => document.querySelectorAll('dialog').length === 2); assert.equal((await get())[1], 311); await top(p, 'Meine Eingaben speichern'); await gone(p); assert.deepEqual(await get(), ['05T10:00', 290, 'Körner', 'neu']);
    // Zusammen wäre der Eintrag leer
    await other({ food: '', note: 'nur das' }); await p.evaluate(async () => { await TK.store.reload(); TK.render(); }); await edit(); await other({ weight: null }); await p.fill('#d-note', ''); await sheet(p, 'Speichern'); await p.waitForSelector('.form-error:has-text("mindestens eine Angabe")'); assert.equal((await get())[3], 'nur das'); await sheet(p, 'Abbrechen'); await gone(p);
    // Löschen, was inzwischen anders aussieht
    await edit(); await other({ weight: 320 }); await p.click('#d-del'); await p.waitForSelector('dialog:has-text("Hier steht jetzt: 05.05.2026, 10:00 Uhr, 320 g, nur das.")'); await top(p, 'Abbrechen'); await p.waitForSelector('.form-error:has-text("Noch nicht gelöscht")'); assert.equal((await get())[1], 320); await p.click('#d-del'); await top(p, 'Löschen'); await gone(p); assert.equal(await get(), 1);
    // Anderswo gelöscht: Speichern bringt den Eintrag nur nach einem Ja zurück, Löschen ist dann einfach erledigt
    const back = () => p.evaluate(async () => { const b = await TK.store.fresh('z'); await TK.store.saveBird({ ...b, diary: [...b.diary.filter((e) => e.id !== 'e'), TK.cleanEntry({ id: 'e', at: '2026-05-05T08:00', weight: 280 })] }); TK.render(); });
    await back(); await edit(); await other(null); await p.fill('#d-note', 'mehr'); await sheet(p, 'Speichern'); await p.waitForSelector('dialog:has-text("Der Eintrag wurde inzwischen gelöscht")'); await top(p, 'Abbrechen'); await p.waitForSelector('.form-error:has-text("Noch nicht gespeichert")'); assert.equal(await get(), 1); await sheet(p, 'Speichern'); await top(p, 'Wieder eintragen'); await gone(p); assert.deepEqual(await get(), ['05T08:00', 280, '', 'mehr']);
    await edit(); await other(null); await p.click('#d-del'); await gone(p); await p.waitForSelector('#toast:has-text("Eintrag gelöscht")'); assert.equal(await get(), 1); await p.waitForSelector('[data-entry=e]', { state: 'detached' }); await p.context().close();
  });

  await step('Startseite: Karten zeigen den neuen Stand, wenn sich während der Eingabe etwas geändert hat', async () => {
    const p = await at('2026-05-06T09:00'); await flock(p, [[2, 'Anna'], [3, 'Bert']]); const q = await tab(p); const change = (o) => q.evaluate(async (x) => { const b = await TK.store.fresh('b2'); await TK.store.saveBird({ ...b, ...x }); }, o); const card = async () => flat(await p.textContent('#results .card[href="#taube-b2"]')); // innerText wäre bei content-visibility kurz leer
    const start = async () => { await p.click('[data-act=diary-quick]'); await p.click('[data-pick=b2]'); await p.fill('#d-note', 'x'); };
    await start(); await change({ name: 'Else', nr: 99 }); await sheet(p, 'Speichern'); await top(p, 'Fortfahren'); await gone(p); await p.waitForSelector('#results .card:has-text("Else")'); assert.match(await card(), /#099.*Else/);
    await start(); await change({ name: 'Frida', nr: 98 }); await sheet(p, 'Speichern'); await top(p, 'Abbrechen'); await p.waitForSelector('.form-error:has-text("Noch nicht")'); await sheet(p, 'Abbrechen'); await gone(p); await p.waitForSelector('#results .card:has-text("Frida")'); assert.match(await card(), /#098.*Frida/);
    await start(); await change({ name: 'Gerda', area: 'Westend' }); await sheet(p, 'Abbrechen'); await gone(p); await p.waitForSelector('#results .card:has-text("Gerda")'); assert.match(await card(), /Westend/);
    // Ohne Änderung an den Karten bleiben sie stehen, statt neu gezeichnet zu werden
    await p.evaluate(() => { document.querySelector('#results .card').dataset.alt = '1'; }); await start(); await sheet(p, 'Speichern'); await gone(p); await p.waitForSelector('#toast:has-text("Ins Tagebuch von Gerda")'); assert.equal(await p.locator('#results .card[data-alt]').count(), 1); await p.context().close();
  });

  await step('Direkt abgebrochen: Eine anderswo gelöschte Taube verschwindet, ohne auf eine andere Seite zu springen', async () => {
    const start = async (list) => { const p = await at('2026-05-06T09:00'); await flock(p, list); await p.evaluate(async () => { const b = await TK.store.fresh('b3'); await TK.store.saveBird({ ...b, weigh: { every: 1, from: '2026-05-06' } }); TK.render(); }); return [p, await tab(p)]; };
    for (const act of ['diary-quick', 'weigh-now']) {
      const [p, q] = await start([[3, 'Bert']]); await p.click(`[data-act=${act}]`); await p.waitForSelector('dialog'); await q.evaluate(() => TK.store.deleteBird('b3')); await sheet(p, 'Abbrechen'); await gone(p);
      await p.waitForSelector('[data-act=diary-quick]', { state: 'detached' }); assert.equal(await p.locator('#results .card').count(), 0); await p.context().close();
    }
    // Schon in der Auswahl: abbrechen oder genau die gelöschte antippen
    const [p, q] = await start([[3, 'Bert'], [4, 'Cleo'], [5, 'Dora']]);
    await p.click('[data-act=diary-quick]'); await q.evaluate(() => TK.store.deleteBird('b3')); await p.locator('dialog [data-close]').first().click(); await gone(p); await p.waitForFunction(() => document.querySelectorAll('#results .card').length === 2);
    await p.click('[data-act=diary-quick]'); await q.evaluate(() => TK.store.deleteBird('b4')); await p.click('[data-pick=b4]'); await p.waitForSelector('#toast:has-text("Diese Taube gibt es nicht mehr")'); assert.equal(await p.locator('dialog').count(), 0); assert.equal(await p.locator('#results .card').count(), 1);
    // Wer mit offenem Fenster weitergeht, bleibt auf der neuen Seite
    await p.click('[data-act=diary-quick]'); await p.waitForSelector('dialog'); await q.evaluate(() => TK.store.deleteBird('b5')); await go(p, 'neu'); await p.fill('#f-name', 'Neue'); await p.waitForTimeout(300); assert.equal(await p.inputValue('#f-name'), 'Neue'); await p.evaluate(() => { TK.dirty = false; }); await p.context().close();
  });
  // --- 0.14.3: Mittel, Impfungen und Dateien in zwei Tabs ---
  const pair = async () => {
    const p = await at('2026-05-06T09:00', async () => {
      await TK.store.saveBird(TK.cleanBird({ id: 'z', nr: 1, name: 'Zwei', status: 'pflege', intakeDate: '2026-05-01', meds: [{ id: 'm', name: 'Mittel A', dose: 'Plan A', times: 2, from: '2026-05-01', given: ['2026-05-05:0'] }, { id: 'm2', name: 'Anderes' }], vaccines: [{ id: 'v', against: 'PMV', date: '2026-05-01', nextDate: '2026-05-22', nextKind: 'zweit', batch: 'C1' }] }));
      await TK.store.addFile('z', { id: 'f', name: 'Labor', type: 'text/plain', size: 3, kind: 'befund', date: '2026-05-02', notes: 'alt' }, new Blob(['abc'], { type: 'text/plain' }));
    });
    const q = await tab(p); await go(p, 'taube-z');
    // ändert oder löscht (null) einen Eintrag im zweiten Tab
    const other = (key, id, o) => q.evaluate(async ([k, i, x]) => { if (!x && k === 'files') { await TK.store.deleteFile('z', i); return; } const b = await TK.store.fresh('z'); await TK.store.saveBird({ ...b, [k]: x ? b[k].map((e) => (e.id === i ? { ...e, ...x } : e)) : b[k].filter((e) => e.id !== i) }); }, [key, id, o]);
    const get = (key, id, ...f) => q.evaluate(async ([k, i, l]) => { const e = (await TK.store.get('birds', 'z'))[k].find((x) => x.id === i); return e ? l.map((n) => e[n]) : null; }, [key, id, f]);
    return { p, q, other, get };
  };

  await step('Mittel, Impfung, Datei: Zwei Tabs am selben Eintrag, beide Änderungen bleiben, Widersprüche fragen nach', async () => {
    const { p, other, get } = await pair();
    for (const [key, id, act, field, there, mine, label, del, brief] of [
      ['meds', 'm', '[data-act=med-edit][data-med=m]', '#m-notes', { to: '2026-05-20' }, 'to', '#m-to', '#m-del', 'Mittel A, Plan A, 2× täglich, 01.05.2026 bis 20.05.2026, hier'],
      ['vaccines', 'v', '[data-act=vac-edit]', '#v-notes', { batch: 'C2' }, 'batch', '#v-batch', '#v-del', 'PMV, geimpft am 01.05.2026, Zweitimpfung am 22.05.2026, Charge C2, hier'],
      ['files', 'f', '[data-act=file-edit]', '#doc-notes', { name: 'Labor 2' }, 'name', '#doc-name', '#doc-del', '„Labor 2“, Laborbefund, 02.05.2026, hier'],
    ]) {
      const v = Object.values(there)[0]; const [next, own] = key === 'meds' ? ['2026-05-21', '2026-05-30'] : key === 'files' ? ['Labor 4', 'Labor 9'] : ['C4', 'C9']; const get2 = () => get(key, id, mine, 'notes');
      // Verschiedene Angaben: beide bleiben
      await p.click(act); await other(key, id, there); await p.fill(field, 'hier'); await sheet(p, 'Speichern'); await gone(p); assert.deepEqual(await get2(), [v, 'hier'], key);
      // Dieselbe Angabe: nachfragen, Abbrechen behält beides
      await p.click(act); await other(key, id, { [mine]: next }); await p.fill(label, own); await sheet(p, 'Speichern'); await p.waitForSelector('dialog:has-text("auch dort geändert")'); await top(p, 'Abbrechen'); await p.waitForSelector('.form-error:has-text("Noch nicht gespeichert")'); assert.equal(await p.inputValue(label), own); assert.deepEqual(await get2(), [next, 'hier'], key);
      // Abbrechen zeigt danach den neuen Stand
      await sheet(p, 'Abbrechen'); await gone(p); await p.waitForFunction((t) => document.querySelector('#view').textContent.includes(t), key === 'meds' ? '21.05.2026' : next);
      // Löschen, was inzwischen anders aussieht
      await p.click(act); await other(key, id, { [mine]: v }); await p.click(del); await p.waitForSelector(`dialog:has-text("Hier steht jetzt: ${brief}. Trotzdem löschen?")`); await top(p, 'Abbrechen'); await p.waitForSelector('.form-error:has-text("Noch nicht gelöscht")'); assert(await get2(), key); await sheet(p, 'Abbrechen'); await gone(p);
      await p.click(act); await p.click(del); await gone(p); assert.equal(await get2(), null, key); // unverändert: keine Nachfrage
    }
    await p.context().close();
  });

  await step('Mittel, Impfung, Datei: anderswo Gelöschtes kommt nie ungefragt zurück', async () => {
    const { p, q, other, get } = await pair();
    await p.click('[data-act=med-edit][data-med=m]'); await other('meds', 'm', null); await p.fill('#m-notes', 'mehr'); await sheet(p, 'Speichern'); await p.waitForSelector('dialog:has-text("Das Mittel wurde inzwischen gelöscht")'); await top(p, 'Abbrechen'); await p.waitForSelector('.form-error:has-text("Noch nicht gespeichert")'); assert.equal(await get('meds', 'm'), null);
    await sheet(p, 'Speichern'); await top(p, 'Wieder eintragen'); await gone(p); assert.deepEqual(await get('meds', 'm', 'name', 'dose', 'notes', 'given'), ['Mittel A', 'Plan A', 'mehr', ['2026-05-05:0']]); assert.deepEqual(await get('meds', 'm2', 'name'), ['Anderes']);
    await p.click('[data-act=vac-edit]'); await other('vaccines', 'v', null); await sheet(p, 'Speichern'); await p.waitForSelector('dialog:has-text("Die Impfung wurde inzwischen gelöscht")'); await top(p, 'Abbrechen'); await p.waitForSelector('.form-error:has-text("Noch nicht")'); await sheet(p, 'Abbrechen'); await gone(p); assert.equal(await get('vaccines', 'v'), null); await p.waitForSelector('[data-act=vac-edit]', { state: 'detached' });
    // Der Inhalt einer Datei ist mit gelöscht: Das sagt die App, statt „gespeichert“ zu melden
    await p.click('[data-act=file-edit]'); await other('files', 'f', null); await p.fill('#doc-name', 'Neu'); await sheet(p, 'Speichern'); await p.waitForSelector('.form-error:has-text("Diese Datei gibt es nicht mehr")'); await sheet(p, 'Abbrechen'); await gone(p); await p.waitForSelector('[data-act=file-edit]', { state: 'detached' });
    // Umbenannte Taube: wie im Tagebuch erst nachfragen
    await p.click('[data-act=med-add]'); await p.fill('#m-name', 'Neues'); await q.evaluate(async () => { await TK.store.saveBird({ ...await TK.store.fresh('z'), name: 'Drei' }); }); await sheet(p, 'Speichern'); await p.waitForSelector('dialog:has-text("Aus Zwei #001 (In Pflege) ist geworden: Drei #001")'); await top(p, 'Fortfahren'); await gone(p); assert.equal(await q.evaluate(async () => (await TK.store.get('birds', 'z')).meds.length), 3);
    await p.context().close();
  });

  await step('Was zusammengehört, wird nie gemischt: Mittel und Dosierung, Impftermin und Art, Beginn und Ende', async () => {
    const { p, other, get } = await pair(); const med = () => get('meds', 'm', 'name', 'dose', 'times', 'given');
    // Hier anderes Mittel, dort andere Dosierung: Die Mischung hätte niemand eingetragen
    await p.click('[data-act=med-edit][data-med=m]'); await other('meds', 'm', { dose: 'Plan B', times: 3, given: ['2026-05-05:0', '2026-05-06:0'] }); await p.fill('#m-name', 'Mittel C'); await sheet(p, 'Speichern'); await p.waitForSelector('dialog:has-text("Mittel und Dosierung (dort jetzt: Mittel A, Plan B, 3× täglich)")'); await top(p, 'Abbrechen'); await p.waitForSelector('.form-error:has-text("Noch nicht")'); assert.deepEqual(await med(), ['Mittel A', 'Plan B', 3, ['2026-05-05:0', '2026-05-06:0']]);
    await sheet(p, 'Speichern'); await top(p, 'Meine Eingaben speichern'); await gone(p); assert.deepEqual(await med(), ['Mittel C', 'Plan A', 2, ['2026-05-05:0', '2026-05-06:0']]); // abgehakte Gaben bleiben
    // Nur anderswo abgehakt: keine Nachfrage
    await p.click('[data-act=med-edit][data-med=m]'); await other('meds', 'm', { given: ['2026-05-06:2'] }); await p.fill('#m-dose', 'Plan D'); await sheet(p, 'Speichern'); await gone(p); assert.deepEqual(await med(), ['Mittel C', 'Plan D', 2, ['2026-05-06:2']]);
    // Zusammen läge das Ende vor dem Beginn
    await p.click('[data-act=med-edit][data-med=m]'); await other('meds', 'm', { from: '2026-05-10' }); await p.fill('#m-to', '2026-05-08'); await sheet(p, 'Speichern'); await p.waitForSelector('.form-error:has-text("Das Enddatum liegt vor dem Beginn")'); assert.deepEqual(await get('meds', 'm', 'from', 'to'), ['2026-05-10', '']); await sheet(p, 'Abbrechen'); await gone(p);
    // Impfung: Termin dort gelöscht, hier verschoben. Die Art bleibt, was hier zu sehen war
    const vac = () => get('vaccines', 'v', 'date', 'nextDate', 'nextKind');
    await p.click('[data-act=vac-edit]'); await other('vaccines', 'v', { nextDate: '', nextKind: '' }); await p.fill('#v-next', '2026-05-29'); await sheet(p, 'Speichern'); await p.waitForSelector('dialog:has-text("auch dort geändert: Nächster Termin.")'); await top(p, 'Meine Eingaben speichern'); await gone(p); assert.deepEqual(await vac(), ['2026-05-01', '2026-05-29', 'zweit']);
    await p.click('[data-act=vac-edit]'); await other('vaccines', 'v', { nextDate: '2026-05-03' }); await p.fill('#v-date', '2026-05-05'); await sheet(p, 'Speichern'); await p.waitForSelector('.form-error:has-text("liegt vor dem Impfdatum")'); assert.deepEqual(await vac(), ['2026-05-01', '2026-05-03', 'zweit']); await p.context().close();
  });

  await step('Formular „Taube bearbeiten“: geänderte Mittel überschreiben nicht, was ein anderer Tab geändert hat', async () => {
    const { p, other, get } = await pair(); const save = () => p.click('.savebar .btn'); const med = () => get('meds', 'm', 'name', 'dose', 'notes');
    const edit = async (sel, text) => { await go(p, 'bearbeiten-z'); await p.click('[data-act=form-med][data-med=m]'); if (sel) await p.fill(sel, text); else await p.click('#m-del'); if (sel) await sheet(p, 'Speichern'); await gone(p); };
    await edit('#m-notes', 'hier'); await other('meds', 'm', { dose: 'Plan B' }); await save(); await p.waitForSelector('.portrait'); assert.deepEqual(await med(), ['Mittel A', 'Plan B', 'hier']);
    await edit('#m-dose', 'Plan C'); await other('meds', 'm', { dose: 'Plan D' }); await save(); await p.waitForSelector('dialog:has-text("„Mittel A“: Mittel und Dosierung (dort jetzt: Mittel A, Plan D, 2× täglich)")'); await sheet(p, 'Abbrechen'); await gone(p); assert.deepEqual(await med(), ['Mittel A', 'Plan D', 'hier']);
    await save(); await sheet(p, 'Meine Eingaben speichern'); await p.waitForSelector('.portrait'); assert.deepEqual(await med(), ['Mittel A', 'Plan C', 'hier']);
    // Hier gelöscht, dort geändert, und umgekehrt
    await edit(); await other('meds', 'm', { dose: 'Plan E' }); await save(); await p.waitForSelector('dialog:has-text("Plan E, 2× täglich")'); await sheet(p, 'Abbrechen'); await gone(p); assert.equal((await med())[1], 'Plan E'); await p.evaluate(() => { TK.dirty = false; });
    await go(p, 'taube-z'); await edit('#m-dose', 'Plan F'); await other('meds', 'm', null); await save(); await p.waitForSelector('dialog:has-text("„Mittel A“ (dort gelöscht)")'); await sheet(p, 'Abbrechen'); await gone(p); assert.equal(await med(), null);
    await save(); await sheet(p, 'Meine Eingaben speichern'); await p.waitForSelector('.portrait'); assert.deepEqual(await med(), ['Mittel A', 'Plan F', 'hier']); assert.deepEqual(await get('meds', 'm', 'given'), [['2026-05-05:0']]);
    // Neu angelegt, geändert und wieder gelöscht, alles vor dem Speichern
    await go(p, 'bearbeiten-z'); await p.click('#med-new'); await p.fill('#m-name', 'Kurz'); await sheet(p, 'Speichern'); await gone(p); await p.locator('[data-act=form-med]').last().click(); await p.fill('#m-dose', 'x'); await sheet(p, 'Speichern'); await gone(p); await p.locator('[data-act=form-med]').last().click(); await p.click('#m-del'); await gone(p); await save(); await p.waitForSelector('.portrait'); assert.equal(await p.evaluate(() => TK.store.bird('z').meds.length), 2); await p.context().close();
  });
  } else if (PART === 'schutz') {
  // Zwei Tabs desselben Geräts
  const twoTabs = async (opts) => {
    const p = await device(opts); const q = await p.context().newPage();
    q.on('pageerror', (e) => problems.push(e.message)); await q.goto(URL_); await q.waitForSelector('.hero'); return [p, q];
  };
  const pick = (p, sel) => p.locator(sel).evaluate((x) => x.click());

  await step('Unvollständiges Backup: fragt vorher, löscht nichts Gutes, das vollständige ergänzt den Rest', async () => {
    const p = await device();
    const [full, part] = await p.evaluate(async () => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 60; cv.getContext('2d').fillRect(5, 5, 30, 30); const img = await new Promise((z) => { cv.toBlob(z, 'image/jpeg'); });
      await TK.store.removeDemo(); await TK.store.saveBird(TK.cleanBird({ id: 'l', nr: 1, name: 'Lücke' }), { full: img, thumb: img });
      const b = new Blob(['hallo'], { type: 'text/plain' }); await TK.store.addFile('l', { id: 'f', name: 'Labor', type: b.type, size: b.size }, b);
      const old = await (await TK.makeBackup('')).data.text(); window.alt = old;
      await new Promise((z) => { setTimeout(z, 5); }); await TK.store.saveBird({ ...TK.store.bird('l'), notes: 'neuer' });
      const text = await (await TK.makeBackup('')).data.text(); return [text, text.split('\n')[0]];
    });
    const files = path.join(tmp, 'voll.json'); const cut = path.join(tmp, 'halb.json'); fs.writeFileSync(files, full); fs.writeFileSync(cut, part);
    const now = () => p.evaluate(async () => { const b = TK.store.bird('l'); const f = b?.files[0]; return [b?.notes, b?.photoId ? !!(await TK.store.get('photos', b.photoId)) : null, f ? await (await TK.store.get('files', f.id))?.blob.text() ?? null : null, (await TK.store.all('files')).length, (await TK.store.all('photos')).length]; });
    const load = async (file, mode) => { await go(p, 'backup'); await upload(p, () => p.click('[data-act=import]'), file); await p.waitForSelector('dialog:has-text("Backup einspielen")'); if (mode) await pick(p, '[name=mode][value=replace]'); await sheet(p, 'Einspielen'); };
    // Ersetzen: Abbrechen lässt alles, wie es war
    await load(cut, 'replace'); await p.waitForSelector('dialog:has-text("Das Backup ist unvollständig")'); assert.match(await p.textContent('dialog[open]:last-of-type'), /ein Foto fehlt und eine Datei fehlt[\s\S]*wird trotzdem alles auf diesem Gerät gelöscht/);
    await p.locator('dialog:has-text("Das Backup ist unvollständig") footer').getByRole('button', { name: 'Abbrechen' }).click(); await gone(p); await p.waitForSelector('#toast:has-text("Nicht eingespielt")'); assert.deepEqual(await now(), ['neuer', true, 'hallo', 1, 1]);
    // Auch wenn die Datei hier wegen eines früheren Einspielens (bis 0.12.0) eine andere ID hat, bleibt sie erhalten
    await p.evaluate(async () => { await TK.restoreBackup(await TK.readFile(new Blob([window.alt])), 'replace'); const b = TK.store.bird('l'); const f = b.files[0]; const { blob } = await TK.store.get('files', f.id);
      await TK.store.write([['files', 'delete', f.id], ['files', 'put', { id: 'andere', blob }], ['birds', 'put', { ...b, files: [{ ...f, id: 'andere' }] }]]); });
    await load(cut); await p.waitForSelector('dialog:has-text("bleiben erhalten")'); await sheet(p, 'Trotzdem einspielen'); await gone(p); await p.waitForSelector('#toast:has-text("Übernommen, aber")'); assert.deepEqual(await now(), ['neuer', true, 'hallo', 1, 1]);
    // Neues Gerät: erst halb, dann vollständig. Danach ist alles da, ein drittes Mal ändert nichts
    await p.evaluate(() => TK.store.deleteBird('l'));
    await load(cut); await sheet(p, 'Trotzdem einspielen'); await gone(p); await p.waitForSelector('#toast:has-text("Übernommen, aber")'); assert.deepEqual(await now(), ['neuer', false, null, 0, 0]);
    await load(files); await gone(p); await p.waitForSelector('#toast:has-text("1 Taube übernommen")'); assert.deepEqual(await now(), ['neuer', true, 'hallo', 1, 1]);
    await load(files); await gone(p); await p.waitForSelector('#toast:has-text("schon auf dem neuesten Stand")');
    // Auch wer nach dem halben Einspielen weiterschreibt, bekommt den Rest noch. Ein verlorenes Foto lässt sich entfernen
    await p.evaluate(() => TK.store.deleteBird('l')); await load(cut); await sheet(p, 'Trotzdem einspielen'); await gone(p); await p.evaluate(async () => { await TK.store.saveBird({ ...await TK.store.fresh('l'), notes: 'weiter' }); });
    await go(p, 'bearbeiten-l'); assert(await p.locator('#photo-del').isVisible()); await p.click('#photo-del'); assert(await p.locator('#photo-del').isHidden()); await p.evaluate(() => { TK.dirty = false; });
    await load(files); await gone(p); await p.waitForSelector('#toast:has-text("1 Taube übernommen")'); assert.deepEqual(await now(), ['weiter', true, 'hallo', 1, 1]);
    await p.evaluate(() => TK.store.deleteBird('l')); await load(files); await gone(p); await p.waitForSelector('#toast:has-text("1 Taube übernommen")');
    // Schaden aus 0.12.0: gleicher Stand, aber Foto und Datei weg. Und: neuerer Stand, nur der Inhalt fehlt
    const again = (f) => p.evaluate(async ([t]) => TK.restoreBackup(await TK.readFile(new Blob([t])), 'merge'), [f]);
    await p.evaluate(async () => { const b = TK.store.bird('l'); await TK.store.write([['photos', 'clear'], ['files', 'clear'], ['birds', 'put', { ...b, photoId: null, files: [] }]]); await TK.store.reload(); });
    assert.equal(await again(full), 1); assert.deepEqual(await now(), ['neuer', true, 'hallo', 1, 1]);
    await p.evaluate(async () => { await TK.store.saveBird({ ...TK.store.bird('l'), notes: 'noch neuer' }); await TK.store.write([['files', 'clear']]); });
    assert.equal(await again(full), 1); assert.deepEqual(await now(), ['noch neuer', true, 'hallo', 1, 1]);
    // Bewusst gelöschte Dateien bringt ein älteres Backup nicht zurück
    await p.evaluate(() => TK.store.deleteFile('l', TK.store.bird('l').files[0].id)); assert.equal(await again(full), 0); assert.equal((await now())[3], 0);
    // Trägt ein fremdes Backup dieselbe Datei-ID bei einer anderen Taube, überschreibt es sie nicht
    await p.evaluate(async () => { for (const [i, t] of [['x', 'eins'], ['y', 'zwei']]) { const d = TK.toB64(new TextEncoder().encode(t)); await TK.restoreBackup({ birds: [{ id: i, nr: i === 'x' ? 5 : 6, files: [{ id: 'gleich', name: t, type: 'text/plain', size: 4 }] }], files: { gleich: { type: 'text/plain', data: d } } }, 'merge'); } });
    assert.deepEqual(await p.evaluate(async () => Promise.all(['x', 'y'].map(async (i) => (await TK.store.get('files', TK.store.bird(i).files[0].id)).blob.text()))), ['eins', 'zwei']);
    await p.context().close();
  });

  await step('Backup: ein Zeitpunkt über alle Tabs, jede Datei geprüft, Lücken werden benannt', async () => {
    const [p, q] = await twoTabs(); await go(p, 'backup');
    // Gruppe im zweiten Tab gegründet, während hier das Backup schon offen ist
    await q.evaluate(async () => { await TK.store.removeDemo(); await TK.store.saveSettings({ memberName: 'Zwei' }); const g = await TK.foundGroup('Nebenan'); await TK.updateGroup(g.id, { auto: false }); });
    const file = await download(p, () => p.click('[data-act=b-save]')); const o = JSON.parse(fs.readFileSync(file, 'utf8').split('\n')[0]);
    assert.deepEqual([o.groups.length, o.birds.length, o.settings.memberName], [1, 0, 'Zwei']); assert(o.events.length > 0 && o.events.every((e) => e.gid === o.groups[0].id));
    const n = await device(); await n.evaluate(async (t) => { await TK.restoreBackup(await TK.readFile(new Blob([t])), 'replace'); }, fs.readFileSync(file, 'utf8'));
    assert.deepEqual(await n.evaluate(async () => [TK.state.groups[0].name, TK.state.groups[0].status, TK.groupState(TK.state.groups[0]).members.has(TK.state.me)]), ['Nebenan', 'aktiv', true]); await n.context().close();
    // Fehlt der Inhalt einer Datei: benennen, Abbrechen möglich, gilt nie als gesichert
    await p.waitForFunction(() => TK.state.settings.lastBackup > 0 && /Backup heruntergeladen/.test(document.querySelector('#toast').textContent)); // der gespeicherte Stand, nicht nur die kurze Einblendung
    await p.evaluate(async () => { await TK.store.saveBird(TK.cleanBird({ id: 'v', nr: 1, name: 'Verlust' })); for (const i of ['eins', 'zwei']) await TK.store.addFile('v', { id: i, name: i, type: 'text/plain', size: 3 }, new Blob(['abc'], { type: 'text/plain' })); await TK.store.write([['files', 'delete', 'eins']]); await TK.store.saveSettings({ lastBackup: 5 }); });
    await p.click('[data-act=b-save]'); await p.waitForSelector('dialog:has-text("Im Backup fehlt etwas")'); assert.match(await p.textContent('dialog'), /nicht mehr lesbar: „eins“ von Verlust\./); await sheet(p, 'Abbrechen'); await gone(p);
    const cut = await download(p, async () => { await p.click('[data-act=b-save]'); await sheet(p, 'Trotzdem sichern'); }); assert.match(cut, /-unvollstaendig\.json$/); await p.waitForSelector('#toast:has-text("Unvollständiges Backup")');
    assert.equal(await p.evaluate(() => TK.state.settings.lastBackup), 5); assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(cut, 'utf8').split('\n')[0]).docFiles), ['zwei']);
    // Geht beim Schreiben eine mittlere Datei kaputt, wird nichts gespeichert (früher zählte nur die letzte)
    assert.match(await p.evaluate(async () => { await TK.store.deleteFile('v', 'eins'); await TK.store.addFile('v', { id: 'drei', name: 'drei', type: 'text/plain', size: 3 }, new Blob(['abc'], { type: 'text/plain' }));
      const d = TK.docText; let k = 0; TK.docText = async (...x) => (k++ ? d(...x) : '{}'); const err = await TK.makeBackup('').then(() => '', (e) => e.message); TK.docText = d; return err; }), /unvollständig und wurde nicht gespeichert/);
    await p.context().close();
  });

  await step('Zwei Tabs: Speichern ändert nur, was im Formular geändert wurde, Widersprüche fragen nach', async () => {
    const [p, q] = await twoTabs();
    await p.evaluate(async () => { await TK.store.removeDemo(); await TK.store.saveBird(TK.cleanBird({ id: 'z', nr: 1, name: 'Zwei', status: 'pflege', intakeDate: TK.daysAgo(9), area: 'Nord', tags: ['PMV'], privacy: { level: 'statistik' } })); });
    const get = () => p.evaluate(async () => { const b = await TK.store.get('birds', 'z'); return [b.notes, b.privacy?.level, b.status, b.releaseDate, b.area, b.tags.join(), b.name]; });
    const day = await p.evaluate(() => TK.today());
    await go(p, 'bearbeiten-z'); await p.fill('#f-notes', 'Notiz');
    await q.evaluate(() => TK.store.reload()); await go(q, 'bearbeiten-z'); await pick(q, '[name=p_level][value=privat]'); await pick(q, '[name=status][value=entlassen]'); await q.fill('#f-area', 'Süd'); await pick(q, '[name=tags][value=PMV]'); await q.click('.savebar .btn'); await q.waitForSelector('.portrait');
    await p.click('.savebar .btn'); await p.waitForSelector('.portrait');
    assert.deepEqual(await get(), ['Notiz', 'privat', 'entlassen', day, 'Süd', '', 'Zwei']); assert.equal(await p.evaluate(() => TK.shareSets().anon.length), 0);
    // Dasselbe Feld in beiden Tabs: nachfragen
    await go(p, 'bearbeiten-z'); await p.fill('#f-name', 'Von hier'); await q.evaluate(async () => { await TK.store.saveBird({ ...await TK.store.fresh('z'), name: 'Von dort', ring: 'R1' }); });
    await p.click('.savebar .btn'); await p.waitForSelector('dialog:has-text("auch dort geändert: Name.")'); await sheet(p, 'Abbrechen'); await gone(p); assert.equal((await get())[6], 'Von dort'); assert.equal(await p.inputValue('#f-name'), 'Von hier');
    await p.click('.savebar .btn'); await sheet(p, 'Meine Eingaben speichern'); await p.waitForSelector('.portrait'); assert.equal((await get())[6], 'Von hier'); assert.equal(await p.evaluate(() => TK.store.bird('z').ring), 'R1');
    // Kommt ein anderer Tab genau zwischen Lesen und Schreiben, geht nichts verloren
    assert.deepEqual(await p.evaluate(async () => {
      const b = await TK.store.fresh('z'); await TK.store.saveBird({ ...b, notes: 'schneller' }); const err = await TK.store.saveBird({ ...b, notes: 'zu alt' }).then(() => '', (e) => e.message);
      await Promise.all([1, 2, 3].map((i) => TK.store.addFile('z', { id: `p${i}`, name: `p${i}`, type: 'text/plain', size: 3 }, new Blob(['abc'], { type: 'text/plain' }))));
      return [/anderen Tab geändert/.test(err), TK.store.bird('z').notes, TK.store.bird('z').files.length];
    }), [true, 'schneller', 3]);
    // Profil: Name ändern stellt die Freigabe nicht zurück
    await go(p, 'privatsphaere'); await q.evaluate(() => TK.store.saveSettings({ privacy: TK.cleanPrivacy({ level: 'privat' }) })); await p.fill('#p-me', 'Neuer Name'); await p.locator('#p-me').blur(); await p.waitForSelector('#toast:has-text("Gespeichert")');
    assert.deepEqual(await p.evaluate(async () => { const s = await TK.store.get('kv', 'settings'); return [s.memberName, s.privacy.level]; }), ['Neuer Name', 'privat']);
    await p.context().close();
  });

  await step('Mitternacht: Die offene Liste zeigt den neuen Tag, eine alte Anzeige bucht nicht ungefragt', async () => {
    const p = await device(); await p.clock.install({ time: new Date('2026-03-15T23:59:30') }); await p.reload(); await p.waitForSelector('.hero');
    const id = await p.evaluate(async () => { await TK.store.removeDemo(); return (await TK.store.saveBird(TK.cleanBird({ nr: 1, name: 'Nacht', status: 'pflege', intakeDate: '2026-03-10', meds: [{ id: 'n', name: 'Mittel', times: 1, from: '2026-03-10' }] }))).id; });
    const given = () => p.evaluate(async (i) => (await TK.store.get('birds', i)).meds[0].given.join(), id);
    await go(p, 'medikamente'); assert.match(await p.textContent('.med-day-label'), /Heute\s*15\.03\.2026/);
    await p.clock.runFor(60000); await p.waitForSelector('.med-day-label:has-text("16.03.2026")'); assert.match(await p.textContent('.med-day-label'), /Heute/); assert.match(await p.textContent('#toast'), /Ein neuer Tag/);
    await p.click('.dose'); await p.waitForSelector('.dose[aria-pressed=true]'); assert.equal(await given(), '2026-03-16:0');
    // Steckbrief, getippt bevor sich die Ansicht erneuert hat
    await go(p, `taube-${id}`); await p.evaluate(() => { TK.today = () => '2026-03-17'; }); await p.click('.dose'); await p.waitForSelector('dialog:has-text("noch vom 16.03.2026")');
    await sheet(p, 'Abbrechen'); await gone(p); assert.equal(await given(), '2026-03-16:0'); await p.waitForSelector('.dose[data-day="2026-03-17"][aria-pressed=false]');
    await p.evaluate(() => { TK.today = () => '2026-03-18'; }); await p.click('.dose'); await sheet(p, 'Für den 17.03.2026'); await gone(p); await p.waitForSelector('.dose[data-day="2026-03-18"]'); assert.equal(await given(), '2026-03-16:0,2026-03-17:0');
    // Bewusst gewählte frühere Tage bleiben ohne Nachfrage bearbeitbar
    await go(p, 'medikamente'); await p.click('[data-act=med-day][data-dir="-1"]'); await p.click('.dose'); await p.waitForSelector('.dose[aria-pressed=false]'); assert.equal(await p.locator('dialog').count(), 0); assert.equal(await given(), '2026-03-16:0');
    await p.context().close();
  });

  await step('Beispiele entfernen behält auf Wunsch, was selbst ergänzt wurde; Impftermine hängen nicht an der Reihenfolge', async () => {
    const p = await device();
    const [x, y] = await p.evaluate(async () => { const [f, k] = ['Frieda', 'Krümel'].map((n) => TK.state.birds.find((b) => b.name === n).id); await TK.store.addFile(f, { name: 'Befund', type: 'text/plain', size: 3 }, new Blob(['abc'], { type: 'text/plain' })); await TK.store.saveBird({ ...TK.store.bird(k), vaccines: [{ against: 'PMV', date: TK.today() }] }); TK.render(); return [f, k]; });
    await p.click('[data-act=remove-demo]'); assert.match(await p.textContent('dialog'), /Frieda behalten \(1 Datei\)[\s\S]*Krümel behalten/); assert.doesNotMatch(await p.textContent('dialog'), /Pünktchen/);
    await p.locator(`dialog [name=keep][value="${y}"]`).uncheck(); await sheet(p, 'Entfernen'); await gone(p); await p.waitForSelector('[data-act=remove-demo]', { state: 'detached' });
    assert.deepEqual(await p.evaluate(async () => [TK.state.birds.map((b) => [b.id, b.demo, b.privacy.level, b.files.length]), (await TK.store.all('files')).length, TK.shareSets().anon.length]), [[[x, false, 'privat', 1]], 1, 0]);
    assert.deepEqual(await p.evaluate(async () => {
      const t = TK.today(); const pmv = { against: 'PMV', date: t, nextDate: TK.addDays(t, 21) }; const kombi = { against: 'PMV + Rota', date: t }; const n = (...v) => TK.openVaccines(TK.cleanBird({ vaccines: v })).length;
      const b = await TK.store.saveBird(TK.cleanBird({ nr: 9, vaccines: [pmv, kombi] })); const text = await (await TK.makeBackup('')).data.text(); await TK.restoreBackup(await TK.readFile(new Blob([text])), 'replace');
      return [n(pmv, kombi), n(kombi, pmv), TK.openVaccines(TK.store.bird(b.id)).length, n(pmv, { ...kombi, date: TK.addDays(t, 21) }), n({ ...pmv, date: TK.daysAgo(1) }, kombi), n({ ...pmv, nextDate: t }, kombi)];
    }), [1, 1, 1, 0, 0, 0]);
    await p.context().close();
  });

  await step('Fenster beim Speichern: Esc und Zurück-Geste verlieren keine Eingabe, ein Fehler bleibt sichtbar', async () => {
    const p = await device(); await p.evaluate(() => { location.hash = `taube-${TK.state.birds[0].id}`; }); await p.waitForSelector('[data-act=diary-add]');
    const stuck = (fail) => p.evaluate((f) => { const o = TK.store.saveBird; window.weiter = null; TK.store.saveBird = async (...x) => { TK.store.saveBird = o; await new Promise((z) => { window.weiter = z; }); if (f) throw new Error('Speicher voll'); return o(...x); }; }, fail);
    const begin = async (fail) => { await p.click('[data-act=diary-add]'); await p.fill('#d-weight', '285'); await stuck(fail); await p.click('dialog footer .primary'); await p.waitForFunction(() => window.weiter); };
    for (const how of ['Esc', 'Geste']) {
      await begin(true); for (let i = 0; i < 3; i++) { if (how === 'Esc') await p.keyboard.press('Escape'); else await p.evaluate(() => document.querySelector('dialog').close()); }
      await p.waitForTimeout(250); assert.equal(await p.locator('dialog[open]').count(), 1, how);
      await p.evaluate(() => window.weiter()); await p.waitForSelector('dialog[open] .form-error:has-text("Speicher voll")'); assert.equal(await p.inputValue('#d-weight'), '285');
      assert(await p.evaluate((x) => document.activeElement.matches(x), how === 'Esc' ? 'dialog .primary' : 'dialog *'), how); await p.keyboard.press('Escape'); await gone(p); // danach schließt Esc wieder
    }
    // Geschlossen und im selben Moment fehlgeschlagen
    await begin(true); await p.evaluate(() => { window.weiter(); document.querySelector('dialog').close(); }); await p.waitForSelector('dialog[open] .form-error:has-text("Speicher voll")'); await p.waitForTimeout(150); assert.equal(await p.locator('dialog[open]').count(), 1);
    await sheet(p, 'Abbrechen'); await gone(p); const n = await p.evaluate(() => TK.state.birds[0].diary.length);
    await begin(false); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.evaluate(() => window.weiter()); await gone(p); assert.equal(await p.evaluate(() => TK.state.birds[0].diary.length), n + 1);
    await p.context().close();
  });

  await step('Gruppe ohne automatischen Abgleich: Abmeldung als Datei beim Löschen, gleiche Obergrenze auf beiden Geräten', async () => {
    const s = await device(); const r = await device();
    const code = await s.evaluate(async () => { await TK.store.removeDemo(); await TK.store.saveSettings({ memberName: 'Sender', privacy: TK.cleanPrivacy({ level: 'statistik' }) }); const g = await TK.foundGroup('Von Hand'); await TK.updateGroup(g.id, { auto: false }); return TK.inviteCode(g); });
    const pk = await r.evaluate(async (c) => { await TK.store.saveSettings({ memberName: 'Leser' }); const g = TK.readInvite(`TK2-${c}`); g.auto = false; await TK.askToJoin(g); return TK.state.me; }, code);
    await s.evaluate((k) => TK.groupAct(TK.state.groups[0].id, { t: 'aufnahme', m: k, n: 'Leser' }), pk);
    const count = (p) => p.evaluate(() => TK.state.packages.reduce((n, x) => n + (x.left ? 0 : x.anon.length), 0));
    const give = async (n) => { // auf n Tauben auffüllen, die älteste ist aus 2019
      const f = await s.evaluate(async (m) => { const have = (await TK.store.all('birds')).length; await TK.store.write(Array.from({ length: m - have }, (_, i) => ['birds', 'put', TK.cleanBird({ nr: have + i + 1, intakeDate: have + i ? '2026-01-05' : '2019-01-05' })])); await TK.store.reload(); return (await TK.groupFile(TK.state.groups[0])).text; }, n);
      await r.evaluate((t) => TK.importGroupFile(TK.parseFile(t)), f); return [await s.evaluate(() => TK.shareSets().anon.length), await count(r)];
    };
    assert.deepEqual(await give(4999), [4999, 4999]); assert.deepEqual(await give(5000), [5000, 5000]); await go(s, 'gruppen'); assert.equal(await s.locator('text=fehlt deshalb').count(), 0);
    assert.deepEqual(await give(5001), [5000, 5000]); assert(await r.evaluate(() => TK.state.packages.every((x) => x.anon.every((b) => b.month !== '2019-01'))));
    await go(s, 'pflege'); await go(s, 'gruppen'); assert.match(await s.textContent('#view'), /höchstens 5\.000 Tauben, die zuletzt aufgenommenen zuerst\. Eine ältere fehlt[\s\S]*/); assert.match(await s.textContent('.share-sum'), /5000 in der Gruppenstatistik0 privat/);
    await go(r, 'gruppen'); assert.match(await r.textContent('[data-group]'), /Hier ist diese Grenze erreicht/);
    // Löschen warnt, Abbrechen behält alles, die Abmeldung wirkt beim Empfänger
    const wipe = async () => { await go(s, 'backup'); await s.click('[data-act=wipe]'); await pick(s, '[name=groups][value=austreten]'); await sheet(s, 'Alles löschen'); await s.waitForSelector('dialog:has-text("Abmeldung noch nicht angekommen"):has-text("„Von Hand“ gleichst du von Hand ab")'); };
    await wipe(); await sheet(s, 'Abbrechen'); await gone(s); assert.deepEqual(await s.evaluate(() => [TK.state.groups.length, TK.state.birds.length]), [1, 5001]);
    await wipe(); const bye = await download(s, () => s.click('[data-bye]')); assert.equal(await count(r), 5000);
    await sheet(s, 'Trotzdem löschen'); await s.waitForSelector('text=Noch keine Taube im Kodex'); assert.equal(await s.evaluate(() => TK.state.groups.length), 0);
    await r.evaluate((t) => TK.importGroupFile(TK.parseFile(t)), fs.readFileSync(bye, 'utf8')); assert.equal(await count(r), 0);
    await s.context().close(); await r.context().close();
  });
  } else if (PART === 'cloud') {
  // Nachgebaute Anbieter: prüfen Anmeldung (PKCE, state) und Schlüssel, Dateien liegen je Anbieter in einer Map
  const crypto = require('crypto');
  const disks = { dropbox: new Map(), google: new Map(), onedrive: new Map() };
  const valid = { dropbox: new Set(), google: new Set(), onedrive: new Set() }; const refresh = { dropbox: new Set(), onedrive: new Set() };
  const log = []; const codes = new Map(); let n = 0; let down = false; let deny = false;
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, dropbox-api-arg', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': 'Location' };
  const cloud = async (p) => {
    const c = p.context();
    const on = (url, fn) => c.route(url, async (rt) => {
      const q = rt.request();
      if (q.method() === 'OPTIONS') return rt.fulfill({ status: 204, headers: cors });
      if (down) return rt.abort();
      const x = await fn(q, new URL(q.url())) || {};
      return rt.fulfill({ status: x.status || 200, headers: { ...cors, ...x.headers }, ...(x.body !== undefined ? { body: x.body } : { json: x.json ?? {} }) });
    });
    const auth = (url, who) => c.route(url, (rt) => {
      const u = new URL(rt.request().url()); const g = (k) => u.searchParams.get(k);
      assert.equal(g('redirect_uri'), URL_);
      let to = `${g('redirect_uri')}?error=access_denied&state=${g('state')}`;
      if (!deny && who === 'google') { const t = `G${++n}`; valid.google.add(t); to = `${g('redirect_uri')}#access_token=${t}&expires_in=3600&scope=${encodeURIComponent(g('scope'))}&state=${g('state')}`; }
      else if (!deny) { assert.equal(g('code_challenge_method'), 'S256'); const k = `C${++n}`; codes.set(k, g('code_challenge')); to = `${g('redirect_uri')}?code=${k}&state=${g('state')}`; }
      return rt.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(to)})</script>` });
    });
    const token = (url, who) => on(url, (q) => {
      const f = new URLSearchParams(q.postData());
      if (f.get('grant_type') === 'refresh_token') { if (!refresh[who].has(f.get('refresh_token'))) return { status: 400, json: { error: 'invalid_grant' } }; } else {
        assert.equal(crypto.createHash('sha256').update(f.get('code_verifier')).digest('base64url'), codes.get(f.get('code')));
      }
      const t = `A${++n}`; const r = `R${n}`; valid[who].add(t); refresh[who].add(r);
      return { json: { access_token: t, expires_in: 3600, refresh_token: r } };
    });
    const need = (who, fn) => (q, u) => (valid[who].has((q.headers().authorization || '').slice(7)) ? fn(q, u, disks[who]) : { status: 401 });
    const put = (d, name, q) => { d.set(name, q.postDataBuffer().toString()); log.push(name); };
    await auth('https://www.dropbox.com/oauth2/authorize*', 'dropbox'); await token('https://api.dropboxapi.com/oauth2/token', 'dropbox');
    await on('https://api.dropboxapi.com/2/**', need('dropbox', (q, u, d) => {
      if (u.pathname.endsWith('delete_v2')) { d.delete(q.postDataJSON().path.slice(1)); return {}; }
      const all = [...d.keys()].map((name) => ({ '.tag': 'file', name })); const more = !u.pathname.endsWith('continue');
      return { json: { entries: more ? all.slice(0, 1) : all.slice(1), has_more: more, cursor: 'x' } };
    }));
    await on('https://content.dropboxapi.com/2/**', need('dropbox', (q, u, d) => {
      const name = JSON.parse(q.headers()['dropbox-api-arg']).path.slice(1);
      if (u.pathname.endsWith('download')) return { body: d.get(name) };
      put(d, name, q); return {};
    }));
    await auth('https://accounts.google.com/o/oauth2/**', 'google');
    await on('https://www.googleapis.com/**', need('google', (q, u, d) => {
      const m = q.method(); const nm = decodeURIComponent(u.pathname.split('/').pop());
      if (m === 'PUT') { put(d, u.searchParams.get('n'), q); return { json: { id: u.searchParams.get('n') } }; }
      if (u.pathname.startsWith('/upload')) return { headers: { Location: `https://www.googleapis.com/upload/session?n=${m === 'PATCH' ? nm : q.postDataJSON().name}` } };
      if (m === 'POST') { d.set('ORDNER', q.postDataJSON().name); return { json: { id: 'ORDNER' } }; }
      if (m === 'DELETE') { d.delete(nm); return { status: 204, body: '' }; }
      if (u.searchParams.get('alt')) return { body: d.get(nm) };
      const dirs = u.searchParams.get('q').startsWith('mimeType');
      return { json: { files: [...d.keys()].filter((x) => (x === 'ORDNER') === dirs).map((x) => ({ id: x, name: x })) } };
    }));
    await auth('https://login.microsoftonline.com/common/oauth2/v2.0/authorize*', 'onedrive'); await token('https://login.microsoftonline.com/common/oauth2/v2.0/token', 'onedrive');
    const sessions = new Map();
    await on('https://graph.microsoft.com/**', need('onedrive', (q, u, d) => {
      if (u.pathname.endsWith('/children')) return { json: { value: [...d.keys()].map((name) => ({ name, file: {} })) } };
      const name = u.pathname.split(':/')[1].replace(/:$/, '');
      if (q.method() === 'POST' && u.pathname.endsWith(':/createUploadSession')) {
        const clean = decodeURIComponent(name);
        sessions.set(clean, []);
        return { json: { uploadUrl: `https://x.1drv.com/upload/${encodeURIComponent(clean)}` } };
      }
      if (q.method() === 'PUT') { put(d, decodeURIComponent(name.replace(/:\/content$/, '')), q); return {}; }
      if (q.method() === 'DELETE') { d.delete(name); return { status: 204, body: '' }; }
      return { json: { '@microsoft.graph.downloadUrl': name === 'bad-url.json' ? 'http://evil.example/x' : `https://x.1drv.com/${name}` } };
    }));
    await on('https://x.1drv.com/**', (q, u) => {
      assert(!q.headers().authorization);
      if (q.method() === 'PUT' && u.pathname.startsWith('/upload/')) {
        const clean = decodeURIComponent(u.pathname.slice(8));
        sessions.get(clean).push(q.postDataBuffer());
        disks.onedrive.set(clean, Buffer.concat(sessions.get(clean)).toString());
        return { status: 201, json: {} };
      }
      return { body: disks.onedrive.get(u.pathname.slice(1)) };
    });
    return p;
  };
  const connect = async (p, who, pass) => {
    await go(p, 'backup'); await p.click(`[data-p=${who}]`);
    if (pass !== undefined) { await p.waitForSelector('#c-pass'); if (pass) await p.fill('#c-pass', pass); else await p.locator('dialog .check').click(); await sheet(p, 'Fertig'); await gone(p); await p.waitForSelector('#toast.show:has-text("Eingerichtet")'); }
  };
  const names = (d) => [...d.keys()].filter((x) => x !== 'ORDNER').sort();
  await cloud(a);

  await step('Dropbox: verbinden, verschlüsselt sichern, danach von allein', async () => {
    const d = disks.dropbox;
    await connect(a, 'dropbox', 'gurr gurr');
    assert.equal(a.url(), `${URL_}#backup`); // kein Code in der Adresszeile
    assert.equal(names(d).length, 2); assert(names(d).some((x) => x.includes('-foto-')));
    assert.doesNotMatch([...d.values()].join(''), /Geheimgasse|Frieda|data:image/);
    await a.waitForSelector('text=Alles gesichert');
    if (process.env.SHOTS) await a.screenshot({ path: `${process.env.SHOTS}/c1.png`, fullPage: true });
    log.length = 0;
    await a.evaluate(() => TK.store.saveBird({ ...TK.state.birds.find((x) => x.photoId), notes: 'neu' }));
    await a.waitForFunction(() => !TK.state.auto.pending && TK.state.auto.last > Date.now() - 4000, null, { timeout: 20000 });
    for (let i = 0; i < 100 && !log.length; i++) await a.waitForTimeout(150);
    assert.equal(log.length, 1); assert.doesNotMatch(log[0], /foto/); // Foto nicht noch einmal
    await a.evaluate(() => TK.auto.run()); assert.equal(log.length, 1); // unverändert: nichts zu tun
  });
  await step('Zugang erneuert sich selbst, Ausfall wird nachgeholt, Widerruf bittet um Bestätigung', async () => {
    const edit = (x) => a.evaluate((y) => TK.store.saveBird({ ...TK.state.birds.find((z) => z.photoId), notes: y }), x);
    valid.dropbox.clear(); log.length = 0; await edit('zwei'); await a.evaluate(() => TK.auto.run()); assert.equal(log.length, 1);
    down = true; await edit('drei'); assert.equal(await a.evaluate(() => TK.auto.run()), false);
    assert.match(await a.evaluate(() => TK.state.auto.error), /Keine Verbindung/);
    down = false; await a.evaluate(() => TK.auto.run()); assert.equal(await a.evaluate(() => TK.state.auto.error), ''); assert.equal(log.length, 2);
    valid.dropbox.clear(); refresh.dropbox.clear(); await edit('vier'); await a.evaluate(() => TK.auto.run());
    assert.equal(await a.evaluate(() => TK.state.auto.need), true);
    await go(a, 'kodex'); assert.equal(await a.locator('[data-act=cloud-again]').count(), 0); // erst nach 20 Stunden stören
    await a.evaluate(() => { TK.state.auto.last -= 864e5; TK.render(); }); await a.click('[data-act=cloud-again]');
    await a.waitForSelector('#toast.show:has-text("alles gesichert")'); assert.equal(await a.evaluate(() => location.hash), '#kodex'); assert.equal(log.length, 3);
  });
  await step('Neues Gerät: verbinden, Backup mit Foto holen, eigene Stände daneben', async () => {
    const e = await cloud(await device()); await connect(e, 'dropbox');
    await e.waitForSelector('#c-version', { state: 'attached' }); await sheet(e, 'Weiter');
    await e.fill('#b-unlock', 'gurr gurr'); await sheet(e, 'Entsperren'); await e.waitForSelector('[name=mode]', { state: 'attached' });
    await e.locator('.level', { hasText: 'Zusammenführen' }).click(); await sheet(e, 'Einspielen');
    await e.waitForSelector('#c-pass'); await e.fill('#c-pass', 'kurz'); await sheet(e, 'Fertig'); await e.waitForSelector('text=mindestens 8 Zeichen eingeben');
    await e.fill('#c-pass', 'anderes passwort'); await sheet(e, 'Fertig'); await gone(e);
    assert.deepEqual(await e.evaluate(async () => { const x = TK.state.birds.find((y) => y.photoId); return [x.notes, (await TK.store.get('photos', x.photoId)).full.size > 1000]; }), ['vier', true]);
    await e.waitForFunction(() => TK.state.auto.last); assert.equal(names(disks.dropbox).length, 4);
    await e.context().close();
  });
  await step('Aufräumen: Stände gestaffelt, Fotos erst wenn unbenutzt, Fremdes nie', async () => {
    const d = disks.dropbox; const me = await a.evaluate(() => TK.state.me.slice(0, 8)); const day = (i) => a.evaluate((x) => TK.daysAgo(x), i);
    for (const i of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 45, 400]) d.set(`taubenkodex-${me}-${await day(i)}.json`, 'alt');
    d.set('taubenkodex-ffffffff-2020-01-01.json', 'fremd'); d.set('urlaub.txt', 'privat'); d.set(`taubenkodex-${me}-foto-weg-offen.json`, 'x'); d.set(`taubenkodex-${me}-foto-neu-offen.json`, 'x');
    await a.evaluate(async (m) => { const r = await TK.store.get('kv', 'auto'); r.gone = { [`taubenkodex-${m}-foto-weg-offen.json`]: '2019-01-01' }; await TK.store.write([['kv', 'put', r]]); await TK.auto.run(true); }, me);
    assert(d.has('taubenkodex-ffffffff-2020-01-01.json') && d.has('urlaub.txt') && d.has(`taubenkodex-${me}-foto-neu-offen.json`));
    assert(!d.has(`taubenkodex-${me}-foto-weg-offen.json`)); assert(d.has(`taubenkodex-${me}-${await day(9)}.json`) && d.has(`taubenkodex-${me}-${await day(45)}.json`));
    assert.deepEqual(await a.evaluate(() => { const l = []; for (let i = 0; i < 400; i++) l.push(TK.daysAgo(i)); const k = TK.keepDates(l); return [k.size >= 15 && k.size <= 16, k.has(l[9]), k.has(l[399])]; }), [true, true, false]);
  });
  await step('Leeres Gerät überschreibt nichts, Beenden trennt', async () => {
    await go(a, 'backup'); await a.click('[data-act=cloud-off]'); await sheet(a, 'Beenden'); await gone(a);
    assert.equal(await a.evaluate(async () => JSON.stringify([await TK.store.get('kv', 'auto'), TK.state.auto])), '[null,null]');
    const e = await cloud(await device()); log.length = 0; await go(e, 'backup'); await e.evaluate(() => TK.cloudLogin('onedrive', '#backup')); await e.waitForSelector('#c-pass');
    await e.fill('#c-pass', 'gurr gurr'); await sheet(e, 'Fertig'); await gone(e); assert.equal(log.length, 0); await e.waitForSelector('text=erste eigene Taube'); await e.context().close();
  });
  for (const who of ['google', 'onedrive']) await step(`${who}: sichern ohne Passwort und zurückholen`, async () => {
    await connect(a, who, ''); assert.equal(names(disks[who]).length, 2);
    await a.evaluate(() => TK.auto.run(true)); assert.equal(names(disks[who]).length, 2); // überschreibt statt zu verdoppeln
    await a.evaluate(async () => { const x = TK.state.birds.find((y) => y.photoId); await TK.store.deleteBird(x.id); });
    await go(a, 'backup'); await a.click('[data-act=cloud-restore]'); await a.waitForSelector('#c-version', { state: 'attached' }); await sheet(a, 'Weiter');
    await a.waitForSelector('[name=mode]', { state: 'attached' }); await sheet(a, 'Einspielen'); await a.waitForSelector('#toast.show:has-text("übernommen")');
    assert(await a.evaluate(() => TK.state.birds.some((y) => y.photoId)));
    if (who === 'onedrive') {
      const bigRes = await a.evaluate(async () => {
        const rec = await TK.store.get('kv', 'auto');
        const c = TK.openCloud(rec);
        const big = 'x'.repeat((4 << 20) + 100);
        await c.write('taubenkodex-big.json', big);
        let badErr = '';
        try { await c.read('bad-url.json'); } catch (e) { badErr = e.message; }
        return [(await c.read('taubenkodex-big.json')).length, badErr];
      });
      assert.equal(bigRes[0], (4 << 20) + 100);
      assert.match(bigRes[1], /gültigen Download-Link/);
    }
    if (who === 'google') { valid.google.clear(); await a.evaluate(() => TK.auto.run(true).catch(() => {})); assert.equal(await a.evaluate(() => TK.state.auto.need), true); await go(a, 'pflege'); await go(a, 'backup'); await a.click('[data-act=cloud-again]'); await a.waitForSelector('#toast.show:has-text("alles gesichert")'); }
    await a.click('[data-act=cloud-off]'); await sheet(a, 'Beenden'); await gone(a);
  });
  await step('Abgebrochene und untergeschobene Anmeldung', async () => {
    deny = true; await go(a, 'backup'); await a.click('[data-p=dropbox]'); await a.waitForSelector('#toast.show:has-text("abgebrochen")'); deny = false;
    await a.goto(`${URL_}?code=FREMD&state=falsch`); await a.waitForSelector('#toast.show:has-text("abgelaufen")');
    assert.equal(await a.evaluate(() => TK.state.auto), null); assert.equal(a.url(), `${URL_}#backup`);
  });
  await step('Ordner am Computer', async () => {
    // Eigenes Profil statt der sonst üblichen Inkognito-Fenster: Dort stürzt Chromium ab, wenn es einen gespeicherten Ordnerzugriff liest
    const c = await chromium.launchPersistentContext(path.join(tmp, 'profil')); const p = await c.newPage(); p.on('pageerror', (e) => problems.push(e.message));
    await p.goto(URL_); await p.waitForSelector('.hero');
    const r = await p.evaluate(async () => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 60; const full = await new Promise((ok) => { cv.toBlob(ok, 'image/jpeg'); });
      await TK.store.saveBird(TK.cleanBird({ nr: 9, name: 'Mit Foto' }), { full, thumb: full });
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('sicher', { create: true });
      window.showDirectoryPicker = async () => dir;
      for (const m of ['queryPermission', 'requestPermission']) FileSystemHandle.prototype[m] = async () => 'granted';
      await TK.auto.connect('ordner'); await TK.auto.protect(''); await TK.auto.run(true);
      FileSystemHandle.prototype.queryPermission = async () => 'prompt'; await TK.auto.run(true).catch(() => {});
      const need = TK.state.auto.need; const out = []; for await (const k of dir.keys()) out.push(k);
      return [out.length, need];
    });
    assert.deepEqual(r, [2, true]); await c.close();
  });
  await step('Schmales Display ohne Querscrollen', async () => { await a.setViewportSize({ width: 360, height: 740 }); assert.equal(await a.evaluate(() => document.documentElement.scrollWidth), 360); });
  } else if (PART === 'zahlen') {
  await step('Gruppe sieht nur zusammengezählte Statistik, keine Steckbriefe', async () => {
    const wait = (p, fn, arg) => p.waitForFunction(fn, arg, { timeout: 60000 }); // großzügig: Auf langsamen Rechnern dauern große Übertragungen
    await go(a, 'gruppen'); await a.click('[data-act=new-group]');
    assert.equal(await a.locator('dialog [name=level]').count(), 2);
    await a.fill('#g-name', 'Nord'); await a.fill('#g-me', 'Station A'); await sheet(a, 'Gründen');
    const link = await a.inputValue('#invite'); await a.locator('dialog footer .btn').last().click(); await gone(a);
    const clients = () => [...relays.values()].reduce((n, r) => n + r.clients.size, 0);
    await wait(a, () => TK.sync.status().online === 4); const before = clients();
    const c = await device({ hash: link.slice(link.indexOf('#')) });
    // Vor dem Beitritt lässt sich der Datenschutz lesen, ohne die Einladung zu verlieren. Bis dahin sieht kein Server die Person.
    await c.click('#join-form a[href="#datenschutz"]'); await c.waitForSelector('h1:has-text("Datenschutz")'); await c.click('.topbar a'); await c.waitForSelector('#join-form'); await c.waitForTimeout(500);
    assert.equal(clients(), before);
    await c.fill('#g-me', 'Station C'); await c.click('#join-form .btn');
    await a.waitForSelector('.ask'); await a.click('[data-act=accept]');
    await wait(c, () => TK.state.packages[0]?.anon.length === 1); assert.equal(clients(), before + 4);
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
  } else if (PART === 'stoerung') {
  // Der Testserver senkt die Höchstgröße je Ereignis auf 5.000 Zeichen, damit schon kleine Gruppen an die Grenze kommen
  const wait = (p, fn, arg) => p.waitForFunction(fn, arg, { timeout: 20000 });
  const act = (p, body) => p.evaluate((x) => TK.groupAct(TK.state.groups[0].id, x), body);
  const pk = (p) => p.evaluate(() => TK.state.me);
  const line = (p) => p.textContent('.sync');
  const add = (p, name, tags = []) => p.evaluate(([n, t]) => TK.store.saveBird(TK.cleanBird({ nr: TK.store.nextNr(), name: n, tags: t })), [name, tags]);
  const join = async (name) => {
    const code = await a.evaluate(() => TK.inviteCode(TK.state.groups[0])); const p = await device({ hash: `#beitritt-${code}` });
    await p.fill('#g-me', name); await p.click('#join-form .btn'); await a.waitForSelector(`.ask:has-text("${name}")`); await a.click('[data-act=accept]');
    await p.waitForSelector('.people'); return p;
  };
  await go(a, 'gruppen'); await a.click('[data-act=new-group]'); await a.fill('#g-name', 'Nord'); await a.fill('#g-me', 'Station A'); await sheet(a, 'Gründen');
  await a.locator('dialog footer .btn').last().click(); await gone(a);
  const c = await join('Station C');
  const pages = (p) => p.evaluate(() => TK.ownEvents(TK.state.groups[0]).filter((e) => e.content.startsWith('liste.')).length);
  const members = (p) => p.evaluate(() => TK.groupState(TK.state.groups[0]).members.size);

  await step('Lange Mitgliederliste geht in Teilen hinaus und kommt vollständig an', async () => {
    await a.evaluate(async () => { for (let i = 0; i < 24; i++) await TK.groupAct(TK.state.groups[0].id, { t: 'aufnahme', m: TK.publicKey(TK.newSecret()), n: `Station ${i}` }); });
    assert(await pages(a) >= 3);
    await wait(c, () => TK.groupState(TK.state.groups[0]).members.size === 26);
    const n = await a.evaluate(() => { TK.touchGroups(); return TK.touchGroups().then(() => TK.ownEvents(TK.state.groups[0]).map((e) => e.id).join()); });
    assert.equal(await a.evaluate(() => TK.touchGroups().then(() => TK.ownEvents(TK.state.groups[0]).map((e) => e.id).join())), n); // nichts wird unnötig neu gesendet
  });
  let d;
  await step('Große Gruppe: Beitritt, Neustart und Ausschluss funktionieren weiter', async () => {
    d = await join('Station D'); assert.equal(await members(d), 27);
    await d.reload(); await d.waitForSelector('.people'); assert.equal(await members(d), 27);
    await act(a, { t: 'admin', m: await pk(c) }); await wait(c, () => TK.canManage(TK.state.groups[0]));
    await act(c, { t: 'name', n: 'Nord zwei' }); await wait(d, () => TK.state.groups[0].name === 'Nord zwei'); await wait(a, () => TK.state.groups[0].name === 'Nord zwei');
    await act(a, { t: 'ausschluss', m: await pk(d) });
    await wait(d, () => TK.state.groups[0].status === 'draussen'); await wait(c, () => TK.groupState(TK.state.groups[0]).members.size === 26);
    await d.context().close();
  });
  await step('Unvollständige oder verfälschte Teile ändern nichts', async () => {
    const parts = await a.evaluate(() => TK.ownEvents(TK.state.groups[0]).filter((e) => e.content.startsWith('liste.')));
    const code = await a.evaluate(() => TK.inviteCode(TK.state.groups[0]));
    const e = await browser.newContext(); const p = await e.newPage(); await p.goto(URL_); await p.waitForSelector('.hero');
    assert.deepEqual(await p.evaluate(async ([list, k]) => {
      const g = TK.readInvite(`TK2-${k}`); g.auto = false; await TK.askToJoin(g);
      const r1 = await TK.receive(g.id, list.slice(1)); const r2 = await TK.receive(g.id, [{ ...list[0], content: list[0].content.slice(0, -1) }]);
      return [r1.any, r2.any, g.log.length];
    }, [parts, code]), [false, false, 0]);
    await e.close();
  });
  await step('Zahlen mit vielen Befunden werden nach Größe geteilt', async () => {
    const before = await c.evaluate(() => TK.shareSets().anon.length);
    await c.evaluate(async () => { const ops = []; for (let i = 0; i < 60; i++) ops.push(['birds', 'put', TK.cleanBird({ nr: 100 + i, name: `Viel ${i}`, tags: TK.TAGS })]); await TK.store.write(ops); await TK.store.reload(); await TK.touchGroups(); });
    await wait(a, (n) => TK.state.packages.find((x) => x.anon.length)?.anon.length === n, before + 60);
  });
  await step('Lehnen alle Server ab, sagt die App das und holt es später nach', async () => {
    await wait(a, () => /Automatisch abgeglichen/.test(document.querySelector('.sync').textContent));
    relayMode.refuse = 'blocked: pubkey not on whitelist'; await add(a, 'Abgelehnt'); await wait(a, () => /lehnen deine Einträge gerade ab/.test(document.querySelector('.sync').textContent));
    relayMode.refuse = 'rate-limited: slow down'; await add(a, 'Gebremst'); await wait(a, () => /Wird abgeglichen/.test(document.querySelector('.sync').textContent));
    relayMode.refuse = ''; await add(a, 'Angenommen'); await wait(a, () => /Automatisch abgeglichen/.test(document.querySelector('.sync').textContent));
    await wait(c, () => TK.state.packages.find((x) => x.anon.length)?.anon.length === 4);
  });
  await step('Änderungen während des Sendens bleiben nicht liegen', async () => {
    relayMode.delay = 600; await add(a, 'Erste'); await a.waitForTimeout(400); await add(a, 'Zweite'); await wait(c, () => TK.state.packages.find((x) => x.anon.length)?.anon.length === 6); relayMode.delay = 0;
  });
  await step('Beendet ein Server das Abo, gilt er als getrennt und wird neu abonniert', async () => {
    await a.waitForTimeout(800); relays.forEach((x) => x.clients.forEach((k) => k.endSubs()));
    await wait(a, () => /keine Verbindung/.test(document.querySelector('.sync').textContent)); await add(c, 'Nach dem Ende');
    await wait(a, () => /Automatisch abgeglichen/.test(document.querySelector('.sync').textContent)); await wait(a, () => TK.state.packages.find((x) => x.anon.length)?.anon.length === 61);
  });
  await step('Alles löschen: Austritt zieht Zahlen zurück, Umzug behält die Mitgliedschaft', async () => {
    const mine = async (k) => [...relays.get('wss://nos.lol').events.values()].filter((e) => e.pubkey === k && e.content).length;
    const wipe = async (p, choice) => { await go(p, 'backup'); await p.click('[data-act=wipe]'); await sheet(p, 'Alles löschen'); await p.waitForSelector('text=Bitte wähle, was mit deinen Gruppen'); await p.locator('dialog .level', { hasText: choice }).click(); await sheet(p, 'Alles löschen'); };
    // Umzug: neues Gerät hat denselben Schlüssel, das alte wird geleert
    const pkC = await pk(c); const text = await c.evaluate(async () => (await TK.makeBackup('')).data.text());
    const e = await device(); await e.evaluate(async (t) => { await TK.restoreBackup(await TK.readFile(new Blob([t])), 'replace'); }, text);
    await wipe(c, 'Mitglied bleiben'); await c.waitForSelector('text=Noch keine Taube im Kodex'); await c.waitForTimeout(800);
    assert(await mine(pkC) > 1); assert.equal(await e.evaluate(() => TK.state.groups[0].status), 'aktiv'); assert(await a.evaluate((k) => TK.groupState(TK.state.groups[0]).members.has(k), pkC));
    // Ohne Verbindung wird nachgefragt, Abbrechen behält alles
    await wait(e, () => TK.sync.status().online === 4); relays.forEach((_, u) => relayDown.add(u)); relayDown.add('wss://weg.example'); await e.evaluate(() => TK.updateGroup(TK.state.groups[0].id, { relays: ['wss://weg.example'] }));
    await wipe(e, 'Austreten'); await e.waitForSelector('dialog:has-text("Keine Verbindung")'); await sheet(e, 'Abbrechen'); await gone(e); assert(await e.evaluate(() => TK.state.birds.length && TK.state.groups.length));
    relayDown.clear(); await e.evaluate(() => TK.updateGroup(TK.state.groups[0].id, { relays: TK.RELAYS })); await e.reload(); await wait(e, () => TK.sync.status().online === 4);
    relayMode.delay = 250; // andere tragen schon aus, während der Abschied noch läuft: Er darf nicht überschrieben werden
    await wipe(e, 'Austreten'); await e.waitForSelector('text=Noch keine Taube im Kodex'); relayMode.delay = 0;
    assert.deepEqual(await e.evaluate(async () => [TK.state.groups.length, (await TK.store.all('events')).length]), [0, 0]);
    await wait(a, (k) => !TK.groupState(TK.state.groups[0]).members.has(k) && !TK.state.packages.some((x) => x.anon.length), pkC);
    assert.equal([...relays.get('wss://nos.lol').events.values()].filter((x) => x.pubkey === pkC && x.content && !x.content.startsWith('liste.')).length, 1); // nur der Abschied
  });
  await step('Bearbeitete Beispieltaube folgt der eigenen Voreinstellung, die App verspricht keine Anonymität', async () => {
    const p = await device(); await p.evaluate(() => TK.foundGroup('Probe'));
    const shared = () => p.evaluate(() => TK.shareSets().anon.length); assert.equal(await shared(), 0);
    await p.click('.card'); await p.waitForSelector('.portrait'); await go(p, `bearbeiten-${await p.evaluate(() => location.hash.split('taube-')[1])}`);
    assert.match(await p.textContent('.note'), /wird sie eine echte Taube/); await p.fill('#f-name', 'Jetzt echt'); await p.click('.savebar .btn'); await p.waitForSelector('h1:has-text("Jetzt echt")');
    assert.deepEqual(await p.evaluate(() => { const x = TK.state.birds.find((y) => y.name === 'Jetzt echt'); return [x.demo, x.privacy]; }), [false, null]); assert.equal(await shared(), 0);
    for (const r of ['gruppen', 'privatsphaere', 'backup', 'statistik']) { await go(p, r); assert.doesNotMatch(await p.textContent('#view'), /anonym/i, r); }
    await go(p, 'privatsphaere'); assert.match(await p.textContent('#view'), /technisch bleibt/i); await p.context().close();
  });
  await step('Zwei Geräte mit demselben Backup: Es gilt immer nur eines, nie eine Mischung', async () => {
    const f = await join('Station F'); const key = await pk(f); const total = (p) => p.evaluate((k) => TK.state.packages.filter((x) => x.senderId === k).flatMap((x) => x.anon).length, key);
    const many = (p, n, from) => p.evaluate(async ([k, i0]) => { const ops = []; for (let i = 0; i < k; i++) ops.push(['birds', 'put', TK.cleanBird({ nr: i0 + i, name: `V ${i}`, tags: TK.TAGS })]); await TK.store.write(ops); await TK.store.reload(); await TK.touchGroups(); }, [n, from]);
    const until = async (n) => { await a.waitForFunction(([k, x]) => TK.state.packages.filter((y) => y.senderId === k).flatMap((y) => y.anon).length === x, [key, n], { timeout: 20000 }); };
    await add(f, 'Eins'); await until(1);
    const text = await f.evaluate(async () => (await TK.makeBackup('')).data.text());
    const h = await device(); await h.evaluate(async (t) => { await TK.restoreBackup(await TK.readFile(new Blob([t])), 'replace'); }, text); await wait(h, () => TK.sync.status().online === 4);
    await go(h, 'gruppen'); assert.equal(await h.locator('[data-act=claim]').count(), 0); // gleicher Stand: kein Hinweis
    await h.waitForTimeout(11000); // erst danach zählt Neues als zweites Gerät
    await many(f, 60, 100); await until(61); await h.waitForSelector('[data-act=claim]');
    await add(h, 'Neu auf H'); await until(2); await h.waitForSelector('[data-act=claim]', { state: 'detached' }); // nichts vom ersten Gerät bleibt daneben stehen
    await go(f, 'gruppen'); await f.waitForSelector('[data-act=claim]'); await f.click('[data-act=claim]'); await until(61); await f.waitForSelector('[data-act=claim]', { state: 'detached' });
    await a.waitForTimeout(1500); assert.equal(await total(a), 61); // beide Geräte überschreiben sich nicht im Wechsel
    await act(a, { t: 'ausschluss', m: key }); await wait(h, () => TK.state.groups[0].status === 'draussen'); await f.context().close(); await h.context().close();
  });
  await step('Verlässt die Gründungsperson die Gruppe, wird sie von anderen Admins dauerhaft ausgetragen', async () => {
    const f = await join('Station G'); const h = await join('Station H'); const pkA = await pk(a); await act(a, { t: 'admin', m: await pk(f) }); await wait(f, () => TK.canManage(TK.state.groups[0]));
    const st = (p) => p.evaluate((k) => { const x = TK.groupState(TK.state.groups[0]); return [x.members.has(k), x.admins.length]; }, pkA);
    await go(a, 'gruppen'); await a.click('[data-group] summary'); await a.click('[data-act=leave]'); await sheet(a, 'Verlassen'); await wait(a, () => !TK.state.groups.length);
    for (const p of [f, h]) await wait(p, (k) => !TK.groupState(TK.state.groups[0]).members.has(k), pkA);
    await act(f, { t: 'ausschluss', m: await pk(h) }); await wait(h, () => TK.state.groups[0].status === 'draussen'); await f.waitForTimeout(500); assert.deepEqual(await st(f), [false, 1]);
    await go(f, 'gruppen'); await wait(f, () => { const l = document.querySelector('.people'); return l && !/Station A/.test(l.textContent); }); // die Ansicht folgt erst nach dem Speichern
    // Ohne Austrittserklärung bleibt die Rangfolge gewahrt, auch mit einer erfundenen oder fremden
    assert.deepEqual(await f.evaluate(async () => {
      const top = TK.newSecret(); const out = [];
      for (const a_ of [undefined, 'x', 'A'.repeat(86)]) { try { await TK.groupAct(TK.state.groups[0].id, { t: 'ausschluss', m: TK.publicKey(top), a: a_ }); out.push('ging'); } catch { out.push('abgelehnt'); } }
      return out;
    }), ['abgelehnt', 'abgelehnt', 'abgelehnt']);
  });
  await step('Veraltete Listen schließen niemanden aus, Uhren dürfen eine Stunde abweichen', async () => {
    const f = await device(); const g2 = await f.evaluate(async () => { await TK.foundGroup('Uhren'); return TK.state.groups[0].id; }); const code = await f.evaluate(() => TK.inviteCode(TK.state.groups[0]));
    const act2 = (p, body) => p.evaluate(([i, x]) => TK.groupAct(i, x), [g2, body]);
    const until = async (fn) => { for (let i = 0; i < 150; i++) { const x = await fn(); if (x) return x; await f.waitForTimeout(100); } throw new Error(`Zeit abgelaufen: ${fn}`); };
    const [h, m, x] = await Promise.all(['H', 'M', 'X'].map(async (n) => { const p = await device({ hash: `#beitritt-${code}` }); await p.fill('#g-me', n); await p.click('#join-form .btn'); await p.waitForSelector('text=Deine Anfrage ist unterwegs'); return p; }));
    const keys = await Promise.all([h, m, x].map(pk)); const [kh, km, kx] = keys; const kf = await pk(f);
    for (const k of keys) { await wait(f, ([g, y]) => TK.state.asks[g]?.some((z) => z.pk === y), [g2, k]); await act2(f, { t: 'aufnahme', m: k, n: k.slice(0, 4) }); }
    await act2(f, { t: 'admin', m: kh }); for (const p of [h, m]) await wait(p, () => TK.state.groups[0].status === 'aktiv' && TK.groupState(TK.state.groups[0]).admins.length === 2);
    // Liste einer Person in deren Gruppendatei; k nennt den Schlüssel, für den sie gilt
    const file = async (p, k) => { const o = JSON.parse((await p.evaluate(() => TK.groupFile(TK.state.groups[0]))).text); const ev = o.events.find((e) => e.pubkey === k && e.content.startsWith('{')); return ev && { o: { ...o, events: [ev] }, k: JSON.parse(ev.content).k }; };
    const seen = await until(() => file(m, kh)); await m.evaluate((g) => TK.updateGroup(g, { auto: false }), g2);
    // M ist offline: H schließt aus, die Gründungsperson nimmt wieder auf und schließt X aus. Die neuere Liste trifft zuerst ein.
    await act2(h, { t: 'ausschluss', m: km }); const older = await until(async () => { const y = await file(h, kh); return y && y.k !== seen.k && y; });
    await wait(f, (k) => !TK.groupState(TK.state.groups[0]).members.has(k), km); await f.waitForTimeout(1500); await act2(f, { t: 'aufnahme', m: km, n: 'M' }); await act2(f, { t: 'ausschluss', m: kx });
    const newer = await until(async () => { const y = await file(f, kf); return y && ![seen.k, older.k].includes(y.k) && y; });
    for (const y of [newer, older]) { await m.evaluate((o) => TK.importGroupFile(o), y.o); assert.equal(await m.evaluate(() => TK.state.groups[0].status), 'aktiv'); }
    // Geht die eigene Uhr 45 Minuten nach, kommt Neues trotzdem sofort an; mehrere Stunden aus der Zukunft gelten nicht
    await h.evaluate(() => { const n = Date.now.bind(Date); Date.now = () => n() - 45 * 60000; }); await act2(f, { t: 'name', n: 'Uhren 2' }); await wait(h, () => TK.state.groups[0].name === 'Uhren 2');
    assert.deepEqual(await f.evaluate((g) => { const [ev] = TK.ownEvents(TK.state.groups[0]); const n = Date.now; const at = ev.created_at * 1000; const out = [-50, -70].map((min) => { Date.now = () => at + min * 60000; return !!TK.cleanEventRow({ gid: g, ev }); }); Date.now = n; return out; }, g2), [true, false]);
    for (const p of [f, h, m, x]) await p.context().close();
  });
  await step('Beitritt und Zahlen kommen auch bei falsch gehender Uhr sofort an', async () => {
    const f = await device(); const g2 = await f.evaluate(async () => { await TK.foundGroup('Zeit'); return TK.state.groups[0].id; }); const code = await f.evaluate(() => TK.inviteCode(TK.state.groups[0]));
    await wait(f, () => TK.sync.status().online === 4); // Leitung hat die App schon offen, wenn die Anfrage kommt
    await Promise.all([-55, 55].map(async (skew) => {
      const p = await device({ hash: `#beitritt-${code}`, skew }); assert.equal(await p.evaluate((t) => Math.round((Date.now() - t) / 60000), Date.now()), skew);
      await p.fill('#g-me', `Uhr ${skew}`); await p.click('#join-form .btn'); await p.waitForSelector('text=Deine Anfrage ist unterwegs'); const k = await pk(p);
      const soon = (q, fn, arg, what) => q.waitForFunction(fn, arg, { timeout: 10000 }).catch(() => { throw new Error(`Uhr ${skew} Minuten: ${what}`); });
      await soon(f, ([g, y]) => TK.state.asks[g]?.some((z) => z.pk === y), [g2, k], 'Anfrage kommt nicht an');
      await f.evaluate(([g, m]) => TK.groupAct(g, { t: 'aufnahme', m, n: 'neu' }), [g2, k]); await soon(p, () => TK.state.groups[0].status === 'aktiv', null, 'Aufnahme kommt nicht an');
      await p.evaluate(async () => { await TK.store.saveSettings({ privacy: TK.cleanPrivacy({ level: 'statistik' }) }); await TK.store.saveBird(TK.cleanBird({ nr: 1, name: 'Eins' })); });
      await soon(f, (y) => TK.state.packages.some((z) => z.senderId === y && z.anon.length === 1), k, 'Zahlen kommen nicht an');
      await p.context().close();
    }));
    await f.context().close();
  });
  await step('Ausschluss/Wiederaufnahme bei schiefer Uhr, ungültige Schlüssel, kaputte Tags, d-Tag-Spam und Schlüssel-Erhalt', async () => {
    const f = await device(); const g2 = await f.evaluate(async () => { await TK.foundGroup('Protokoll'); return TK.state.groups[0].id; }); const code = await f.evaluate(() => TK.inviteCode(TK.state.groups[0]));
    const act2 = (p, body) => p.evaluate(([i, x]) => TK.groupAct(i, x), [g2, body]);
    const fileOf = async (p, k) => { const o = JSON.parse((await p.evaluate(() => TK.groupFile(TK.state.groups[0]))).text); const ev = o.events.find((e) => e.pubkey === k && e.content.startsWith('{')); return ev && { o: { ...o, events: [ev] }, k: JSON.parse(ev.content).k }; };
    // 1. Ungültiger secp256k1-Schlüssel wird abgelehnt (blockiert packState nicht); kaputtes tags:[null] stürzt receive nicht ab
    const badPkErr = await f.evaluate(async (g) => {
      let msg = ''; try { await TK.groupAct(g, { t: 'aufnahme', m: `${'0'.repeat(63)}5`, n: 'Kaputt' }); } catch (e) { msg = e.message; }
      const r = await TK.receive(g, [{ tags: [null] }, { tags: [['d', '0'.repeat(40)], null] }]);
      return [msg, r.any];
    }, g2);
    assert.match(badPkErr[0], /geht nicht mehr/); assert.equal(badPkErr[1], false);

    // 2. Beitrittsanfragen mit fremdem d-Tag werden ignoriert (kein Duplikat-Spam)
    const spamOk = await f.evaluate(async (g) => {
      const grp = TK.state.groups[0];
      const askT = TK.groupTopics(grp)[1];
      const sk = TK.newSecret(); const pkS = TK.publicKey(sk);
      const mk = (d) => {
        const at = Math.floor(Date.now() / 1000);
        const e = { pubkey: pkS, created_at: at, kind: 30078, tags: [['d', d], ['t', askT]], content: 'x' };
        e.id = noble.bytesToHex(noble.sha256(new TextEncoder().encode(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))));
        e.sig = noble.bytesToHex(noble.schnorr.sign(noble.hexToBytes(e.id), noble.hexToBytes(sk)));
        return e;
      };
      const before = (await TK.store.all('events')).length;
      await TK.receive(g, [mk('a'.repeat(40)), mk('b'.repeat(40))]);
      return (await TK.store.all('events')).length - before;
    }, g2);
    assert.equal(spamOk, 0);

    // 3. Ausschluss durch nachgehende Admin-Uhr (-45m) wirkt sofort; Wiederaufnahme durch nachgehende Uhr (-20m) nach vorgehender (+25m) wirkt sofort, und alte Liste mit späterer Uhrzeit schließt nicht erneut aus
    const [h, m] = await Promise.all([
      device({ hash: `#beitritt-${code}`, skew: -45 }),
      device({ hash: `#beitritt-${code}` }),
    ]);
    for (const [p, n] of [[h, 'H'], [m, 'M']]) { await p.fill('#g-me', n); await p.click('#join-form .btn'); await p.waitForSelector('text=Deine Anfrage ist unterwegs'); }
    const [kh, km, kf] = await Promise.all([pk(h), pk(m), pk(f)]);
    for (const [k, n] of [[kh, 'H'], [km, 'M']]) { await wait(f, ([g, y]) => TK.state.asks[g]?.some((z) => z.pk === y), [g2, k]); await act2(f, { t: 'aufnahme', m: k, n }); }
    await act2(f, { t: 'admin', m: kh });
    for (const p of [h, m]) await wait(p, () => TK.state.groups[0].status === 'aktiv' && TK.groupState(TK.state.groups[0]).admins.length === 2);
    // H (Uhr -45m) schließt M aus, obwohl F (Uhr 0) gerade erst die Liste geschrieben hat
    await act2(h, { t: 'ausschluss', m: km });
    await wait(m, () => TK.state.groups[0].status === 'draussen');
    await wait(f, (k) => !TK.groupState(TK.state.groups[0]).members.has(k), km);
    // Zweiter Durchlauf: F nimmt M wieder auf, H (+25m) schließt M erneut aus, F (-20m) nimmt M wieder auf
    await act2(f, { t: 'aufnahme', m: km, n: 'M' });
    for (const p of [h, m]) await wait(p, (k) => TK.state.groups[0].status === 'aktiv' && TK.groupState(TK.state.groups[0]).members.has(k), km);
    await h.evaluate(() => { const D = Date; const base = D.now(); Date.now = () => base + 70 * 60000; }); // H jetzt +25m
    await f.evaluate(() => { const D = Date; const base = D.now(); Date.now = () => base - 20 * 60000; }); // F jetzt -20m
    await act2(h, { t: 'ausschluss', m: km });
    await wait(m, () => TK.state.groups[0].status === 'draussen');
    await wait(f, (k) => !TK.groupState(TK.state.groups[0]).members.has(k), km);
    const hOldList = await fileOf(h, kh); // trägt H's vorgehende Uhr (+25m)
    await m.evaluate((g) => TK.updateGroup(g, { auto: false }), g2);
    await act2(f, { t: 'aufnahme', m: km, n: 'M' }); // F's Liste trägt -20m (< outAt von M!)
    const fNewList = await fileOf(f, kf);
    await m.evaluate((o) => TK.importGroupFile(o), fNewList.o);
    assert.equal(await m.evaluate(() => TK.state.groups[0].status), 'aktiv');
    await m.evaluate((o) => TK.importGroupFile(o), hOldList.o);
    assert.equal(await m.evaluate(() => TK.state.groups[0].status), 'aktiv');
    await wait(h, (k) => TK.groupState(TK.state.groups[0]).members.has(k), km);

    // 4. Schlüssel aus unterlegenem Zweig übersteht Neuladen; declined leert sich nach Schlüsselwechsel; kein unnötiges Doppel-REQ
    await f.evaluate((g) => TK.updateGroup(g, { auto: false }), g2);
    await h.evaluate((g) => TK.updateGroup(g, { auto: false }), g2);
    const dummyPk = await f.evaluate(() => TK.publicKey(TK.newSecret()));
    await f.evaluate(([g, k]) => TK.declineAsk(g, k), [g2, dummyPk]);
    assert.equal(await f.evaluate(() => TK.state.groups[0].declined.length), 1);
    await act2(f, { t: 'name', n: 'Chef-Zweig' });
    await act2(h, { t: 'ausschluss', m: km }); // H erzeugt neuen Schlüssel K_H auf unterlegenem Zweig
    const hFork = await fileOf(h, kh);
    await f.evaluate((o) => TK.importGroupFile(o), hFork.o);
    await f.evaluate(() => TK.loadGroups());
    assert.equal(await f.evaluate((k) => !!TK.state.groups[0].keys[k], hFork.k), true); // Schlüssel nach Reload erhalten
    await act2(f, { t: 'ausschluss', m: km }); // Schlüsselwechsel leert declined
    assert.equal(await f.evaluate(() => TK.state.groups[0].declined.length), 0);

    // 5. Normale Verbindung (< 50 Ereignisse) sendet genau ein REQ je Relay (kein doppelter 24h-Abruf)
    const r0 = [...relays.values()][0];
    const reqBefore = r0.log.filter((x) => x.startsWith('["REQ"')).length;
    const solo = await device();
    await solo.evaluate(() => TK.foundGroup('Einzel'));
    await wait(solo, () => TK.sync.status().online === 4);
    await solo.waitForTimeout(400);
    const reqAfter = r0.log.filter((x) => x.startsWith('["REQ"')).length;
    assert.equal(reqAfter - reqBefore, 1);

    for (const p of [f, h, m, solo]) await p.context().close();
  });
  await step('Gleichzeitige Schritte zweier Admins sperren kein neues Mitglied dauerhaft aus, echte Ausschlüsse bleiben', async () => {
    const f = await device(); const g2 = await f.evaluate(async () => { await TK.foundGroup('Zweige'); return TK.state.groups[0].id; });
    const act2 = (p, body) => p.evaluate(([i, x]) => TK.groupAct(i, x), [g2, body]);
    const auto = (p, on) => p.evaluate(([g, x]) => TK.updateGroup(g, { auto: x }), [g2, on]);
    const status = (p) => p.evaluate(() => TK.state.groups[0].status);
    const give = (p, o) => p.evaluate((x) => TK.importGroupFile(x), o);
    const listOf = async (p) => { const k = await pk(p); const o = JSON.parse((await p.evaluate(() => TK.groupFile(TK.state.groups[0]))).text); return { ...o, events: o.events.filter((e) => e.pubkey === k && /^(\{|liste\.)/.test(e.content)) }; };
    const join2 = async (n) => {
      const p = await device({ hash: `#beitritt-${await f.evaluate(() => TK.inviteCode(TK.state.groups[0]))}` }); await p.fill('#g-me', n); await p.click('#join-form .btn'); const k = await pk(p);
      await wait(f, ([g, y]) => TK.state.asks[g]?.some((z) => z.pk === y), [g2, k]); await act2(f, { t: 'aufnahme', m: k, n }); await wait(p, () => TK.state.groups[0].status === 'aktiv'); return p;
    };
    const h = await join2('H'); const x = await join2('X'); const kx = await pk(x); await act2(f, { t: 'admin', m: await pk(h) }); await wait(h, () => TK.canManage(TK.state.groups[0]));
    // Beide tragen X aus, ohne voneinander zu wissen. H's Zweig unterliegt und kennt die danach Aufgenommenen nicht.
    await auto(h, false); await act2(h, { t: 'ausschluss', m: kx }); const stale = await listOf(h); await act2(f, { t: 'ausschluss', m: kx });
    const n = await join2('N'); const o = await join2('O'); await wait(n, (k) => TK.groupState(TK.state.groups[0]).members.has(k), await pk(o)); for (const p of [f, n, o]) await auto(p, false);
    const ahead = (p, min) => p.evaluate((ms) => { const D = Date.now.bind(Date); Date.now = () => D() + ms; }, min * 60000);
    // O kennt den gemeinsamen Stand schon, bevor H's alte Liste eintrifft: H's eigene neue Liste hebt den Verdacht auf
    await give(n, stale); assert.equal(await status(n), 'draussen');
    await give(h, await listOf(f)); const merged = await listOf(h); await give(f, merged); await give(o, await listOf(f)); assert.equal(await status(o), 'aktiv');
    await give(o, stale); assert.equal(await status(o), 'draussen'); await give(o, merged); assert.equal(await status(o), 'aktiv');
    await o.evaluate(() => TK.loadGroups()); assert.equal(await status(o), 'aktiv'); // auch nach dem Neuladen
    // Echter Ausschluss: Eine ältere Liste, die O noch nennt, holt O nicht zurück, auch wenn F's Uhr 25 Minuten vorgeht
    await ahead(f, 25); await act2(f, { t: 'name', n: 'Zweige 2' }); const late = await listOf(f); await give(h, late);
    await act2(h, { t: 'ausschluss', m: await pk(o) }); await give(o, await listOf(h)); assert.equal(await status(o), 'draussen');
    await give(o, late); assert.equal(await status(o), 'draussen');
    // N hört von H nie wieder etwas, aber die Gruppe geht mit N weiter: Eine Liste, die sicher jünger ist, genügt
    await give(n, late); assert.equal(await status(n), 'draussen');
    await ahead(f, 45); await ahead(n, 70); await act2(f, { t: 'name', n: 'Zweige 3' }); await give(n, await listOf(f)); assert.equal(await status(n), 'aktiv');
    for (const p of [f, h, x, n, o]) await p.context().close();
  });
  await step('Ausgeschlossen heißt auf jedem Gerät ausgeschlossen, auch nach gleichzeitigen Schritten', async () => {
    const f = await device(); const g2 = await f.evaluate(async () => { await TK.foundGroup('Ende'); return TK.state.groups[0].id; });
    const act2 = (p, body) => p.evaluate(([i, x]) => TK.groupAct(i, x), [g2, body]);
    const auto = (p, on) => p.evaluate(([g, x]) => TK.updateGroup(g, { auto: x }), [g2, on]);
    const status = (p) => p.evaluate(() => TK.state.groups[0].status);
    const pass = async (from, to) => { const k = await pk(from); const o = JSON.parse((await from.evaluate(() => TK.groupFile(TK.state.groups[0]))).text); await to.evaluate((x) => TK.importGroupFile(x), { ...o, events: o.events.filter((e) => e.pubkey === k && /^(\{|liste\.)/.test(e.content)) }); };
    const ask = async (n) => { const p = await device({ hash: `#beitritt-${await f.evaluate(() => TK.inviteCode(TK.state.groups[0]))}` }); await p.fill('#g-me', n); await p.click('#join-form .btn'); await wait(f, (y) => Object.values(TK.state.asks)[0]?.some((z) => z.pk === y), await pk(p)); return p; };
    const join2 = async (n) => { const p = await ask(n); await act2(f, { t: 'aufnahme', m: await pk(p), n }); await wait(p, () => TK.state.groups[0].status === 'aktiv'); return p; };
    const h = await join2('H'); const z = await join2('Z'); await act2(f, { t: 'admin', m: await pk(h) }); await wait(h, () => TK.canManage(TK.state.groups[0]));
    // H nimmt E auf, während die Gründung H die Rechte entzieht: Die Aufnahme gilt nicht, und E erfährt das
    const e = await ask('E'); await wait(h, (y) => Object.values(TK.state.asks)[0]?.some((x) => x.pk === y), await pk(e)); for (const p of [h, e]) await auto(p, false);
    await act2(f, { t: 'kein-admin', m: await pk(h) }); await act2(h, { t: 'aufnahme', m: await pk(e), n: 'E' });
    await pass(h, e); assert.equal(await status(e), 'aktiv'); await pass(f, e); assert.equal(await status(e), 'draussen');
    await e.evaluate(() => TK.loadGroups()); assert.equal(await status(e), 'draussen');
    // Nimmt die Gründung E danach selbst auf, ist E wieder dabei
    await pass(f, h); assert.equal(await h.evaluate(() => TK.canManage(TK.state.groups[0])), false);
    await act2(f, { t: 'aufnahme', m: await pk(e), n: 'E' }); await pass(f, e); assert.equal(await status(e), 'aktiv');
    // H ist wieder Admin, wird ausgeschlossen und arbeitet offline weiter. Die eigene, viel jüngere Liste verdeckt den Ausschluss nicht.
    await act2(f, { t: 'admin', m: await pk(h) }); await pass(f, h); await act2(f, { t: 'ausschluss', m: await pk(h) });
    await h.evaluate(() => { const D = Date.now.bind(Date); Date.now = () => D() + 90 * 60000; }); await act2(h, { t: 'ausschluss', m: await pk(z) });
    await pass(f, h); assert.equal(await status(h), 'draussen');
    for (const p of [f, h, z, e]) await p.context().close();
  });
  } else {
  const b = await device();
  let link; let c; let d; let gid;
  const wait = (p, fn, arg) => p.waitForFunction(fn, arg, { timeout: 60000 });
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
    // Gleichzeitige Umbenennung: der ranghöhere Name gewinnt und wird nicht vom nachrangigen Zweig überschrieben
    await act(a, { t: 'name', n: 'Nord Chef' }); await act(c, { t: 'name', n: 'Nord Alt' });
    await c.evaluate((o) => TK.importGroupFile(o), await file(a)); await a.evaluate((o) => TK.importGroupFile(o), await file(c));
    for (const p of [a, c]) assert.equal(await p.evaluate(() => TK.groupState(TK.state.groups[0]).name), 'Nord Chef');
    await act(a, { t: 'name', n: 'Nord' });
    await act(a, { t: 'ausschluss', m: other }); await act(a, { t: 'ausschluss', m: more });
    await c.evaluate((g) => TK.updateGroup(g, { auto: true }), gid);
    await wait(c, () => TK.groupState(TK.state.groups[0]).members.size === 2);
  });
  await step('Gruppe übersteht Neustart und Umzug per Backup', async () => {
    await a.reload(); await a.waitForSelector('.people'); await wait(a, () => TK.sync.status().online === 4);
    const text = await c.evaluate(async () => (await TK.makeBackup('')).data.text());
    const e = await device();
    await e.evaluate(async (t) => { await TK.restoreBackup(await TK.readFile(new Blob([t])), 'replace'); }, text);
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
  assert.deepEqual(problems.filter((m) => PART !== 'cloud' || !m.startsWith('Failed to load resource')), []);
  console.log('Alle Schritte bestanden.');
  await browser.close(); server.close(); fs.rmSync(tmp, { recursive: true });
})().catch((e) => { console.error(e); process.exit(1); });
