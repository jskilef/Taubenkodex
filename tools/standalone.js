// Baut aus der App eine einzige HTML-Datei (taubenkodex.html), die ohne weitere Dateien läuft.
// Aufruf: node tools/standalone.js [Zieldatei]. Nach jeder Änderung an der App neu aufrufen.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'taubenkodex.html'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n?/g, '\n');
const data = (f, type) => `data:${type};base64,${fs.readFileSync(path.join(ROOT, f)).toString('base64')}`;
const stop = (msg) => { console.error(msg); process.exit(1); };

let html = read('index.html');
const swap = (what, from, to) => {
  const next = html.replace(from, to);
  if (next === html) stop(`index.html hat sich geändert, nicht gefunden: ${what}`);
  html = next;
};

const css = read('css/style.css').replace(/url\(\.\.\/([^)]+\.woff2)\)/g, (_, f) => `url(${data(f, 'font/woff2')})`);
if (/<\/style/i.test(css)) stop('css/style.css enthält „</style“ und lässt sich nicht einbetten');
swap('Stylesheet', /<link rel="stylesheet" href="([^"]+)">/, () => `<style>\n${css}</style>`);
swap('Symbol', 'href="icons/icon.svg"', () => `href="${data('icons/icon.svg', 'image/svg+xml')}"`);
swap('Symbol für iOS', 'href="icons/icon-180.png"', () => `href="${data('icons/icon-180.png', 'image/png')}"`);
swap('Manifest', /<link rel="manifest"[^>]*>\n/, '');

// Jedes Skript wird über seinen Fingerabdruck erlaubt. Anderes Skript im HTML bleibt verboten wie in der App.
const hashes = [];
swap('Skripte', /<script src="([^"]+)"><\/script>/g, (_, f) => {
  const code = `\n// ${f}\n${read(f)}\n`;
  if (/<\/script|<!--/i.test(code)) stop(`${f} enthält „</script“ oder „<!--“ und lässt sich nicht einbetten`);
  hashes.push(`'sha256-${crypto.createHash('sha256').update(code).digest('base64')}'`);
  return `<script>${code}</script>`;
});
swap('Sicherheitsregeln', /<!-- Alles nur von der eigenen Seite[^\n]*-->\n<meta http-equiv="Content-Security-Policy"[^>]*>/, () => `<!-- Alles steckt in dieser Datei. Einzige Ausnahme nach außen: Relays für Gruppen (wss, nur mit Gruppe). -->
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${hashes.join(' ')}; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; connect-src wss:; form-action 'none'; base-uri 'none'">`);

const version = /'([\d.]+)'/.exec(read('js/version.js'))[1];
const notice = `Taubenkodex ${version} als einzelne Datei, erzeugt mit tools/standalone.js. Nicht von Hand ändern.
Copyright (C) 2026 jskilef, AGPL-3.0-or-later. Quellcode und Lizenztext: https://github.com/jskilef/Taubenkodex

Enthalten sind außerdem:

== @noble/curves und @noble/hashes ==
${read('vendor/LICENSE-noble')}

== qrcode-generator ==
${read('vendor/LICENSE-qrcode')}

== Schrift Rubik ==
${read('fonts/OFL.txt')}`;
if (notice.includes('--' + '>')) stop('Ein Lizenztext beendet den HTML-Kommentar');
swap('Anfang', '<head>\n<meta charset="utf-8">', () => `<head>\n<meta charset="utf-8">\n<!--\n${notice}\n-->`);

const left = /<(?:script[^>]+src|link[^>]+href)="(?!data:)[^"]*"/.exec(html) || /url\((?!data:)[^)]*\)/.exec(css);
if (left) stop(`Nicht eingebettet: ${left[0]}`);
fs.writeFileSync(OUT, html);
console.log(`${path.relative(process.cwd(), OUT)}: Version ${version}, ${Math.round(Buffer.byteLength(html) / 1024)} KB`);
