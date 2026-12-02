/* ACCAD PERCEPTION — Dashboard web (lecture et pilotage des données centralisées). Aucun chiffre fictif : tout est calculé à partir des données du classeur. */
(function () {
  'use strict';
  const A = window.ACCAD; A.app = { name: 'dashboard' };
  const $ = (id) => document.getElementById(id);
  const S = { data: null, view: 'synthese', f: { from: '', to: '', agence: '', type: '' }, q: { ops: '', ag: '', recus: '' }, audit: null, limit: { ops: 100, recus: 100 }, loading: false };
  const DASH_CACHE_KEY = 'accadp-dashboard-data-v1';
  const syncMs = Math.max(15, Number(A.cfg.dashboardSyncSeconds) || 60) * 1000;
  let nextSyncAt = Date.now() + syncMs;
  const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const FLAG = { DOUBLON_A_VERIFIER: 'Doublon possible', TARIF_A_VERIFIER: 'Tarif différent' };
  const sum = (list) => Math.round(list.reduce((t, o) => t + (Number(o.montant) || 0), 0) * 100) / 100;

  /* ---------- Chargement ---------- */
  function restoreScreen(state) {
    requestAnimationFrame(() => {
      window.scrollTo(state.x, state.y);
      if (!state.id) return;
      const el = document.getElementById(state.id);
      if (!el || el.disabled) return;
      el.focus({ preventScroll: true });
      if (typeof state.start === 'number' && typeof el.setSelectionRange === 'function') {
        try { el.setSelectionRange(state.start, state.end); } catch (_) {}
      }
    });
  }
  function readDashboardCache() {
    try {
      const value = JSON.parse(localStorage.getItem(DASH_CACHE_KEY) || 'null');
      return value && value.data && value.data.operations ? value : null;
    } catch (_) { return null; }
  }
  function saveDashboardCache(data) {
    try { localStorage.setItem(DASH_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data })); } catch (_) {}
  }
  function useDashboardCache() {
    const cached = readDashboardCache();
    if (!cached) return false;
    S.data = cached.data;
    fillFilters(); render();
    const d = new Date(cached.savedAt);
    $('updated').textContent = `Copie locale du ${A.dateText(d)} à ${A.timeText(d).slice(0, 5)}`;
    return true;
  }
  async function load(manual) {
    if (S.loading) return;
    const screen = { x: window.scrollX, y: window.scrollY };
    const active = document.activeElement;
    if (active && active.id) { screen.id = active.id; screen.start = active.selectionStart; screen.end = active.selectionEnd; }
    S.loading = true;
    $('error').hidden = true;
    try {
      S.data = await A.api('dash.data', {}, { timeout: 60000 });
      saveDashboardCache(S.data);
      $('updated').textContent = `Données du ${A.dateText(new Date(S.data.serverTime))} à ${A.timeText(new Date(S.data.serverTime)).slice(0, 5)}`;
      fillFilters(); render(); restoreScreen(screen); if (manual) A.ui.notify('Données actualisées.', 'success');
    } catch (e) {
      const hasCopy = Boolean(S.data);
      $('error').hidden = !hasCopy;
      if (hasCopy) $('error').textContent = 'Synchronisation impossible. La dernière copie locale est affichée.';
      else $('error').textContent = A.configured() ? (e.message || 'Chargement impossible.') : 'Le service central n’est pas configuré (voir le guide de déploiement).';
      if (!S.data) $('updated').textContent = 'Aucune donnée chargée';
    } finally { S.loading = false; nextSyncAt = Date.now() + syncMs; updateCountdown();
    }
  }
  function fillFilters() {
    const keepA = $('f-agence').value, keepT = $('f-type').value;
    $('f-agence').innerHTML = '<option value="">Toutes</option>' + S.data.agences.slice().sort((a, b) => a.noms.localeCompare(b.noms, 'fr')).map((a) => `<option value="${A.esc(a.idAgence)}">${A.esc(a.noms)}</option>`).join('');
    $('f-type').innerHTML = '<option value="">Tous</option>' + S.data.dossiers.slice().sort((a, b) => a.description.localeCompare(b.description, 'fr')).map((d) => `<option value="${A.esc(d.idDossier)}">${A.esc(d.description)}</option>`).join('');
    $('f-agence').value = keepA; $('f-type').value = keepT;
  }
  function filtered() {
    const f = S.f, from = f.from ? f.from.replace(/-/g, '') : '', to = f.to ? f.to.replace(/-/g, '') : '';
    return S.data.operations.filter((o) => { const k = A.dateKey(o.dateOp); return (!from || k >= from) && (!to || k <= to) && (!f.agence || o.idAgence === f.agence) && (!f.type || o.idDossier === f.type); })
      .sort((a, b) => (A.dateKey(b.dateOp) + b.heure).localeCompare(A.dateKey(a.dateOp) + a.heure));
  }
  const confirmed = (list) => list.filter((o) => o.statut === 'VALIDE');

  /* ---------- Rendu ---------- */
  function render() { if (!S.data) return; ({ synthese, operations, agences, recus, tarifs, controle })[S.view](); }
  function setView(v) { S.view = v; document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === v))); ['synthese', 'operations', 'agences', 'recus', 'tarifs', 'controle'].forEach((x) => { $('view-' + x).hidden = x !== v; }); $('filters').hidden = ['agences', 'tarifs', 'controle'].indexOf(v) !== -1; render(); }

  function breakdown(rows, keyFn, labelFn, denominator) {
    const m = new Map(); rows.forEach((o) => { const k = keyFn(o); const e = m.get(k) || { label: labelFn(o), n: 0, total: 0 }; e.n++; e.total += Number(o.montant) || 0; m.set(k, e); });
    const total = Number(denominator) || 0;
    const list = Array.from(m.values()).sort((a, b) => {
      const shareA = total ? a.total / total : 0;
      const shareB = total ? b.total / total : 0;
      return shareB - shareA || b.total - a.total || String(a.label).localeCompare(String(b.label), 'fr');
    });
    return list.map((e) => { const pct = total ? (e.total / total * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) : '0'; return `<tr><td>${A.esc(e.label || '—')}</td><td class="num">${e.n}</td><td class="num">${A.esc(A.money(e.total))}</td><td class="num share">${pct} %</td></tr>`; }).join('') || '<tr><td colspan="4" class="muted">Aucune donnée</td></tr>';
  }
  const tbl = (head, body) => `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;

  function synthese() {
    const all = filtered(), ok = confirmed(all), flagged = all.filter((o) => o.statut !== 'VALIDE');
    const keys = all.map((o) => A.dateKey(o.dateOp)).filter(Boolean).sort(), period = keys.length ? `${fmt(keys[0])} → ${fmt(keys[keys.length - 1])}` : '—';
    const days = new Map(); ok.forEach((o) => { const k = A.dateKey(o.dateOp); const e = days.get(k) || { n: 0, t: 0 }; e.n++; e.t += o.montant; days.set(k, e); });
    const dayList = Array.from(days.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 14), totalConfirmed = sum(ok);
    $('view-synthese').innerHTML = `<div class="overview-heading"><div><p class="eyebrow">Lecture de l’activité</p><h2>Vue d’ensemble</h2><p>Une lecture structurée des perceptions confirmées, des contrôles à traiter et de la répartition des montants.</p></div><div class="overview-period"><small>Période affichée</small><strong>${A.esc(period)}</strong></div></div><div class="kpis">
      <div class="kpi"><small>Opérations confirmées</small><b>${ok.length}</b></div>
      <div class="kpi"><small>Contributions calculées</small><b>${A.esc(A.money(sum(ok)))}</b></div>
      <div class="kpi"><small>Période concernée</small><b style="font-size:20px">${A.esc(period)}</b></div>
      <div class="kpi"><small>À contrôler (hors totaux)</small><b>${flagged.length}</b>${flagged.length ? `<small>${A.esc(A.money(sum(flagged)))}</small>` : ''}</div></div>
      <div class="cols">
        <div class="card"><h2>Par agence</h2>${tbl('<th>Agence</th><th class="num">Opérations</th><th class="num">Montant perçu</th><th class="num">Part du total</th>', breakdown(ok, (o) => o.idAgence, (o) => o.agence || o.idAgence, totalConfirmed))}</div>
        <div class="card"><h2>Par type de dossier</h2>${tbl('<th>Type</th><th class="num">Opérations</th><th class="num">Montant perçu</th><th class="num">Part du total</th>', breakdown(ok, (o) => o.idDossier || o.dossier, (o) => o.dossier, totalConfirmed))}</div>
        <div class="card"><h2>Par jour (14 derniers jours avec activité)</h2>${tbl('<th>Date</th><th class="num">Opérations</th><th class="num">Montant perçu</th><th class="num">Part du total</th>', dayList.map(([k, e]) => { const pct = totalConfirmed ? (e.t / totalConfirmed * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) : '0'; return `<tr><td>${fmt(k)}</td><td class="num">${e.n}</td><td class="num">${A.esc(A.money(e.t))}</td><td class="num share">${pct} %</td></tr>`; }).join('') || '<tr><td colspan="4" class="muted">Aucune donnée</td></tr>')}</div>
      </div>`;
  }
  const fmt = (k) => `${k.slice(6, 8)}/${k.slice(4, 6)}/${k.slice(0, 4)}`;

  const stPill = (o) => o.statut === 'VALIDE' ? A.ui.pill('Confirmée', 'ok') : A.ui.pill(FLAG[o.statut] || o.statut, 'warn');
  function operations() {
    const q = plain(S.q.ops).trim(), all = filtered(), list = q ? all.filter((o) => [o.agence, o.numeroE, o.dateE, o.dateOp, o.id, o.dossier, o.idAppareil].some((v) => plain(v).includes(q))) : all;
    $('view-operations').innerHTML = `<div class="card"><h2>Opérations (${list.length})</h2><label for="q-ops">Rechercher</label><input id="q-ops" type="search" value="${A.esc(S.q.ops)}" placeholder="Agence, numéro E, date, identifiant…">
      ${tbl('<th>Date</th><th>Agence</th><th>N° E</th><th>Date du E</th><th>Type</th><th class="num">Montant</th><th>État</th>', list.slice(0, S.limit.ops).map((o) => `<tr class="click" data-op="${A.esc(o.id)}" tabindex="0"><td>${A.esc(o.dateOp)}<br><small class="muted">${A.esc(String(o.heure).slice(0, 5))}</small></td><td>${A.esc(o.agence || o.idAgence)}</td><td>${A.esc(o.numeroE)}</td><td>${A.esc(o.dateE)}</td><td>${A.esc(o.dossier)}</td><td class="num">${A.esc(A.money(o.montant))}</td><td>${stPill(o)}${o.anomalies.length ? ' ' + A.ui.pill('Incohérence', 'bad') : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Aucune opération</td></tr>')}
      ${list.length > S.limit.ops ? '<div class="row"><button id="more-ops" class="secondary" type="button">Afficher plus</button></div>' : ''}</div>`;
    const input = $('q-ops'); input.addEventListener('input', () => { S.q.ops = input.value; const pos = input.selectionStart; operations(); const n = $('q-ops'); n.focus(); n.setSelectionRange(pos, pos); });
    if ($('more-ops')) $('more-ops').onclick = () => { S.limit.ops += 100; operations(); };
  }

  function detail(id) {
    const o = S.data.operations.filter((x) => x.id === id)[0]; if (!o) return;
    const vs = S.data.verifications.filter((v) => A.up(v.idOperation) === A.up(o.id));
    $('dlg-body').innerHTML = `<h2>Opération ${A.esc(o.id)}</h2>${stPill(o)}
      <dl class="details"><dt>Agence</dt><dd>${A.esc(o.agence || '— (' + o.idAgence + ')')}</dd><dt>Numéro E</dt><dd>${A.esc(o.numeroE)}</dd><dt>Date du E</dt><dd>${A.esc(o.dateE)}</dd><dt>Type de dossier</dt><dd>${A.esc(o.dossier)} <small class="muted">(${A.esc(o.idDossier || '—')} / ${A.esc(o.idTarif)})</small></dd><dt>Montant</dt><dd>${A.esc(A.money(o.montant))}</dd><dt>Date et heure</dt><dd>${A.esc(o.dateOp)} ${A.esc(o.heure)}</dd><dt>Enregistrée le</dt><dd>${A.esc(o.enregistreLe || '—')}</dd><dt>Appareil</dt><dd>${A.esc(o.idAppareil || '—')}</dd><dt>Empreinte</dt><dd>${A.esc(o.empreinte || '—')}</dd></dl>
      ${o.anomalies.length ? `<div class="alert alert-error">Incohérences : ${A.esc(o.anomalies.join(', '))}</div>` : ''}
      <h3>Contrôles du reçu (${vs.length})</h3>${vs.length ? '<ul>' + vs.slice(-8).reverse().map((v) => `<li>${A.esc(v.date)} ${A.esc(String(v.heure).slice(0, 5))} — ${A.esc(v.resultat)} (${v.mode === 'EN_LIGNE' ? 'en ligne' : 'copie locale'})</li>`).join('') + '</ul>' : '<p class="muted">Aucun contrôle enregistré.</p>'}
      ${o.statut !== 'VALIDE' ? `<div class="row"><button id="btn-confirm" type="button" data-id="${A.esc(o.id)}">Confirmer cette opération après contrôle</button></div><small class="muted">La confirmation l’inclut dans les totaux et est inscrite au journal.</small>` : ''}`;
    $('dlg').showModal();
    const b = $('btn-confirm'); if (b) b.onclick = () => A.ui.run(b, 'Confirmation…', async () => { await A.api('op.confirm', { id: o.id }); $('dlg').close(); await load(); A.ui.notify('Opération confirmée.', 'success'); });
  }

  /* ----- Agences ----- */
  function agences() {
    const q = plain(S.q.ag).trim(), list = S.data.agences.filter((a) => !q || [a.noms, a.responsable, a.phone, a.idAgence].some((v) => plain(v).includes(q))).sort((a, b) => a.noms.localeCompare(b.noms, 'fr'));
    const counts = {}; confirmed(S.data.operations).forEach((o) => { counts[o.idAgence] = (counts[o.idAgence] || 0) + 1; });
    $('view-agences').innerHTML = `<div class="card"><h2>Agences (${list.length})</h2><div class="row" style="margin-top:0"><input id="q-ag" type="search" value="${A.esc(S.q.ag)}" placeholder="Rechercher une agence" style="flex:1 1 240px"><button id="ag-new" type="button" style="flex:0 0 auto">Nouvelle agence</button></div>
      ${tbl('<th>ID</th><th>Nom</th><th>Responsable</th><th>Téléphone</th><th class="num">Opérations</th><th></th>', list.map((a) => `<tr><td>${A.esc(a.idAgence)}</td><td>${A.esc(a.noms)}</td><td>${A.esc(a.responsable)}</td><td>${A.esc(a.phone)}</td><td class="num">${counts[a.idAgence] || 0}</td><td><button class="secondary small" data-edit="${A.esc(a.idAgence)}" type="button">Modifier</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">Aucune agence</td></tr>')}</div>`;
    const input = $('q-ag'); input.addEventListener('input', () => { S.q.ag = input.value; const pos = input.selectionStart; agences(); const n = $('q-ag'); n.focus(); n.setSelectionRange(pos, pos); });
    $('ag-new').onclick = () => agenceForm(null);
    document.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => agenceForm(S.data.agences.filter((a) => a.idAgence === b.dataset.edit)[0]); });
  }
  function agenceForm(a) {
    $('dlg-body').innerHTML = `<h2>${a ? 'Modifier l’agence ' + A.esc(a.idAgence) : 'Nouvelle agence'}</h2>
      <label for="ag-noms">Nom de l’agence</label><input id="ag-noms" value="${A.esc(a ? a.noms : '')}" maxlength="80"><label for="ag-resp">Responsable</label><input id="ag-resp" value="${A.esc(a ? a.responsable : '')}" maxlength="80"><label for="ag-tel">Téléphone</label><input id="ag-tel" inputmode="tel" value="${A.esc(a ? a.phone : '')}" maxlength="20">
      <div class="row"><button id="ag-save" type="button">Enregistrer</button></div>`;
    $('dlg').showModal();
    $('ag-save').onclick = (e) => A.ui.run(e.currentTarget, 'Enregistrement…', async () => { await A.api('agence.save', { agence: { idAgence: a ? a.idAgence : '', noms: $('ag-noms').value, responsable: $('ag-resp').value, phone: $('ag-tel').value } }); $('dlg').close(); await load(); A.ui.notify('Agence enregistrée.', 'success'); });
  }

  /* ----- Reçus et état de vérification ----- */
  function recus() {
    const q = plain(S.q.recus).trim(), vsBy = {}; S.data.verifications.forEach((v) => { (vsBy[A.up(v.idOperation)] = vsBy[A.up(v.idOperation)] || []).push(v); });
    const all = filtered(), list = q ? all.filter((o) => [o.id, o.agence, o.numeroE, o.dateOp].some((v) => plain(v).includes(q))) : all;
    $('view-recus').innerHTML = `<div class="card"><h2>Reçus et vérifications (${list.length})</h2><p class="muted">${S.data.verifications.length} contrôle(s) enregistré(s) au total.</p><label for="q-recus">Rechercher</label><input id="q-recus" type="search" value="${A.esc(S.q.recus)}" placeholder="Référence, agence, numéro E…">
      ${tbl('<th>Référence</th><th>Agence</th><th>N° E</th><th class="num">Montant</th><th>Contrôles</th><th>Dernier contrôle</th>', list.slice(0, S.limit.recus).map((o) => { const v = vsBy[A.up(o.id)] || [], last = v[v.length - 1]; return `<tr class="click" data-op="${A.esc(o.id)}" tabindex="0"><td>${A.esc(o.id)}</td><td>${A.esc(o.agence)}</td><td>${A.esc(o.numeroE)}</td><td class="num">${A.esc(A.money(o.montant))}</td><td>${v.length ? v.length : A.ui.pill('Jamais contrôlé', 'info')}</td><td>${last ? A.esc(last.date + ' ' + String(last.heure).slice(0, 5)) + ' ' + A.ui.pill(last.resultat, last.resultat === 'VALIDE' ? 'ok' : last.resultat === 'INTROUVABLE' ? 'bad' : 'warn') : '—'}</td></tr>`; }).join('') || '<tr><td colspan="6" class="muted">Aucun reçu</td></tr>')}</div>`;
    const input = $('q-recus'); input.addEventListener('input', () => { S.q.recus = input.value; const pos = input.selectionStart; recus(); const n = $('q-recus'); n.focus(); n.setSelectionRange(pos, pos); });
  }

  /* ----- Types de dossier et tarifs ----- */
  function tarifs() {
    const dBy = {}; S.data.dossiers.forEach((d) => { dBy[d.idDossier] = d; });
    const rows = []; S.data.dossiers.forEach((d) => { const ts = S.data.tarifs.filter((t) => t.idDossier === d.idDossier); if (ts.length) ts.forEach((t) => rows.push({ d, t })); else rows.push({ d, t: null }); });
    const orphan = S.data.tarifs.filter((t) => !dBy[t.idDossier]);
    $('view-tarifs').innerHTML = `<div class="card"><h2>Nouveau type de dossier</h2><div class="inline-form"><div><label for="nd-desc">Description</label><input id="nd-desc" maxlength="120"></div><div><label for="nd-prix">Tarif (${A.esc(A.cfg.devise || 'USD')})</label><input id="nd-prix" inputmode="decimal"></div><div><button id="nd-save" type="button" style="width:100%">Créer</button></div></div></div>
      <div class="card"><h2>Types de dossier et tarifs</h2><p class="muted">Modifier un tarif ne change pas les opérations déjà enregistrées : chacune conserve le montant de son reçu.</p>
      ${tbl('<th>ID dossier</th><th>Description</th><th>ID tarif</th><th>Tarif</th><th></th>', rows.map(({ d, t }) => `<tr class="tarif-row"><td>${A.esc(d.idDossier)}</td><td><input aria-label="Description ${A.esc(d.idDossier)}" data-desc="${A.esc(d.idDossier)}" value="${A.esc(d.description)}"></td><td>${t ? A.esc(t.idTarif) : '<span class="muted">aucun</span>'}</td><td><input aria-label="Tarif" inputmode="decimal" data-prix="${t ? A.esc(t.idTarif) : ''}" data-dossier="${A.esc(d.idDossier)}" value="${t ? t.prix : ''}" style="max-width:120px"></td><td><button class="secondary small" type="button" data-save="${A.esc(d.idDossier)}|${t ? A.esc(t.idTarif) : ''}">Enregistrer</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Aucun type de dossier</td></tr>')}
      ${orphan.length ? `<div class="alert alert-error">Tarifs sans type de dossier : ${A.esc(orphan.map((t) => t.idTarif + ' → ' + t.idDossier).join(', '))}</div>` : ''}</div>`;
    $('nd-save').onclick = (e) => A.ui.run(e.currentTarget, 'Création…', async () => { await A.api('dossier.save', { dossier: { description: $('nd-desc').value, prix: $('nd-prix').value.replace(',', '.') } }); await load(); A.ui.notify('Type de dossier créé.', 'success'); });
    document.querySelectorAll('[data-save]').forEach((b) => { b.onclick = () => A.ui.run(b, '…', async () => {
      const [idD, idT] = b.dataset.save.split('|'), desc = document.querySelector(`[data-desc="${idD}"]`).value, prixEl = document.querySelector(idT ? `[data-prix="${idT}"]` : `[data-dossier="${idD}"]`), prix = prixEl.value.replace(',', '.');
      const before = dBy[idD]; if (desc.trim() !== before.description) await A.api('dossier.save', { dossier: { idDossier: idD, description: desc } });
      const old = S.data.tarifs.filter((t) => t.idTarif === idT)[0];
      if (prix && (!old || Number(prix) !== old.prix)) await A.api('tarif.save', { tarif: { idTarif: idT, idDossier: idD, prix } });
      await load(); A.ui.notify('Enregistré.', 'success'); }); });
  }

  /* ----- Synchronisation et contrôle ----- */
  function controle() {
    const flagged = S.data.operations.filter((o) => o.statut !== 'VALIDE'), dev = {};
    S.data.operations.forEach((o) => { const e = dev[o.idAppareil || '—'] = dev[o.idAppareil || '—'] || { n: 0, last: '' }; e.n++; if (o.enregistreLe > e.last) e.last = o.enregistreLe; });
    $('view-controle').innerHTML = `<div class="card"><h2>Opérations en conflit ou à contrôler (${flagged.length})</h2><p class="muted">Signalées à l’arrivée sur le serveur : doublon (même agence, même numéro E, même date) ou tarif différent du tarif actuel. Elles sont exclues des totaux tant qu’elles ne sont pas confirmées.</p>
      ${tbl('<th>Date</th><th>Agence</th><th>N° E</th><th>Motif</th><th></th>', flagged.map((o) => `<tr class="click" data-op="${A.esc(o.id)}"><td>${A.esc(o.dateOp)}</td><td>${A.esc(o.agence)}</td><td>${A.esc(o.numeroE)}</td><td>${stPill(o)}</td><td>Détail</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Aucune opération à contrôler</td></tr>')}</div>
      <div class="card"><h2>Appareils ayant envoyé des opérations</h2><p class="muted">Les opérations encore en attente dans un appareil (hors ligne) n’apparaissent ici qu’après sa synchronisation : ce tableau montre le dernier envoi reçu de chaque appareil.</p>
      ${tbl('<th>Appareil</th><th class="num">Opérations reçues</th><th>Dernier envoi reçu</th>', Object.keys(dev).sort().map((k) => `<tr><td>${A.esc(k)}</td><td class="num">${dev[k].n}</td><td>${A.esc(dev[k].last || '—')}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Aucune opération reçue</td></tr>')}</div>
      <div class="card"><h2>Contrôle de cohérence des données</h2><p class="muted">Lecture seule : repère les références orphelines et les doublons sans rien corriger.</p><div class="row" style="margin-top:0"><button id="btn-audit" type="button">Lancer le contrôle</button></div><div id="audit-out"></div></div>`;
    const out = (a) => { $('audit-out').innerHTML = a.length ? `<div class="alert alert-warn">${a.length} anomalie(s)</div>${tbl('<th>Type</th><th>Feuille</th><th>Détail</th>', a.map((x) => `<tr><td>${A.esc(x.type)}</td><td>${A.esc(x.feuille)}</td><td>${A.esc(x.message)}</td></tr>`).join(''))}` : '<div class="alert alert-success">Aucune anomalie détectée.</div>'; };
    if (S.audit) out(S.audit);
    $('btn-audit').onclick = (e) => A.ui.run(e.currentTarget, 'Contrôle en cours…', async () => { const r = await A.api('audit.run', {}, { timeout: 60000 }); S.audit = r.anomalies; out(S.audit); });
  }

  /* ---------- Événements ---------- */
  document.querySelector('.tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-view]'); if (b) setView(b.dataset.view); });
  document.querySelector('main').addEventListener('click', (e) => { const r = e.target.closest('tr[data-op]'); if (r) detail(r.dataset.op); });
  document.querySelector('main').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const r = e.target.closest('tr[data-op]'); if (r) detail(r.dataset.op); } });
  $('dlg-close').onclick = () => $('dlg').close();
  const bind = (id, key) => $(id).addEventListener('change', () => { S.f[key] = $(id).value; S.limit = { ops: 100, recus: 100 }; render(); });
  bind('f-from', 'from'); bind('f-to', 'to'); bind('f-agence', 'agence'); bind('f-type', 'type');
  $('f-reset').onclick = () => { S.f = { from: '', to: '', agence: '', type: '' }; ['f-from', 'f-to', 'f-agence', 'f-type'].forEach((id) => { $(id).value = ''; }); render(); };
  $('btn-refresh').onclick = (e) => A.ui.run(e.currentTarget, 'Actualisation…', () => load(true));
  function updateCountdown() {
    const el = $('next-sync'); if (!el) return;
    const seconds = Math.max(0, Math.ceil((nextSyncAt - Date.now()) / 1000));
    el.textContent = `Prochaine synchro : ${seconds}s`;
  }
  const cached = useDashboardCache();
  setInterval(() => { updateCountdown(); if (Date.now() >= nextSyncAt && document.visibilityState === 'visible' && A.net.online) load(false); }, 1000);
  window.addEventListener('online', () => load(false));
  if (!cached || A.net.online) load(false);
  window.ACCAD_APP = { S, load, filtered, synthese };
})();
