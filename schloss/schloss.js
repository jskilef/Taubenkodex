// Passwortabfrage vor dem Start: eine weiße Seite mit einem Textfeld, sonst nichts. Eingabe mit der Eingabetaste.
// Erst nach dem richtigen Passwort werden die Skripte der App aus <template id="skripte"> geladen.
// Gemerkt wird nicht das Passwort, sondern der daraus abgeleitete Schlüssel. Ein neues Passwort macht ihn ungültig.
{
  const { salz, pruefwert } = self.TK_SCHLOSS;
  const MERKER = 'taubenkodex-schloss';
  const html = document.documentElement;
  html.hidden = true; // nichts von der App zeigen, bevor die Freigabe geprüft ist
  const bytes = (s) => new TextEncoder().encode(s);
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  // Gleiche Rechnung wie in setzen.mjs
  const ableiten = async (passwort) => {
    const roh = await crypto.subtle.importKey('raw', bytes(passwort.normalize('NFC').trim()), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salz), iterations: 600000 }, roh, 256));
  };
  const passt = async (schluessel) => hex(await crypto.subtle.digest('SHA-256', bytes(schluessel))) === pruefwert;

  const starten = () => {
    for (const vorlage of document.getElementById('skripte').content.querySelectorAll('script')) {
      const skript = document.createElement('script');
      skript.src = vorlage.getAttribute('src');
      skript.async = false; // Reihenfolge einhalten
      document.body.append(skript);
    }
  };

  const fragen = () => {
    // Auch Titel, Farben, Symbole und Stylesheet weg. Ohne viewport wäre das Feld auf dem Handy winzig.
    document.head.replaceChildren(document.querySelector('meta[name=viewport]'));
    document.body.innerHTML = '<form><input type="password" aria-label="Passwort" autocomplete="current-password" enterkeyhint="go"></form>';
    const feld = document.querySelector('input');
    document.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (feld.disabled) return;
      feld.disabled = true;
      try {
        const schluessel = await ableiten(feld.value);
        if (await passt(schluessel)) {
          localStorage.setItem(MERKER, schluessel);
          location.reload(); // öffnet jetzt die App, auch bei Links mit Ziel
          return;
        }
      } catch (x) { console.error(x); }
      feld.value = ''; // falsch
      feld.disabled = false;
      feld.focus();
    });
    html.hidden = false;
    feld.focus();
  };

  const geladen = new Promise((r) => { document.addEventListener('DOMContentLoaded', r, { once: true }); });
  (async () => {
    let frei = false;
    try { frei = await passt(localStorage.getItem(MERKER) || ''); } catch (x) { console.warn(x); }
    if (frei) html.hidden = false;
    await geladen;
    if (frei) starten(); else fragen();
  })();
}
