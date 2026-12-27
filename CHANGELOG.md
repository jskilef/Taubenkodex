# Änderungen

Versionen folgen dem Schema `HAUPT.NEBEN.FEHLER`:

- **FEHLER** (0.9.0 → 0.9.1): Korrekturen, nichts Neues
- **NEBEN** (0.9.0 → 0.10.0): neue oder geänderte Funktionen
- **HAUPT** (→ 1.0.0): erste Fassung, die im Pflegealltag auf echten Handys erprobt ist; danach nur bei großen Umbrüchen

## 0.9.1 (27.12.2026)

- Backup: Sehr große Backups mit Passwort (ab etwa 1.000 Tauben mit Foto) wurden leer gespeichert und trotzdem als gesichert gemeldet. Die Größe ist jetzt nicht mehr begrenzt, und jede Datei wird vor der Erfolgsmeldung probeweise geöffnet. **Bitte einmal neu sichern.** Ältere Backups lassen sich weiter einspielen, neue Dateien brauchen zum Einspielen mindestens diese Version.
- Gruppen: Nach rund 95 Aufnahmen, Ausschlüssen und anderen Änderungen kam bei den anderen nichts mehr an, auch kein Ausschluss. Lange Mitgliederlisten gehen jetzt in Teilen hinaus. Dasselbe galt für Zahlen von Tauben mit sehr vielen Befunden.
- Gruppen: „Automatisch abgeglichen“ steht nur noch da, wenn ein Server wirklich alles angenommen hat. Lehnen alle etwas ab, sagt die App das. Beendet ein Server die Verbindung zu den Neuigkeiten, meldet sie sich neu an. Was während des Sendens dazukommt, bleibt nicht mehr liegen.
- „Alle Daten löschen“ fragt, ob du auch aus deinen Gruppen austrittst, und zieht deine Zahlen dann zurück.
- Strengere Sicherheitsregeln (CSP): Skripte laufen nur noch aus den eigenen Dateien.

## 0.9.0 (27.12.2026)

Erste nummerierte Version.

- Startseite „In Pflege“ und vollständiger Kodex mit Suche, Filter und Steckbriefen
- Status In Pflege, Entlassen, Haustaube und Verstorben, je mit genauerer Situation
- Statistik mit Stapeldiagrammen zu Ausgängen und Aufnahmen
- Gruppen mit Admins und gemeinsamer anonymer Statistik
- Fotos ohne Metadaten (EXIF, Standort)
- Backup als Datei, auf Wunsch mit Passwort
- Offline nutzbar und auf dem Startbildschirm installierbar
- Lizenz AGPL-3.0-or-later

Zurückgestellt und abgeschaltet: einzelne Steckbriefe in Gruppen teilen, automatisches Backup.
