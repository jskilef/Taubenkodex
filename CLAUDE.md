# Taubenkodex

**Feste Regel:** Website (dieses Repository) und App (`jskilef/Taubenkodex-App`) sind immer auf dem gleichen Stand. Maßgeblich ist `main` hier, die App übernimmt es nach `web/`.

- Vor dem Merge auf `main` prüfen, ob die App damit baut und ihre Tests bestehen: im App-Repository `npm run web:update -- <Ordner dieses Branches>` und `npm test`. Passt etwas nicht, wird `app/anpassungen.mjs` dort nachgezogen.
- Nach dem Merge auf `main` holt der Workflow „Website“ im App-Repository den neuen Stand. Prüfen mit `npm run web:pruefen -- <Ordner dieses Repositorys auf main>`.
- Nach dem Merge auf `main` auch `pages-passwort` nachziehen, solange es diesen Branch gibt: Er ist `main` plus Passwortabfrage und für GitHub Pages gedacht. Anleitung dort in `schloss/README.md`. Er wird nie nach `main` gemergt und nie in die App übernommen.
