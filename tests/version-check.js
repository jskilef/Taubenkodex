// Prüft, ob eine geänderte App eine neue Versionsnummer hat. Aufruf: node tests/version-check.js <Vergleichsstand>
// Der Offline-Speicher richtet sich nach der Nummer: Ohne neue sähe niemand die Änderung.
const { execFileSync } = require('child_process');
const path = require('path');

const git = (...args) => execFileSync('git', args, { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
const base = git('merge-base', process.argv[2] || 'origin/main', 'HEAD').trim();
const changed = git('diff', '--name-only', base, 'HEAD', '--', 'index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'fonts', 'icons', 'vendor').split('\n').filter(Boolean);
const version = (rev) => /'([\d.]+)'/.exec(git('show', `${rev}:js/version.js`))[1];
if (changed.length && version(base) === version('HEAD')) {
  console.error(`Geändert seit ${base.slice(0, 7)}, aber js/version.js ist noch ${version('HEAD')}:\n${changed.join('\n')}`);
  process.exit(1);
}
console.log(changed.length ? `${version(base)} → ${version('HEAD')}, ${changed.length} Dateien geändert` : 'App unverändert');
