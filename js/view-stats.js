// Statistik-Dashboard. Diagramme sind HTML/CSS mit Tooltip und Tabellenansicht.
{
  const { h, $, raw } = TK;
  const S = TK.state;
  const f = { scope: '', year: '', month: '' };
  const sel = (a, b) => a === b && raw('selected');
  const birdsFor = (scope) => {
    if (!scope) return S.birds;
    // Eigene Tauben zählen in der Gruppe nur so, wie sie geteilt werden.
    const { full, anon } = TK.shareSets();
    return [...full.map(TK.cleanBird), ...anon.map(TK.cleanAnon),
      ...S.packages.filter((p) => p.groupId === scope).flatMap((p) => (p.left ? [] : [...p.birds, ...p.anon]))];
  };
  const pct = (x) => `${TK.num(x * 100)} %`;
  const taube = (n) => (n === 1 ? '1 Taube' : `${n} Tauben`);

  const outcome = (s) => {
    const parts = Object.entries(TK.STATUS).map(([k, v]) => ({ k, label: v.label, n: s.count[k] }));
    return h`<div class="stackbar">${parts.filter((p) => p.n).map((p) => h`<i class="s-${p.k}" style="flex:${p.n}" tabindex="0" data-tip="${p.label}: ${taube(p.n)}, ${pct(p.n / s.total)}"></i>`)}</div>
      <ul class="legend">${parts.map((p) => h`<li><i class="s-${p.k}"></i>${p.label}<b>${p.n}</b><small>${pct(p.n / s.total)}</small></li>`)}</ul>`;
  };
  const columns = (s) => {
    const max = Math.max(1, ...s.series.map((x) => x.value));
    const step = Math.ceil(s.series.length / 12);
    return h`<div class="columns" style="--n:${s.series.length}">${s.series.map((x, i) => h`<div class="col${x.dim ? ' dim' : ''}" tabindex="0" data-tip="${x.long}: ${taube(x.value)}">
      <span class="bar"><b style="bottom:${(x.value / max) * 86}%">${x.value > 0 && (x.value === max || s.series.length <= 12) && x.value}</b><i style="height:${(x.value / max) * 86}%"></i></span><small>${i % step === 0 ? x.short : ''}</small></div>`)}</div>`;
  };
  const bars = (s) => {
    const top = s.tags.slice(0, 8);
    return h`<ul class="bars">${top.map((t) => h`<li tabindex="0" data-tip="${t.name}: ${taube(t.n)}, ${pct(t.n / s.total)} der Aufnahmen"><span>${t.name}</span><span class="track"><i style="width:${(t.n / top[0].n) * 100}%"></i></span><b>${t.n}</b></li>`)}</ul>
      ${s.tags.length > 8 && h`<p class="hint">${s.tags.length - 8} weitere stehen in der Tabelle.</p>`}`;
  };
  const table = (head, rows) => h`<details><summary>Als Tabelle</summary><table><thead><tr>${head.map((x) => h`<th>${x}</th>`)}</tr></thead><tbody>${rows.map((r) => h`<tr>${r.map((c) => h`<td>${c}</td>`)}</tr>`)}</tbody></table></details>`;

  TK.views.statistik = (el) => {
    if (f.scope && !S.groups.some((g) => g.id === f.scope && g.status === 'aktiv')) f.scope = '';
    const birds = birdsFor(f.scope);
    const years = [...new Set(birds.map((b) => b.intakeDate.slice(0, 4)))].sort().reverse();
    if (f.year && !years.includes(f.year)) f.year = f.month = '';
    const s = TK.stats(birds, f);
    const period = f.year ? (f.month ? `${TK.MONTHS[f.month - 1]} ${f.year}` : f.year) : 'Gesamter Zeitraum';
    el.innerHTML = h`<div class="wrap stats"><h1>Statistik</h1>
      <div class="filters">
        ${S.groups.some((g) => g.status === 'aktiv') && h`<label class="field">Daten<select id="s-scope" data-f="scope"><option value="">Meine Tauben</option>${S.groups.filter((g) => g.status === 'aktiv').map((g) => h`<option value="${g.id}" ${sel(f.scope, g.id)}>Gruppe ${g.name}</option>`)}</select></label>`}
        <label class="field">Jahr<select id="s-year" data-f="year"><option value="">Alle Jahre</option>${years.map((y) => h`<option ${sel(f.year, y)}>${y}</option>`)}</select></label>
        <label class="field">Monat<select id="s-month" data-f="month" ${!f.year && raw('disabled')}><option value="">Ganzes Jahr</option>${TK.MONTHS.map((m, i) => { const v = String(i + 1).padStart(2, '0'); return h`<option value="${v}" ${sel(f.month, v)}>${m}</option>`; })}</select></label></div>
      <div class="kpis">
        <div class="kpi main"><span>Aktuell in Pflege</span><b>${s.inCare}</b><small>${s.avgCurrent == null ? 'Alle Plätze frei' : `im Schnitt seit ${TK.sinceDays(s.avgCurrent)}`}</small></div>
        <div class="kpi"><span>Aufgenommen</span><b>${s.total}</b><small>${period}</small></div>
        <div class="kpi"><span>Erfolgsquote</span><b>${s.rate == null ? '–' : pct(s.rate)}</b><small>${s.closed ? `${s.count.entlassen} von ${s.closed} abgeschlossenen Fällen entlassen` : 'Noch kein abgeschlossener Fall'}</small></div>
        <div class="kpi"><span>Mittlere Pflegedauer</span><b>${s.avgDays == null ? '–' : TK.num(s.avgDays)}${s.avgDays != null && h`<em>Tage</em>`}</b><small>${s.avgReleased == null ? 'Bis Entlassung oder Tod' : `bis zur Entlassung ${TK.num(s.avgReleased)} Tage`}</small></div></div>
      ${s.total ? h`<div class="charts">
        <section class="panel"><h2>Wie es ausging</h2>${outcome(s)}<p class="hint">Bezogen auf die Aufnahmen im gewählten Zeitraum.</p></section>
        <section class="panel"><h2>Aufnahmen ${f.year ? `im Jahr ${f.year}` : s.series[0]?.key.length === 4 ? 'pro Jahr' : 'pro Monat'}</h2>${columns(s)}${table(['Zeitraum', 'Aufnahmen'], s.series.map((x) => [x.long, x.value]))}</section>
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
  const show = (e) => {
    const t = e.target.closest?.('[data-tip]');
    if (!t) { tip.hidden = true; return; }
    tip.textContent = t.dataset.tip;
    tip.hidden = false;
    const r = t.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    tip.style.top = `${Math.max(8, r.top - tip.offsetHeight - 6)}px`;
  };
  document.addEventListener('pointerover', show);
  document.addEventListener('focusin', show);
  document.addEventListener('scroll', () => { tip.hidden = true; }, { passive: true });
}
