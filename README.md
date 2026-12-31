# Taubenkodex

Digitales Pflegebuch für Taubenschützer:innen und Pflegestellen, im Stil eines Pokédex. Alles läuft im Browser: kein Konto, kein eigener Server, kein Tracking. Zwei kleine Bibliotheken liegen in `vendor/` bei, nachgeladen wird nichts.

## Starten

- **Ausprobieren:** `index.html` doppelklicken. Kein Build nötig.
- **Als App auf dem Smartphone (mit Offline-Modus):** Der Ordner muss über `https` erreichbar sein, zum Beispiel über GitHub Pages (Settings → Pages → Branch wählen, mit eigenem Impressum siehe „Impressum“). Danach im Browser „Zum Startbildschirm hinzufügen“.
- **Lokal mit Server:** `python3 -m http.server` im Ordner, dann `http://localhost:8000` öffnen.

Daten gehören immer zu einem Browser und einer Adresse. Wer die App umzieht, nimmt sie per Backup mit.

## Bedienung

Die Startseite „In Pflege“ zeigt nur die Tauben, die gerade da sind. Der „Kodex“ daneben enthält alle. Wer als „Haustaube“ dauerhaft ein Zuhause gefunden hat, belegt keinen Pflegeplatz mehr; die Pflegedauer endet mit dem Einzug. Dort lässt sich oben nach Status auswählen.

### Tagesübersicht

Oben auf der Startseite steht, was der Tag bringt. Suche, Filter und Karten folgen darunter unter „Meine Tauben“.

- **Tagebucheintrag:** Schnelleintrag für jede Taube, die gerade da ist, mit dem Zeitpunkt des letzten Eintrags in der Auswahl.
- **Heute:** Medikamente, Wiegen, Impfungen und eigene Aufgaben, jeweils direkt zum Abhaken oder Eintragen. Der Fortschritt zählt jede Gabe einzeln. Überfälliges steht getrennt daneben. Ausgelassenes und Verschobenes zählt nie als erledigt.
- **Braucht Aufmerksamkeit:** Gewichtsveränderungen, gestern nicht abgehakte Gaben, Überfälliges, endende Behandlungen und auf Wunsch fehlende Tagebucheinträge. Gestern vergessene Gaben lassen sich von dort direkt nachtragen, frühere über den Pfeil in „Medikamente“. Hinweise lassen sich ausblenden, bis morgen oder bis sich etwas ändert. An den Einträgen ändert das nichts.
- **Demnächst:** Termine der nächsten 3, 7 oder 14 Tage.
- **Zahnrad:** Abschnitte, Reihenfolge, Auf- und Zugeklapptes, Schwelle für Gewichtsveränderungen und Zeiträume.

**Ans Wiegen erinnern** lässt sich je Taube im Tagebuch einstellen. Ein eingetragenes Gewicht erledigt die Erinnerung. **Aufgaben** gibt es einmalig oder als Serie (täglich, wöchentlich, monatlich, eigener Abstand), mit oder ohne Taube. Bei Serien lässt sich ein einzelner Termin oder alles ändern. Ist eine Taube nicht mehr da, ruhen ihre Aufgaben.

Die Hinweise zeigen nur, was in den eigenen Einträgen steht. Die Schwelle für Gewichtsveränderungen (voreingestellt 8 % innerhalb von 7 Tagen) ist eine Anzeigeeinstellung, kein medizinischer Grenzwert. Erinnert wird nur in der geöffneten App, Push-Nachrichten gibt es nicht.

## Aufbau

