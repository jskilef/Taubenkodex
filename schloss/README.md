# Seite nur mit Passwort

Der Branch `pages-passwort` ist `main` plus eine Passwortabfrage. Er wird über GitHub Pages veröffentlicht und nie nach `main` gemergt. Zu sehen ist nur eine weiße Seite mit einem Textfeld: Passwort eingeben, Eingabetaste. Bei einem falschen leert sich das Feld. Gefragt wird beim ersten Öffnen, danach merkt es sich der Browser. Browser und „Zum Startbildschirm hinzugefügte“ App zählen auf dem iPhone getrennt.

## Einschalten und ausschalten

Settings → Pages → Branch: `pages-passwort` (Ordner `/ (root)`), zum Ausschalten wieder `main`. Die Adresse bleibt gleich, Einträge auf den Geräten bleiben erhalten. Wer die Seite schon nutzt, wird erst beim zweiten Öffnen nach dem Umschalten gefragt: Beim ersten Mal kommt noch die alte Fassung aus dem Offline-Speicher.

## Auf dem Stand von `main` halten

Solange dieser Branch veröffentlicht wird, geht Neues auf `main` nicht von selbst online. Nach jedem Merge auf `main`:

```
git switch pages-passwort && git pull
git fetch origin main && git merge origin/main
node schloss/test.mjs
git push
```

Der Workflow „Passwort-Seite“ schlägt fehl, wenn der Branch zurückliegt oder außer der Sperre etwas von `main` abweicht.

## Passwort ändern

```
node schloss/setzen.mjs                  # erzeugt eines und zeigt es an
PASSWORT='…' node schloss/setzen.mjs     # eigenes, mindestens 12 Zeichen
```

Danach `schloss/pruefwert.js` einchecken und pushen. Alle geben das neue Passwort einmal ein. Auch nach Änderungen an `schloss.js` nötig, dann mit dem bisherigen Passwort: Sonst behalten Geräte die alte Fassung aus dem Offline-Speicher. Das Passwort selbst gehört nicht ins Repository.

## Was die Sperre nicht leistet

Sie hält Besucher:innen von der Seite fern. Geheim ist die App damit nicht: GitHub Pages liefert die Dateien ohne Prüfung aus, die Abfrage läuft im Browser und lässt sich mit technischem Wissen umgehen, und der Quellcode liegt offen im Repository. Einträge anderer sind davon nicht betroffen, sie liegen nur auf deren Geräten.
