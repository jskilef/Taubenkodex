# Änderungen

Versionen folgen dem Schema `HAUPT.NEBEN.FEHLER`:

- **FEHLER** (0.9.0 → 0.9.1): Korrekturen, nichts Neues
- **NEBEN** (0.9.0 → 0.10.0): neue oder geänderte Funktionen
- **HAUPT** (→ 1.0.0): erste Fassung, die im Pflegealltag auf echten Handys erprobt ist; danach nur bei großen Umbrüchen

## 0.15.0 (31.12.2026)

- **Impressum, Datenschutz und Nutzungshinweise:** Unten auf jeder Seite verlinkt, außer in Formularen. Der Datenschutz beschreibt, was auf dem Gerät bleibt, was GitHub beim Laden der App sieht und was Gruppen und deren Server erfahren.
- **Vor dem Gründen oder Beitreten einer Gruppe** steht jetzt dabei, dass die Server IP-Adresse und Zeitpunkt sehen, mit Link zum Datenschutz. Zurück führt wieder zur Einladung.
- Wer die App bereitstellt, trägt Name, Anschrift und E-Mail in `js/config.js` ein. Bis dahin sagt das Impressum, dass die Angaben fehlen.

## 0.14.3 (30.12.2026)

Behebt den Datenverlust bei zwei offenen Tabs auch für Mittel, Impfungen und Dateien, jeweils mit Test. Er betraf alle früheren Versionen.

- **Mittel, Impfungen, Dateien:** Wird derselbe Eintrag an zwei Stellen bearbeitet, bleiben beide Änderungen erhalten. Bisher konnte eine ergänzte Notiz eine korrigierte Dosierung wieder überschreiben. Betreffen beide dieselbe Angabe, fragt die App nach. Das gilt auch für Mittel im Formular „Taube bearbeiten“.
- **Nichts wird gemischt:** Mittel, Dosierung und Gaben pro Tag gelten immer zusammen, ebenso Termin und Art der nächsten Impfung.
- **Gelöschtes bleibt gelöscht:** Ein anderswo gelöschter Eintrag kommt nur zurück, wenn du zustimmst. Bei einer gelöschten Datei meldet die App das, statt „gespeichert“ anzuzeigen.
- Wurde die Taube inzwischen umbenannt, entlassen oder neu nummeriert, fragt die App jetzt auch bei Mitteln, Impfungen und Dateien nach.

## 0.14.2 (30.12.2026)

Behebt drei Befunde einer weiteren Prüfung, jeder mit Test. Der erste betraf auch alle früheren Versionen mit Tagebuch.

- **Kein Datenverlust bei zwei offenen Tabs:** Wird derselbe Tagebucheintrag an zwei Stellen bearbeitet, bleiben beide Änderungen erhalten. Bisher überschrieb die zweite die erste ohne Hinweis. Betreffen beide dieselbe Angabe, fragt die App nach. Ein inzwischen gelöschter Eintrag kommt nur zurück, wenn du zustimmst, und vor dem Löschen eines geänderten fragt die App ebenfalls.
- **Startseite aktuell:** Ändern sich Name, Nummer oder andere Angaben einer Taube in einem anderen Tab, stimmt danach auch ihre Karte auf der Startseite.
- **Gelöschte Tauben:** Sie verschwinden auch dann von der Startseite, wenn du den Eintrag oder die Auswahl einfach abbrichst.

## 0.14.1 (30.12.2026)

Behebt vier Befunde einer Prüfung des Schnelleintrags, jeder mit Test.

- **Richtige Taube:** Die Suche nach „#5“ und die Eingabetaste wählen nur noch die Taube mit genau dieser Nummer. Formular und Bestätigung zeigen Name und Nummer, auch beim Wiegen von der Startseite.
- **Geändert während der Eingabe:** Wurde die Taube inzwischen in einem anderen Tab umbenannt, entlassen oder bekam sie eine andere Nummer, fragt die App vor dem Speichern nach. Das gilt für alle Tagebucheinträge.
- **Gelöscht während der Eingabe:** Nach dem Abbrechen verschwindet die gelöschte Taube auch von der Startseite.
- Lange Namen brechen in Fenstern und Meldungen um, statt abgeschnitten zu werden.

