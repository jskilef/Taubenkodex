# Taubenkodex

Digitales Pflegebuch für Taubenschützer:innen und Pflegestellen, im Stil eines Pokédex. Alles läuft im Browser: kein Konto, kein eigener Server, kein Tracking. Zwei kleine Bibliotheken liegen in `vendor/` bei, nachgeladen wird nichts.

## Starten

- **Ausprobieren:** `index.html` doppelklicken. Kein Build nötig.
- **Als App auf dem Smartphone (mit Offline-Modus):** Der Ordner muss über `https` erreichbar sein, zum Beispiel über GitHub Pages (Settings → Pages → Branch wählen). Danach im Browser „Zum Startbildschirm hinzufügen“.
- **Lokal mit Server:** `python3 -m http.server` im Ordner, dann `http://localhost:8000` öffnen.

Daten gehören immer zu einem Browser und einer Adresse. Wer die App umzieht, nimmt sie per Backup mit.

## Bedienung

Die Startseite „In Pflege“ zeigt nur die Tauben, die gerade da sind. Der „Kodex“ daneben enthält alle. Wer als „Haustaube“ dauerhaft ein Zuhause gefunden hat, belegt keinen Pflegeplatz mehr; die Pflegedauer endet mit dem Einzug. Verstorbene lassen sich dort über „Filter und Sortierung“ einzeln anzeigen.

## Aufbau

| Datei | Inhalt |
|---|---|
| `js/util.js` | Maskiertes HTML, Datum, Dialoge, Dateiausgabe |
| `js/model.js` | Datenmodell, Prüfung, Privatsphäre-Filter, Statistik |
| `js/store.js` | IndexedDB, Einstellungen, Beispieltauben |
| `js/groups.js` | Gruppen: signierte Mitgliederliste, Admin-Rechte, Schlüsselwechsel |
| `js/relay.js` | Automatischer Abgleich über Nostr-Relays |
| `js/vault.js` | Backup, Gruppendateien, Ordner, Google Drive |
| `js/images.js` | Fotoverkleinerung, gezeichnete Platzhalter |
| `js/view-*.js`, `js/app.js` | Ansichten und Navigation |
| `sw.js`, `manifest.webmanifest` | Installation und Offline-Modus |

Neue Dateien auch in `sw.js` in die Liste `FILES` eintragen.

## Gruppen

Eine Gruppe sieht zusammengezählte Zahlen: Aufnahmen, Belegung, Befunde, Ausgänge und Situationen. Steckbriefe, Namen, Fotos und Orte bleiben auf dem eigenen Gerät.

Übertragen wird pro Taube ein anonymer Datensatz (Aufnahmemonat, Alter, Status, Situation, Pflegedauer, vorgegebene Befund-Tags), damit sich die Statistik filtern lässt. Die App zeigt nur Summen. In sehr kleinen Gruppen lässt sich trotzdem erschließen, von wem eine Zahl stammt.

**Zurückgestellt:** das Teilen einzelner Steckbriefe. Der Code ist noch da und getestet, aber über `TK.FEATURES.steckbriefe` in `js/model.js` abgeschaltet.

**So geht es:** Eine Person gründet die Gruppe und zeigt den QR-Code oder verschickt den Link. Die andere tippt darauf, gibt einen Namen ein und fragt an. Eine Admin-Person tippt auf „Aufnehmen“. Ab dann gleichen sich die Geräte von selbst ab, auch wenn nie zwei gleichzeitig online sind. Einladungslinks setzen voraus, dass die App unter einer Webadresse läuft.

**Admins** nehmen auf, schließen aus, benennen um und ernennen weitere Admins. Wer die Gruppe gegründet hat, steht ganz oben und kann nicht ausgeschlossen werden. Unter Admins gilt: Wer früher ernannt wurde, darf spätere entmachten oder ausschließen, nicht umgekehrt.

**Ausschluss** erzeugt sofort einen neuen Gruppenschlüssel, den nur die Verbliebenen bekommen. Alte Einladungslinks verfallen. Was die ausgeschlossene Person bereits empfangen hat, lässt sich nicht zurückholen. Mitglieder, deren Gerät noch nichts vom Ausschluss weiß, erfahren davon beim nächsten Verbinden, bevor sie selbst etwas senden.

### Technik und Grenzen

