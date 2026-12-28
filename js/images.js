// Fotos zuschneiden, verkleinern und gezeichnete Platzhalter-Tauben.
{
  // Neu zeichnen über Canvas verkleinert das Bild und entfernt dabei alle Metadaten (auch GPS).
  // cut: Ausschnitt in Bildpunkten des Originals, ohne Angabe das ganze Bild
  const shrink = (img, max, quality, cut = { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }) => new Promise((resolve, reject) => {
    const k = Math.min(1, max / Math.max(cut.w, cut.h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(cut.w * k));
    c.height = Math.max(1, Math.round(cut.h * k));
    const kx = c.width / cut.w; const ky = c.height / cut.h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, -cut.x * kx, -cut.y * ky, img.naturalWidth * kx, img.naturalHeight * ky);
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Das Bild konnte nicht verarbeitet werden.'))), 'image/jpeg', quality);
  });
  const withImage = async (blob, fn) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    try {
      img.src = url;
      try { await img.decode(); } catch { throw new Error('Dieses Bildformat kann der Browser nicht lesen. Bitte JPEG oder PNG verwenden.'); }
      return await fn(img);
    } finally { URL.revokeObjectURL(url); }
  };
  // Fotos sind immer quadratisch. crop: { x, y, side } in Bildpunkten des Originals
  TK.processPhoto = (file, { x, y, side }) => withImage(file, async (img) => {
    const cut = { x, y, w: side, h: side };
    return { full: await shrink(img, 1280, 0.82, cut), thumb: await shrink(img, 480, 0.78, cut), before: file.size };
  });

  // Quadratischen Ausschnitt wählen: verschieben, mit zwei Fingern, Mausrad oder Regler vergrößern, auch per Tastatur.
  // Ergebnis: { x, y, side, whole } oder null bei Abbruch. start: früherer Ausschnitt desselben Bildes
  TK.cropPhoto = (blob, start) => withImage(blob, async (img) => {
    const W = img.naturalWidth; const H = img.naturalHeight; const base = Math.min(W, H);
    const maxZoom = Math.max(1, Math.min(5, base / 200)); // weiter hinein würde es nur unscharf
    const between = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    let { x, y, side } = start || { x: (W - base) / 2, y: (H - base) / 2, side: base };
    const ok = await TK.sheet({
      title: 'Ausschnitt wählen', submit: 'Übernehmen',
      body: TK.h`<div class="crop" tabindex="0" role="group" aria-label="Ausschnitt, mit den Pfeiltasten verschieben"></div>
        <div class="crop-zoom">${TK.icon('minus')}<input type="range" id="crop-zoom" min="0" max="100" step="any" aria-label="Vergrößern" ${maxZoom === 1 && TK.raw('disabled')}>${TK.icon('plus')}</div>
        <p class="hint">Verschiebe das Foto, bis die Taube gut im Quadrat sitzt.</p>`,
      onOpen: (d) => {
        const box = TK.$('.crop', d); const zoom = TK.$('#crop-zoom', d);
        img.alt = ''; img.draggable = false;
        box.append(img);
        const draw = () => {
          x = between(x, 0, W - side); y = between(y, 0, H - side);
          Object.assign(img.style, { width: `${(W / side) * 100}%`, left: `${(-x / side) * 100}%`, top: `${(-y / side) * 100}%` });
          if (maxZoom > 1) zoom.value = (Math.log(base / side) / Math.log(maxZoom)) * 100;
        };
        // Der Punkt (fx, fy) des Rahmens, 0 bis 1, bleibt beim Vergrößern an seiner Stelle
        const resize = (to, fx = 0.5, fy = 0.5) => {
          const n = between(to, base / maxZoom, base);
          x += fx * (side - n); y += fy * (side - n); side = n;
          draw();
        };
        const fingers = new Map();
        const middle = () => { const p = [...fingers.values()]; return { x: p.reduce((s, q) => s + q.x, 0) / p.length, y: p.reduce((s, q) => s + q.y, 0) / p.length, gap: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 }; };
        box.addEventListener('pointerdown', (e) => { if (e.button) return; try { box.setPointerCapture(e.pointerId); } catch {} fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
        box.addEventListener('pointermove', (e) => {
          if (!fingers.has(e.pointerId)) return;
          const a = middle(); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); const b = middle();
          const r = box.getBoundingClientRect();
          if (!r.width || !r.height) return;
          x -= ((b.x - a.x) / r.width) * side; y -= ((b.y - a.y) / r.height) * side;
          if (a.gap && b.gap) resize((side * a.gap) / b.gap, (b.x - r.left) / r.width, (b.y - r.top) / r.height); else draw();
        });
        for (const t of ['pointerup', 'pointercancel']) box.addEventListener(t, (e) => fingers.delete(e.pointerId));
        box.addEventListener('wheel', (e) => { e.preventDefault(); const r = box.getBoundingClientRect(); if (!r.width || !r.height) return; resize(side * Math.exp(between(e.deltaY, -100, 100) / 400), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); }, { passive: false });
        box.addEventListener('keydown', (e) => {
          const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
          if (!move) return;
          e.preventDefault(); x += move[0] * side * 0.05; y += move[1] * side * 0.05; draw();
        });
        zoom.addEventListener('input', () => resize(base / maxZoom ** (zoom.value / 100)));
        // Danebentippen schließt hier nicht: Ein gerade aufgenommenes Foto wäre sonst verloren
        d.addEventListener('click', (e) => { if (e.target === d) e.stopImmediatePropagation(); }, true);
        draw();
      },
    });
    return ok ? { x, y, side, whole: W === H && side === base } : null;
  });

  // JPEG ohne EXIF, XMP, IPTC, MPF, Kommentare, JFIF-Vorschauen oder angehängte Daten? Erlaubt sind nur JFIF (APP0 ohne Vorschau), ICC-Farbprofil (APP2) und Adobe (APP14).
  const JFIF = [0x4a, 0x46, 0x49, 0x46, 0x00]; // "JFIF\0"
  const ICC = [0x49, 0x43, 0x43, 0x5f, 0x50, 0x52, 0x4f, 0x46, 0x49, 0x4c, 0x45, 0x00]; // "ICC_PROFILE\0"
  const isClean = (b) => {
    if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return false;
    let hasScan = false;
    for (let i = 2; i + 2 <= b.length;) {
      if (b[i] !== 0xff) return false;
      while (i + 1 < b.length && b[i + 1] === 0xff) i++;
      if (i + 1 >= b.length) return false;
      const m = b[i + 1];
      if (m === 0xd9) return hasScan && i + 2 === b.length; // EOI exakt am Dateiende
      if (m === 0x00 || m === 0xd8) return false;
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if (i + 4 > b.length) return false;
      const len = b[i + 2] * 256 + b[i + 3];
      if (len < 2 || i + 2 + len > b.length) return false;
      const jfifOk = m === 0xe0 && len === 16 && JFIF.every((v, k) => b[i + 4 + k] === v) && b[i + 16] === 0 && b[i + 17] === 0;
      const iccOk = m === 0xe2 && len >= 14 && ICC.every((v, k) => b[i + 4 + k] === v);
      if (m === 0xfe || (m >= 0xe0 && m <= 0xef && m !== 0xee && !jfifOk && !iccOk)) return false;
      i += 2 + len;
      if (m === 0xda) {
        hasScan = true;
        // Entropiedaten bis zum nächsten echten Marker überspringen (0xFF00 und RST0–RST7 gehören zu den Bilddaten)
        while (i < b.length) {
          if (b[i] !== 0xff) { i++; continue; }
          if (i + 1 >= b.length) return false;
          const next = b[i + 1];
          if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { i += 2; continue; }
          if (next === 0xff) { i++; continue; }
          break;
        }
      }
    }
    return false;
  };
  // Für Fotos aus Backups: Nur gültige, saubere Bilder innerhalb der Höchstgröße bleiben unverändert; alle anderen werden neu gezeichnet. Unlesbares ergibt null.
  TK.cleanPhoto = async (blob, max) => {
    if (!blob) return null;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const clean = isClean(bytes);
    const url = URL.createObjectURL(blob);
    const img = new Image();
    try {
      img.src = url;
      await img.decode();
      if (clean && img.naturalWidth <= max && img.naturalHeight <= max) return blob;
      return await shrink(img, max, 0.82);
    } catch { return null; } finally { URL.revokeObjectURL(url); }
  };
  // Prüft und bereinigt angehängte Dateien: Bilder verlieren Metadaten (EXIF), PDFs brauchen den %PDF--Kopf.
  const hasPdfHeader = (bytes) => {
    const end = Math.min(bytes.length, 1024) - 5;
    for (let i = 0; i <= end; i++) {
      if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) return true;
    }
    return false;
  };
  TK.cleanDocBlob = async (blob, type) => {
    if (!(blob instanceof Blob) || !Object.hasOwn(TK.FILE_TYPES, type)) return null;
    if (type.startsWith('image/')) {
      if (!(blob.size > 0 && blob.size <= 40 * 1024 * 1024)) return null;
      const clean = await TK.cleanPhoto(blob, 2048);
      return clean && clean.size <= TK.FILE_MAX_BYTES ? { blob: clean, type: clean.type || 'image/jpeg', size: clean.size } : null;
    }
    if (!(blob.size > 0 && blob.size <= TK.FILE_MAX_BYTES)) return null;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (type === 'application/pdf') {
      if (!hasPdfHeader(bytes)) return null;
      const clean = new Blob([bytes], { type: 'application/pdf' });
      return { blob: clean, type: 'application/pdf', size: clean.size };
    }
    if (type === 'text/plain') {
      const clean = new Blob([bytes], { type: 'text/plain' });
      return { blob: clean, type: 'text/plain', size: clean.size };
    }
    return null;
  };

  // Kleines Bild für Gruppen: muss samt Steckbrief in eine Relay-Nachricht passen
  TK.miniPhoto = async (blob) => {
    let out;
    await withImage(blob, async (img) => { for (const [max, q] of [[360, 0.7], [320, 0.6], [240, 0.55], [160, 0.5]]) { out = await shrink(img, max, q); if (out.size < 20000) break; } });
    return out;
  };

  const LOOK = {
    //           Grund      Kreis      Körper     Schatten   Kopf       Flügel     Binden
    blau:       ['#c9d8c5', '#dfe9d9', '#8fa3b5', '#75899c', '#566a80', '#a9bac8', '#33424f'],
    gehaemmert: ['#e3d3b4', '#f0e5cf', '#75879a', '#5d6e80', '#43546a', '#8798a8', '#35434f'],
    rot:        ['#c3d3dc', '#dbe6eb', '#c39a87', '#a97e6b', '#96543f', '#d8b7a7', '#8a4632'],
    weiss:      ['#a9c0b0', '#c1d3c5', '#f6f5f0', '#d9dbd6', '#fbfaf6', '#ffffff', '#d3d6d2'],
    schwarz:    ['#d9c9bb', '#e9ded4', '#454c57', '#343a44', '#2b313b', '#525a66', '#2f353e'],
    gescheckt:  ['#d6cde0', '#e6e0ec', '#e9e9e6', '#c9ccce', '#5c6c7f', '#8b9bab', '#475666'],
  };
  const DOWN = ['#efd68a', '#dfc06a', '#f3dd9c', '#f7e8b8', '#dfc06a']; // Gelbling: überall gelber Flaum statt Gefieder
  let uid = 0;
  TK.pigeon = (b) => {
    const baby = b.ageClass === 'gelbling';
    const [bg, disc, ...own] = LOOK[b.plumage] || LOOK.blau;
    const [body, shade, head, wing, bar] = baby ? DOWN : own;
    const i = `pg${++uid}`;
    const young = baby || b.ageClass === 'kueken';
    const white = b.plumage === 'weiss';
    const torso = 'M8 210C4 164 24 134 58 116C68 110 72 100 71 86C68 54 86 34 113 34C138 34 154 51 154 74C154 88 148 97 149 110C151 134 172 158 168 210Z';
    const checks = b.plumage === 'gehaemmert' && !baby
      ? [[30, 160], [48, 152], [66, 158], [40, 172], [58, 172], [78, 172], [28, 182], [88, 186]].map(([x, y]) => `<path d="M${x} ${y}l9-5 6 8-9 5z" fill="${bar}"/>`).join('') : '';
    const down = young ? '<g stroke="#ecc75c" stroke-width="3" stroke-linecap="round"><path d="M96 36l-6-12M106 32l-2-14M117 32l2-13M128 36l6-11M86 44l-10-8M72 78l-11-3M71 94l-10 2"/></g>' : '';
    return TK.raw(`<svg class="pigeon" viewBox="0 0 200 200" preserveAspectRatio="xMidYMax meet" role="img" aria-label="Gezeichneter Platzhalter">
<defs><clipPath id="${i}"><path d="${torso}"/></clipPath><linearGradient id="${i}n" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3f9184"/><stop offset=".5" stop-color="#4d7f9a"/><stop offset="1" stop-color="#96639f"/></linearGradient></defs>
<rect x="-200" width="600" height="200" fill="${bg}"/><circle cx="104" cy="104" r="84" fill="${disc}"/>${down}
<path d="${torso}" fill="${body}"/><g clip-path="url(#${i})">
<path d="M150 90C150 130 130 170 128 212H190V100Z" fill="${shade}"/>
<path d="M50 20H170V108C140 124 100 122 60 108Z" fill="${head}"/>
<path d="M56 98C84 112 122 116 160 100L166 134C130 158 84 154 44 130Z" fill="url(#${i}n)" opacity="${baby ? 0 : white ? 0.22 : young ? 0.45 : 0.92}"/>
<path d="M74 122q8 6 16 1M98 126q8 6 16 1M122 125q8 5 15-1M84 136q8 6 16 1M110 139q8 6 16 0" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2.500" stroke-linecap="round"/>
<path d="M4 214C2 172 26 146 58 142C92 140 108 168 104 214Z" fill="${wing}"/>${checks}
<path d="M10 196C36 182 70 180 104 190V200C70 190 38 192 9 207Z" fill="${bar}"/>
<path d="M88 44C98 36 122 34 134 42C122 40 102 42 88 52Z" fill="#fff" opacity=".22"/></g>
<path d="M148 66C162 62 178 70 184 82C174 85 160 85 150 82Z" fill="${white ? '#c98f83' : '#4a4a52'}"/><path d="M151 77q16 3 32 5" stroke="#000" stroke-opacity=".3" stroke-width="1.500" fill="none"/>
<ellipse cx="156" cy="67" rx="8.500" ry="5" transform="rotate(14 156 67)" fill="#f4f1ea"/>
<circle cx="129" cy="65" r="11" fill="${white ? '#e7ddd6' : '#c4ccd0'}"/><circle cx="129" cy="65" r="8.500" fill="${young ? '#8b6a4a' : '#ea6a2d'}"/><circle cx="129.500" cy="65" r="4.800" fill="#17181c"/><circle cx="131.500" cy="62.500" r="1.700" fill="#fff"/></svg>`);
  };
  TK.portrait = (b, size) => {
    const url = TK.store.photoURL(b, size);
    return url ? TK.h`<img src="${url}" alt="Foto von ${TK.birdName(b)}" loading="lazy">` : TK.pigeon(b);
  };
}