## 0.14.0 (30.12.2026)

- **Schnelleintrag fürs Tagebuch:** Auf der Startseite steht jetzt ganz oben „Tagebucheintrag“. Taube antippen, eintragen, fertig, ohne erst den Steckbrief zu öffnen. Bei jeder Taube steht, wann zuletzt etwas eingetragen wurde. Ab neun Tauben gibt es eine Suche, bei nur einer öffnet sich gleich der Eintrag.

## 0.13.2 (30.12.2026)

- **Gaben von gestern nachtragen:** Der Hinweis „Gestern nicht abgehakt“ hat jetzt einen Knopf, der direkt die Liste von gestern öffnet. Auch der Steckbrief führt dorthin, solange noch etwas fehlt. Bisher ging das nur über den Pfeil in „Medikamente“, und der Hinweis führte zu den Gaben von heute.
- „Medikamente heute“ zeigt immer den heutigen Tag, auch wenn vorher ein früherer offen war.

## 0.13.1 (28.12.2026)

Behebt zwölf Befunde einer Prüfung von 0.13.0, jeder mit Test. Vor dem Umstieg von 0.12 bitte ein Backup sichern, siehe 0.13.0.

- **Gaben und Aufgaben abhaken:** Wurde das Mittel oder die Aufgabe inzwischen in einem anderen Tab geändert, zählt das Häkchen nicht mehr ungefragt für den neuen Eintrag. Die App zeigt, was jetzt dort steht, und fragt nach.
- **Andere Taube für eine Aufgabe:** Erledigtes bleibt bei der bisherigen Taube, für die neue beginnt die Aufgabe neu. Auch Uhrzeit und Notizen von Erledigtem ändern sich nicht mehr nachträglich.
- **Älteres Backup zusammenführen:** Verschobene Termine aus einem alten Plan kommen nicht mehr zurück.
- **Zwei offene Fenster:** Aufgaben und Einstellungen der Übersicht speichern nur, was dort geändert wurde. Bei Widersprüchen fragt die App nach.
- **Beispiele entfernen:** Eigene Aufgaben an Beispieltauben werden genannt und nicht mehr still mitgelöscht.
- **Serie beenden** hinterlässt keinen überfälligen Termin mehr. Wieder geöffnete Termine bleiben erreichbar, bis sie geklärt sind.
- **Wiegen über Mitternacht:** Das Fenster zeigt den Zeitpunkt und fragt nach dem Tag, wenn beim Speichern ein neuer begonnen hat.
- Hinweise auf fehlende Einträge erscheinen auch, wenn die Übersicht offen bleibt.
- Backups mit mehr als 20.000 Aufgaben kommen vollständig zurück.
- Vorab Erledigtes zählt nur an dem Tag, an dem es erledigt wurde.
- Aufgaben lassen sich auch ohne Tauben und bei ausgeblendetem „Heute“ anlegen.

## 0.13.0 (28.12.2026)

Vor dem Umstieg bitte ein Backup sichern: Sind die Daten einmal mit 0.13.0 geöffnet, lassen sie sich mit 0.12 nicht mehr öffnen.

