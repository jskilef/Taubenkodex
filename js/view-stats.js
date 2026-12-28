// Statistik-Dashboard. Diagramme sind HTML/CSS mit Tooltip und Tabellenansicht.
{
  const { h, $, raw } = TK;
  const S = TK.state;
  const f = { scope: '', year: '', month: '', area: '' };
  const sel = (a, b) => a === b && raw('selected');
  const birdsFor = (scope) => {
    if (!scope) return S.birds;
    // Eigene Tauben zählen in der Gruppe nur so, wie sie geteilt werden.
    const { full, anon } = TK.shareSets();
    return [...full.map(TK.cleanBird), ...anon.map(TK.cleanAnon).filter(Boolean),
      ...S.packages.filter((p) => p.groupId === scope).flatMap((p) => (p.left ? [] : [...p.birds, ...p.anon]))];
  };
  // Hat jemand die Obergrenze erreicht, kann die Summe zu klein sein. Wer, bleibt offen.
  const capNote = (scope) => scope && (TK.shareSets().over > 0 || S.packages.some((p) => p.groupId === scope && !p.left && p.birds.length + p.anon.length >= TK.MAX_SHARE))
    && h`<p class="note">Je Pflegestelle zählen höchstens ${TK.num(TK.MAX_SHARE)} Tauben. Hier ist diese Grenze erreicht, die Summen können deshalb zu klein sein.</p>`;
  const pct = (x) => `${TK.num(x * 100)} %`;
  const taube = (n) => (n === 1 ? '1 Taube' : `${n} Tauben`);

  // Ein Balken über alle Ausgänge: Farbe = Status, Abstufung = Situation
  const outcome = (s) => h`<div class="stackbar">${s.outcomes.flatMap((o) => o.parts.filter((p) => p.n).map((p) => {
    const tip = `${TK.STATUS[o.status].label}, ${p.label}: ${taube(p.n)}, ${pct(p.n / s.total)}`;
    return h`<i class="s-${o.status} t${p.key ? p.i : 'x'}" style="flex:${p.n}" tabindex="0" role="img" aria-label="${tip}" aria-describedby="tip" data-tip="${tip}"></i>`;
  }))}</div>
      <div class="outcomes">${s.outcomes.map((o) => h`<div class="s-${o.status}"><h3><i class="t0"></i>${TK.STATUS[o.status].label}<b>${o.n}</b><small>${pct(o.n / s.total)}</small></h3>
        ${o.n > 0 && h`<ul>${o.parts.filter((p) => p.n).map((p) => h`<li><i class="t${p.key ? p.i : 'x'}"></i>${p.label}<b>${p.n}</b><small>${pct(p.n / s.total)}</small></li>`)}</ul>`}</div>`)}</div>`;
  const columns = (s) => {
    const max = Math.max(1, ...s.series.map((x) => x.value));
    const step = Math.ceil(s.series.length / 12);
    const detail = (x) => Object.entries(TK.STATUS).filter(([k]) => x.count[k]).map(([k, v]) => `${x.count[k]} ${v.label}`).join(', ');
    return h`<ul class="legend row">${Object.entries(TK.STATUS).map(([k, v]) => h`<li><i class="s-${k} t0"></i>${v.label}</li>`)}</ul>
      <div class="columns" style="--n:${s.series.length}">${s.series.map((x, i) => {
        const tip = `${x.long}: ${taube(x.value)}${x.value > 0 ? ` (${detail(x)})` : ''}`;
        return h`<div class="col${x.dim ? ' dim' : ''}" tabindex="0" role="img" aria-label="${tip}" aria-describedby="tip" data-tip="${tip}">
      <span class="bar"><b style="bottom:${(x.value / max) * 86}%">${x.value > 0 && (x.value === max || s.series.length <= 12) && x.value}</b><span class="stack-col" style="height:${(x.value / max) * 86}%">${Object.keys(TK.STATUS).filter((k) => x.count[k]).reverse().map((k) => h`<i class="s-${k} t0" style="flex:${x.count[k]}"></i>`)}</span></span><small>${i % step === 0 ? x.short : ''}</small></div>`;
      })}</div>`;
  };
  const bars = (s) => {
    const top = s.tags.slice(0, 8);
    return h`<ul class="bars">${top.map((t) => h`<li tabindex="0" aria-describedby="tip" data-tip="${t.name}: ${taube(t.n)}, ${pct(t.n / s.total)} der Aufnahmen"><span>${t.name}</span><span class="track"><i style="width:${(t.n / top[0].n) * 100}%"></i></span><b>${t.n}</b></li>`)}</ul>
      ${s.tags.length > 8 && h`<p class="hint">${s.tags.length - 8} weitere stehen in der Tabelle.</p>`}`;
  };
  const table = (head, rows) => h`<details><summary>Als Tabelle</summary><table><thead><tr>${head.map((x) => h`<th>${x}</th>`)}</tr></thead><tbody>${rows.map((r) => h`<tr>${r.map((c) => h`<td>${c}</td>`)}</tr>`)}</tbody></table></details>`;

  // Kurzfassung für die Gruppenansicht: nur Summen, nie einzelne Pflegestellen
  TK.groupSummary = (gid) => {
    const s = TK.stats(birdsFor(gid));
    if (!s.total) return h`<p class="hint">Noch hat niemand Zahlen beigetragen.</p>`;
    return h`<div class="sums"><div><b>${s.total}</b><span>aufgenommen</span></div><div><b>${s.inCare}</b><span>gerade in Pflege</span></div></div>${capNote(gid)}
      <h3>Ausgänge und Situationen</h3>${outcome(s)}${s.tags.length > 0 && h`<h3>Was die Tauben haben</h3>${bars(s)}`}
      <button class="btn small" data-act="group-stats">${TK.icon('stats')}Ausführliche Statistik</button>`;
  };
  TK.actions['group-stats'] = (el) => { f.scope = el.closest('[data-group]').dataset.group; f.year = f.month = f.area = ''; TK.go('statistik'); };

  TK.views.statistik = (el) => {
    if (f.scope && !S.groups.some((g) => g.id === f.scope && g.status === 'aktiv')) f.scope = '';
    if (f.scope) f.area = '';
    const birds = birdsFor(f.scope);
    const areas = !f.scope ? TK.knownAreas(birds) : [];
    if (f.area && !areas.some((a) => a.name.toLowerCase() === f.area.toLowerCase())) f.area = '';
    const years = [...new Set(birds.map((b) => b.intakeDate.slice(0, 4)))].sort().reverse();
    if (f.year && !years.includes(f.year)) f.year = f.month = '';
    const s = TK.stats(birds, f);
    const period = f.year ? (f.month ? `${TK.MONTHS[f.month - 1]} ${f.year}` : f.year) : 'Gesamter Zeitraum';
    el.innerHTML = h`<div class="wrap stats"><h1>Statistik</h1>
      <div class="filters">
        ${S.groups.some((g) => g.status === 'aktiv') && h`<label class="field">Daten<select id="s-scope" data-f="scope"><option value="">Meine Tauben</option>${S.groups.filter((g) => g.status === 'aktiv').map((g) => h`<option value="${g.id}" ${sel(f.scope, g.id)}>Gruppe ${g.name}</option>`)}</select></label>`}
        ${areas.length > 0 && h`<label class="field">Stadtteil<select id="s-area" data-f="area"><option value="">Alle Stadtteile</option>${areas.map((a) => h`<option value="${a.name}" ${sel(f.area.toLowerCase(), a.name.toLowerCase())}>${a.name} (${a.n})</option>`)}</select></label>`}
        <label class="field">Jahr<select id="s-year" data-f="year"><option value="">Alle Jahre</option>${years.map((y) => h`<option ${sel(f.year, y)}>${y}</option>`)}</select></label>
        <label class="field">Monat<select id="s-month" data-f="month" ${!f.year && raw('disabled')}><option value="">Ganzes Jahr</option>${TK.MONTHS.map((m, i) => { const v = String(i + 1).padStart(2, '0'); return h`<option value="${v}" ${sel(f.month, v)}>${m}</option>`; })}</select></label></div>
      ${capNote(f.scope)}<div class="kpis">
        <div class="kpi main"><span>Aktuell in Pflege</span><b>${s.inCare}</b><small>${s.avgCurrent == null ? 'Alle Plätze frei' : `im Schnitt seit ${TK.sinceDays(s.avgCurrent)}`}</small></div>
        <div class="kpi"><span>Aufgenommen</span><b>${s.total}</b><small>${f.area ? `${period} · ${f.area}` : period}</small></div>
        <div class="kpi"><span>Mittlere Pflegedauer</span><b>${s.avgDays == null ? '–' : TK.num(s.avgDays)}${s.avgDays != null && h`<em>Tage</em>`}</b><small>${s.avgReleased == null ? 'Bis Entlassung oder Tod' : `bis zur Entlassung ${TK.num(s.avgReleased)} Tage`}</small></div></div>
      ${s.total ? h`<div class="charts">
        <section class="panel wide"><h2>Ausgänge und Situationen</h2>${outcome(s)}${table(['Status', 'Situation', 'Tauben', 'Anteil'], s.outcomes.flatMap((o) => o.parts.filter((p) => p.n).map((p) => [TK.STATUS[o.status].label, p.label, p.n, pct(p.n / s.total)])))}</section>
        <section class="panel wide"><h2>Aufnahmen ${f.year ? `im Jahr ${f.year}` : s.series[0]?.key.length === 4 ? 'pro Jahr' : 'pro Monat'}</h2>${columns(s)}${table(['Zeitraum', 'Gesamt', ...Object.values(TK.STATUS).map((v) => v.label)], s.series.map((x) => [x.long, x.value, ...Object.keys(TK.STATUS).map((k) => x.count[k])]))}</section>
        <section class="panel wide"><h2>Häufigste Erkrankungen und Aufnahmegründe</h2>${s.tags.length ? [bars(s), table(['Befund', 'Tauben', 'Anteil'], s.tags.map((t) => [t.name, t.n, pct(t.n / s.total)]))] : h`<p class="hint">Im gewählten Zeitraum sind keine Befund-Tags eingetragen.</p>`}</section></div>`
    : h`<div class="empty"><p>${birds.length ? 'In diesem Zeitraum gab es keine Aufnahmen.' : 'Sobald Tauben eingetragen sind, erscheint hier die Auswertung.'}</p></div>`}</div>`;
    TK.$$('[data-f]', el).forEach((x) => x.addEventListener('change', () => {
      f[x.dataset.f] = x.value;
      if (!f.year) f.month = '';
      TK.render(); $(`#${x.id}`)?.focus();
    }));
  };

  // Tooltip für alle [data-tip]
  const tip = $('#tip');
  const hide = () => { tip.hidden = true; };
  const show = (e) => {
    const t = e.target.closest?.('[data-tip]');
    if (!t) { hide(); return; }
    tip.textContent = t.dataset.tip;
    tip.hidden = false;
    const r = t.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    tip.style.top = `${Math.max(8, r.top - tip.offsetHeight - 6)}px`;
  };
  document.addEventListener('pointerover', show);
  // Nur die Maus verlässt das Fenster. Ein Finger „verlässt“ es bei jedem Loslassen, der Wert soll dann stehen bleiben.
  document.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
  document.addEventListener('focusin', show);
  document.addEventListener('focusout', hide);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  document.addEventListener('scroll', hide, { passive: true });
}
