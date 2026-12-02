/* ACCAD PERCEPTION — socle commun : utilitaires, identifiants, empreinte, appels API, stockage local (IndexedDB), retours à l'écran */
(function (root) {
  'use strict';
  const A = root.ACCAD = root.ACCAD || {};
  const CFG = A.cfg = root.ACCAD_CONFIG || {};
  const THEME_KEY = 'accadpTheme';
  const savedTheme = (() => { try { return root.localStorage.getItem(THEME_KEY); } catch (_) { return null; } })();
  const applyTheme = (theme) => { const value = theme === 'dark' || theme === 'light' ? theme : 'system'; root.document.documentElement.dataset.theme = value; root.document.documentElement.style.colorScheme = value === 'system' ? '' : value; return value; };
  let currentTheme = applyTheme(savedTheme || 'system');
  const updateThemeButton = () => { const button = root.document.getElementById('btn-theme'); if (button) { button.textContent = currentTheme === 'dark' ? 'Mode clair' : 'Mode sombre'; button.setAttribute('aria-label', currentTheme === 'dark' ? 'Activer le mode clair' : 'Activer le mode sombre'); } };
  A.theme = { get: () => currentTheme, set(theme) { currentTheme = applyTheme(theme); try { root.localStorage.setItem(THEME_KEY, currentTheme); } catch (_) {} updateThemeButton(); }, toggle() { this.set(currentTheme === 'dark' ? 'light' : 'dark'); } };
  root.document.getElementById('btn-theme')?.addEventListener('click', () => A.theme.toggle());
  updateThemeButton();

  /* ---------- Texte, dates, montants ---------- */
  A.up = (v) => String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim().toUpperCase();
  A.esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  A.pad = (n, l = 2) => String(n).padStart(l, '0');
  A.dateText = (d) => `${A.pad(d.getDate())}/${A.pad(d.getMonth() + 1)}/${d.getFullYear()}`;          // 01/12/2026
  A.timeText = (d) => `${A.pad(d.getHours())}:${A.pad(d.getMinutes())}:${A.pad(d.getSeconds())}`;      // 14:32:07
  A.isoDate = (d) => `${d.getFullYear()}-${A.pad(d.getMonth() + 1)}-${A.pad(d.getDate())}`;              // pour <input type=date>
  A.fromIsoDate = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
  A.dateKey = (text) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(text || '')); return m ? m[3] + m[2] + m[1] : ''; }; // tri/filtre AAAAMMJJ
  A.money = (v, devise) => `${Number(v || 0).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${devise || CFG.devise || 'USD'}`;
  A.when = (ms) => { if (!ms) return 'jamais'; const d = new Date(ms); return `${A.dateText(d)} à ${A.timeText(d).slice(0, 5)}`; };
  A.validDateText = (text) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(text || '')); if (!m) return false; const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])); return d.getUTCFullYear() === +m[3] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[1] && +m[3] >= 2000; };
  A.NUMERO_E_RE = /^[A-Za-z0-9][A-Za-z0-9 \/.\-]{1,29}$/;           // identique au serveur ; le format saisi est conservé tel quel
  A.OP_ID_RE = /^AP-[A-Z0-9]{4,12}-\d{8}-\d{6}-[A-Z0-9]{6}$/;
  A.OP_ID_FIND = /AP-[A-Z0-9]{4,12}-\d{8}-\d{6}-[A-Z0-9]{6}/;

  /* ---------- SHA-256 (JS pur, identique au serveur ; sert à l'empreinte d'intégrité) ---------- */
  A.sha256 = function (message) {
    const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    const bytes = Array.from(unescape(encodeURIComponent(String(message))), (c) => c.charCodeAt(0));
    const bitLen = bytes.length * 8;
    bytes.push(0x80); while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLen >>> (i * 8)) & 0xff);
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let off = 0; off < bytes.length; off += 64) {
      const w = new Array(64);
      for (let i = 0; i < 16; i++) w[i] = (bytes[off + 4 * i] << 24) | (bytes[off + 4 * i + 1] << 16) | (bytes[off + 4 * i + 2] << 8) | bytes[off + 4 * i + 3];
      for (let i = 16; i < 64; i++) { const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3); const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0; }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25), ch = (e & f) ^ (~e & g), t1 = (h + S1 + ch + K[i] + w[i]) | 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22), maj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0; H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
  };
  /** Empreinte d'intégrité d'une opération : 12 premiers hex (majuscules) de SHA-256(id|agence|tarif|numéro E|date E|montant à 2 décimales). */
  A.fingerprint = (o) => A.sha256([A.up(o.id), String(o.idAgence).trim(), String(o.idTarif).trim(), String(o.numeroE).trim(), String(o.dateE).trim(), Number(o.montant).toFixed(2)].join('|')).slice(0, 12).toUpperCase();

  /* ---------- Identifiants (voir api/Code.gs pour la règle complète) ---------- */
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 signes, sans 0/O/1/I
  A.randomCode = (len = 6) => {
    const bytes = new Uint8Array(len);
    if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(bytes); else for (let i = 0; i < len; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, (b) => ALPHABET[b % 32]).join('');
  };
  let memoryDeviceId = null;
  /** Code appareil de 6 signes, stable (localStorage). Sans stockage disponible : valable pour la session seulement. */
  A.deviceId = () => {
    try { let v = root.localStorage.getItem('accadpDeviceId'); if (!/^[A-Z0-9]{4,12}$/.test(v || '')) { v = A.randomCode(6); root.localStorage.setItem('accadpDeviceId', v); } return v; }
    catch (e) { if (!memoryDeviceId) memoryDeviceId = A.randomCode(6); return memoryDeviceId; }
  };
  const stamp = (d) => `${d.getFullYear()}${A.pad(d.getMonth() + 1)}${A.pad(d.getDate())}-${A.pad(d.getHours())}${A.pad(d.getMinutes())}${A.pad(d.getSeconds())}`;
  A.newOpId = (d = new Date()) => `AP-${A.deviceId()}-${stamp(d)}-${A.randomCode(6)}`;
  A.newVerifId = (d = new Date()) => `VF-${A.deviceId()}-${stamp(d)}-${A.randomCode(6)}`;
  /** QR compact : marque ACCAD, référence, instant d'émission et empreinte du reçu. */
  A.qrPayload = (op) => { const value = op && typeof op === 'object' ? op : { id: op }; let issuedAt = value.enregistreLe ? new Date(value.enregistreLe).getTime() : 0; const date = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value.dateOp || '')); const time = /^(\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(value.heure || '')); if (!(issuedAt > 0) && date) issuedAt = new Date(Number(date[3]), Number(date[2]) - 1, Number(date[1]), time ? Number(time[1]) : 0, time ? Number(time[2]) : 0, time && time[3] ? Number(time[3]) : 0).getTime(); const fingerprint = value.empreinte || (value.id && value.idAgence ? A.fingerprint(value) : ''); return ['ACCAD', A.up(value.id), issuedAt > 0 ? issuedAt.toString(36).toUpperCase() : '', A.up(fingerprint)].join('|'); };
  /** Décode uniquement le format QR produit par ACCAD PERCEPTION. */
  A.parseQrPayload = (text) => {
    const raw = String(text || '').trim();
    const parts = raw.split('|').map((x) => x.trim());
    if (parts.length !== 4 || A.up(parts[0]) !== 'ACCAD' || !A.OP_ID_RE.test(A.up(parts[1])) || !/^[0-9A-Z]+$/i.test(parts[2]) || !/^[0-9A-F]{12}$/.test(A.up(parts[3]))) return null;
    const issuedAt = parseInt(parts[2], 36);
    if (!Number.isFinite(issuedAt) || issuedAt <= 0) return null;
    return { ref: A.up(parts[1]), issuedAt, fingerprint: A.up(parts[3]) };
  };
  /** Extrait la référence d'un texte scanné ou saisi. Retourne '' si ce n'est pas une référence ACCAD PERCEPTION. */
  A.parseRef = (text) => { const m = A.OP_ID_FIND.exec(A.up(text).replace(/\s+/g, '')); return m ? m[0] : ''; };

  /* ---------- Appels au service central ---------- */
  A.configured = () => /^https:\/\/script\.google(usercontent)?\.com\//.test(String(CFG.apiUrl || ''));
  A.api = async function (action, payload, opts) {
    if (!A.configured()) { const e = new Error('Le service central n’est pas encore configuré.'); e.network = true; e.code = 'NON_CONFIGURE'; throw e; }
    const body = Object.assign({ action, deviceId: A.deviceId() }, payload || {});
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), (opts && opts.timeout) || 25000);
    let response;
    try { response = await fetch(CFG.apiUrl, { method: 'POST', body: JSON.stringify(body), signal: controller.signal, redirect: 'follow' }); } // text/plain : pas de pré-requête CORS
    catch (error) { const e = new Error('Pas de connexion au service central.'); e.network = true; throw e; }
    finally { clearTimeout(timer); }
    let result;
    try { result = await response.json(); } catch (error) { const e = new Error('Le service est momentanément indisponible.'); e.network = true; throw e; }
    if (!result || !result.ok) { const e = new Error((result && result.error) || 'Opération refusée.'); e.server = true; e.code = result && result.code; e.transient = ['OCCUPE', 'INDISPONIBLE', 'TROP_DE_REQUETES'].indexOf(e.code) !== -1; throw e; }
    return result.data;
  };

  /* ---------- Stockage local métier (IndexedDB) : le cache PWA seul ne sert jamais à conserver des opérations ---------- */
  const DB_VERSION = 1;
  const dbName = () => 'ACCADP_' + ((A.app && A.app.name) || 'APP');
  let dbPromise;
  function openDb() {
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      const req = root.indexedDB.open(dbName(), DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id' }); // opérations et contrôles à envoyer — jamais supprimés
        if (!db.objectStoreNames.contains('ops')) db.createObjectStore('ops', { keyPath: 'id' });       // copie locale des opérations synchronisées
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });        // référentiels, dates de synchro
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }
  const tx = async (store, mode, fn) => {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode); const s = t.objectStore(store); let req;
      try { req = fn(s); } catch (e) { reject(e); return; }
      t.oncomplete = () => resolve(req && req.result !== undefined ? req.result : undefined);
      t.onerror = () => reject(t.error); t.onabort = () => reject(t.error);
    });
  };
  A.db = {
    put: (store, value) => tx(store, 'readwrite', (s) => s.put(value)),
    putMany: (store, values) => tx(store, 'readwrite', (s) => { values.forEach((v) => s.put(v)); }),
    get: (store, key) => tx(store, 'readonly', (s) => s.get(key)),
    all: (store) => tx(store, 'readonly', (s) => s.getAll()),
    clear: (store) => tx(store, 'readwrite', (s) => s.clear()), // réservé à la copie locale 'ops' (jamais à 'outbox')
    kvGet: async (key) => { const r = await A.db.get('kv', key); return r ? r.value : null; },
    kvSet: (key, value) => A.db.put('kv', { key, value })
  };

  /* ---------- Retour à l'écran ---------- */
  A.ui = {
    live(message) { const el = document.getElementById('live'); if (el) { el.textContent = ''; setTimeout(() => { el.textContent = message; }, 30); } },
    notify(message, kind) {
      const box = document.getElementById('toasts'); if (!box) return;
      const n = document.createElement('div'); n.className = `toast toast-${kind || 'info'}`; n.setAttribute('role', kind === 'error' ? 'alert' : 'status');
      n.innerHTML = `<span aria-hidden="true">${kind === 'error' ? '✖' : kind === 'success' ? '✔' : 'ℹ'}</span><span>${A.esc(message)}</span>`;
      box.appendChild(n); A.ui.live(message); setTimeout(() => n.remove(), kind === 'error' ? 9000 : 5000);
    },
    /** Verrouille le bouton pendant l'action : un double clic ne lance qu'une seule exécution. */
    async run(button, busyLabel, task) {
      if (button && button.disabled) return undefined;
      const original = button ? button.textContent : '';
      if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); button.textContent = busyLabel; }
      try { return await task(); }
      catch (error) { A.ui.notify(error && error.message ? error.message : 'Une erreur est survenue.', 'error'); return undefined; }
      finally { if (button) { button.disabled = false; button.removeAttribute('aria-busy'); button.textContent = original; } }
    },
    pill(label, kind) { return `<span class="pill pill-${kind || 'info'}">${A.esc(label)}</span>`; }
  };
  A.net = { get online() { return root.navigator.onLine !== false; } };
})(typeof window !== 'undefined' ? window : globalThis);