- **Tagesübersicht auf der Startseite:** „Heute“ zeigt Medikamente, Wiegen, Impfungen und eigene Aufgaben mit Fortschritt, „Braucht Aufmerksamkeit“ was auffällt, „Demnächst“ die nächsten 3, 7 oder 14 Tage. Gaben, Gewicht und Aufgaben lassen sich direkt dort erledigen. Suche, Filter und Karten stehen darunter.
- **Eigene Aufgaben:** einmalig, täglich, wöchentlich, monatlich oder im eigenen Abstand, auf Wunsch mit Taube, Uhrzeit, Notiz und „Wichtig“. Erledigen, wieder öffnen, verschieben, auslassen, als Kalendertermin speichern. Bei Serien lässt sich ein einzelner Termin oder die ganze Serie ändern, der Verlauf bleibt. Aufgaben zu einer Taube ruhen, sobald sie entlassen oder verstorben ist, und werden mit ihr gelöscht.
- **Ans Wiegen erinnern:** je Taube einstellbar im Tagebuch. Ein eingetragenes Gewicht erledigt die Erinnerung von selbst. Verschieben und Auslassen trägt nie einen Messwert ein.
- **Hinweise:** Gewichtsveränderungen ab einer einstellbaren Schwelle, gestern nicht abgehakte Gaben, Überfälliges, endende Behandlungen und auf Wunsch fehlende Tagebucheinträge. Es sind Hinweise auf deine Einträge, keine medizinische Bewertung. Sie lassen sich ausblenden, ohne dass sich an den Einträgen etwas ändert.
- **Übersicht anpassen:** Abschnitte, Reihenfolge, Auf- und Zugeklapptes, Schwellen und Zeiträume über das Zahnrad.
- Nach dem Update ist nichts Neues eingeschaltet, das alte Tauben nachträglich meldet: Wiege-Erinnerungen und Hinweise auf fehlende Einträge sind zuerst aus, Gewichte werden nur aus den letzten 7 Tagen verglichen.
- Häkchen und Einstellungen aus zwei Tabs überschreiben sich nicht mehr gegenseitig.
- Aufgaben, Wiege-Erinnerungen und Einstellungen der Übersicht bleiben auf dem Gerät und kommen ins eigene Backup, eine Gruppe sieht nichts davon. Backups dieser Version lassen sich nur ab 0.13.0 einspielen, ältere Backups weiter wie bisher.

## 0.12.1 (28.12.2026)

- **Medikamente:** Bleibt die App über Mitternacht offen, zeigt sie danach den neuen Tag. Bisher ließ sich eine Gabe unbemerkt
  für den Vortag abhaken.
- **Zwei Tabs:** Speichern im Formular ändert nur noch, was dort geändert wurde. Bisher konnte eine Notiz die in einem anderen Tab
  abgeschaltete Freigabe wieder einschalten. Wurde dasselbe Feld in beiden geändert, fragt die App nach.
- **Unvollständige Backups:** Fehlen Fotos oder Dateien, fragt die App vor dem Einspielen. Beim Zusammenführen bleibt erhalten, was
  schon da ist, und ein vollständiges Backup ergänzt später den Rest, auch nach einem halben Einspielen mit 0.12.0.
- **Backup sichern:** Gruppen aus einem anderen Tab fehlen nicht mehr. Jedes Foto und jede Datei wird geprüft. Ist auf dem Gerät
  etwas nicht mehr lesbar, nennt die App es, und der Rest lässt sich als unvollständiges Backup sichern.
- **Impfungen:** Eine zweite Impfung vom selben Tag lässt einen Folgetermin nicht mehr verschwinden.
- **Beispieltauben:** Beim Entfernen lässt sich behalten, was man an ihnen selbst eingetragen hat.
- **Alles löschen:** Für Gruppen ohne automatischen Abgleich warnt die App und bietet die Abmeldung als Datei an.
- Esc oder die Zurück-Geste schließen ein Fenster nicht mehr, während es speichert. Bei einem Fehler bleibt die Eingabe stehen.
- Je Pflegestelle zählen in einer Gruppe höchstens 5.000 Tauben, jetzt auf allen Geräten dieselben und mit Hinweis.
- Wer nach dem Löschen oder Speichern einer Taube oder nach einer Beitrittsanfrage schon eine andere Seite geöffnet hat, bleibt dort und wird nicht mehr zurückgeholt.

## 0.12.0 (28.12.2026)

