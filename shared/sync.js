/* ACCAD PERCEPTION — file d'envoi locale, synchronisation idempotente, copie locale, vérification d'un reçu */
(function (root) {
  'use strict';
  const A = root.ACCAD;
  const ACTION = { operation: 'op.create', verification: 'verif.create' };
  const MAX_AUTO_ATTEMPTS = 6;
  // Erreurs « le référentiel local est en retard » : on retente automatiquement après rafraîchissement des référentiels.
  const RETRY_AFTER_REF = ['AGENCE_INCONNUE', 'TARIF_INCONNU', 'DOSSIER_INCONNU'];
  let running = false;

  /* États d'un élément de la file : LOCAL_PENDING → SYNCED | ERREUR | CONFLIT. Rien n'est supprimé de la file. */
  A.outbox = {
    async add(item) {
      const rec = Object.assign({ status: 'LOCAL_PENDING', attempts: 0, lastError: '', code: '', createdAt: new Date().toISOString() }, item);
      await A.db.put('outbox', rec); // la clé est l'identifiant : ré-ajouter le même identifiant remplace, ne duplique pas
      return rec;
    },
    all: async () => (await A.db.all('outbox')).sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)),
    async pending() { return (await A.outbox.all()).filter((i) => i.status !== 'SYNCED'); },
    async counts() { const all = await A.outbox.all(); const c = { pending: 0, error: 0, conflict: 0, synced: 0 }; all.forEach((i) => { if (i.status === 'SYNCED') c.synced++; else if (i.status === 'CONFLIT') c.conflict++; else if (i.status === 'ERREUR') c.error++; else c.pending++; }); return c; },
    /** Remet en file un élément refusé (action volontaire de l'utilisateur). */
    async retry(id) { const it = await A.db.get('outbox', id); if (it && it.status !== 'SYNCED') { it.status = 'LOCAL_PENDING'; it.attempts = 0; it.lastError = ''; await A.db.put('outbox', it); } }
  };

  const emit = (state, detail) => root.dispatchEvent(new CustomEvent('accad-sync', { detail: Object.assign({ state }, detail || {}) }));

  A.sync = {
    get running() { return running; },
    /** Résumé affichable : en ligne / hors ligne / en cours / synchronisé / erreur. */
    async status() {
      const s = (await A.db.kvGet('syncState')) || { lastSuccess: null, lastError: '' };
      const c = await A.outbox.counts();
      let state = 'SYNCED';
      if (running) state = 'SYNCING'; else if (!A.net.online) state = 'OFFLINE'; else if (c.error || c.conflict || (s.lastError && c.pending)) state = 'ERROR'; else if (c.pending) state = 'PENDING';
      return { state, online: A.net.online, running, lastSuccess: s.lastSuccess, lastError: s.lastError, counts: c };
    },
    async ref() { return A.db.kvGet('ref'); },

    async pullRef() {
      const d = await A.api('ref.pull', {});
      await A.db.kvSet('ref', { agences: d.agences, dossiers: d.dossiers, tarifs: d.tarifs, pulledAt: Date.now(), serverTime: d.serverTime });
      return d;
    },
    /** Copie locale des opérations : incrémentale (curseur = plus grand ENREGISTRE_LE vu) ; copie complète si le total diffère (suppressions côté serveur). */
    async pullOps() {
      // Copie complète au premier passage puis toutes les 6 h (répercute aussi les lignes modifiées/supprimées dans le classeur) ; incrémentale entre-temps.
      const fullAt = (await A.db.kvGet('opsFullAt')) || 0;
      const cursor = Date.now() - fullAt > 6 * 3600000 ? null : await A.db.kvGet('opsCursor');
      let d = await A.api('ops.pull', cursor ? { since: cursor } : {});
      if (d.full) await A.db.kvSet('opsFullAt', Date.now());
      const store = async (data, replace) => {
        if (replace) await A.db.clear('ops');
        if (data.operations.length) await A.db.putMany('ops', data.operations);
      };
      await store(d, d.full);
      let local = (await A.db.all('ops'));
      if (!d.full && local.length !== d.total) { d = await A.api('ops.pull', {}); await store(d, true); await A.db.kvSet('opsFullAt', Date.now()); local = await A.db.all('ops'); }
      const max = local.reduce((m, o) => (o.enregistreLe && o.enregistreLe > m ? o.enregistreLe : m), '');
      await A.db.kvSet('opsCursor', max || null);
      await A.db.kvSet('opsCopy', { pulledAt: Date.now(), serverTime: d.serverTime, count: local.length });
      return local.length;
    },

    /** Une synchronisation à la fois. Ordre : référentiels → envoi de la file → copie des opérations. */
    async run(opts) {
      opts = opts || {};
      if (running) return { skipped: 'busy' };
      if (!A.net.online) { emit('OFFLINE'); return { skipped: 'offline' }; }
      if (!A.configured()) { emit('ERROR', { message: 'Service central non configuré.' }); return { skipped: 'unconfigured' }; }
      running = true; emit('SYNCING');
      const summary = { sent: 0, failed: 0, conflicts: 0 };
      try {
        if (opts.refs !== false) { try { await A.sync.pullRef(); } catch (e) { if (e.network) throw e; } }
        const queue = (await A.outbox.pending())
          .filter((i) => i.status === 'LOCAL_PENDING' || (i.status === 'ERREUR' && RETRY_AFTER_REF.indexOf(i.code) !== -1 && i.attempts < MAX_AUTO_ATTEMPTS))
          .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
        for (const item of queue) {
          try {
            const data = await A.api(ACTION[item.type], item.type === 'operation' ? { operation: item.payload } : { verification: item.payload });
            item.status = 'SYNCED'; item.lastError = ''; item.code = ''; item.syncedAt = Date.now();
            if (item.type === 'operation' && data.operation) { item.serverStatut = data.operation.statut; item.serverOp = data.operation; await A.db.put('ops', data.operation); }
            summary.sent++;
          } catch (e) {
            item.attempts++;
            if (e.network || e.transient) { await A.db.put('outbox', item); throw e; } // on s'arrête, tout reste en file
            item.lastError = e.message; item.code = e.code || '';
            if (e.code === 'ID_EN_CONFLIT') { item.status = 'CONFLIT'; summary.conflicts++; } else { item.status = 'ERREUR'; summary.failed++; }
          }
          await A.db.put('outbox', item);
        }
        try { await A.sync.pullOps(); } catch (e) { if (e.network) throw e; }
        await A.db.kvSet('syncState', { lastSuccess: Date.now(), lastError: '' });
        emit(summary.failed || summary.conflicts ? 'ERROR' : 'SYNCED', summary);
        return summary;
      } catch (e) {
        const prev = (await A.db.kvGet('syncState')) || {};
        await A.db.kvSet('syncState', Object.assign({}, prev, { lastError: e.message }));
        emit('ERROR', { message: e.message, network: !!e.network });
        return { error: e.message };
      } finally { running = false; }
    },

    /** Synchronisation automatique : au retour du réseau, à l'ouverture, au retour au premier plan, puis toutes les 45 s s'il reste des éléments. */
    autoStart() {
      const go = () => { if (A.net.online) A.sync.run(); else emit('OFFLINE'); };
      root.addEventListener('online', go); root.addEventListener('offline', () => emit('OFFLINE'));
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') go(); });
      setInterval(async () => { if (A.net.online && !running && (await A.outbox.counts()).pending) A.sync.run(); }, 45000);
      go();
    }
  };

  /* ---------- Vérification d'un reçu ---------- */

  function reasonsFor(op) {
    const r = [];
    if (!op.empreinte) r.push('Opération sans empreinte : antérieure au système de reçus ou saisie manuelle.');
    else if (A.fingerprint(op) !== A.up(op.empreinte)) r.push('Les données de la copie locale ne correspondent pas à l’empreinte du reçu.');
    if (op.anomalies && op.anomalies.length) r.push('Référence agence/tarif incohérente dans la base.');
    if (op.statut && op.statut !== 'VALIDE') r.push('Opération signalée à contrôler (' + (op.statut === 'DOUBLON_A_VERIFIER' ? 'doublon possible' : 'tarif différent') + ').');
    return r;
  }
  function qrReasons(op, qr) {
    if (!qr || !op) return [];
    return A.up(op.empreinte) === qr.fingerprint ? [] : ['L’empreinte du QR ne correspond pas à celle du reçu.'];
  }

  /**
   * Consultation d'un reçu — n'écrit jamais d'opération.
   * En ligne : interroge le serveur. Sans réseau (ou échec réseau) : s'appuie sur la copie locale et le DIT clairement (source: COPIE_LOCALE + date de copie).
   */
  A.lookupReceipt = async function (refText, options) {
    options = options || {};
    const qr = A.parseQrPayload(refText);
    const ref = qr ? qr.ref : A.parseRef(refText);
    if (options.scanned && !qr) return { etat: 'ILLISIBLE', reason: 'Ce QR ne provient pas du système ACCAD PERCEPTION.' };
    if (!ref) return { etat: 'ILLISIBLE', reason: 'Ce code n’est pas une référence de reçu ACCAD PERCEPTION.' };
    const copy = await A.db.kvGet('opsCopy');
    const op = await A.db.get('ops', ref);
    const checkedAt = Date.now();
    const copyAt = copy ? Number(copy.pulledAt || 0) : 0;
    const knownAt = op && Number(op.__localCheckedAt || 0) > copyAt ? Number(op.__localCheckedAt) : copyAt;
    const needsServer = Boolean(qr && qr.issuedAt > knownAt) || !op;
    const base = { ref, source: 'COPIE_LOCALE', copyAt: copyAt || null, checkedAt, qrIssuedAt: qr ? qr.issuedAt : null };
    if (!needsServer && op) {
      const reasons = reasonsFor(op).concat(qrReasons(op, qr));
      return Object.assign(base, { etat: reasons.length ? 'NON_CONFORME' : 'VALIDE', raisons: reasons, operation: op, decision: 'CACHE_LOCAL' });
    }
    if (A.net.online && A.configured()) {
      try {
        const d = await A.api('receipt.lookup', { ref });
        if (d.operation) await A.db.put('ops', Object.assign({}, d.operation, { __localCheckedAt: checkedAt }));
        const updated = await A.db.all('ops');
        await A.db.kvSet('opsCopy', Object.assign({}, copy || {}, { count: updated.length, lastLookupAt: checkedAt }));
        if (d.operation && qrReasons(d.operation, qr).length) return Object.assign({}, d, { etat: 'NON_CONFORME', raisons: (d.raisons || []).concat(qrReasons(d.operation, qr)) });
        return Object.assign({ ref, source: 'EN_LIGNE', checkedAt, decision: op ? 'QR_PLUS_RECENT' : 'ABSENT_DU_CACHE' }, d);
      } catch (e) { if (!e.network && !e.transient) throw e; }
    }
    if (needsServer && qr) return Object.assign(base, { etat: 'INDISPONIBLE', decision: 'QR_PLUS_RECENT_HORS_LIGNE', reason: 'Ce reçu semble plus récent que la dernière synchronisation. Connexion nécessaire pour le confirmer.' });
    if (!copy) return Object.assign(base, { etat: 'INDISPONIBLE', decision: 'ABSENT_DU_CACHE_HORS_LIGNE', reason: 'Aucune copie locale n’est disponible et le serveur est inaccessible.' });
    if (!op) return Object.assign(base, { etat: 'INDISPONIBLE', decision: 'ABSENT_DU_CACHE_HORS_LIGNE', reason: 'Reçu absent de la copie locale. Connexion nécessaire pour établir sa conformité.' });
    const reasons = reasonsFor(op).concat(qrReasons(op, qr));
    return Object.assign(base, { etat: reasons.length ? 'NON_CONFORME' : 'VALIDE', raisons: reasons, operation: op, decision: 'CACHE_LOCAL' });
  };

  /** Trace de contrôle (jamais une opération de perception). Un même reçu scanné moins de 30 s plus tôt sur cet appareil n'ajoute pas de ligne. */
  A.recordVerification = async function (result) {
    const idOperation = result.ref || ''; if (!idOperation || result.etat === 'ILLISIBLE' || result.etat === 'INDISPONIBLE') return null;
    const now = new Date();
    const recent = (await A.outbox.all()).filter((i) => i.type === 'verification' && i.payload.idOperation === idOperation && now - new Date(i.createdAt) < 30000);
    if (recent.length) return recent[recent.length - 1];
    const payload = { id: A.newVerifId(now), idOperation, resultat: result.etat, mode: result.source === 'EN_LIGNE' ? 'EN_LIGNE' : 'COPIE_LOCALE', date: A.dateText(now), heure: A.timeText(now) };
    const item = await A.outbox.add({ id: payload.id, type: 'verification', payload });
    if (A.net.online) A.sync.run({ refs: false });
    return item;
  };
})(typeof window !== 'undefined' ? window : globalThis);
