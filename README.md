# Taubenkodex

Digitales Pflegebuch für Taubenschützer:innen und Pflegestellen, im Stil eines Pokédex. Alles läuft im Browser: kein Konto, kein Server, keine fremden Bibliotheken, kein Tracking.

## Starten

- **Ausprobieren:** `index.html` doppelklicken. Kein Build nötig.
- **Als App auf dem Smartphone (mit Offline-Modus):** Der Ordner muss über `https` erreichbar sein, zum Beispiel über GitHub Pages (Settings → Pages → Branch wählen). Danach im Browser „Zum Startbildschirm hinzufügen“.
- **Lokal mit Server:** `python3 -m http.server` im Ordner, dann `http://localhost:8000` öffnen.

Daten gehören immer zu einem Browser und einer Adresse. Wer die App umzieht, nimmt sie per Backup mit.

## Aufbau

| Datei | Inhalt |
|---|---|
| `js/util.js` | Maskiertes HTML, Datum, Dialoge, Dateiausgabe |
| `js/model.js` | Datenmodell, Prüfung, Privatsphäre-Filter, Statistik |
| `js/store.js` | IndexedDB, Einstellungen, Beispieltauben |
| `js/vault.js` | Backup, Verschlüsselung, Gruppenpakete, Ordner, Google Drive |
| `js/images.js` | Fotoverkleinerung, gezeichnete Platzhalter |
| `js/view-*.js`, `js/app.js` | Ansichten und Navigation |
| `sw.js`, `manifest.webmanifest` | Installation und Offline-Modus |

Neue Dateien auch in `sw.js` in die Liste `FILES` eintragen.

## Privatsphäre und Gruppen

- Jede Taube folgt dem Profil-Standard oder einer eigenen Einstellung: *nur für mich*, *nur anonyme Statistik* oder *in der Gruppe sichtbar*, Letzteres mit Freigabe pro Feld. Voreingestellt ist *nur für mich*.
- Eine Gruppe ist ein zufälliger 256-Bit-Schlüssel im Einladungscode. Pakete sind mit AES-256-GCM verschlüsselt und gehen per Messenger oder über einen gemeinsamen Cloud-Ordner an die anderen.
- Alle Mitglieder teilen denselben Schlüssel. Man kann niemanden nachträglich ausschließen und innerhalb der Gruppe nicht beweisen, wer ein Paket erstellt hat. Bei Bedarf neue Gruppe gründen.
- Freitexte werden nicht durchsucht: Steht eine Adresse in den Notizen, wird sie mit den Notizen geteilt. Die Vorschau im Steckbrief zeigt genau, was andere sehen.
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

Braucht [Playwright](https://playwright.dev/) mit Chromium.

Die App ersetzt keine tierärztliche Beratung. Schrift: Rubik, SIL Open Font License (`fonts/OFL.txt`).