| Datei | Inhalt |
|---|---|
| `js/util.js` | Maskiertes HTML, Datum, Dialoge, Dateiausgabe |
| `js/model.js` | Datenmodell, Prüfung, Privatsphäre-Filter, Statistik |
| `js/store.js` | IndexedDB, Einstellungen, Beispieltauben |
| `js/groups.js` | Gruppen: signierte Mitgliederliste, Admin-Rechte, Schlüsselwechsel |
| `js/relay.js` | Automatischer Abgleich über Nostr-Relays |
| `js/version.js` | Versionsnummer |
| `js/vault.js` | Backup-Dateien, Verschlüsselung, Gruppendateien, Ordner |
| `js/config.js` | Kennungen für die Cloud-Anbieter |
| `js/cloud.js` | Anmeldung und Dateizugriff bei Dropbox, Google Drive, OneDrive, Ordner |
| `js/autobackup.js` | Automatisches Backup: wann, was, wie lange |
| `js/view-diary.js` | Tagebuch einer Taube mit Gewichtskurve |
| `js/view-vaccines.js` | Impfpass mit Erinnerungen für Zweitimpfung/Auffrischung und Kalender-Export |
| `js/view-meds.js` | Tägliche Medikamenten-Checkliste und Gaben-Schalter |
| `js/tasks.js` | Eigene Aufgaben: Datenmodell, Wiederholungen, Termine (reine Funktionen) |
| `js/dashboard.js` | Tagesübersicht berechnen: Heute, Hinweise, Demnächst (reine Funktionen) |
| `js/view-tasks.js` | Aufgabenliste, Formular, Aktionen je Termin |
| `js/view-dashboard.js` | Tagesübersicht anzeigen und anpassen |
| `js/view-files.js` | Hinterlegte Dateien pro Taube (PDFs, Bilder ohne Metadaten, Text) |
| `js/images.js` | Fotos zuschneiden und verkleinern, gezeichnete Platzhalter |
| `js/view-*.js`, `js/app.js` | Ansichten und Navigation |
| `sw.js`, `manifest.webmanifest` | Installation und Offline-Modus |
| `impressum.html`, `tools/impressum.js` | Impressum mit Platzhalter, echte Angaben erst beim Veröffentlichen |

Neue Dateien auch in `sw.js` in die Liste `FILES` eintragen.

### Datenmodell der Tagesübersicht

Die Übersicht speichert nichts doppelt. Gaben, Gewichte und Impfungen liest sie aus der Taube, alle Termine werden jedes Mal ausgerechnet. Neu gespeichert wird nur:

| Ort | Inhalt |
|---|---|
| Bereich `tasks` | Aufgaben: `title`, `birdId`, `date`, `time`, `notes`, `important`, Wiederholung (`unit` = `tag`, `woche`, `monat` oder leer, `every`, `until`), `since` (ab wann der jetzige Plan gilt), `planAt` (wann Beginn oder Abstand zuletzt geändert wurden) und `log` |
| `bird.weigh` | Wiege-Erinnerung: `every` (Tage), `from`, `skip` (ausgelassener Tag), `laterOn`/`laterTo` (verschoben am/auf), sonst `null` |
| `settings.dash` | Einstellungen der Übersicht und ausgeblendete Hinweise |

`log` hält je Termin fest, was geschehen ist, unter dem ursprünglich geplanten Tag: `s` (`erledigt`, `ausgelassen`, `weg` oder leer), `on` (Tag der Erledigung), `to` (verschoben auf), `edit` (Abweichungen nur für diesen Termin), `was` (Angaben beim Abhaken, falls die Serie seither geändert wurde), `re` (ausdrücklich wieder geöffnet), `at` (Zeitpunkt der Änderung). Deshalb bleibt der Verlauf, wenn sich der Plan ändert. Übernimmt eine andere Taube eine Aufgabe mit Verlauf, entsteht eine neue Aufgabe: Erledigtes bleibt bei der bisherigen Taube. Gerechnet wird mit Kalendertagen, nicht mit Stunden: Zeitumstellung und Schaltjahre verschieben nichts, monatlich am 31. heißt in kürzeren Monaten am letzten Tag.

**Umstieg:** Beim ersten Öffnen mit 0.13.0 wird die Datenbank von Version 3 auf 4 gehoben. Dabei kommt nur der leere Bereich `tasks` dazu, vorhandene Einträge werden nicht umgeschrieben. Fehlt `weigh` oder `dash`, gelten die Vorgaben. Zurück zu 0.12 geht es im selben Browser danach nicht mehr.

## Gruppen

Eine Gruppe sieht zusammengezählte Zahlen: Aufnahmen, Belegung, Befunde, Ausgänge und Situationen. Steckbriefe, Namen, Fotos und Orte bleiben auf dem eigenen Gerät.

Übertragen wird pro Taube ein Datensatz (Aufnahmemonat, Alter, Status, Situation, Pflegedauer, vorgegebene Befund-Tags), damit sich die Statistik filtern lässt. Die App zeigt nur Summen. **Anonym ist das nicht:** Jeder Datensatz kommt unterschrieben auf den Geräten der Mitglieder an. Wer sich technisch auskennt, kann dort in jeder Gruppe nachsehen, von welcher Pflegestelle er stammt.