- Impfpass für jede Taube: Impfungen mit Impfstoff, Charge, Tierarztpraxis und optionaler Erinnerung für Zweitimpfung oder Auffrischung eintragen. Fällige oder überfällige Termine erscheinen auf der Startseite und im Kodex (für Tauben in Pflege und Haustauben), lassen sich filtern und als Kalendertermin (`.ics`) speichern. Der Impfpass bleibt auf dem Gerät und im eigenen Backup.
- Medikamenten-Checkliste: Übersicht aller Tauben, die an einem Tag Medikamente brauchen, mit Abhaken je Gabe (`1×`, `2×` oder `3×` täglich) und Tageswechsel. Gaben lassen sich direkt in der Checkliste oder im Steckbrief abhaken; der Abhak-Verlauf bleibt auf dem Gerät und im eigenen Backup, auch wenn sich die Zahl der Gaben ändert.
- Dateien pro Taube: PDFs (z. B. Laborbefunde, Rechnungen, Arztbriefe), abfotografierte Unterlagen (ohne EXIF-Metadaten) und Textdateien direkt an der Taube hinterlegen, ansehen, herunterladen und durchsuchen. Dateien bleiben ausschließlich auf dem Gerät und kommen (auf Wunsch verschlüsselt) mit ins eigene Backup.
- Standorte & Stadtteile: Einmal eingegebene Stadtteile werden automatisch hinterlegt und lassen sich im Formular neben der freien Eingabe direkt als Auswahl antippen. Startseite, Kodex und eigene Statistik lassen sich gezielt nach Stadtteil filtern.
- Neue vorgegebene Erkrankung „Hexamiten“ für Befunde und Gruppenstatistik.
- Gruppen: Handeln zwei Admins gleichzeitig, sperrt das kein neues Mitglied mehr dauerhaft aus. Wer ausgeschlossen wurde oder dessen Aufnahme nicht gilt, sieht das jetzt immer; bisher blieb die Gruppe auf solchen Geräten manchmal dauerhaft als aktiv stehen.
- Eingaben gehen nicht mehr verloren: Ein Fenster schließt sich nicht mehr, wenn man Text markiert und daneben loslässt oder während des Speicherns Esc drückt. Ist die App in zwei Tabs offen, überschreibt keiner mehr, was im anderen eingetragen wurde. An Obergrenzen (z. B. 200 Dateien je Taube) erscheint eine Meldung.
- Backups dieser Version lassen sich nur ab 0.12.0 einspielen; ältere Versionen bitten um ein Update, statt Impfungen und Dateien still wegzulassen. Backups älterer Versionen funktionieren weiter. Sind die Daten schon mit einer neueren Version geöffnet worden, sagt die App das, statt leer mit Beispielen zu starten.

## 0.11.2 (28.12.2026)

- Gruppen & Abgleich: Beitrittsanfragen, Aufnahmen, Ausschlüsse, Wiederaufnahmen und Zahlen kommen jetzt auch bei bis zu einer Stunde Uhrzeit-Abweichung zuverlässig und sofort an. Bekannte Ereignisse werden beim Verbinden nicht mehr doppelt geladen oder erneut geprüft; ungültige Schlüssel, fehlerhafte Tag-Felder und mehrfache Beitrittsanfragen mit fremden Kennungen werden abgewiesen; neue Gruppenschlüssel, Zeitpunkte und bereinigte Ereignisse bleiben nach dem Neuladen erhalten, und nach einem Schlüsselwechsel gelten alte Ablehnungen nicht mehr dauerhaft.
- Backup, Daten & Fotos: Verschlüsselte Backups akzeptieren keine unverschlüsselten Fotozeilen mehr und prüfen Zeilennummern streng; beim vollständigen Wiederherstellen werden auch Zwischenspeicher und alte Ordner-Verknüpfungen geleert; fehlerhafte Zukunftsmonate in Gruppenstatistiken sowie unplausible Zeitstempel, Gewichte unter 0,1 g, künftige Haustauben-Einzugsdaten und JFIF-Vorschaubilder in Fotos werden abgewiesen.
- Bedienung & Leistung: Rückmeldungen erscheinen auch über geöffneten Dialogen; laufende Dialog-Aktionen und Foto-Verarbeitung brechen bei Navigation oder Abbruch nicht mehr unkontrolliert ab; alte freie Altersangaben bleiben am Regler-Anschlag erhalten; Diagramm-Tooltips schließen mit Escape; Fotos laden beim Start in einer Transaktion und in voller Größe erst bei Bedarf.

## 0.11.1 (28.12.2026)