- Es gibt keinen zentralen Server. Zwischenspeicher sind mehrere unabhängige öffentliche [Nostr](https://github.com/nostr-protocol/nips)-Relays (voreingestellt in `js/relay.js`, pro Gruppe änderbar, auch ein eigenes ist möglich). Fällt eines aus, übernehmen die anderen. Jedes Gerät hält eine vollständige Kopie und füllt Lücken wieder auf.
- Inhalte sind mit AES-256-GCM verschlüsselt und signiert (BIP-340). Relays sehen IP-Adresse, Zeitpunkt, Anzahl und Größe der Einträge und einen zufälligen Geräteschlüssel, aber keine Namen, Orte oder Tauben.
- Zurückgezogenes wird auf den Relays durch einen leeren Eintrag ersetzt, und alles trägt ein Ablaufdatum von 90 Tagen. Öffentliche Relays sind nicht verpflichtet, sich daran zu halten.
- Die Mitgliederliste ist eine Kette signierter Schritte. Handeln zwei Admins gleichzeitig, setzt sich der ranghöhere Zweig durch, und das Gerät der anderen Person wiederholt ihre Schritte darauf. Nach etwa 100 Aufnahmen und Ausschlüssen stößt die Liste an die Nachrichtengröße der Relays. Dann hilft eine neue Gruppe.
- Ein Gerät entspricht einem Mitglied. Wer Handy und Tablet nutzt, tritt mit beiden bei. Dasselbe Backup nicht auf zwei Geräten gleichzeitig weiterverwenden.
- Der Abgleich läuft, solange die App geöffnet ist.
- Ohne Relays geht es auch: per Gruppendatei oder über einen gemeinsamen Cloud-Ordner („Weitere Einstellungen“ in der Gruppe).
- Eine unabhängige Sicherheitsprüfung gab es nicht. Getestet ist der Abgleich gegen nachgebaute Relays.

## Privatsphäre

- Jede Taube folgt dem Profil-Standard oder einer eigenen Einstellung: *nur für mich* oder *anonym zur Gruppenstatistik*. Voreingestellt ist *nur für mich*. Beim Gründen und Beitreten fragt die App einmal nach.
- Freitexte und selbst angelegte Tags werden nie übertragen, eigene Tags zählen als „Sonstiges“. Die Vorschau im Steckbrief zeigt genau, was von einer Taube in die Statistik eingeht.
- Fotos verlieren beim Hinzufügen alle Metadaten (EXIF mit Standort, Zeitpunkt und Gerät), noch bevor sie gespeichert werden. Dasselbe gilt für Fotos aus eingespielten Backups. Das Original in der Galerie bleibt unverändert.
- Die Daten auf dem Gerät selbst sind nicht verschlüsselt. Schutz bietet die Gerätesperre.

## Backup

JSON-Datei mit allen Daten samt Fotos, auf Wunsch mit Passwort (PBKDF2 mit 600.000 Runden, AES-256-GCM). Ablage per Download, Teilen-Menü (Smartphone) oder direkt in einen synchronisierten Ordner (Chrome und Edge am Computer). Die App erinnert an fällige Backups. Automatisch im Hintergrund sichern kann eine reine Browser-App nicht.

### Google Drive einrichten (optional)

1. In der [Google Cloud Console](https://console.cloud.google.com/) ein Projekt anlegen und die *Google Drive API* aktivieren.
2. OAuth-Zustimmungsbildschirm einrichten, Bereich `drive.file`, sich selbst als Testnutzer:in eintragen.
3. OAuth-Client-ID vom Typ *Webanwendung* erstellen und die Adresse der App als autorisierte JavaScript-Quelle eintragen.
4. Client-ID in der App unter Backup eintragen.

Erst beim Tippen auf „Zu Drive sichern“ wird Google kontaktiert. Die App sieht nur selbst angelegte Dateien. Der Ablauf ist bisher nur gegen eine simulierte Schnittstelle getestet.

## Test

```bash
node tests/e2e.js
```

Drei Teile laufen gleichzeitig (`allein`, `zahlen`, `gruppen`), einzeln per Argument. Braucht [Playwright](https://playwright.dev/) mit Chromium.

Die App ersetzt keine tierärztliche Beratung. Schrift: Rubik, SIL Open Font License (`fonts/OFL.txt`).