**Zurückgestellt:** das Teilen einzelner Steckbriefe. Der Code ist noch da und getestet, aber über `TK.FEATURES.steckbriefe` in `js/model.js` abgeschaltet.

**So geht es:** Eine Person gründet die Gruppe und zeigt den QR-Code oder verschickt den Link. Die andere tippt darauf, gibt einen Namen ein und fragt an. Eine Admin-Person tippt auf „Aufnehmen“. Ab dann gleichen sich die Geräte von selbst ab, auch wenn nie zwei gleichzeitig online sind. Einladungslinks setzen voraus, dass die App unter einer Webadresse läuft.

**Admins** nehmen auf, schließen aus, benennen um und ernennen weitere Admins. Wer die Gruppe gegründet hat, steht ganz oben und kann nicht ausgeschlossen werden. Unter Admins gilt: Wer früher ernannt wurde, darf spätere entmachten oder ausschließen, nicht umgekehrt.

**Ausschluss** erzeugt sofort einen neuen Gruppenschlüssel, den nur die Verbliebenen bekommen. Alte Einladungslinks verfallen. Was die ausgeschlossene Person bereits empfangen hat, lässt sich nicht zurückholen. Mitglieder, deren Gerät noch nichts vom Ausschluss weiß, erfahren davon beim nächsten Verbinden, bevor sie selbst etwas senden.

### Technik und Grenzen

