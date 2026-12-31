// Impressum, Datenschutz und Nutzungshinweise. Die Angaben zum Anbieter stehen in js/config.js.
// Ändert sich, was die App speichert oder überträgt, gehört das auch in den Abschnitt Datenschutz, samt neuem Stand.
{
  const { h, icon } = TK;
  const STAND = '31.12.2026';
  const operator = () => {
    const o = { name: '', street: '', city: '', email: '', represented: '', register: '', ...TK.OPERATOR };
    return { ...o, known: !!(o.name && o.street && o.city && o.email) };
  };
  const out = (url, text) => h`<a href="${url}" target="_blank" rel="noopener">${text}</a>`;
  const page = (title, body) => h`<div class="wrap narrow legal"><div class="topbar"><a class="round" href="${TK.before || '#pflege'}" aria-label="Zurück">${icon('back')}</a><h1 class="grow">${title}</h1></div>${body}</div>`;
  const contact = (o) => (o.known
    ? h`<p>${o.name}<br>${o.street}<br>${o.city}</p>${o.represented && h`<p>Vertreten durch: ${o.represented}</p>`}${o.register && h`<p>Registereintrag: ${o.register}</p>`}<p>E-Mail: <a href="mailto:${o.email}">${o.email}</a></p>`
    : h`<p class="note warn">Für diese Fassung der App sind noch keine Angaben zum Anbieter hinterlegt. Wer sie öffentlich bereitstellt, trägt sie in <b>js/config.js</b> ein.</p>`);

  TK.views.impressum = (el) => {
    const o = operator();
    el.innerHTML = page('Impressum', h`
      <section class="panel"><h2>Anbieter</h2>${contact(o)}${o.known && h`<p class="hint">Angaben nach §&nbsp;5 Digitale-Dienste-Gesetz und §&nbsp;18 Abs. 1 Medienstaatsvertrag.</p>`}</section>`);
  };

  TK.views.datenschutz = (el) => {
    el.innerHTML = page('Datenschutz', h`
      <section class="panel"><h2>Kurz gesagt</h2><ul>
        <li>Deine Einträge liegen in deinem Browser. Der Anbieter der App kann sie nicht sehen.</li>
        <li>Es gibt kein Konto, keine Werbung, keine Cookies und keine Auswertung deines Verhaltens.</li>
        <li>Daten verlassen dein Gerät nur beim Laden der App, beim Abgleich einer Gruppe und wenn du selbst etwas verschickst.</li></ul></section>

      <section class="panel"><h2>Verantwortlich</h2>${contact(operator())}</section>

      <section class="panel"><h2>Aufruf der App</h2>
        <p>Die App liegt bei GitHub Pages. Wenn du sie öffnest oder sie nach einer neuen Version sucht, überträgt dein Browser an GitHub, was dafür technisch nötig ist: IP-Adresse, Zeitpunkt, abgerufene Datei sowie Angaben zu Browser und Betriebssystem. GitHub speichert die IP-Adresse nach eigenen Angaben aus Sicherheitsgründen und bestimmt selbst, wie lange. Der Anbieter der App bekommt diese Protokolle nicht.</p>
        <p>Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. f DSGVO. Das berechtigte Interesse besteht darin, die App sicher und zuverlässig bereitzustellen.</p>
        <p>Empfänger sind GitHub B.V., Prins Bernhardplein 200, 1097 JB Amsterdam, Niederlande, und GitHub, Inc., 88 Colin P. Kelly Jr. St., San Francisco, CA 94107, USA. Für die Übermittlung in die USA stützt sich GitHub auf das EU-US Data Privacy Framework und auf Standardvertragsklauseln der EU-Kommission. Mehr dazu in der ${out('https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement', 'Datenschutzerklärung von GitHub')} (englisch).</p></section>

      <section class="panel"><h2>Was auf deinem Gerät liegt</h2>
        <p>Tauben, Fotos, Dateien, Aufgaben, Gruppen und Einstellungen speichert die App in der Datenbank deines Browsers. Dazu kommen die Programmdateien, damit sie auch offline läuft. Beides ist unbedingt nötig, damit die App funktioniert. Eine Einwilligung braucht es dafür nicht (§&nbsp;25 Abs. 2 Nr. 2 TDDDG).</p>
        <p>Die Daten bleiben dort, bis du sie löschst, entweder unter <a href="#backup">Backup</a> mit „Alle Daten löschen“ oder in den Einstellungen deines Browsers. Auf dem Gerät sind sie nicht eigens verschlüsselt. Schutz bietet die Gerätesperre.</p>
        <p>Aus Fotos entfernt die App den Standort und andere Metadaten, bevor sie gespeichert werden. PDF-Dateien bleiben unverändert.</p></section>

      <section class="panel"><h2>Gruppen</h2>
        <p>Dieser Abschnitt gilt nur, wenn du eine Gruppe gründest oder bei einer mitmachen möchtest.</p>
        <h3>Was die Gruppe erfährt</h3>
        <p>Die anderen Mitglieder sehen den Namen, den du deiner Pflegestelle gibst, und deine Rolle in der Gruppe. Gibst du Zahlen frei, bekommen sie zu jeder dieser Tauben Aufnahmemonat, Alter, Status, Situation, Pflegedauer und die vorgegebenen Befund-Tags. Die App zeigt davon nur Summen. Anonym ist das nicht: Technisch bleibt erkennbar, von welcher Pflegestelle ein Datensatz kommt. Namen, Fotos und Fundorte der Tauben werden nicht übertragen. Was du freigibst, stellst du unter <a href="#privatsphaere">Privatsphäre</a> ein.</p>
        <h3>Was die Server sehen</h3>
        <p>Der Abgleich läuft über öffentliche Server, sogenannte Nostr-Relays. Dein Browser verbindet sich direkt mit ihnen. Die Inhalte sind Ende-zu-Ende-verschlüsselt. Sichtbar sind für die Server deine IP-Adresse, technische Angaben deines Browsers, Zeitpunkt, Anzahl und Größe der Einträge sowie zufällige Kennungen für dein Gerät und die Gruppe.</p>
        <p>Voreingestellt sind:</p><ul>${TK.RELAYS.map((u) => h`<li>${u.replace('wss://', '')}</li>`)}</ul>
        <p>Jede Gruppe kann andere Server eintragen. Unabhängige Dritte betreiben sie in eigener Verantwortung. Sie können außerhalb der EU stehen, auch in Ländern ohne vergleichbares Datenschutzniveau.</p>
        <p>Möchtest du deine IP-Adresse vor ihnen verbergen, kannst du ein VPN nutzen. Die Server sehen dann dessen Adresse, deine eigene kennt der VPN-Anbieter.</p>
        <h3>Rechtsgrundlage und Dauer</h3>
        <p>Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. b DSGVO, bei Servern außerhalb der EU zusammen mit Art. 49 Abs. 1 Buchst. b DSGVO: Ohne die Verbindung lässt sich der Abgleich, den du mit der Gruppe startest, nicht ausführen. Du kannst ihn je Gruppe unter „Weitere Einstellungen“ abschalten und stattdessen Dateien austauschen.</p>
        <p>Einträge auf den Servern tragen ein Ablaufdatum von 90 Tagen. Verlässt du die Gruppe, zieht die App deine Zahlen zurück und ersetzt deine Einträge auf den Servern durch leere. Öffentliche Server sind nicht verpflichtet, sich daran zu halten. Dein Name bleibt im Verlauf der Mitgliederliste bei den anderen gespeichert. Auch was sie bereits empfangen haben, lässt sich nicht sicher zurückholen.</p></section>

      <section class="panel"><h2>Backups und Geteiltes</h2>
        <p>Backups, Gruppendateien, Einladungen und Kalendereinträge entstehen auf deinem Gerät und gehen nur dorthin, wohin du sie schickst. Nutzt du dafür einen Cloud-Speicher oder Messenger, gelten dessen Bestimmungen. Ein Backup enthält auch Fundorte und die Schlüssel deiner Gruppen. Sichere es deshalb am besten mit Passwort.</p></section>

      <section class="panel"><h2>Angaben über andere Menschen</h2>
        <p>Notierst du Namen oder Adressen, etwa von Finder:innen oder Tierarztpraxen, bist du selbst dafür verantwortlich. Trag nur ein, was du wirklich brauchst. Für Vereine und andere Organisationen gilt dabei in der Regel die DSGVO.</p></section>

      <section class="panel"><h2>Kontakt und Links</h2>
        <p>Schreibst du eine E-Mail, werden deine Adresse und deine Nachricht verarbeitet, um dir zu antworten (Art. 6 Abs. 1 Buchst. f DSGVO, berechtigtes Interesse an der Beantwortung). Sie werden gelöscht, sobald sie nicht mehr gebraucht werden und keine gesetzliche Pflicht zur Aufbewahrung besteht.</p>
        <p>Einige Links führen zu GitHub, etwa zum Quellcode. Dorthin verbindet sich dein Browser erst, wenn du sie antippst.</p></section>

      <section class="panel"><h2>Deine Rechte</h2>
        <p>Du hast nach der DSGVO das Recht auf Auskunft (Art. 15), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18) und Datenübertragbarkeit (Art. 20). Wende dich dafür an die oben genannte Adresse. Die Einträge auf deinem Gerät kennt der Anbieter nicht. Ansehen, ändern, löschen und als Backup mitnehmen kannst du sie direkt in der App.</p>
        <p class="note"><b>Widerspruch:</b> Beruht eine Verarbeitung auf berechtigten Interessen (Art. 6 Abs. 1 Buchst. f DSGVO), kannst du ihr jederzeit aus Gründen widersprechen, die sich aus deiner besonderen Situation ergeben (Art. 21 DSGVO).</p>
        <p>Außerdem kannst du dich bei einer Datenschutz-Aufsichtsbehörde beschweren, zum Beispiel an deinem Wohnort (Art. 77 DSGVO).</p>
        <p>Du bist nicht verpflichtet, Daten anzugeben. Ohne die Übertragung der IP-Adresse lässt sich die App aber nicht laden und eine Gruppe nicht automatisch abgleichen. Automatisierte Entscheidungen und Profiling gibt es nicht.</p></section>
      <p class="hint">Stand: ${STAND}. Ändert sich die App, wird dieser Text angepasst.</p>`);
  };

  TK.views.nutzung = (el) => {
    el.innerHTML = page('Nutzungshinweise', h`
      <section class="panel"><h2>Kein Ersatz für die Tierarztpraxis</h2>
        <p>Der Taubenkodex ist ein Notizbuch. Er stellt keine Diagnosen und prüft weder Medikamente noch Dosierungen. Hinweise, etwa zu Gewicht oder Impfterminen, beruhen allein auf deinen Einträgen und Einstellungen. Behandle nach tierärztlicher Anweisung und hol dir im Notfall sofort fachliche Hilfe.</p></section>
      <section class="panel"><h2>Erinnerungen</h2>
        <p>Die App erinnert nur, solange sie geöffnet ist. Verlass dich bei wichtigen Gaben nicht allein auf sie.</p></section>
      <section class="panel"><h2>Deine Daten sichern</h2>
        <p>Alle Einträge liegen nur in deinem Browser. Geht das Gerät verloren oder werden Browserdaten gelöscht, kann der Anbieter nichts wiederherstellen. Sichere deshalb regelmäßig ein <a href="#backup">Backup</a>.</p></section>
      <section class="panel"><h2>Kosten, Verfügbarkeit und Haftung</h2>
        <p>Die App ist kostenlos. Es gibt keine Zusage, dass sie jederzeit erreichbar oder fehlerfrei ist oder dauerhaft angeboten wird.</p>
        <p>Weil die App unentgeltlich ist, haftet der Anbieter nur für Vorsatz und grobe Fahrlässigkeit. Davon unberührt bleibt die Haftung für Schäden an Leben, Körper und Gesundheit und die zwingende gesetzliche Haftung, etwa nach dem Produkthaftungsgesetz.</p></section>
      <section class="panel"><h2>Lizenzen</h2>
        <p>Copyright © 2026 jskilef. Der Taubenkodex ist freie Software unter der ${out(`${TK.REPO}/blob/HEAD/LICENSE`, 'GNU Affero General Public License')}, Version 3 oder später. Du darfst ihn nutzen, weitergeben und verändern. Der ${out(TK.REPO, 'Quellcode')} ist öffentlich.</p>
        <p>Mitgeliefert werden:</p><ul>
          <li>@noble/curves von Paul Miller, ${out(`${TK.REPO}/blob/HEAD/vendor/LICENSE-noble`, 'MIT-Lizenz')}</li>
          <li>qrcode-generator von Kazuhiko Arase, ${out(`${TK.REPO}/blob/HEAD/vendor/LICENSE-qrcode`, 'MIT-Lizenz')}</li>
          <li>Schrift Rubik von The Rubik Project Authors, ${out(`${TK.REPO}/blob/HEAD/fonts/OFL.txt`, 'SIL Open Font License')}</li></ul></section>
      <p class="hint">Stand: ${STAND}</p>`);
  };
}
