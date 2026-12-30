// Datenmodell: Stammlisten, Normalisierung, Privatsphäre-Filter und Auswertung (ohne DOM).
{
  // Zurückgestellt:
  // steckbriefe: einzelne Steckbriefe in der Gruppe teilen. Solange aus, gehen nur Zahlen in die Gruppe.
  // autoBackup: automatisches Backup in Cloud oder Ordner (cloud.js, autobackup.js).
  TK.FEATURES = { steckbriefe: false, autoBackup: false };
  TK.STATUS = {
    pflege: { label: 'In Pflege', icon: 'house' },
    entlassen: { label: 'Entlassen', icon: 'wing' },
    haustaube: { label: 'Haustaube', icon: 'heart' }, // lebt dauerhaft bei Menschen, belegt keinen Pflegeplatz mehr
    verstorben: { label: 'Verstorben', icon: 'flower' },
  };
  // Genauere Angabe zum Status, optional. Die Reihenfolge bestimmt die Abstufung im Diagramm.
  TK.SITUATIONS = {
    pflege: { behandlung: 'In Behandlung', erholung: 'Erholt sich', bereit: 'Bereit zur Auswilderung', dauer: 'Dauerpflegling' },
    entlassen: { ausgewildert: 'Ausgewildert', schlag: 'Betreuter Schlag', vermittelt: 'Vermittelt', halter: 'Zurück zum Halter', uebergabe: 'Andere Pflegestelle' },
    haustaube: { bei_mir: 'Bei mir', anderswo: 'Bei jemand anderem' },
    verstorben: { gestorben: 'Gestorben', eingeschlaefert: 'Eingeschläfert', haustaube: 'Als Haustaube gestorben' },
  };
  TK.situation = (b) => TK.SITUATIONS[b.status][b.situation] || '';
  TK.AGES = { gelbling: 'Gelbling', kueken: 'Küken', jung: 'Jungtaube', adult: 'Adult', unbekannt: 'Unbekannt' };
  // Stufen des Schiebereglers für das geschätzte Alter: [Einzahl, Mehrzahl, von, bis, Tage je Einheit].
  // Gespeichert wird der Text („etwa 4 Wochen“). So bleiben freie Angaben aus früheren Versionen gültig.
  const SCALE = [['Tag', 'Tage', 1, 28, 1], ['Woche', 'Wochen', 5, 12, 7], ['Monat', 'Monate', 4, 11, 30.4], ['Jahr', 'Jahre', 1, 15, 365]];
  TK.AGE_STEPS = [{ text: '', days: 0 }, ...SCALE.flatMap(([one, many, from, to, d]) => Array.from({ length: to - from + 1 }, (_, i) => ({ text: `etwa ${from + i} ${from + i === 1 ? one : many}`, days: (from + i) * d }))),
    { text: 'über 15 Jahre', days: 16 * 365 }];
  TK.AGE_UNITS = SCALE.map(([, many, from, to]) => [many, to - from + 1]);
  // Stufe zu einer Angabe, auch zu ähnlichen wie „ca. 3 Monate“. Freier Text ohne klares Alter: 0
  TK.ageStep = (text) => {
    const same = TK.AGE_STEPS.findIndex((s) => s.text === text);
    if (same >= 0) return same;
    const m = /^(?:ca\.?|circa|etwa|ungefähr|rund|~)?\s*(\d+(?:[.,]\d+)?)\s*(tag|woche|monat|jahr)(?:en|e|n)?$/i.exec(text.trim());
    if (!m) return 0;
    const days = Number(m[1].replace(',', '.')) * SCALE.find(([one]) => one.toLowerCase() === m[2].toLowerCase())[4];
    return TK.AGE_STEPS.reduce((best, s, i) => (i && Math.abs(s.days - days) < Math.abs(TK.AGE_STEPS[best].days - days) ? i : best), 1);
  };
  TK.PLUMAGE = { blau: 'Blau', gehaemmert: 'Gehämmert', rot: 'Rot', weiss: 'Weiß', schwarz: 'Schwarz', gescheckt: 'Gescheckt' };
  TK.TAGS = ['Anflugtrauma', 'Trichomonaden', 'Hexamiten', 'PMV', 'Verschnürung', 'Abgemagert', 'Flügelverletzung', 'Beinverletzung',
    'Beutegreifer', 'Kokzidien', 'Würmer', 'Salmonellen', 'Pilzinfektion', 'Vergiftung', 'Verwaist'];

  // Stufen: nur für mich · nur Zahlen für die Statistik · Steckbrief für die Gruppe
  TK.LEVELS = {
    privat: { label: 'Nur für mich', hint: 'Bleibt vollständig auf diesem Gerät.', icon: 'lock' },
    statistik: { label: 'Zahlen für die Gruppenstatistik', hint: 'Aufnahmemonat, Alter, Status, Situation, Pflegedauer und Befund-Tags, ohne Name, Foto und Ort. Die App zeigt nur Summen. Technisch bleibt in der Gruppe erkennbar, dass die Einträge von deiner Pflegestelle kommen.', icon: 'chart' },
    gruppe: { label: 'In meiner Gruppe sichtbar', hint: 'Steckbrief mit den Feldern, die du unten freigibst.', icon: 'group' },
  };
  if (!TK.FEATURES.steckbriefe) delete TK.LEVELS.gruppe;
  TK.PLACES = { verborgen: 'Verbergen', stadtteil: 'Nur Stadtteil', genau: 'Genaue Stelle' };
  TK.SHARE_FIELDS = {
    foto: 'Foto', befunde: 'Erkrankungen und Befunde', medikation: 'Medikation', sonstiges: 'Merkmale, Charakter und Notizen',
    ring: 'Fußring-Nummer', auswilderung: 'Auswilderungsort oder Abgabe', todesgrund: 'Todesursache',
  };
  TK.DEFAULT_PRIVACY = {
    level: 'privat', ort: 'stadtteil',
    felder: { foto: true, befunde: true, medikation: true, sonstiges: true, ring: false, auswilderung: false, todesgrund: true },
  };

  const str = (v, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
  const oneOf = (v, set, fallback) => (typeof v === 'string' && Object.hasOwn(set, v) ? v : fallback);
  const date = (v) => (TK.isDate(v) ? v : '');
  const id = (v) => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : TK.uuid());
  const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
  TK.str = str;
  // Obergrenzen je Taube. Beim Speichern gibt es eine Meldung, statt dass Einträge still verschwinden.
  TK.MAX_FILES = 200;
  TK.MAX_SHARE = 5000; // so viele Tauben zählen je Pflegestelle in einer Gruppe, beim Senden wie beim Empfangen
  TK.LIMITS = [['diary', 5000, 'Tagebucheinträge'], ['vaccines', 500, 'Impfungen'], ['files', TK.MAX_FILES, 'Dateien'], ['meds', 200, 'Mittel'], ['tags', 40, 'Befunde']];

  TK.cleanPrivacy = (p) => ({
    // Früher freigegebene Steckbriefe zählen bei abgeschalteter Funktion nur noch in der Statistik
    level: p?.level === 'gruppe' && !TK.FEATURES.steckbriefe ? 'statistik' : oneOf(p?.level, TK.LEVELS, TK.DEFAULT_PRIVACY.level),
    ort: oneOf(p?.ort, TK.PLACES, TK.DEFAULT_PRIVACY.ort),
    felder: Object.fromEntries(Object.keys(TK.SHARE_FIELDS).map((k) =>
      [k, typeof p?.felder?.[k] === 'boolean' ? p.felder[k] : TK.DEFAULT_PRIVACY.felder[k]])),
  });

  // --- Medikation & tägliche Gaben-Checkliste ---
  // Abgehakt wird als „Tag:Platz“. Ein Platz bedeutet immer dieselbe Tageszeit, egal wie oft das Mittel gerade gegeben wird.
  // So bleibt der Verlauf richtig, wenn sich die Zahl der Gaben ändert.
  const SLOT_NAMES = ['Morgens', 'Mittags', 'Abends'];
  const MED_SLOTS = { 1: [0], 2: [0, 2], 3: [0, 1, 2] };
  const cleanGiven = (v) => {
    const out = new Set();
    for (const x of Array.isArray(v) ? v : []) {
      const m = /^(\d{4}-\d{2}-\d{2}):([0-2])$/.exec(typeof x === 'string' ? x : '');
      if (m && date(m[1])) out.add(x);
    }
    return [...out].sort().slice(-5000);
  };
  // Frühere Zahl der Gaben: [{ to, times }], gültig bis einschließlich to. So behalten vergangene Tage ihren damaligen Plan.
  const cleanWas = (v) => list(v, 200).map((x) => ({ to: date(x?.to), times: Number(x?.times) })).filter((x) => x.to && [1, 2, 3].includes(x.times)).sort((a, b) => a.to.localeCompare(b.to));
  TK.cleanMed = (m) => {
    const times = [1, 2, 3].includes(Number(m?.times)) ? Number(m.times) : 1;
    return {
      id: id(m?.id), name: str(m?.name, 120), dose: str(m?.dose, 200),
      from: date(m?.from), to: date(m?.to), notes: str(m?.notes, 1000),
      times, given: cleanGiven(m?.given), was: cleanWas(m?.was),
    };
  };

  // --- Impfpass: bleibt auf dem Gerät und im eigenen Backup ---
  TK.VACCINES = ['PMV', 'PMV + Rota', 'PMV + Herpes + Adeno', 'Pocken', 'Salmonellen'];
  TK.VACCINE_NEXT = { zweit: 'Zweitimpfung', auffrischung: 'Auffrischung' };
  TK.VACCINE_REMIND_DAYS = 14;
  TK.cleanVaccine = (v) => {
    const d = date(v?.date);
    const against = str(v?.against, 120);
    if (!d || !against) return null;
    const next = date(v?.nextDate);
    const nextDate = next && next >= d ? next : '';
    return {
      id: id(v?.id), against, product: str(v?.product, 120), date: d,
      nextDate, nextKind: nextDate ? oneOf(v?.nextKind, TK.VACCINE_NEXT, 'auffrischung') : '',
      batch: str(v?.batch, 60), vet: str(v?.vet, 120), notes: str(v?.notes, 1000),
    };
  };
  const cleanVaccines = (v) => (Array.isArray(v) ? v : []).map(TK.cleanVaccine).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date)).slice(-500);

  // --- Dateien / Dokumente (z. B. Laborbefunde, Rechnungen): bleiben auf dem Gerät und im eigenen Backup ---
  TK.DOC_KINDS = { befund: 'Laborbefund', rechnung: 'Rechnung', roentgen: 'Röntgen / Bild', arztbrief: 'Arztbrief', sonstiges: 'Sonstiges' };
  TK.FILE_MAX_BYTES = 15 * 1024 * 1024;
  TK.FILE_TYPES = {
    'application/pdf': { ext: 'pdf', label: 'PDF' },
    'image/jpeg': { ext: 'jpg', label: 'Bild' },
    'image/png': { ext: 'png', label: 'Bild' },
    'image/webp': { ext: 'webp', label: 'Bild' },
    'text/plain': { ext: 'txt', label: 'Text' },
  };
  TK.fileType = (file) => {
    if (file?.type && Object.hasOwn(TK.FILE_TYPES, file.type)) return file.type;
    const ext = /\.([a-z0-9]+)$/i.exec(file?.name || '')?.[1]?.toLowerCase() || '';
    return { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', txt: 'text/plain' }[ext] || '';
  };
  TK.cleanFileName = (name) => str(String(name || '').replace(/[\x00-\x1f\x7f/\\]+/g, ' ').replace(/\s+/g, ' '), 160);
  TK.cleanFile = (f) => {
    const name = TK.cleanFileName(f?.name);
    const type = oneOf(f?.type, TK.FILE_TYPES, '');
    const size = Math.trunc(Number(f?.size));
    if (!name || !type || !(size > 0 && size <= TK.FILE_MAX_BYTES)) return null;
    return {
      id: id(f?.id), name, type, size,
      kind: oneOf(f?.kind, TK.DOC_KINDS, 'sonstiges'),
      date: date(f?.date) || TK.today(),
      notes: str(f?.notes, 1000),
      addedAt: ts(f?.addedAt) || Date.now(),
    };
  };
  const cleanFiles = (v) => {
    const seen = new Set();
    return (Array.isArray(v) ? v : []).map(TK.cleanFile).filter((f) => f && !seen.has(f.id) && seen.add(f.id))
      .sort((a, b) => a.date.localeCompare(b.date) || a.addedAt - b.addedAt).slice(-TK.MAX_FILES);
  };

  // --- Tagebuch: Gewicht, Fütterung, Kot und Zustand ---
  TK.FEEDING = { selbst: 'Frisst selbst', hand: 'Handfütterung', sonde: 'Kropfsonde', nichts: 'Frisst nicht' };
  TK.DROPPINGS = { normal: 'Normal geformt', breiig: 'Breiig', waessrig: 'Wässrig', gruen: 'Grünlich', gelb: 'Gelblich', schleimig: 'Schleimig', blutig: 'Blutig', unverdaut: 'Unverdaute Körner', keiner: 'Kein Kot' };
  TK.CONDITION = { munter: 'Munter', ruhig: 'Ruhig', matt: 'Matt', kritisch: 'Kritisch' };
  TK.MAX_WEIGHT = 2000;
  // at ist Ortszeit („2026-12-27T08:15“). Ohne gültigen Zeitpunkt: null
  TK.cleanEntry = (e) => {
    const [, d] = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d$/.exec(typeof e?.at === 'string' ? e.at : '') || [];
    if (!date(d)) return null;
    const w = e.weight == null || e.weight === '' || typeof e.weight === 'boolean' ? NaN : Math.round(Number(e.weight) * 10) / 10;
    return {
      id: id(e.id), at: e.at, weight: w > 0 && w <= TK.MAX_WEIGHT ? w : null,
      feeding: oneOf(e.feeding, TK.FEEDING, ''), food: str(e.food, 200),
      droppings: Object.keys(TK.DROPPINGS).filter((k) => list(e.droppings, 20).includes(k)),
      condition: oneOf(e.condition, TK.CONDITION, ''), note: str(e.note, 1000),
    };
  };
  // Wiege-Erinnerung: alle every Tage, frühestens ab from. Ob gewogen wurde, steht nur im Tagebuch. skip: an diesem Tag ausgelassen,
  // laterOn/laterTo: wann und auf welchen Tag verschoben. null = keine Erinnerung
  TK.cleanWeigh = (w) => {
    const every = Math.trunc(Number(w?.every));
    if (!(every >= 1 && every <= 365)) return null;
    const on = date(w.laterOn); const to = date(w.laterTo);
    return { every, from: date(w.from) || TK.today(), skip: date(w.skip), laterOn: on && to ? on : '', laterTo: on && to ? to : '' };
  };
  const cleanDiary = (v) => (Array.isArray(v) ? v : []).map(TK.cleanEntry).filter(Boolean).sort((a, b) => a.at.localeCompare(b.at)).slice(-5000);
  const ts = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  const nextMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

  // Bis 0.9.2 gab es „Ästling“, eine Phase, die Tauben nicht haben. Gemeint waren befiederte, noch nicht flügge Tauben.
  TK.cleanAge = (v) => oneOf(v === 'aestling' ? 'kueken' : v, TK.AGES, 'unbekannt');
  // Einziger Weg, auf dem Datensätze in die App kommen (Formular, Import, Gruppe): Whitelist statt Vertrauen.
  TK.cleanBird = (b) => {
    const status = oneOf(b.status, TK.STATUS, 'pflege');
    const nr = Math.trunc(Number(b.nr));
    return {
      id: id(b.id), nr: nr > 0 && nr < 1e6 ? nr : 0,
      name: str(b.name, 80), status, situation: oneOf(b.situation, TK.SITUATIONS[status], ''),
      intakeDate: date(b.intakeDate) || TK.today(),
      ageClass: TK.cleanAge(b.ageClass), ageEst: str(b.ageEst, 80),
      plumage: oneOf(b.plumage, TK.PLUMAGE, 'blau'),
      area: str(b.area, 120), exact: str(b.exact, 300),
      tags: [...new Set(list(b.tags, 40).map((t) => str(t, 40)).filter(Boolean))],
      findings: str(b.findings, 5000),
      meds: list(b.meds, 200).map(TK.cleanMed).filter((m) => m.name),
      vaccines: cleanVaccines(b.vaccines),
      files: cleanFiles(b.files),
      diary: cleanDiary(b.diary),
      weigh: TK.cleanWeigh(b.weigh),
      traits: str(b.traits, 2000), character: str(b.character, 2000), ring: str(b.ring, 60), notes: str(b.notes, 5000),
      releaseDate: status === 'entlassen' ? date(b.releaseDate) : '',
      releasePlace: status === 'entlassen' ? str(b.releasePlace, 300) : '',
      // Bleibt nach dem Tod erhalten: Die Pflege endete mit dem Einzug, nicht mit dem Tod.
      homeDate: ['haustaube', 'verstorben'].includes(status) ? date(b.homeDate) : '',
      homePlace: ['haustaube', 'verstorben'].includes(status) ? str(b.homePlace, 300) : '',
      deathDate: status === 'verstorben' ? date(b.deathDate) : '',
      deathReason: status === 'verstorben' ? str(b.deathReason, 1000) : '',
      privacy: b.privacy ? TK.cleanPrivacy(b.privacy) : null, // null = Profil-Standard
      photoId: typeof b.photoId === 'string' && /^[\w-]{1,64}$/.test(b.photoId) ? b.photoId : null,
      demo: b.demo === true,
      createdAt: ts(b.createdAt) || Date.now(), updatedAt: ts(b.updatedAt) || Date.now(),
    };
  };

  TK.nr = (n) => (n ? `#${String(n).padStart(3, '0')}` : '#–');
  TK.birdName = (b) => b.name || `Taube ${TK.nr(b.nr)}`;
  TK.birdFull = (b) => (b.name ? `${b.name} ${TK.nr(b.nr)}` : TK.birdName(b)); // eindeutig, auch wenn zwei gleich heißen
  TK.endDate = (b) => (b.status === 'entlassen' ? b.releaseDate : b.status === 'haustaube' ? b.homeDate : b.status === 'verstorben' ? b.deathDate : '');
  // Tage in Pflege; bei abgeschlossenen Fällen ohne Enddatum unbekannt (null).
  TK.careDays = (b) => {
    if (typeof b.careDays === 'number') return b.careDays;
    const end = b.status === 'pflege' ? TK.today() : b.homeDate || TK.endDate(b);
    return end ? Math.max(0, TK.days(b.intakeDate, end)) : null;
  };
  TK.medActive = (m, day) => { const d = typeof day === 'string' && day ? day : TK.today(); return (!m.from || m.from <= d) && (!m.to || m.to >= d); };
  TK.medGiven = (m, day = TK.today(), slot = 0) => Array.isArray(m.given) && m.given.includes(`${day}:${slot}`);
  // Neue Zahl der Gaben: Wurde vor heute schon etwas abgehakt, gilt für die Tage davor weiter der alte Plan. Sonst war es eine Korrektur.
  TK.medReplan = (old, next) => {
    const today = TK.today();
    const was = old.was || [];
    if (old.times === next.times || !(old.given || []).some((x) => x.slice(0, 10) < today)) return { ...next, was };
    const to = TK.addDays(today, -1);
    return { ...next, was: was.some((x) => x.to >= to) ? was : [...was, { to, times: old.times }] };
  };
  TK.medTimes = (m, day = TK.today()) => (m.was || []).find((x) => day <= x.to)?.times || m.times;
  // Gaben eines Tages: die damals vorgesehenen und was an dem Tag darüber hinaus abgehakt wurde
  // Woran man erkennt, ob ein Mittel noch das ist, das angezeigt wurde. Leer: An diesem Tag ist es nicht vorgesehen
  TK.medMark = (m, day, slot) => (m && TK.medActive(m, day) && TK.medSlots(m, day).some((x) => x.slot === Number(slot)) ? TK.mark([m.name, m.dose, m.notes, m.from, m.to, TK.medTimes(m, day)]) : '');
  TK.medSlots = (m, day = TK.today()) => {
    const plan = MED_SLOTS[TK.medTimes(m, day)] || MED_SLOTS[1];
    const slots = [0, 1, 2].filter((i) => plan.includes(i) || TK.medGiven(m, day, i));
    return slots.map((slot) => ({ slot, label: slots.length === 1 ? 'Gegeben' : SLOT_NAMES[slot], on: TK.medGiven(m, day, slot) }));
  };
  TK.medChecklist = (birds, day = TK.today()) => {
    const items = [];
    let done = 0; let total = 0;
    for (const b of birds) {
      if (!['pflege', 'haustaube'].includes(b.status)) continue;
      const meds = (b.meds || []).filter((m) => TK.medActive(m, day));
      if (!meds.length) continue;
      let bd = 0; let bt = 0;
      for (const m of meds) {
        const slots = TK.medSlots(m, day);
        bt += slots.length;
        bd += slots.filter((x) => x.on).length;
      }
      done += bd; total += bt;
      items.push({ bird: b, meds, done: bd, total: bt, complete: bd === bt });
    }
    items.sort((a, b) => Number(a.complete) - Number(b.complete) || (a.bird.status === 'pflege' ? 0 : 1) - (b.bird.status === 'pflege' ? 0 : 1) || a.bird.nr - b.bird.nr);
    return { items, done, total };
  };
  // Offene Folgetermine einer Taube. Erledigt, sobald spätere Impfungen alles abdecken: „PMV + Rota“ erledigt auch „PMV“.
  // Am selben Tag Eingetragenes erledigt nichts, es sei denn, der Folgetermin lag schon auf diesem Tag.
  const vacParts = (v) => { const all = v.against.toLowerCase(); const l = all.split(/\s*(?:[+,/&]|\bund\b)\s*/).filter(Boolean); return l.length ? l : [all]; };
  TK.openVaccines = (b) => {
    const l = b.vaccines || [];
    return l.filter((v) => {
      if (!v.nextDate) return false;
      const later = new Set(l.filter((o) => o !== v && (o.date > v.date || o.date >= v.nextDate)).flatMap(vacParts));
      return !vacParts(v).every((x) => later.has(x));
    }).sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  };
  TK.dueVaccines = (birds, horizon = TK.VACCINE_REMIND_DAYS) => {
    const today = TK.today();
    const out = [];
    for (const b of birds) {
      if (!['pflege', 'haustaube'].includes(b.status)) continue;
      for (const v of TK.openVaccines(b)) {
        const left = TK.days(today, v.nextDate);
        if (left <= horizon) out.push({ bird: b, v, left, overdue: left < 0 });
      }
    }
    return out.sort((a, b) => a.v.nextDate.localeCompare(b.v.nextDate) || a.bird.nr - b.bird.nr);
  };

  // --- Privatsphäre: erzeugt genau das, was eine Gruppe zu sehen bekommt ---
  TK.privacyOf = (b, profile) => b.privacy || profile;
  TK.shareView = (b, p) => {
    if (p.level !== 'gruppe') return null;
    const f = p.felder;
    const o = {
      id: b.id, nr: b.nr, name: b.name, status: b.status, intakeDate: b.intakeDate,
      ageClass: b.ageClass, ageEst: b.ageEst, plumage: b.plumage,
      releaseDate: b.releaseDate, homeDate: b.homeDate, deathDate: b.deathDate, situation: b.situation,
    };
    if (p.ort !== 'verborgen') o.area = b.area;
    if (p.ort === 'genau') o.exact = b.exact;
    if (f.foto) o.photoId = b.photoId;
    if (f.befunde) { o.tags = b.tags; o.findings = b.findings; }
    if (f.medikation) o.meds = b.meds.map(({ given: _, was: __, ...m }) => m);
    if (f.sonstiges) { o.traits = b.traits; o.character = b.character; o.notes = b.notes; }
    if (f.ring) o.ring = b.ring;
    if (f.auswilderung) { o.releasePlace = b.releasePlace; o.homePlace = b.homePlace; }
    if (f.todesgrund) o.deathReason = b.deathReason;
    return o;
  };
  // Ohne Name, Foto und Ort, aber nicht anonym: Der Umschlag trägt die Unterschrift der Pflegestelle.
  // Nur vorgegebene Tags: selbst angelegte könnten Namen oder Orte enthalten.
  TK.anonView = (b) => ({
    month: b.intakeDate.slice(0, 7), status: b.status, situation: b.situation, ageClass: b.ageClass,
    tags: b.tags.map((t) => (TK.TAGS.includes(t) ? t : 'Sonstiges')),
    careDays: TK.careDays(b),
  });
  TK.cleanAnon = (a) => {
    const month = typeof a?.month === 'string' ? a.month : typeof a?.intakeDate === 'string' ? a.intakeDate.slice(0, 7) : '';
    const ym = str(month, 7);
    const intakeDate = `${ym}-01`;
    if (!date(intakeDate) || ym < '1990-01' || ym > nextMonth()) return null;
    const n = a?.careDays == null || a.careDays === '' || typeof a.careDays === 'boolean' ? NaN : Number(a.careDays);
    const b = TK.cleanBird({
      status: a?.status, situation: a?.situation, ageClass: a?.ageClass,
      tags: list(a?.tags, 40).map((t) => (TK.TAGS.includes(t) ? t : 'Sonstiges')),
      intakeDate,
    });
    b.anon = true;
    b.careDays = Number.isFinite(n) && n >= 0 && n <= 36500 ? Math.round(n) : null;
    return b;
  };

  // --- Bekannte Stadtteile (aus Tauben + gespeicherten Vorschlägen, ohne Groß-/Kleinschreib-Duplikate) ---
  TK.knownAreas = (birds, extra = []) => {
    const map = new Map();
    for (const b of birds || []) {
      const a = str(b.area, 120);
      if (!a) continue;
      const k = a.toLowerCase();
      let rec = map.get(k);
      if (!rec) { rec = { n: 0, forms: new Map() }; map.set(k, rec); }
      rec.n++;
      rec.forms.set(a, (rec.forms.get(a) || 0) + 1);
    }
    for (const raw of extra || []) {
      const a = str(raw, 120);
      if (!a) continue;
      const k = a.toLowerCase();
      if (!map.has(k)) map.set(k, { n: 0, forms: new Map([[a, 1]]) });
    }
    return [...map.values()].map((rec) => ({
      name: [...rec.forms].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))[0][0],
      n: rec.n,
    })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'de'));
  };

  // --- Filter ---
  TK.filterBirds = (birds, f) => {
    const q = (f.q || '').trim().toLowerCase();
    const dueIds = f.vacDue ? new Set(TK.dueVaccines(birds).map((x) => x.bird.id)) : null;
    const areaSet = f.areas?.length ? new Set(f.areas.map((a) => a.toLowerCase())) : f.area ? new Set([f.area.toLowerCase()]) : null;
    const out = birds.filter((b) => {
      if (f.status && b.status !== f.status) return false;
      if (f.age && b.ageClass !== f.age) return false;
      if (dueIds && !dueIds.has(b.id)) return false;
      if (areaSet && !areaSet.has(b.area.toLowerCase())) return false;
      if (f.tags?.length && !f.tags.every((t) => b.tags.includes(t))) return false;
      if (f.from && b.intakeDate < f.from) return false;
      if (f.to && b.intakeDate > f.to) return false;
      if (!q) return true;
      return [TK.nr(b.nr), String(b.nr), b.name, b.area, b.exact, b.findings, b.ring, b.traits, b.character, b.notes,
        b.releasePlace, b.homePlace, b.ageEst, TK.AGES[b.ageClass], TK.STATUS[b.status].label, TK.situation(b), ...b.tags,
        ...b.meds.map((m) => m.name), ...(b.vaccines || []).flatMap((v) => [v.against, v.product]),
        ...(b.files || []).flatMap((x) => [x.name, TK.DOC_KINDS[x.kind] || '', x.notes])]
        .some((s) => s.toLowerCase().includes(q));
    });
    const by = {
      neu: (a, b) => b.intakeDate.localeCompare(a.intakeDate) || b.nr - a.nr,
      nr: (a, b) => a.nr - b.nr,
      name: (a, b) => TK.birdName(a).localeCompare(TK.birdName(b), 'de'),
      dauer: (a, b) => (TK.careDays(b) ?? -1) - (TK.careDays(a) ?? -1),
    };
    return out.sort(by[f.sort] || by.neu);
  };

  // --- Statistik ---
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  TK.stats = (birds, { year = '', month = '', area = '' } = {}) => {
    const areaKey = str(area, 120).toLowerCase();
    const pool = areaKey ? birds.filter((b) => (b.area || '').toLowerCase() === areaKey) : birds;
    const prefix = year ? (month ? `${year}-${month}` : year) : '';
    const set = pool.filter((b) => b.intakeDate.startsWith(prefix));
    const count = Object.fromEntries(Object.keys(TK.STATUS).map((k) => [k, 0]));
    const tags = new Map();
    for (const b of set) {
      count[b.status]++;
      for (const t of b.tags) tags.set(t, (tags.get(t) || 0) + 1);
    }
    const doneDays = set.filter((b) => b.status !== 'pflege').map(TK.careDays).filter((d) => d != null);
    const releasedDays = set.filter((b) => b.status === 'entlassen').map(TK.careDays).filter((d) => d != null);

    // Zeitreihe: Monate eines Jahres, sonst Monate bis 24, darüber Jahre
    let series = [];
    const scoped = year ? pool.filter((b) => b.intakeDate.startsWith(year)) : pool;
    if (year) {
      series = TK.MONTHS.map((m, i) => ({ key: `${year}-${String(i + 1).padStart(2, '0')}`, short: m.slice(0, 3), long: `${m} ${year}` }));
    } else if (pool.length) {
      const first = pool.map((b) => b.intakeDate).sort()[0];
      const [y0, m0] = first.split('-').map(Number);
      const [y1, m1] = TK.today().split('-').map(Number); // endet heute: Ein falsches Datum aus der Zukunft würde alle echten Zahlen verdrängen
      const n = (y1 - y0) * 12 + m1 - m0 + 1;
      if (n <= 24) {
        const start = Math.min(0, n - 6); // mindestens sechs Monate zeigen
        for (let i = start; i < n; i++) {
          const d = new Date(y0, m0 - 1 + i, 1);
          const m = TK.MONTHS[d.getMonth()];
          series.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, short: m.slice(0, 3), long: `${m} ${d.getFullYear()}` });
        }
      } else for (let y = Math.max(y0, y1 - 29); y <= y1; y++) series.push({ key: String(y), short: String(y), long: String(y) });
    }
    // Je Status alle Situationen in fester Reihenfolge, zuletzt die ohne Angabe
    const outcomes = Object.entries(TK.SITUATIONS).map(([status, sits]) => ({
      status, n: count[status],
      parts: [...Object.entries(sits), ['', 'Ohne nähere Angabe']].map(([key, label], i) => ({
        key, label, i, n: set.filter((b) => b.status === status && (b.situation || '') === key).length,
      })),
    }));
    for (const s of series) {
      const hits = scoped.filter((b) => b.intakeDate.startsWith(s.key));
      s.value = hits.length;
      s.count = Object.fromEntries(Object.keys(TK.STATUS).map((k) => [k, hits.filter((b) => b.status === k).length]));
      s.dim = !!month && s.key !== prefix;
    }
    return {
      inCare: pool.filter((b) => b.status === 'pflege').length, // Belegung gilt immer für heute
      total: set.length, count, outcomes,
      avgDays: avg(doneDays), avgReleased: avg(releasedDays), doneN: doneDays.length,
      avgCurrent: avg(pool.filter((b) => b.status === 'pflege').map(TK.careDays).filter((d) => d != null)),
      tags: [...tags].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'de')),
      series,
    };
  };
}