- Es gibt keinen zentralen Server. Zwischenspeicher sind mehrere unabhängige öffentliche [Nostr](https://github.com/nostr-protocol/nips)-Relays (voreingestellt in `js/relay.js`, pro Gruppe änderbar, auch ein eigenes ist möglich). Fällt eines aus, übernehmen die anderen. Jedes Gerät hält eine vollständige Kopie und füllt Lücken wieder auf.
- Inhalte sind mit AES-256-GCM verschlüsselt und signiert (BIP-340). Relays sehen IP-Adresse, Zeitpunkt, Anzahl und Größe der Einträge und einen zufälligen Geräteschlüssel, aber keine Namen, Orte oder Tauben.
- Zurückgezogenes wird auf den Relays durch einen leeren Eintrag ersetzt, und alles trägt ein Ablaufdatum von 90 Tagen. Öffentliche Relays sind nicht verpflichtet, sich daran zu halten.
- Die Mitgliederliste ist eine Kette signierter Schritte. Handeln zwei Admins gleichzeitig, setzt sich der ranghöhere Zweig durch, und das Gerät der anderen Person wiederholt ihre Schritte darauf. Lange Listen werden automatisch auf mehrere Relay-Nachrichten aufgeteilt (bis zu 5.000 Schritte).
- Ein Gerät entspricht einem Mitglied. Wer Handy und Tablet nutzt, tritt mit beiden bei. Dasselbe Backup nicht auf zwei Geräten gleichzeitig weiterverwenden.
- Der Abgleich läuft, solange die App geöffnet ist.
- Ohne Relays geht es auch: per Gruppendatei oder über einen gemeinsamen Cloud-Ordner („Weitere Einstellungen“ in der Gruppe).
- Eine unabhängige Sicherheitsprüfung gab es nicht. Getestet ist der Abgleich gegen nachgebaute Relays.

## Privatsphäre

- Jede Taube folgt dem Profil-Standard oder einer eigenen Einstellung: *nur für mich* oder *Zahlen für die Gruppenstatistik*. Voreingestellt ist *nur für mich*. Beim Gründen und Beitreten fragt die App einmal nach.
- Tagebuch (Gewicht, Fütterung, Kot, Zustand), Impfpass, hinterlegte Dateien, abgehakte Medikamentengaben, Aufgaben, Wiege-Erinnerungen und Einstellungen der Übersicht bleiben immer auf dem Gerät und in eigenen Backups.
- Freitexte und selbst angelegte Tags werden nie übertragen, eigene Tags zählen als „Sonstiges“. Die Vorschau im Steckbrief zeigt genau, was von einer Taube in die Statistik eingeht.
- Fotos verlieren beim Hinzufügen alle Metadaten (EXIF mit Standort, Zeitpunkt und Gerät), noch bevor sie gespeichert werden. Dasselbe gilt für Fotos aus eingespielten Backups. Das Original in der Galerie bleibt unverändert.
- „Alle Daten löschen“ fragt bei Gruppen nach: *Austreten* zieht die eigenen Zahlen auch bei den anderen zurück. *Mitglied bleiben* ist für den Umzug per Backup gedacht, weil altes und neues Gerät denselben Schlüssel haben.
- Die Daten auf dem Gerät selbst sind nicht verschlüsselt. Schutz bietet die Gerätesperre.

## Backup

Download oder Teilen-Menü, eine Datei mit allen Daten samt Fotos, auf Wunsch mit Passwort. Mit Passwort ist das Backup verschlüsselt (PBKDF2 mit 600.000 Runden, AES-256-GCM). Vor der Erfolgsmeldung öffnet die App die Datei zur Probe. Sie erinnert an fällige Backups.

Aufbau: erste Zeile die Daten, danach je Zeile ein Foto, jede Zeile für sich JSON. Dateien bis 0.9.0 (alles in einer Zeile) liest die App weiter.

Seit 0.13.0 gilt Format 3, mit Aufgaben, Wiege-Erinnerungen und Einstellungen der Übersicht. Ältere Apps lehnen es ab, statt etwas davon still wegzulassen. Backups in Format 1 und 2 lassen sich weiter einspielen: Beim Zusammenführen bleiben die Aufgaben auf dem Gerät, beim Ersetzen verschwinden sie wie alles andere. Beim Zusammenführen zweier Stände derselben Aufgabe zählt je Termin die spätere Änderung. Verschobenes aus einem Stand mit älterem Plan bleibt dabei weg. Einstellungen kommen nur beim Ersetzen mit.

### Zurückgestellt: automatisches Backup

Der Code ist noch da und getestet, aber über `TK.FEATURES.autoBackup` in `js/model.js` abgeschaltet. Zum Einschalten zusätzlich die Adressen aus dem Kopf von `js/cloud.js` in der CSP der `index.html` ergänzen. Der Rest dieses Abschnitts gilt nur dann.

**Automatisch:** Unter „Backup“ einmal einen Speicherort verbinden. Danach sichert die App kurz nach jeder Änderung. Ist sie geschlossen, kann sie nichts tun und holt es beim nächsten Öffnen nach.

| Speicherort | Wie selbstständig? |
|---|---|
| Dropbox | dauerhaft nach einmaliger Anmeldung |
| Google Drive | Zugang gilt etwa eine Stunde, danach ein Tipp zur Bestätigung. Ohne eigenen Server vergibt Google nichts Längeres. |
| OneDrive | Zugang gilt höchstens 24 Stunden, danach ein Tipp zur Bestätigung |
| Ordner am Computer (Chrome, Edge) | dauerhaft, wenn der Browser den Zugriff dauerhaft erlaubt. Deckt iCloud, Nextcloud und alles ab, was einen Ordner abgleicht. |

Die Startseite bittet erst um Bestätigung, wenn Änderungen seit 20 Stunden ungesichert sind.

- Pro Gerät und Tag ein Stand. Behalten werden die letzten 10 Sicherungstage und je ein Stand der letzten 6 Monate.
- Fotos liegen einzeln daneben und werden nur einmal hochgeladen. Gelöschte Fotos verschwinden, sobald kein behaltener Stand sie mehr braucht.
- Mit Passwort (empfohlen) ist alles verschlüsselt (PBKDF2 mit 600.000 Runden, AES-256-GCM). Auf dem Gerät liegt nur der abgeleitete, nicht auslesbare Schlüssel. Der Cloud-Zugang liegt in der Browser-Datenbank.
- Es ist ein Backup, kein Abgleich: Zwei Geräte am selben Speicher sichern getrennt nebeneinander.

### Cloud-Anbieter freischalten

Einmalig durch die Person, die die App bereitstellt. Alle anderen tippen nur auf „verbinden“. Voraussetzung ist eine feste https-Adresse, zum Beispiel `https://name.github.io/Taubenkodex/`. Sie muss überall **genau so** als Weiterleitungsadresse (Redirect URI) stehen, mit Schrägstrich am Ende.

1. **Dropbox** ([App Console](https://www.dropbox.com/developers/apps)): „Create app“, *Scoped access*, *App folder*. Unter *Permissions* `files.metadata.read`, `files.content.read` und `files.content.write` anhaken. Redirect URI eintragen, *Allow public clients* erlauben. Der *App key* ist die Kennung. Für mehr als einzelne Testkonten in der Console „Production“ beantragen.
2. **Google** ([Cloud Console](https://console.cloud.google.com/)): Projekt anlegen, *Google Drive API* aktivieren, Zustimmungsbildschirm mit Bereich `drive.file` einrichten und veröffentlichen. OAuth-Client vom Typ *Webanwendung* mit der Weiterleitungsadresse anlegen. Die *Client-ID* ist die Kennung.
3. **OneDrive** ([Entra-Portal](https://entra.microsoft.com/), App-Registrierungen): Konten „in beliebigem Verzeichnis und persönliche Microsoft-Konten“, Plattform *Single-Page-Anwendung* mit der Weiterleitungsadresse, Berechtigung `Files.ReadWrite.AppFolder`. Die *Anwendungs-ID* ist die Kennung.
4. Kennungen in `js/config.js` eintragen. Sie sind öffentlich. Ein *App secret* gehört nie hinein.

Die Anbindungen sind bisher nur gegen nachgebaute Schnittstellen getestet, noch nicht mit echten Konten.

## Impressum

`impressum.html` enthält nur einen Platzhalter. **Echte Angaben nie dort eintragen:** Was einmal im Repository steht, bleibt im Verlauf und in allen Kopien. Stattdessen setzt `.github/workflows/pages.yml` sie erst beim Veröffentlichen ein. Öffentlich sind sie trotzdem, nämlich auf der Webseite selbst. Einmalig einrichten:

1. **Settings → Secrets and variables → Actions → New repository secret:** Name `IMPRESSUM`, als Inhalt in der ersten Zeile der volle Name, darunter die ladungsfähige Anschrift. Weitere Zeilen, etwa eine E-Mail-Adresse, sind möglich.
2. **Settings → Pages → Source:** „GitHub Actions“ statt „Deploy from a branch“. Die Adresse der App bleibt gleich, die Daten der Nutzer:innen auch.
3. **Actions → Veröffentlichen → Run workflow.** Danach geschieht das bei jedem Push auf `main` von selbst.

Ändert sich die Anschrift, das Secret neu setzen und Schritt 3 wiederholen, eine neue Versionsnummer ist nicht nötig. Fehlt das Secret oder enthält es noch die Beispielangaben, bricht das Veröffentlichen ab und die bisherige Fassung bleibt online. Solange in Schritt 2 noch ein Branch eingestellt ist, zeigt die Webseite den Platzhalter.

Wer eine eigene Kopie der App öffentlich anbietet, braucht ein eigenes Impressum. Secrets werden beim Forken nicht mitkopiert.

## Test

```bash
npm ci --prefix tests                                    # einmalig
npm exec --prefix tests playwright install chromium      # einmalig
node tests/e2e.js
```

Sieben Teile laufen gleichzeitig (`allein`, `heute`, `schutz`, `cloud`, `zahlen`, `stoerung`, `gruppen`), einzeln per Argument. Die Version von [Playwright](https://playwright.dev/) steht fest in `tests/package.json`. Auf GitHub laufen die Tests bei jedem Push auf `main` und `beta` und bei jedem Pull Request (`.github/workflows/test.yml`), dort wird auch geprüft, ob eine geänderte App eine neue Versionsnummer hat.

## Version

Die Nummer steht nur in `js/version.js`, was sich geändert hat in `CHANGELOG.md`. Beides bei jeder Änderung an der App anpassen: Alle Dateien kommen aus dem Offline-Speicher der jeweiligen Version, ohne neue Nummer sieht niemand die Änderung. Eine neue Version lädt im Hintergrund und gilt ab dem nächsten Öffnen. Beim Entwickeln in den Browser-Werkzeugen unter *Application → Service workers* „Update on reload“ einschalten.

## Lizenz

Copyright (C) 2026 jskilef

Freie Software unter der GNU Affero General Public License, Version 3 oder später (`AGPL-3.0-or-later`, siehe `LICENSE`): Alle dürfen den Taubenkodex kostenlos nutzen, weitergeben und verändern. Wer eine veränderte Fassung weitergibt oder online anbietet, muss deren Quellcode unter derselben Lizenz offenlegen. Es gibt keine Gewährleistung.

Mitgeliefert unter eigenen Lizenzen: `@noble/curves` und `qrcode-generator` (MIT, siehe `vendor/`), Schrift Rubik (SIL Open Font License, `fonts/OFL.txt`).

Die App ersetzt keine tierärztliche Beratung.
