// Neues Passwort setzen. Alle müssen es danach einmal neu eingeben.
//   node schloss/setzen.mjs                  erzeugt ein zufälliges Passwort und zeigt es an
//   PASSWORT='…' node schloss/setzen.mjs     nimmt ein eigenes
// Schreibt nur Salz und Prüfwert in pruefwert.js. Beides ist öffentlich, das Passwort selbst gehört nie ins Repository.
import { createHash, pbkdf2Sync, randomBytes, randomInt } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ZEICHEN = 'abcdefghjkmnpqrstuvwxyz23456789'; // ohne leicht verwechselbare
const zufall = () => Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => ZEICHEN[randomInt(ZEICHEN.length)]).join('')).join('-');
const passwort = (process.env.PASSWORT ?? zufall()).normalize('NFC').trim();
if (passwort.length < 12) {
  console.error('Bitte mindestens 12 Zeichen: Der Prüfwert ist öffentlich, ein kurzes Passwort ließe sich damit durch Ausprobieren finden.');
  process.exit(1);
}
const salz = randomBytes(16).toString('hex');
const schluessel = pbkdf2Sync(passwort, salz, 600000, 32, 'sha256').toString('hex'); // wie in schloss.js
const pruefwert = createHash('sha256').update(schluessel).digest('hex');
writeFileSync(join(import.meta.dirname, 'pruefwert.js'), `// Erzeugt von setzen.mjs, nicht von Hand ändern\nself.TK_SCHLOSS = { salz: '${salz}', pruefwert: '${pruefwert}' };\n`);
console.log(process.env.PASSWORT === undefined ? `Neues Passwort: ${passwort}` : 'Passwort gesetzt.');