- Gruppen & Privatsphäre: Eingehende Statistik-Einträge werden immer vollständig geprüft, auch wenn sie bereits als geprüft markiert sind. Nachrichten mit einem Zeitstempel mehr als eine Stunde in der Zukunft werden abgelehnt und blockieren die Ausschluss-Erkennung nicht mehr, und gleichzeitige Umbenennungen durch nachrangige Admins überschreiben ranghöhere nicht mehr. Beim Löschen aller Daten werden auch Zwischenspeicher im Arbeitsspeicher geleert.
- Fotos & Backup: Beim Einspielen von Backups prüft die App nun das gesamte JPEG-Bild samt Größe und weist beschädigte Dateien, nachgelagerte Metadaten sowie eingebettete Vorschauen (MPF) sicher zurück. Beschädigte Base64-Daten oder defekte Backup-Köpfe führen zu sauberen Fehlermeldungen statt Abbrüchen; vollständiges Wiederherstellen schreibt Gruppen und Ereignisse wieder in einem Schritt.
- Zuverlässigkeit & Bedienung: Rückkehr zur App auf der Startseite stößt den Abgleich jetzt zuverlässig an, auch bei vom Server beendeten Abos. Die Server-Prüfung lehnt ungültige Listen sauber ab; Schnellaktionen lesen die Taube frisch ein; bei verstorbenen Haustauben lässt sich das Einzugsdatum im Formular anpassen; Gewichtseingaben mit „g“ werden nicht mehr abgeschnitten; temporäre Foto-URLs werden freigegeben; Diagrammpunkte und Dialoge sind besser für Screenreader ausgezeichnet.

## 0.11.0 (27.12.2026)

- Tagebuch für jede Taube, wie eine Patientenkurve: Gewicht, Fütterung, Kot, Allgemeinzustand und Notizen mit Zeitpunkt. Das Gewicht erscheint als Kurve. Das Tagebuch bleibt auf dem Gerät und kommt mit ins Backup, eine Gruppe sieht nichts davon.
- Fotos sind quadratisch. Beim Hinzufügen wählst du den Ausschnitt: verschieben, mit zwei Fingern oder dem Regler vergrößern. „Zuschneiden“ geht auch später noch. Ältere Fotos in anderem Format zeigt die App mittig zugeschnitten, gespeichert bleiben sie ganz, bis jemand sie zuschneidet.
- Geschätztes Alter: Der Schieberegler geht jetzt tageweise bis 28 Tage, danach folgen 5 bis 12 Wochen. Schon gespeicherte Angaben wie „etwa 3 Wochen“ bleiben stehen.

## 0.10.0 (27.12.2026)

- Altersstufen: Gelbling, Küken, Jungtaube und Adult. „Ästling“ entfällt, weil Tauben keine solche Phase haben. Vorhandene Einträge mit „Ästling“ werden zu „Küken“.
- Geschätztes Alter: ein Schieberegler von Tagen über Wochen und Monate bis zu Jahren, mit Knöpfen für die Feineinstellung. Gemeint ist das Alter bei der Aufnahme. Bisherige freie Angaben bleiben stehen, bis jemand den Regler bewegt.

## 0.9.2 (27.12.2026)

- Privatsphäre: Die Zahlen für die Gruppenstatistik heißen nicht mehr „anonym“. Die App zeigt nur Summen, aber technisch bleibt in jeder Gruppe erkennbar, von welcher Pflegestelle ein Eintrag stammt. An dem, was übertragen wird, ändert sich nichts.
- Gruppen: Wer austritt, wird jetzt immer ausgetragen, auch die Person, die die Gruppe gegründet hat. Bisher tauchte sie nach dem nächsten Ausschluss wieder auf und bekam den neuen Schlüssel. **Bitte alle in der Gruppe die App aktualisieren:** Ältere Versionen verstehen diesen Schritt nicht und bleiben sonst auf dem alten Stand.
- Gruppen: Nutzen zwei Geräte dasselbe Backup, zählen nur noch die Tauben des Geräts, auf dem zuletzt etwas geändert wurde, statt einer Mischung aus beiden. Die App weist darauf hin.
- Beispieltauben: Wer eine bearbeitet und speichert, gibt sie nicht mehr ungefragt für die Gruppe frei. Es gilt die eigene Voreinstellung.
- Backup zusammenführen: Doppelte Nummern werden neu vergeben, und ein beschädigtes Foto im Backup löscht nicht mehr das gute auf dem Gerät.
- Ältere Browser (zum Beispiel iPhones mit iOS 16) zeigen wieder alle Farben.
- Updates: Bei langsamer Verbindung konnten alte und neue Dateien durcheinandergeraten. Eine neue Version wird jetzt erst vollständig geladen und gilt ab dem nächsten Öffnen.
- Lässt sich ein Foto nicht speichern, zum Beispiel im privaten Modus, sagt die App das.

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
