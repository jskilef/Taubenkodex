// Setzt beim Veröffentlichen das echte Impressum in impressum.html ein. Name und Anschrift kommen aus der Umgebungsvariable
// IMPRESSUM (auf GitHub ein Secret) und stehen so nie im Repository. Erste Zeile: voller Name, darunter die Anschrift.
// Aufruf: IMPRESSUM=… node tools/impressum.js [Datei]. Gibt die Angaben selbst nie aus, denn Protokolle sind öffentlich.
const fs = require('fs');
const path = require('path');

const file = process.argv[2] || path.join(__dirname, '..', 'impressum.html');
const fail = (why) => { console.error(`Impressum nicht eingesetzt: ${why}`); process.exit(1); };
const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const lines = (process.env.IMPRESSUM || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
if (!lines.length) fail('Das Secret IMPRESSUM fehlt (README, „Impressum“).');
if (lines.length < 3) fail('Es braucht mindestens drei Zeilen: voller Name, Straße mit Hausnummer, Postleitzahl mit Ort.');
if (/Vorname Nachname|Musterstra(ß|ss)e|Musterstadt/i.test(lines.join('\n'))) fail('Das Secret IMPRESSUM enthält noch die Beispielangaben.');

const html = fs.readFileSync(file, 'utf8');
const parts = html.split(/<!-- IMPRESSUM:(?:ANFANG|ENDE) -->/);
if (parts.length !== 3) fail(`Die Markierungen in ${path.basename(file)} fehlen oder kommen mehrfach vor.`);
fs.writeFileSync(file, `${parts[0]}<address>${lines.map(esc).join('<br>')}</address>${parts[2]}`);
console.log('Impressum eingesetzt.');
