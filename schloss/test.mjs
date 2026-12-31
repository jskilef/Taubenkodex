// Prüft die Passwortabfrage im echten Browser. Aufruf: node schloss/test.mjs (Playwright wie für tests/e2e.js, dazu origin/main)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const { chromium } = createRequire(join(root, 'tests/e2e.js'))('playwright');
const tmp = mkdtempSync(join(tmpdir(), 'schloss-'));
const [offen, zu] = ['offen', 'zu'].map((d) => join(tmp, d)); // Seite von main ohne und Seite dieses Branches mit Passwort
mkdirSync(offen);
execFileSync('tar', ['-x', '-C', offen], { input: execFileSync('git', ['-C', root, 'archive', 'origin/main'], { maxBuffer: 1e8 }) });
cpSync(root, zu, { recursive: true, filter: (f) => !/[\\/](\.git|node_modules)$/.test(f) });
const setzen = (passwort) => execFileSync(process.execPath, [join(zu, 'schloss/setzen.mjs')], { env: { ...process.env, PASSWORT: passwort } });
const ALT = 'Täubchen im Test 1'; const NEU = 'Täubchen im Test 2';
setzen(ALT);

let seite = offen;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = createServer((q, r) => {
  const f = join(seite, new URL(q.url, 'http://x').pathname.replace(/\/$/, '/index.html'));
  if (!f.startsWith(seite) || !existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream' }).end(readFileSync(f));
});
await new Promise((r) => { server.listen(0, r); });
const url = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch();
const fehler = [];
const geraet = async () => { const c = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE' }); await c.routeWebSocket(/^wss:/, () => {}); return c; };
const oeffnen = async (c, hash = '') => {
  const p = await c.newPage();
  p.on('pageerror', (e) => fehler.push(e.message));
  p.on('console', (m) => m.type() === 'error' && fehler.push(m.text()));
  await p.goto(url + hash);
  return p;
};
const gesperrt = async (p) => {
  await p.waitForSelector('input');
  await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => typeof TK), 'undefined', 'App darf nicht geladen sein');
  // Weiße Seite mit einem Textfeld, sonst nichts
  assert.deepEqual(await p.evaluate(() => [document.title, document.body.innerText.trim(), document.styleSheets.length, getComputedStyle(document.body).backgroundColor, document.body.querySelectorAll('*').length]), ['', '', 0, 'rgba(0, 0, 0, 0)', 2]);
};
const eingeben = async (p, passwort) => { await p.fill('input', passwort); await p.press('input', 'Enter'); };
const abgelehnt = async (p) => { await p.waitForFunction(() => { const f = document.querySelector('input'); return !f.disabled && f.value === ''; }); await gesperrt(p); };
const frei = async (p) => { await p.waitForFunction(() => document.body.dataset.route); assert.equal(await p.locator('#nav').isVisible(), true); assert.match(await p.title(), /Taubenkodex/); };
const namen = (p) => p.evaluate(() => TK.state.birds.map((b) => b.name).sort());
const step = async (name, fn) => { await fn(); console.log('ok  ', name); };
// Die neue Fassung lädt im Hintergrund und gilt ab dem nächsten Öffnen. waitForFunction wartet nicht auf Promises, deshalb der Umweg über self.stand
const uebernommen = (p, alt) => p.waitForFunction((k) => caches.keys().then((ks) => { self.stand = ks; }) && self.stand?.length === 1 && self.stand[0] !== k, alt);

try {
  const c = await geraet();
  let vorher; let stand;
  await step('Wer die Seite schon nutzt, wird nach dem Umschalten gefragt', async () => {
    let p = await oeffnen(c); await frei(p);
    await p.evaluate(async () => { const b = TK.state.birds[0]; b.name = 'Bleibt erhalten'; await TK.store.saveBird(b); });
    await p.evaluate(() => navigator.serviceWorker.ready);
    vorher = await namen(p); assert(vorher.includes('Bleibt erhalten'));
    [stand] = await p.evaluate(() => caches.keys());
    await p.close();
    seite = zu;
    p = await oeffnen(c); await uebernommen(p, stand); await p.close();
    p = await oeffnen(c); await gesperrt(p); await p.close();
  });
  await step('Falsches Passwort öffnet nicht', async () => {
    const p = await oeffnen(c); await gesperrt(p);
    await eingeben(p, 'ganz sicher falsch'); await abgelehnt(p);
    await p.close();
  });
  await step('Ein gesetzter Merker ohne Passwort öffnet nicht', async () => {
    const d = await geraet(); await d.addInitScript(() => localStorage.setItem('taubenkodex-schloss', 'ja'));
    await gesperrt(await oeffnen(d)); await d.close();
  });
  await step('Richtiges Passwort öffnet, alle Einträge sind noch da', async () => {
    const p = await oeffnen(c); await gesperrt(p); await eingeben(p, `${ALT} `); await frei(p);
    assert.deepEqual(await namen(p), vorher);
    assert(!JSON.stringify(await p.evaluate(() => ({ ...localStorage }))).includes(ALT), 'Passwort darf nicht gespeichert sein');
    await p.evaluate(() => navigator.serviceWorker.ready); await p.close();
  });
  await step('Danach keine Abfrage mehr: neu laden, neuer Tab, ohne Netz', async () => {
    const p = await oeffnen(c); await frei(p); await p.reload(); await frei(p);
    [stand] = await p.evaluate(() => caches.keys());
    await p.close();
    await c.setOffline(true);
    const q = await oeffnen(c); await frei(q); assert.deepEqual(await namen(q), vorher); await q.close();
    await c.setOffline(false);
  });
  await step('Links wie Einladungen führen nach der Eingabe ans Ziel', async () => {
    const d = await geraet(); const p = await oeffnen(d, '#statistik'); await gesperrt(p); await eingeben(p, ALT); await frei(p);
    assert.equal(await p.evaluate(() => document.body.dataset.route), 'statistik'); await d.close();
  });
  await step('Neues Passwort: einmal neu eingeben, Einträge bleiben', async () => {
    setzen(NEU);
    let p = await oeffnen(c); await frei(p); await uebernommen(p, stand); await p.close();
    p = await oeffnen(c); await gesperrt(p); await eingeben(p, ALT); await abgelehnt(p);
    await eingeben(p, NEU); await frei(p); assert.deepEqual(await namen(p), vorher);
    await p.reload(); await frei(p);
  });
  assert.deepEqual(fehler, []);
} finally {
  await browser.close(); server.close(); rmSync(tmp, { recursive: true, force: true });
}
