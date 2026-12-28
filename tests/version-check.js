// Prüft, ob eine geänderte App eine höhere Versionsnummer hat und ob sw.js alle App-Dateien im Offline-Cache führt.
// Aufruf: node tests/version-check.js <Vergleichsstand>
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });

// 1. Offline-Cache (sw.js) auf Vollständigkeit und vorhandene Dateien prüfen
const swCode = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const swCtx = {
  self: {},
  importScripts: (f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), swCtx),
  addEventListener: () => {},
};
swCtx.self = swCtx;
vm.createContext(swCtx);
const swFiles = vm.runInContext(`${swCode}\nFILES;`, swCtx);
const swSet = new Set(swFiles);
for (const f of swFiles) {
  if (f !== './' && !fs.existsSync(path.join(ROOT, f))) {
    console.error(`sw.js nennt eine fehlende Datei: ${f}`);
    process.exit(1);
  }
}
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
const css = fs.readFileSync(path.join(ROOT, 'css/style.css'), 'utf8');
const expected = [
  'index.html',
  ...[...html.matchAll(/<(?:script[^>]+src|link[^>]+href)="([^"]+)"/g)].map((m) => m[1]),
  ...(manifest.icons || []).map((i) => i.src),
  ...[...css.matchAll(/url\(\.\.\/([^)]+)\)/g)].map((m) => m[1]),
];
const missing = [...new Set(expected)].filter((f) => !swSet.has(f));
if (missing.length) {
  console.error(`In sw.js (FILES) fehlen Dateien aus index.html/manifest/css:\n${missing.join('\n')}`);
  process.exit(1);
}

// 2. Versionsnummer muss bei geänderter App streng steigen
const cmp = (a, b) => {
  const pa = a.split('.').map(Number); const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};
const arg = process.argv[2] || 'origin/main';
const ref = /^0+$/.test(arg) ? 'HEAD~1' : arg;
let base;
try { base = git('merge-base', ref, 'HEAD').trim(); } catch { console.log('Kein Vergleichsstand, Versionsprüfung übersprungen (sw.js ok)'); process.exit(0); }
const changed = git('diff', '--name-only', base, 'HEAD', '--', 'index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'fonts', 'icons', 'vendor').split('\n').filter(Boolean);
const version = (rev) => /'([\d.]+)'/.exec(git('show', `${rev}:js/version.js`))[1];
if (changed.length && cmp(version('HEAD'), version(base)) <= 0) {
  console.error(`Geändert seit ${base.slice(0, 7)}, aber js/version.js ist ${version('HEAD')} statt höher als ${version(base)}:\n${changed.join('\n')}`);
  process.exit(1);
}
console.log(changed.length ? `${version(base)} → ${version('HEAD')}, ${changed.length} Dateien geändert, sw.js ok` : 'App unverändert, sw.js ok');
