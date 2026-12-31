// Passwortabfrage vor dem Start. Erst nach dem richtigen Passwort werden die Skripte der App aus <template id="skripte"> geladen.
// Gemerkt wird nicht das Passwort, sondern der daraus abgeleitete Schlüssel. Ein neues Passwort macht ihn ungültig.
{
  const { salz, pruefwert } = self.TK_SCHLOSS;
  const MERKER = 'taubenkodex-schloss';
  const view = document.getElementById('view');
  const nav = document.getElementById('nav');
  const bytes = (s) => new TextEncoder().encode(s);
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  // Gleiche Rechnung wie in setzen.mjs
  const ableiten = async (passwort) => {
    const roh = await crypto.subtle.importKey('raw', bytes(passwort.normalize('NFC').trim()), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salz), iterations: 600000 }, roh, 256));
  };
  const passt = async (schluessel) => hex(await crypto.subtle.digest('SHA-256', bytes(schluessel))) === pruefwert;
  // Ohne erlaubten Speicher gilt die Freigabe nur, bis die Seite geschlossen wird
  const lesen = () => { try { return localStorage.getItem(MERKER); } catch { return null; } };
  const merken = (schluessel) => { try { localStorage.setItem(MERKER, schluessel); } catch (e) { console.warn('Freigabe lässt sich nicht merken', e); } };

  const starten = () => {
    for (const vorlage of document.getElementById('skripte').content.querySelectorAll('script')) {
      const skript = document.createElement('script');
      skript.src = vorlage.getAttribute('src');
      skript.async = false; // Reihenfolge einhalten
      document.body.append(skript);
    }
  };

  const fragen = () => {
    nav.remove(); // ausblenden reicht nicht: am Computer erzwingt style.css die Anzeige
    view.innerHTML = `<header class="hero"><div class="wrap"><div class="brand"><span class="lens" aria-hidden="true"></span><div><h1>Taubenkodex</h1></div></div></div></header>
      <div class="wrap narrow"><form class="panel" id="schloss">
        <h2>Nur mit Passwort</h2>
        <p>Du gibst es einmal ein, danach merkt es sich dieser Browser. Deine Einträge auf diesem Gerät bleiben erhalten.</p>
        <label class="field">Passwort<input type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" required aria-describedby="schloss-fehler"></label>
        <p class="danger-text" id="schloss-fehler" role="alert"></p>
        <button class="btn primary">Öffnen</button>
      </form></div>`;
    const form = document.getElementById('schloss');
    const feld = form.querySelector('input');
    const knopf = form.querySelector('button');
    const fehler = document.getElementById('schloss-fehler');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (knopf.disabled) return;
      knopf.disabled = true;
      fehler.textContent = '';
      try {
        const schluessel = await ableiten(feld.value);
        if (await passt(schluessel)) {
          merken(schluessel);
          view.innerHTML = '';
          view.after(nav);
          starten();
          return;
        }
        fehler.textContent = 'Das Passwort stimmt nicht.';
      } catch (x) {
        console.error(x);
        fehler.textContent = 'Das Passwort lässt sich in diesem Browser nicht prüfen.';
      }
      knopf.disabled = false;
      feld.select();
    });
  };

  const gemerkt = lesen();
  if (gemerkt) passt(gemerkt).then((ok) => (ok ? starten() : fragen()), fragen); else fragen();
}
