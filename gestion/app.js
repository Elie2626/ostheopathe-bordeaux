'use strict';
/* Gestion de cabinet : tout fonctionne dans le navigateur, aucune donnée n'est envoyée. */

/* ───── Utilitaires ───── */
const $ = (s, r = document) => r.querySelector(s);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const out = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('') : v == null || v === false ? '' : esc(v);
// Toute valeur insérée via h`` est échappée, sauf si elle vient elle-même de h``.
const h = (s, ...v) => new Raw(s.reduce((a, x, i) => a + x + (i < v.length ? out(v[i]) : ''), ''));
const uid = () => crypto.randomUUID();
const p2 = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const today = () => iso(new Date());
const D = s => new Date(s + 'T12:00:00');
const addDays = (s, n) => { const d = D(s); d.setDate(d.getDate() + n); return iso(d); };
const monday = s => addDays(s, -((D(s).getDay() + 6) % 7));
const fr = s => s ? s.split('-').reverse().join('/') : '';
const long = (s, o = { weekday: 'long', day: 'numeric', month: 'long' }) => D(s).toLocaleDateString('fr-FR', o);
const mins = t => { const [a, b] = t.split(':'); return a * 60 + +b; };
const hm = m => `${p2(Math.floor(m / 60))}:${p2(m % 60)}`;
const eur = c => (c / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const cents = s => { const t = String(s).replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.'); return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(t * 100) : NaN; };
const plain = c => (c / 100).toFixed(2).replace('.', ',');
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const sum = (l, f) => l.reduce((a, x) => a + f(x), 0);
const age = n => {
  if (!n) return '';
  const a = D(n), b = new Date();
  let m = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() - (b.getDate() < a.getDate() ? 1 : 0);
  return m < 0 ? '' : m < 24 ? `${m} mois` : `${Math.floor(m / 12)} ans`;
};
const act = t => `Séance d'ostéopathie (${t.nom})`;
const LOGO = '%LOGO%'; // remplacé par gestion/logo.webp dans build.mjs
const MODES = ['Carte bancaire', 'Espèces', 'Chèque', 'Virement'];
const STATUTS = { prevu: 'Prévu', honore: 'Honoré', absent: 'Absent', annule: 'Annulé' };
const opts = (l, v) => l.map(o => { const [k, t] = Array.isArray(o) ? o : [o, o]; return h`<option value="${k}" ${k === v ? new Raw('selected') : ''}>${t}</option>`; });

/* ───── Stockage chiffré (IndexedDB + AES-GCM) ───── */
let db = null, key = null, vault = null, S = null, demo = false;
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const openDb = () => new Promise((ok, no) => {
  const r = indexedDB.open('cabinet-osteo', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('files'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const get = (st, k) => req(db.transaction(st).objectStore(st).get(k));
const write = fn => new Promise((ok, no) => {
  const t = db.transaction(['kv', 'files'], 'readwrite');
  t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error || new Error('Écriture interrompue'));
  fn(t.objectStore('kv'), t.objectStore('files'));
});
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const encrypt = async (k, data) => { const iv = rnd(12); return { iv, ct: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, data) }; };
const decrypt = (k, e) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: e.iv }, k, e.ct);
const aes = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
const derive = async (secret, salt) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 },
  await crypto.subtle.importKey('raw', new TextEncoder().encode(secret.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']),
  { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const wrap = async (raw, secret) => { const salt = rnd(16), e = await encrypt(await derive(secret, salt), raw); return { salt: b64(salt), iv: b64(e.iv), ct: b64(e.ct) }; };
const unwrap = async (w, secret) => decrypt(await derive(secret, unb64(w.salt)), { iv: unb64(w.iv), ct: unb64(w.ct) });
const cleanCode = s => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const newCode = () => [...rnd(24)].map(b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
const pack = o => new TextEncoder().encode(JSON.stringify(o));
const unpack = b => JSON.parse(new TextDecoder().decode(b));

let dirty = false, timer = 0, chain = Promise.resolve();
function touch() { dirty = true; changed = true; clearTimeout(timer); timer = setTimeout(flush, 400); }
function flush() {
  clearTimeout(timer);
  chain = chain.then(async () => {
    if (!dirty || !S) return;
    if (demo) { dirty = false; return; }
    dirty = false;
    try { const e = await encrypt(key, pack(S)); await write(kv => { kv.put(e, 'state'); kv.put(changed || !!autoRun, 'unsynced'); }); saveError(''); }
    catch (x) { dirty = true; saveError('Enregistrement impossible : ' + (x && x.message || x) + '. Téléchargez une sauvegarde depuis Réglages avant de fermer.'); }
  });
  return chain;
}
function saveError(t) { const e = $('#saveerr'); if (e) { e.textContent = t; e.hidden = !t; } }
addEventListener('beforeunload', e => { if (dirty && !demo) { flush(); e.preventDefault(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

const initial = () => ({
  v: 1,
  settings: {
    nom: 'Matteo Lencou', titre: 'Ostéopathe D.O.', adresse: '30 avenue Vercingétorix', cp: '33000', ville: 'Bordeaux', tel: '06 75 57 24 88', email: '', siret: '', rpps: '',
    tva: 'Exonération de TVA, art. 261-4-1° du CGI', debut: 9, fin: 21, prefixe: '', premier: 1, verrou: 15, avis: '', cotis: '', impot: '', objectif: '',
    sms: 'Bonjour {prenom}, petit rappel de votre rendez-vous d\'ostéopathie le {date} à {heure}. En cas d\'empêchement, merci de me prévenir. {praticien}'
  },
  types: [['Consultation au cabinet', 65], ['Consultation à domicile', 75], ['Consultation au Cap Ferret', 90], ['Week-end / férié, cabinet', 80], ['Week-end / férié, domicile', 90], ['Week-end / férié, Cap Ferret', 110]]
    .map(([nom, e]) => ({ id: uid(), nom, duree: 45, prix: e * 100 })),
  patients: [], rdvs: [], seances: [], factures: [], depenses: [], files: [], lastBackup: null, trames: defaultTrames()
});
const TFIELDS = [['anamnese', 'Anamnèse'], ['tests', 'Examen et tests'], ['traitement', 'Traitement réalisé'], ['conseils', 'Conseils, exercices']];
const defaultTrames = () => [
  ['Adulte', 'Début et circonstances :\nAggravé par :\nSoulagé par :\nDouleur nocturne :\nTroubles associés :', 'Observation :\nMobilité active et passive :\nTests orthopédiques et neurologiques :', '', ''],
  ['Nourrisson', 'Terme et poids de naissance :\nAccouchement :\nAlimentation, digestion :\nSommeil, pleurs :\nPréférence de rotation de la tête :\nSuivi médical :', 'Observation :\nTonus, mobilité :\nCrâne :', '', ''],
  ['Sportif', 'Sport, fréquence, niveau :\nMécanisme de la blessure :\nÉchéance sportive :\nExamens déjà réalisés :', 'Mobilité :\nForce, stabilité :\nTests spécifiques :', '', 'Reprise progressive :']
].map(([nom, ...v]) => ({ id: uid(), nom, ...Object.fromEntries(TFIELDS.map(([k], i) => [k, v[i]])) }));
// Complète les données enregistrées par une version plus ancienne du logiciel.
const migrate = st => { st.settings = { ...initial().settings, ...st.settings }; st.trames ||= defaultTrames(); return st; };

/* ───── Accès aux données ───── */
const by = (c, id) => S[c].find(x => x.id === id);
const name = p => p ? `${(p.nom || '').toUpperCase()} ${p.prenom || ''}`.trim() : 'Patient supprimé';
const label = p => name(p) + (p.naissance ? ` · ${fr(p.naissance)}` : p.tel ? ` · ${p.tel}` : '');
const sorted = () => [...S.patients].sort((a, b) => name(a).localeCompare(name(b), 'fr'));
const newPatient = o => { const p = { id: uid(), cree: today(), nom: '', prenom: '', naissance: '', tel: '', email: '', ...o }; S.patients.push(p); return p; };
const unpaid = () => S.factures.filter(f => f.type === 'facture' && !f.paiement && !f.annulee);
const tagF = f => f.type === 'avoir' ? h`<span class="tag">Avoir sur ${f.ref}</span>` : f.annulee ? h`<span class="tag">Annulée (${f.annulee})</span>` : f.paiement ? h`<span class="tag ok">Payée, ${f.paiement.mode}</span>` : h`<span class="tag no">À encaisser</span>`;
function nextNumber() {
  const y = today().slice(0, 4), seqs = S.factures.filter(f => f.annee === y).map(f => f.seq);
  const seq = seqs.length ? Math.max(...seqs) + 1 : Math.max(1, +S.settings.premier || 1);
  return { annee: y, seq, numero: `${S.settings.prefixe || ''}${y}-${String(seq).padStart(4, '0')}` };
}

/* ───── Dialogues ───── */
function modal(content) { $('#dlg').innerHTML = out(content); if (!$('#dlg').open) $('#dlg').showModal(); }
const closeModal = () => { if ($('#dlg').open) $('#dlg').close(); };
let onYes = null;
function ask(title, text, yes, fn, danger = true) {
  onYes = fn;
  modal(h`<h2>${title}</h2><p>${text}</p><div id="err" role="alert"></div><div class="acts"><button data-a="close">Retour</button><button class="${danger ? 'd' : 'p'}" data-a="yes">${yes}</button></div>`);
}
const fail = t => { const e = $('#err'); if (e) e.textContent = t; };
const tell = (t, x) => modal(h`<h2>${t}</h2><p>${x}</p><div class="acts"><button class="p" data-a="close">OK</button></div>`);

/* ───── Écrans de verrouillage ───── */
function lockScreen(mode, extra = {}) {
  const a = $('#app'); a.className = '';
  const pw = (n, l, ac) => h`<label>${l}<input type="password" name="${n}" autocomplete="${ac}" required></label>`;
  const body = {
    blocked: () => h`<h2>Déjà ouvert</h2><p>Le logiciel est ouvert dans un autre onglet. Fermez-le, puis rechargez cette page : cela évite d'écraser vos données.</p>`,
    nostore: () => h`<h2>Découvrir le logiciel</h2><p>Ce navigateur ou cet aperçu ne permet pas d'enregistrer des données. Vous pouvez essayer la démonstration ; pour un usage réel, ouvrez le logiciel dans Chrome ou Edge.</p><button class="p" data-a="demo">Essayer la démonstration</button>`,
    create: () => h`<h2>Première utilisation</h2><p>Choisissez un mot de passe d'au moins 12 caractères. Il chiffre vos dossiers : personne ne peut le retrouver à votre place.</p>
      <form data-f="create" class="stack">${pw('a', 'Mot de passe', 'new-password')}${pw('b', 'Confirmer', 'new-password')}${stayBox()}<div id="err" role="alert"></div><button class="p">Créer mon espace</button></form>
      <p class="small" style="margin-top:20px"><button class="link" data-a="demo">Essayer avec des données fictives</button> · <button class="link" data-a="restoreScreen">Restaurer une sauvegarde</button></p>`,
    code: () => h`<h2>Votre code de secours</h2><p>Si vous oubliez votre mot de passe, ce code est le seul moyen d'ouvrir vos dossiers. Notez-le sur papier, rangé hors du cabinet.</p><p class="code">${extra.code.match(/.{4}/g).join('-')}</p>
      <form data-f="codeOk" class="stack"><label class="chk"><input type="checkbox" required>J'ai noté le code en lieu sûr</label><button class="p">Continuer</button></form>`,
    unlock: () => h`<h2>Cabinet verrouillé</h2>${lockNote && h`<p class="note ${lockNote[0] ? 'good' : 'red'}">${lockNote[1]}</p>`}<form data-f="unlock" class="stack">${pw('a', 'Mot de passe', 'current-password')}${stayBox()}<div id="err" role="alert"></div><button class="p">Ouvrir</button></form>
      <p class="small" style="margin-top:20px"><button class="link" data-a="recoverScreen">Mot de passe oublié</button> · <button class="link" data-a="restoreScreen">Restaurer une sauvegarde</button></p>`,
    recover: () => h`<h2>Mot de passe oublié</h2><form data-f="recover" class="stack"><label>Code de secours<input name="code" autocomplete="off" required></label>${pw('a', 'Nouveau mot de passe', 'new-password')}${pw('b', 'Confirmer', 'new-password')}<div id="err" role="alert"></div><div class="row"><button class="p">Réinitialiser</button><button type="button" data-a="lockHome">Retour</button></div></form>`,
    restore: () => h`<h2>Restaurer une sauvegarde</h2><p>Pour installer un deuxième ordinateur, choisissez « transfert.cabinet » sur la clé USB. Le mot de passe demandé est celui utilisé au moment de la sauvegarde.</p><form data-f="restore" class="stack"><label>Fichier .cabinet<input type="file" name="file" required></label>${pw('a', 'Mot de passe de la sauvegarde', 'current-password')}
      ${vault && h`<div class="note red">Toutes les données actuelles de cet appareil seront remplacées par celles de la sauvegarde.</div><label class="chk"><input type="checkbox" required>J'ai compris, remplacer les données</label>`}
      <div id="err" role="alert"></div><div class="row"><button class="p">Restaurer</button><button type="button" data-a="lockHome">Retour</button></div></form>`
  }[mode]();
  a.innerHTML = out(h`<div class="lock"><img class="logo" src="${LOGO}" alt="Logo Matteo Lencou" width="112" height="112" style="margin:0 auto 16px"><h1 style="margin-bottom:18px;text-align:center">Gestion du cabinet</h1><div class="card">${body}</div><p class="small muted" style="margin-top:14px">Les données restent sur cet appareil, chiffrées. Rien n'est envoyé sur internet.</p></div>`);
  const i = $('#app input'); if (i) i.focus();
}
const lockHome = () => lockScreen(!db ? 'nostore' : vault ? 'unlock' : 'create');
/* Session courte : seule la clé, non exportable, est gardée dans le navigateur, jamais le mot de passe. */
let stay = false, staySaved = 0, stayPref = false;
const idle = () => (S && S.settings.verrou || 15) * 60000;
async function saveSession() {
  if (!stay || !S || demo || last <= staySaved) return;
  staySaved = last; const v = { key, until: last + idle(), max: idle() };
  await write(kv => { if (stay) kv.put(v, 'session'); });
}
async function resumeSession() {
  const v = await get('kv', 'session'); if (!v) return false;
  const left = v.until - Date.now();
  if (left > 0 && left <= v.max) try { // un délai trop long signalerait une horloge modifiée
    S = migrate(unpack(await decrypt(v.key, await get('kv', 'state')))); key = v.key; changed = await get('kv', 'unsynced') !== false; stay = true; enter(); await startFolder(); return true;
  } catch (x) { console.warn(x); S = null; key = null; stay = false; }
  await write(kv => kv.delete('session')); return false;
}
const stayBox = () => h`<label class="chk"><input type="checkbox" name="stay" ${stayPref ? new Raw('checked') : ''}>Rester connecté quelques minutes, même si je ferme la page</label><p class="small muted">À éviter si d'autres personnes utilisent cet appareil.</p>`;
let lockNote = null;
async function lock() {
  if (demo) { demo = false; S = null; closeModal(); return lockHome(); }
  stay = false; staySaved = 0; await write(kv => kv.delete('session')).catch(() => {});
  await autoRun; await autoBackup(); await flush();
  if (dirty) return;
  lockNote = !folder ? null : folderState === 'ok' && !changed ? [true, 'La clé est à jour. Éjectez-la avant de la retirer.'] : [false, 'La clé n\'est PAS à jour. Rouvrez le logiciel avant de changer d\'ordinateur.']; // enregistrement en échec : ne pas perdre la saisie
  S = null; key = null; closeModal(); $('#print').innerHTML = ''; $('#dlg').innerHTML = ''; lockHome();
}
let last = Date.now();
['pointerdown', 'keydown', 'input'].forEach(e => addEventListener(e, () => { last = Date.now(); }, { passive: true }));
setInterval(() => { if (!S || demo) return; if (Date.now() - last > idle()) lock(); else saveSession().catch(() => {}); }, 10000);

function enter() { last = Date.now(); render(); if (!demo && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); }
const checkNew = d => d.a.length < 12 ? 'Le mot de passe doit contenir au moins 12 caractères.' : d.a !== d.b ? 'Les deux mots de passe sont différents.' : '';

/* ───── Sauvegarde : ligne d'en-tête JSON puis blocs chiffrés ───── */
async function makeBackup(sync) {
  const st = await encrypt(key, pack({ ...S, lastBackup: today() })), parts = [st.ct], files = [];
  for (const f of S.files) {
    const e = await get('files', f.id);
    if (e) { files.push({ id: f.id, iv: b64(e.iv), len: e.ct.byteLength }); parts.push(e.ct); }
  }
  const head = JSON.stringify({ format: 'cabinet-osteo', v: 1, sync, vault, state: { iv: b64(st.iv), len: st.ct.byteLength }, files });
  return new Blob([head + '\n', ...parts], { type: 'application/octet-stream' });
}
async function readHead(file) {
  let pos = -1, off = 0, head;
  const dec = [];
  while (pos < 0 && off < file.size && off < 64e6) { // l'en-tête peut dépasser un bloc s'il y a beaucoup de pièces jointes
    const c = new Uint8Array(await file.slice(off, off + 65536).arrayBuffer()), i = c.indexOf(10);
    dec.push(i < 0 ? c : c.slice(0, i)); if (i >= 0) pos = off + i; off += 65536;
  }
  try { head = JSON.parse(await new Blob(dec).text()); } catch { head = null; }
  if (!head || head.format !== 'cabinet-osteo') throw new Error('Ce fichier n\'est pas une sauvegarde du logiciel.');
  if (head.v !== 1) throw new Error('Cette sauvegarde vient d\'une version plus récente.');
  return { head, pos: pos + 1 };
}
async function readBackup(file, password) {
  const { head, pos } = await readHead(file);
  let raw; try { raw = await unwrap(head.vault.pw, password); } catch { throw new Error('Mot de passe incorrect pour cette sauvegarde.'); }
  return readBody(file, head, pos, await aes(raw));
}
async function readBody(file, head, pos, k) {
  const total = pos + head.state.len + sum(head.files, f => f.len);
  if (file.size !== total) throw new Error('Sauvegarde incomplète ou abîmée.');
  const next = async (m) => { const e = { iv: unb64(m.iv), ct: await file.slice(pos, pos + m.len).arrayBuffer() }; pos += m.len; return e; };
  const state = await next(head.state), data = unpack(await decrypt(k, state)), files = [];
  for (const f of head.files) { const e = await next(f); await decrypt(k, e); files.push([f.id, e]); }
  return { vault: head.vault, sync: head.sync, state, data, files, k };
}
function download(blob, n) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = n; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
const csvCell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(,\d+)?$/.test(s)) s = "'" + s; return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (rows, n) => download(new Blob(['\ufeff' + rows.map(r => r.map(csvCell).join(';')).join('\r\n')], { type: 'text/csv' }), n);

/* ───── Sauvegarde automatique et passage d'un ordinateur à l'autre (Chrome, Edge) ─────
   Le dossier choisi (clé USB) contient transfert.cabinet, la version la plus récente, et une copie par jour.
   Chaque écriture porte un numéro de version. `seen` est la dernière version de la clé connue de cet ordinateur :
   si la clé en contient une autre, c'est que l'autre ordinateur a travaillé entre-temps. */
const TRANSFER = 'transfert.cabinet';
let changed = false, folder = null, folderState = '', autoRun = null, device = null, seen = null, other = null;
const canFolder = () => typeof window.showDirectoryPicker === 'function';
const stamp = t => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const where = y => `${y.nom ? `sur « ${y.nom} » ` : ''}le ${stamp(y.date)}`;
async function loadDevice() {
  device = await get('kv', 'device'); seen = await get('kv', 'seen') || null;
  if (!device) { device = { id: uid(), nom: '' }; await write(kv => kv.put(device, 'device')); }
}
function setFolder(st) { folderState = st; const b = $('#fbar'); if (b) b.innerHTML = out(folderBar()); }
function folderBar() {
  const m = {
    pause: ['La clé de sauvegarde attend votre autorisation. Réactivez-la avant de saisir quoi que ce soit.', 'resumeFolder', 'Réactiver'],
    error: ['La sauvegarde automatique a échoué. Branchez la clé USB ou le disque avant de saisir quoi que ce soit, puis réessayez.', 'resumeFolder', 'Réessayer'],
    diverge: ['Cet ordinateur et la clé contiennent des modifications différentes. La sauvegarde automatique est arrêtée tant que vous n\'avez pas choisi.', 'showDiverge', 'Choisir'],
    foreign: ['Le dossier choisi contient les données d\'un autre espace. Rien n\'y est enregistré.', 'showForeign', 'Que faire ?']
  }[folderState];
  return m && !demo ? h`<div class="bar red">${m[0]} <button data-a="${m[1]}">${m[2]}</button></div>` : '';
}
async function openFolder(askUser) {
  folder = await get('kv', 'folder') || null; if (!folder) return setFolder('');
  const o = { mode: 'readwrite' }; let p = 'prompt';
  try { p = await folder.queryPermission(o); if (p !== 'granted' && askUser) p = await folder.requestPermission(o); } catch { p = 'prompt'; }
  setFolder(p === 'granted' ? 'ok' : 'pause');
}
async function transferFile() {
  for await (const n of folder.keys()) if (n === TRANSFER) return (await folder.getFileHandle(TRANSFER)).getFile(); // lève une erreur si la clé est absente
  return null;
}
async function put(n, blob) {
  const w = await (await folder.getFileHandle(n, { create: true })).createWritable();
  try { await w.write(blob); await w.close(); } catch (x) { await w.abort().catch(() => {}); throw x; } // l'ancien fichier reste intact
}
async function adopt(b) { // remplace les données de cet ordinateur par celles de la clé
  await write((kv, fl) => { fl.clear(); kv.put(b.vault, 'vault'); kv.put(b.state, 'state'); kv.put(b.sync.ver, 'seen'); kv.put(false, 'unsynced'); b.files.forEach(([id, e]) => fl.put(e, id)); });
  const pw = vault.pw.ct !== b.vault.pw.ct; vault = b.vault; seen = b.sync.ver; S = migrate(b.data); changed = dirty = false; other = null; render();
  tell('Dossiers mis à jour', `Cet ordinateur a repris la version enregistrée ${where(b.sync)}.${pw ? ' Le mot de passe a aussi été changé : utilisez le nouveau la prochaine fois.' : ''}`);
}
// Vrai si l'on peut écrire sur la clé sans écraser le travail de l'autre ordinateur.
async function syncCheck() {
  const f = await transferFile(); if (!f) return true;
  const { head, pos } = await readHead(f), y = head.sync;
  if (y.ver === seen) return true;
  if (y.device === device.id) { seen = y.ver; return true; } // notre propre écriture, interrompue avant d'être notée ici
  let b; try { await decrypt(key, { iv: unb64(head.state.iv), ct: await f.slice(pos, pos + head.state.len).arrayBuffer() }); } catch { setFolder('foreign'); return false; }
  if (!changed && !dirty) { modal(h`<h2>Mise à jour depuis la clé…</h2>`); try { b = await readBody(f, head, pos, key); } catch (x) { closeModal(); throw x; } }
  if (changed || dirty) { closeModal(); other = y; setFolder('diverge'); return false; }
  await adopt(b); return true;
}
function autoBackup(force) {
  if (autoRun) return autoRun;
  if (demo || !S || !folder || !['ok', 'error'].includes(folderState) || (!changed && !force)) return Promise.resolve();
  let ran = false;
  return autoRun = (async () => {
    try {
      if (!await syncCheck()) return;
      const f = await transferFile(); if (f && !changed && !dirty) return setFolder('ok');
      changed = false; ran = true; await flush(); if (dirty) throw new Error('enregistrement local impossible');
      const sync = { ver: uid(), device: device.id, nom: device.nom, date: Date.now() }, blob = await makeBackup(sync);
      await put(`auto-${today()}.cabinet`, blob); await put(TRANSFER, blob);
      const old = []; for await (const n of folder.keys()) if (/^auto-\d{4}-\d\d-\d\d\.cabinet$/.test(n)) old.push(n);
      for (const n of old.sort().slice(0, -30)) await folder.removeEntry(n);
      seen = sync.ver; await write(kv => { kv.put(seen, 'seen'); kv.put(changed, 'unsynced'); });
      setFolder('ok'); if (S && S.lastBackup !== today()) { const c = changed; S.lastBackup = today(); touch(); changed = c; }
    } catch (x) {
      console.warn(x); if (ran) { changed = true; await write(kv => kv.put(true, 'unsynced')).catch(() => {}); }
      setFolder(x && x.name === 'NotAllowedError' ? 'pause' : 'error');
    } finally { autoRun = null; }
  })();
}
async function startFolder() {
  if (demo) return;
  await openFolder(true); if (folderState === 'ok') await autoBackup(true);
}
setInterval(() => autoBackup(), 60000);
document.addEventListener('visibilitychange', () => { if (document.hidden) autoBackup(); });

/* ───── Rendez-vous exportés de Doctolib (.ics ou .csv) ───── */
function parseIcs(t) {
  const un = v => v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim(), list = [];
  const time = (v, param) => {
    const m = v.match(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)?(Z?)/); if (!m) return null; // journée entière : ignorée
    return m[7] ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])) : new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
  };
  for (const block of t.replace(/\r?\n[ \t]/g, '').split(/BEGIN:VEVENT/i).slice(1)) {
    const e = {}; for (const l of block.split(/END:VEVENT/i)[0].split(/\r?\n/)) { const m = l.match(/^([A-Z-]+)((?:;[^:"]*(?:"[^"]*")?)*):(.*)$/i); if (m && !(m[1].toUpperCase() in e)) e[m[1].toUpperCase()] = m[3]; }
    const a = e.DTSTART && time(e.DTSTART), b = e.DTEND && time(e.DTEND), du = (e.DURATION || '').match(/^PT(?:(\d+)H)?(?:(\d+)M)?/); if (!a) continue;
    const duree = b ? Math.round((b - a) / 60000) : du ? (du[1] || 0) * 60 + +(du[2] || 0) : 45, titre = un(e.SUMMARY || '');
    list.push({ date: iso(a), heure: hm(a.getHours() * 60 + a.getMinutes()), duree: duree > 0 && duree <= 1440 ? duree : 45, titre, ext: e.UID ? 'ics|' + e.UID + '|' + (e['RECURRENCE-ID'] || '') : '', annule: /CANCEL/i.test(e.STATUS || '') });
  }
  return list;
}
const toDate = v => { const x = v.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/), y = v.match(/^\d{4}-\d{2}-\d{2}/), d = x ? `${x[3]}-${p2(x[2])}-${p2(x[1])}` : y ? y[0] : ''; return d && !isNaN(D(d)) && iso(D(d)) === d ? d : ''; };
function importRdvs(list) {
  let add = 0, upd = 0, same = 0, loose = 0;
  for (const r of list) {
    let p = r.patient || null;
    if (!p && r.titre) { const w = norm(r.titre).split(/[^a-z0-9'-]+/), has = x => x && norm(x).split(/\s+/).every(y => w.includes(y)), c = S.patients.filter(x => has(x.nom) && has(x.prenom)); if (c.length === 1) p = c[0]; }
    const ext = r.ext || ['rdv', r.date, r.heure, norm(r.titre)].join('|'), old = S.rdvs.find(x => x.ext === ext) || S.rdvs.find(x => p && x.patientId === p.id && x.date === r.date && x.heure === r.heure);
    if (old) {
      const o = { date: r.date, heure: r.heure, duree: r.duree, statut: r.annule && old.statut === 'prevu' ? 'annule' : old.statut, patientId: old.patientId || (p ? p.id : null) };
      if (Object.keys(o).some(k => o[k] !== old[k])) { Object.assign(old, o); upd++; } else same++; old.ext = ext; continue;
    }
    if (r.annule) continue;
    S.rdvs.push({ id: uid(), ext, date: r.date, heure: r.heure, duree: r.duree, titre: p ? '' : r.titre, patientId: p ? p.id : null, typeId: S.types[0].id, statut: 'prevu' }); add++; if (!p) loose++;
  }
  if (add || upd) touch(); render();
  tell('Rendez-vous importés', `${add} ajouté(s), ${upd} mis à jour, ${same} inchangé(s).${loose ? ` ${loose} sans dossier correspondant : ils apparaissent en gris, ouvrez-les pour choisir le patient.` : ''} Un rendez-vous supprimé dans Doctolib n'est pas retiré ici.`);
}
const RFIELDS = [['date', 'Date', /date(?!.*(naiss|creat|crea))|debut|start|jour/], ['heure', 'Heure', /heure|time/], ['duree', 'Durée (min)', /duree|duration/], ['nom', 'Nom du patient', /^(nom|last ?name|patient)/], ['prenom', 'Prénom', /prenom|first ?name/], ['naissance', 'Date de naissance', /naissance|birth/], ['tel', 'Téléphone', /portable|mobile|tel|phone/], ['email', 'E-mail', /mail/], ['statut', 'État', /statut|etat|status/]];
const readText = async f => { const b = await f.arrayBuffer(); try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); } };
function csvForm(fields, form) {
  const H = csvRows[0], used = new Set(), cols = H.map((x, i) => [String(i), x || `Colonne ${i + 1}`]);
  const rows = fields.map(([k, l, re]) => { const i = H.findIndex((x, i) => !used.has(i) && re.test(norm(x))); if (i >= 0) used.add(i); return h`<label>${l}<select name="${k}">${opts([['', 'Ignorer'], ...cols], i < 0 ? '' : String(i))}</select></label>`; });
  modal(h`<h2>Vérifiez les colonnes</h2><p>${csvRows.length - 1} ligne(s) trouvée(s). Exemple : ${csvRows[1].filter(Boolean).slice(0, 4).join(', ')}</p><form data-f="${form}"><div class="grid">${rows}</div><div id="err" role="alert"></div><div class="acts"><button type="button" data-a="close">Fermer</button><button class="p">Importer</button></div></form>`);
}

/* ───── Impression / PDF ───── */
async function printDoc(title, content) {
  $('#print').innerHTML = out(content);
  await Promise.all([...document.querySelectorAll('#print img')].map(i => i.decode().catch(() => {}))); // sinon le logo peut manquer
  const t = document.title; document.title = title;
  addEventListener('afterprint', () => { document.title = t; }, { once: true });
  window.print();
}
const sender = e => h`<div><img class="logo" src="${LOGO}" alt="" width="84" height="84" style="margin-bottom:10pt"><strong>${e.nom}</strong><br>${e.titre}<br>${e.adresse}<br>${e.cp} ${e.ville}<br>${e.tel}${e.email && h`<br>${e.email}`}${e.siret && h`<br>SIRET ${e.siret}`}${e.rpps && h`<br>RPPS / ADELI ${e.rpps}`}</div>`;
function printInvoice(f) {
  const avoir = f.type === 'avoir';
  return printDoc(`${avoir ? 'Avoir' : 'Facture'} ${f.numero}`, h`<div class="r">${sender(f.emetteur)}<div><strong>${f.client.nom}</strong><div class="pre">${f.client.adresse}</div></div></div>
    <h1>${avoir ? 'Avoir' : 'Facture'} n° ${f.numero}</h1><p>Émis${avoir ? '' : 'e'} le ${fr(f.date)}${avoir && h`, annule la facture n° ${f.ref}`}</p>
    <table><thead><tr><th>Désignation</th><th>Date de la séance</th><th class="num">Qté</th><th class="num">Montant</th></tr></thead><tbody><tr><td>${f.libelle}</td><td>${fr(f.acte)}</td><td class="num">1</td><td class="num">${eur(f.total)}</td></tr></tbody>
    <tfoot><tr><td colspan="3">Total ${avoir ? 'à déduire' : 'à payer'}</td><td class="num">${eur(f.total)}</td></tr></tfoot></table>
    <p style="margin-top:16pt">${f.emetteur.tva}</p>${f.annulee ? h`<p><strong>Facture annulée par l'avoir n° ${f.annulee}.</strong></p>` : f.paiement ? h`<p><strong>${avoir ? 'Remboursé' : 'Réglée'} le ${fr(f.paiement.date)}, ${f.paiement.mode.toLowerCase()}.</strong></p>` : !avoir && h`<p>Payable à réception.</p>`}`);
}

/* ───── Schéma corporel ───── */
function bodySvg(s, edit) {
  const fig = (x, t) => h`<g transform="translate(${x} 0)"><text x="70" y="12" text-anchor="middle" font-size="10" fill="#765f42">${t}</text><g class="sil">
    <path d="M58 50 L58 60 Q40 63 34 70 Q26 78 24 100 L17 142 L11 168 Q9 180 15 182 Q21 182 23 170 L32 140 L39 104 L42 138 Q37 158 40 185 L46 228 L46 262 L48 296 Q40 305 47 308 L60 308 Q63 304 61 296 L65 262 L65 232 L70 182 L75 232 L75 262 L79 296 Q77 304 80 308 L93 308 Q100 305 92 296 L94 262 L94 228 L100 185 Q103 158 98 138 L101 104 L108 140 L117 170 Q119 182 125 182 Q131 180 129 168 L123 142 L116 100 Q114 78 106 70 Q100 63 82 60 L82 50 Z"/><ellipse cx="70" cy="35" rx="14" ry="18"/></g></g>`;
  const pts = (s.points || []).map((p, i) => { const c = p.t === 'douleur' ? '#b3261e' : '#1f5fa8'; return h`<g ${edit ? new Raw(`data-a="delPoint" data-i="${i}"`) : ''}>${p.t === 'douleur' ? h`<circle cx="${p.x}" cy="${p.y}" r="5" fill="${c}" fill-opacity=".8"/>` : h`<rect x="${p.x - 4.5}" y="${p.y - 4.5}" width="9" height="9" fill="${c}" fill-opacity=".8"/>`}</g>`; });
  return h`<svg viewBox="0 0 290 315" role="img" aria-label="Schéma corporel, ${pts.length} repère(s)" ${edit ? new Raw(`data-a="addPoint" data-id="${esc(s.id)}"`) : ''}>${fig(0, 'Face')}${fig(150, 'Dos')}<path d="M220 62V150" stroke="#b89d7a" stroke-dasharray="3 3"/>${pts}</svg>`;
}
let pointType = 'douleur';

/* ───── Pages ───── */
const bind = (c, o, f) => new Raw(`data-b="${c}:${esc(o.id)}:${f}"`);
const inp = (c, o, f, l, type = 'text') => h`<label>${l}<input type="${type}" value="${o[f]}" ${bind(c, o, f)}></label>`;
const area = (c, o, f, l, ph = '') => h`<label class="full">${l}<textarea placeholder="${ph}" ${bind(c, o, f)}>${o[f]}</textarea></label>`;
let day = today(), q = '', year = today().slice(0, 4), fFilter = '';
const route = () => location.hash.slice(1).split('/');
const go = r => { if (location.hash === '#' + r) render(); else location.hash = r; };
const agendaMode = () => innerWidth < 800 ? 1 : 7;

const P = {
  accueil() {
    const t = today(), m = t.slice(0, 7), list = S.rdvs.filter(r => r.date === t && r.statut !== 'annule').sort((a, b) => a.heure.localeCompare(b.heure));
    const rec = S.factures.filter(f => f.paiement && f.paiement.date.startsWith(m)), due = unpaid();
    const rappel = S.patients.filter(p => p.rappel && p.rappel <= t), tom = S.rdvs.filter(r => r.date === addDays(t, 1) && r.patientId && r.statut === 'prevu');
    const old = !S.lastBackup || S.lastBackup < addDays(t, -7);
    return h`<div class="head"><div class="row"><img class="logo" src="${LOGO}" alt="Logo Matteo Lencou" width="76" height="76"><div><h1>Bonjour</h1><div class="muted">${long(t)}</div></div></div><div class="row"><button data-a="newPatient">Nouveau patient</button><button class="p" data-a="newRdv">Nouveau rendez-vous</button></div></div><div class="stack">
    ${!demo && old && !folderState && h`<div class="note row between"><span>${S.lastBackup ? `Dernière sauvegarde le ${fr(S.lastBackup)}.` : 'Aucune sauvegarde pour le moment.'} Si cet ordinateur tombe en panne, seule une sauvegarde permet de retrouver vos dossiers.</span><button data-a="backup">Sauvegarder</button></div>`}
    <div class="kpis"><div class="card">Rendez-vous aujourd'hui<b>${list.filter(r => r.patientId).length}</b></div><div class="card">Séances ce mois-ci<b>${S.seances.filter(s => s.date.startsWith(m)).length}</b></div><div class="card">Encaissé ce mois-ci<b>${eur(sum(rec, f => f.total))}</b></div><div class="card">À encaisser<b>${eur(sum(due, f => f.total))}</b></div></div>
    <div class="cols"><section class="card"><h2>Aujourd'hui</h2>${list.length ? h`<ul class="list">${list.map(r => h`<li class="row between"><span><b>${r.heure}</b> &nbsp;${r.patientId ? name(by('patients', r.patientId)) : r.titre || 'Indisponible'} <span class="tag ${r.statut === 'honore' ? 'ok' : r.statut === 'absent' ? 'no' : ''}">${STATUTS[r.statut]}</span></span><button data-a="editRdv" data-id="${r.id}">Ouvrir</button></li>`)}</ul>` : h`<p class="muted">Aucun rendez-vous.</p>`}</section>
    <section class="card"><h2>Rappels pour demain</h2>${tom.length ? h`<ul class="list">${tom.map(r => h`<li class="row between"><span><b>${r.heure}</b> &nbsp;${name(by('patients', r.patientId))}</span>${smsLink(r)}</li>`)}</ul>` : h`<p class="muted">Aucun rappel à envoyer.</p>`}</section>
    <section class="card"><h2>Patients à recontacter</h2>${rappel.length ? h`<ul class="list">${rappel.map(p => h`<li class="row between"><a href="#patient/${p.id}/fiche">${name(p)}</a><span class="muted">${fr(p.rappel)}</span></li>`)}</ul>` : h`<p class="muted">Personne à recontacter.</p>`}</section></div></div>`;
  },

  agenda() {
    const n = agendaMode(), start = n === 7 ? monday(day) : day, days = Array.from({ length: n }, (_, i) => addDays(start, i));
    const evs = S.rdvs.filter(r => r.date >= days[0] && r.date <= days[n - 1] && r.statut !== 'annule');
    const a = Math.min(+S.settings.debut, ...evs.map(r => Math.floor(mins(r.heure) / 60))), b = Math.min(24, Math.max(+S.settings.fin, a + 1, ...evs.map(r => Math.ceil((mins(r.heure) + r.duree) / 60))));
    const col = d => {
      const l = evs.filter(r => r.date === d).sort((x, y) => x.heure.localeCompare(y.heure)), lanes = [], pos = new Map(); let group = [], end = -1;
      const close = () => { group.forEach(r => { pos.get(r).n = lanes.length; }); group = []; lanes.length = 0; };
      l.forEach(r => { const s = mins(r.heure); if (s >= end) close(); let i = lanes.findIndex(e => e <= s); if (i < 0) i = lanes.length; lanes[i] = s + r.duree; pos.set(r, { i }); group.push(r); end = Math.max(...lanes); }); close();
      return h`<div class="day" data-a="slot" data-d="${d}" data-h="${a}" style="height:${(b - a) * 60}px">${l.map(r => { const { i, n } = pos.get(r); return h`<button class="ev ${r.patientId ? r.statut : 'bloc'}" data-a="editRdv" data-id="${r.id}" style="top:${mins(r.heure) - a * 60}px;height:${Math.max(r.duree, 20)}px;left:${i / n * 100}%;width:${100 / n}%"><b>${r.heure}</b> ${r.patientId ? name(by('patients', r.patientId)) : r.titre || 'Indisponible'}</button>`; })}</div>`;
    };
    return h`<div class="head"><h1>Agenda</h1><div class="row"><button data-a="move" data-n="${-n}" aria-label="Précédent">←</button><button data-a="toToday">Aujourd'hui</button><button data-a="move" data-n="${n}" aria-label="Suivant">→</button><input type="date" data-a="pickDay" value="${day}" aria-label="Aller à une date" style="width:160px"><button data-a="importRdv">Importer de Doctolib</button><button class="p" data-a="newRdv">Nouveau rendez-vous</button></div></div>
    <div class="ag" style="grid-template-columns:48px repeat(${n},minmax(0,1fr))"><div></div>${days.map(d => h`<div class="dh ${d === today() ? 'now' : ''}">${long(d, { weekday: 'short', day: 'numeric', month: 'short' })}</div>`)}
    <div class="hrs">${Array.from({ length: b - a }, (_, i) => h`<span style="top:${i * 60}px">${a + i} h</span>`)}</div>${days.map(col)}</div><p class="small muted" style="margin-top:10px">Cliquez sur un créneau libre pour ajouter un rendez-vous.</p>`;
  },

  patients() {
    return h`<div class="head"><h1>Patients</h1><div class="row"><button data-a="importCsv">Importer</button><button class="p" data-a="newPatient">Nouveau patient</button></div></div>
    <input type="search" id="q" placeholder="Nom, prénom, téléphone ou e-mail" aria-label="Rechercher un patient" value="${q}" style="max-width:460px;margin-bottom:16px"><div id="plist">${patientList()}</div>`;
  },

  patient(id, tab = 'seances') {
    const p = by('patients', id); if (!p) return h`<p>Patient introuvable.</p>`;
    const ss = S.seances.filter(s => s.patientId === id).sort((a, b) => b.date.localeCompare(a.date)), fs = S.factures.filter(f => f.patientId === id).reverse(), docs = S.files.filter(f => f.patientId === id);
    const tabs = { seances: `Séances (${ss.length})`, fiche: 'Fiche', docs: `Documents (${docs.length})`, factures: `Factures (${fs.length})` };
    const body = {
      seances: () => ss.length ? h`<div class="stack">${ss.map(s => h`<article class="card"><div class="row between"><h3>${long(s.date, { day: 'numeric', month: 'long', year: 'numeric' })}</h3><a class="btn" href="#seance/${s.id}">Ouvrir</a></div><p><b>${s.motif || 'Motif non renseigné'}</b>${s.evaAvant !== '' && h` <span class="tag">Douleur ${s.evaAvant}${s.evaApres !== '' ? ` → ${s.evaApres}` : ''} / 10</span>`}</p>${s.traitement && h`<p>${s.traitement}</p>`}</article>`)}</div>` : h`<p class="muted">Aucune séance. Cliquez sur « Nouvelle séance » pour commencer.</p>`,
      fiche: () => h`<div class="stack"><p class="small muted">Les modifications s'enregistrent automatiquement.</p><section class="card"><h2>Identité</h2><div class="grid">${inp('patients', p, 'nom', 'Nom')}${inp('patients', p, 'prenom', 'Prénom')}${inp('patients', p, 'naissance', 'Date de naissance', 'date')}<label>Sexe<select ${bind('patients', p, 'sexe')}>${opts([['', ''], ['F', 'Femme'], ['M', 'Homme']], p.sexe || '')}</select></label>${inp('patients', p, 'tel', 'Téléphone', 'tel')}${inp('patients', p, 'email', 'E-mail', 'email')}${inp('patients', p, 'adresse', 'Adresse')}${inp('patients', p, 'cp', 'Code postal')}${inp('patients', p, 'ville', 'Ville')}${inp('patients', p, 'profession', 'Profession')}${inp('patients', p, 'sport', 'Sport, loisirs')}${inp('patients', p, 'medecin', 'Médecin traitant')}${inp('patients', p, 'representant', 'Représentant légal (mineur)')}${inp('patients', p, 'adressepar', 'Adressé par')}${inp('patients', p, 'rappel', 'À recontacter le', 'date')}${inp('patients', p, 'rgpd', 'Informé sur ses données le', 'date')}</div></section>
        <section class="card"><h2>Santé</h2><div class="grid">${area('patients', p, 'alerte', 'Alerte, contre-indications (affichée en haut du dossier)')}${area('patients', p, 'antecedents', 'Antécédents médicaux')}${area('patients', p, 'chirurgies', 'Chirurgies')}${area('patients', p, 'traumas', 'Traumatismes, accidents')}${area('patients', p, 'traitements', 'Traitements en cours, allergies')}${area('patients', p, 'grossesse', 'Grossesse, naissance', 'Terme, accouchement, instruments, allaitement, sommeil…')}${area('patients', p, 'notes', 'Notes')}</div></section><button class="d" data-a="delPatient" data-id="${id}">Supprimer ce dossier</button></div>`,
      docs: () => h`<div class="stack"><div class="row"><button data-a="letter" data-id="${id}" data-k="medecin">Courrier au médecin</button><button data-a="letter" data-id="${id}" data-k="presence">Attestation de présence</button><button data-a="printFile" data-id="${id}">Imprimer le dossier complet</button></div>
        <section class="card"><h2>Pièces jointes</h2><label>Ajouter une radio, une ordonnance, un compte rendu (20 Mo maximum)<input type="file" data-a="addFile" data-id="${id}" multiple></label>${docs.length ? h`<ul class="list" style="margin-top:12px">${docs.map(f => h`<li class="row between"><span>${f.nom} <span class="muted small">${fr(f.date)}, ${Math.ceil(f.taille / 1024)} Ko</span></span><span class="row"><button data-a="openFile" data-id="${f.id}">Ouvrir</button><button class="d" data-a="delFile" data-id="${f.id}">Supprimer</button></span></li>`)}</ul>` : ''}</section></div>`,
      factures: () => fs.length ? invoiceTable(fs) : h`<p class="muted">Aucune facture.</p>`
    };
    return h`<p><a href="#patients">← Patients</a></p><div class="head"><div><h1>${name(p)}</h1><div class="muted">${[age(p.naissance), p.profession, p.tel].filter(Boolean).join(' · ')}</div></div><div class="row"><button data-a="newRdv" data-p="${id}">Rendez-vous</button><button data-a="newInvoice" data-p="${id}">Facture</button><button class="p" data-a="newSeance" data-p="${id}">Nouvelle séance</button></div></div>
    ${p.alerte && h`<div class="note red" style="margin-bottom:16px"><b>Alerte :</b> ${p.alerte}</div>`}<nav class="tabs" aria-label="Dossier">${Object.entries(tabs).map(([k, t]) => h`<a href="#patient/${id}/${k}" ${k === tab ? new Raw('aria-current="page"') : ''}>${t}</a>`)}</nav>${(body[tab] || body.seances)()}`;
  },

  seance(id) {
    const s = by('seances', id); if (!s) return h`<p>Séance introuvable.</p>`;
    const p = by('patients', s.patientId), prev = S.seances.filter(x => x.patientId === s.patientId && x.id !== id && x.date <= s.date).sort((a, b) => b.date.localeCompare(a.date))[0], f = S.factures.find(f => f.seanceId === id && f.type === 'facture' && !f.annulee);
    const eva = (k, l) => h`<label>${l}<select ${bind('seances', s, k)}>${opts([['', 'Non évaluée'], ...Array.from({ length: 11 }, (_, i) => [String(i), `${i} / 10`])], s[k])}</select></label>`;
    return h`<p><a href="#patient/${s.patientId}">← ${name(p)}</a></p><div class="head"><div><h1>Séance</h1><div class="muted">${name(p)}, ${age(p.naissance)}. Enregistrement automatique.</div></div><div class="row"><button class="d" data-a="delSeance" data-id="${id}">Supprimer</button>${f ? h`<button data-a="printInvoice" data-id="${f.id}">Facture ${f.numero}</button>` : h`<button class="p" data-a="newInvoice" data-p="${s.patientId}" data-s="${id}">Facturer</button>`}</div></div>
    ${p.alerte && h`<div class="note red" style="margin-bottom:16px"><b>Alerte :</b> ${p.alerte}</div>`}
    <div class="cols" style="grid-template-columns:repeat(auto-fit,minmax(min(390px,100%),1fr))"><div class="stack"><section class="card">${S.trames.length > 0 && h`<div class="row" style="margin-bottom:14px"><select id="trame" aria-label="Trame" style="flex:1;width:auto">${opts(S.trames.map(t => [t.id, t.nom]))}</select><button data-a="useTrame">Insérer la trame</button></div>`}<div class="grid">${inp('seances', s, 'date', 'Date', 'date')}<label>Type<select ${bind('seances', s, 'typeId')}>${opts(S.types.map(t => [t.id, t.nom]), s.typeId)}</select></label><label class="full">Motif de consultation<input value="${s.motif}" ${bind('seances', s, 'motif')}></label>${eva('evaAvant', 'Douleur avant')}${eva('evaApres', 'Douleur après')}${area('seances', s, 'anamnese', 'Anamnèse', 'Début, circonstances, ce qui aggrave ou soulage…')}${area('seances', s, 'tests', 'Examen et tests')}${area('seances', s, 'traitement', 'Traitement réalisé')}${area('seances', s, 'conseils', 'Conseils, exercices')}${area('seances', s, 'suivi', 'Suivi, notes')}</div></section></div>
    <div class="stack"><section class="card"><h2>Schéma corporel</h2><div class="row"><button data-a="ptype" data-t="douleur" aria-pressed="${pointType === 'douleur'}" class="${pointType === 'douleur' ? 'p' : ''}">● Douleur</button><button data-a="ptype" data-t="restriction" aria-pressed="${pointType !== 'douleur'}" class="${pointType !== 'douleur' ? 'p' : ''}">■ Restriction</button></div><div class="body">${bodySvg(s, true)}</div><p class="small muted">Touchez le corps pour ajouter un repère, touchez un repère pour l'enlever.</p></section>
    ${prev && h`<section class="card"><h2>Séance précédente, ${fr(prev.date)}</h2><p><b>${prev.motif}</b></p><p style="white-space:pre-wrap">${[prev.tests, prev.traitement, prev.conseils].filter(Boolean).join('\n\n')}</p><a href="#seance/${prev.id}">Ouvrir</a></section>`}
    ${(p.antecedents || p.chirurgies || p.traumas || p.traitements) && h`<section class="card"><h2>Terrain</h2><p style="white-space:pre-wrap">${[p.antecedents, p.chirurgies, p.traumas, p.traitements].filter(Boolean).join('\n\n')}</p></section>`}</div></div>`;
  },

  factures() {
    const l = S.factures.filter(f => f.annee === year && (fFilter !== 'due' || unpaid().includes(f))).reverse();
    return h`<div class="head"><h1>Factures</h1><div class="row">${yearSelect()}<select data-a="fFilter" aria-label="Filtrer" style="width:auto">${opts([['', 'Toutes'], ['due', 'À encaisser']], fFilter)}</select><button class="p" data-a="newInvoice">Nouvelle facture</button></div></div>${l.length ? h`<div class="card">${invoiceTable(l, true)}</div>` : h`<p class="muted">Aucune facture pour cette sélection.</p>`}`;
  },

  compta() {
    const rec = S.factures.filter(f => f.paiement && f.paiement.date.startsWith(year)).sort((a, b) => a.paiement.date.localeCompare(b.paiement.date) || a.seq - b.seq), dep = S.depenses.filter(d => d.date.startsWith(year)).sort((a, b) => b.date.localeCompare(a.date));
    const R = sum(rec, f => f.total), X = sum(dep, d => d.montant);
    return h`<div class="head"><h1>Comptabilité</h1><div class="row">${yearSelect()}<button data-a="csvRec">Livre des recettes (CSV)</button><button data-a="csvDep">Dépenses (CSV)</button><button class="p" data-a="newDep">Nouvelle dépense</button></div></div><div class="stack">
    <div class="kpis"><div class="card">Recettes<b>${eur(R)}</b></div><div class="card">Dépenses<b>${eur(X)}</b></div><div class="card">Solde<b>${eur(R - X)}</b></div></div>
    <div class="cols"><section class="card scroll"><h2>Par mois</h2><table><thead><tr><th>Mois</th><th class="num">Séances</th><th class="num">Recettes</th><th class="num">Dépenses</th></tr></thead><tbody>${Array.from({ length: 12 }, (_, i) => { const m = `${year}-${p2(i + 1)}`; return h`<tr><td>${long(m + '-01', { month: 'long' })}</td><td class="num">${S.seances.filter(s => s.date.startsWith(m)).length}</td><td class="num">${eur(sum(rec.filter(f => f.paiement.date.startsWith(m)), f => f.total))}</td><td class="num">${eur(sum(dep.filter(d => d.date.startsWith(m)), d => d.montant))}</td></tr>`; })}</tbody></table></section>
    <div class="stack">${forecast()}<section class="card"><h2>Recettes par mode de paiement</h2><table><tbody>${MODES.map(m => h`<tr><td>${m}</td><td class="num">${eur(sum(rec.filter(f => f.paiement.mode === m), f => f.total))}</td></tr>`)}</tbody></table></section>
    <section class="card scroll"><h2>Dépenses</h2>${dep.length ? h`<table><tbody>${dep.map(d => h`<tr><td>${fr(d.date)}</td><td>${d.libelle}<br><span class="small muted">${d.categorie}</span></td><td class="num">${eur(d.montant)}</td><td><button class="d" data-a="delDep" data-id="${d.id}">Supprimer</button></td></tr>`)}</tbody></table>` : h`<p class="muted">Aucune dépense.</p>`}</section></div></div></div>`;
  },

  reglages() {
    const s = { ...S.settings, id: '-' }, i = (f, l, t) => inp('settings', s, f, l, t);
    return h`<div class="head"><h1>Réglages</h1></div><div class="stack"><section class="card"><h2>Sauvegarde automatique et deuxième ordinateur</h2>${demo ? h`<p class="muted">Indisponible dans la démonstration.</p>` : !canFolder() ? h`<p class="muted">Disponible seulement dans Chrome ou Edge sur ordinateur.</p>` : folder ? h`<p>Une copie chiffrée est enregistrée dans « ${folder.name} » chaque minute en cas de changement, et à chaque verrouillage. Les 30 derniers jours d'utilisation sont conservés.</p><label style="max-width:320px;margin-bottom:12px">Nom de cet ordinateur<input id="devname" value="${device.nom}" placeholder="Cabinet ou Domicile"></label><p class="muted">Pour changer d'ordinateur : cliquez sur « Verrouiller », attendez le message « La clé est à jour », éjectez la clé, puis branchez-la sur l'autre ordinateur avant d'y ouvrir le logiciel.</p><div class="row"><button data-a="pickFolder">Changer de dossier</button><button class="d" data-a="stopFolder">Arrêter</button></div>` : h`<p>Choisissez un dossier une seule fois, de préférence sur une clé USB ou un disque externe. Le logiciel y enregistre ensuite des copies chiffrées tout seul.</p><button class="p" data-a="pickFolder">Choisir le dossier</button>`}</section><section class="card"><h2>Sauvegarde manuelle</h2><p>Le fichier est chiffré avec votre mot de passe. Gardez-le sur un disque ou une clé USB. Il sert aussi à passer à un autre appareil.</p><p class="muted">${S.lastBackup ? `Dernière sauvegarde : ${fr(S.lastBackup)}` : 'Aucune sauvegarde.'}</p><div class="row"><button class="p" data-a="backup" ${demo ? new Raw('disabled') : ''}>Télécharger une sauvegarde</button><button data-a="csvPat">Exporter les patients (CSV, non chiffré)</button></div><p class="small muted" style="margin-top:10px">Pour restaurer : verrouillez le logiciel, puis « Restaurer une sauvegarde ».</p></section>
    <section class="card"><h2>Mes coordonnées (sur les factures)</h2><div class="grid">${i('nom', 'Nom, avec « EI » si entreprise individuelle')}${i('titre', 'Titre')}${i('adresse', 'Adresse')}${i('cp', 'Code postal')}${i('ville', 'Ville')}${i('tel', 'Téléphone')}${i('email', 'E-mail')}${i('siret', 'SIRET')}${i('rpps', 'N° RPPS / ADELI')}${i('tva', 'Mention de TVA')}${i('prefixe', 'Préfixe des numéros de facture')}${i('premier', 'Premier numéro de l\'année', 'number')}</div><p class="small muted" style="margin-top:10px">Prochaine facture : <span id="nextnum">${nextNumber().numero}</span></p></section>
    <section class="card"><h2>Prestations</h2><div class="stack">${S.types.map(t => h`<div class="row"><input aria-label="Nom" style="flex:3 1 200px;width:auto" value="${t.nom}" ${bind('types', t, 'nom')}><label style="flex:1 1 90px">Durée (min)<input type="number" min="5" value="${t.duree}" ${bind('types', t, 'duree')}></label><label style="flex:1 1 90px">Prix (€)<input inputmode="decimal" value="${plain(t.prix)}" ${bind('types', t, 'prix')}></label><button class="d" data-a="delType" data-id="${t.id}">Supprimer</button></div>`)}<button data-a="addType">Ajouter une prestation</button></div></section>
    <section class="card"><h2>Trames de séance</h2><p class="muted">Textes prêts à compléter, à insérer en un clic pendant une séance.</p>${S.trames.map(t => h`<details style="margin-bottom:10px"><summary>${t.nom}</summary><div class="grid" style="margin:10px 0">${inp('trames', t, 'nom', 'Nom')}${TFIELDS.map(([k, l]) => area('trames', t, k, l))}</div><button class="d" data-a="delTrame" data-id="${t.id}">Supprimer la trame</button></details>`)}<button data-a="addTrame">Ajouter une trame</button></section>
    <section class="card"><h2>Revenu net et avis</h2><div class="grid">${i('cotis', 'Cotisations sociales (% des recettes)')}${i('impot', 'Impôt (% des recettes)')}${i('objectif', 'Objectif net par mois (€)')}${i('avis', 'Lien pour laisser un avis (https://…)', 'url')}</div><p class="small muted" style="margin-top:8px">Vos taux figurent sur votre compte Urssaf, ou demandez-les à votre comptable. Le lien d'avis est ajouté à l'e-mail de facture ; laissez-le vide pour ne rien demander.</p></section>
    <section class="card"><h2>Agenda et rappels</h2><div class="grid">${i('debut', 'Début de journée (heure)', 'number')}${i('fin', 'Fin de journée (heure)', 'number')}${i('verrou', 'Verrouillage et fin de session après (minutes)', 'number')}<label class="full">Message de rappel<textarea ${bind('settings', s, 'sms')}>${s.sms}</textarea></label></div><p class="small muted" style="margin-top:8px">Mots remplacés automatiquement : {prenom}, {date}, {heure}, {praticien}.</p></section>
    ${!demo && h`<section class="card"><h2>Changer le mot de passe</h2><form data-f="changePw" class="grid"><label>Mot de passe actuel<input type="password" name="old" autocomplete="current-password" required></label><label>Nouveau<input type="password" name="a" autocomplete="new-password" required></label><label>Confirmer<input type="password" name="b" autocomplete="new-password" required></label><div class="full"><div id="err" role="alert"></div><button>Changer</button></div></form></section>`}</div>`;
  }
};
const yearSelect = () => { const ys = new Set([today().slice(0, 4), year, ...S.factures.map(f => f.annee), ...S.depenses.map(d => d.date.slice(0, 4))]); return h`<select data-a="year" aria-label="Année" style="width:auto">${opts([...ys].sort().reverse(), year)}</select>`; };
function patientList() {
  const words = norm(q).split(/\s+/).filter(Boolean), digits = q.replace(/\D/g, '');
  const l = sorted().filter(p => { const t = norm(`${p.nom} ${p.prenom} ${p.email}`); return words.every(w => t.includes(w)) || (digits.length > 3 && (p.tel || '').replace(/\D/g, '').includes(digits)); });
  if (!l.length) return h`<p class="muted">${S.patients.length ? 'Aucun patient ne correspond.' : 'Aucun patient. Ajoutez-en un, ou importez votre fichier Milou ou Doctolib au format CSV.'}</p>`;
  const lastS = new Map(); S.seances.forEach(s => { if (s.date > (lastS.get(s.patientId) || '')) lastS.set(s.patientId, s.date); });
  return h`<div class="card scroll"><table><thead><tr><th>Patient</th><th>Âge</th><th>Téléphone</th><th>Dernière séance</th></tr></thead><tbody>${l.slice(0, 200).map(p => h`<tr><td><a href="#patient/${p.id}">${name(p)}</a></td><td>${age(p.naissance)}</td><td>${p.tel}</td><td>${fr(lastS.get(p.id))}</td></tr>`)}</tbody></table></div><p class="small muted" style="margin-top:8px">${l.length} patient(s)${l.length > 200 ? ', les 200 premiers sont affichés' : ''}</p>`;
}
const invoiceTable = (l) => h`<div class="scroll"><table><thead><tr><th>Numéro</th><th>Date</th><th>Patient</th><th class="num">Montant</th><th>État</th><th></th></tr></thead><tbody>${l.map(f => h`<tr><td>${f.numero}</td><td>${fr(f.date)}</td><td>${f.client.nom}</td><td class="num">${eur(f.total)}</td><td>${tagF(f)}</td><td><div class="row">${f.type === 'facture' && !f.annulee && !f.paiement && h`<button data-a="pay" data-id="${f.id}">Encaisser</button><button data-a="remind" data-id="${f.id}">Relancer</button>`}<button data-a="printInvoice" data-id="${f.id}">PDF</button>${f.type === 'facture' && !f.annulee && h`<button class="d" data-a="cancelInvoice" data-id="${f.id}">Annuler</button>`}</div></td></tr>`)}</tbody></table></div>`;
function messageLinks(p, subject, text, hide) {
  if (!p || !(p.tel || p.email)) return hide ? '' : h`<span class="muted small">Pas de coordonnées</span>`;
  const t = encodeURIComponent(text);
  return h`<span class="row">${p.tel && h`<a class="btn" href="sms:${p.tel.replace(/[^\d+]/g, '')}?&body=${t}">SMS</a>`}${p.email && h`<a class="btn" href="mailto:${encodeURIComponent(p.email)}?subject=${encodeURIComponent(subject)}&body=${t}">E-mail</a>`}</span>`;
}
function smsLink(r) {
  const p = by('patients', r.patientId); if (!p) return '';
  const v = { prenom: p.prenom, date: long(r.date), heure: r.heure.replace(':', 'h'), praticien: S.settings.nom };
  return messageLinks(p, 'Rappel de votre rendez-vous', S.settings.sms.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m));
}
const webLink = u => /^https:\/\/\S+$/.test(u.trim()) ? u.trim() : '';
function invoiceMail(f) {
  const p = by('patients', f.patientId), a = webLink(S.settings.avis);
  return `Bonjour ${p ? p.prenom : ''},\n\nVeuillez trouver ci-joint votre facture n° ${f.numero} d'un montant de ${eur(f.total)}.${a ? `\n\nSi vous le souhaitez, vous pouvez laisser un avis ici : ${a}` : ''}\n\nBien à vous,\n${f.emetteur.nom}`;
}
const pct = v => { const n = parseFloat(String(v).replace(',', '.')); return n >= 0 && n <= 100 ? n / 100 : 0; };
function forecast() {
  const s = S.settings, m = today().slice(0, 7), c = pct(s.cotis), t = pct(s.impot), goal = cents(s.objectif);
  if (!c) return h`<section class="card"><h2>Ce qu'il vous reste vraiment</h2><p class="muted">Indiquez vos taux de cotisations et d'impôt dans les <a href="#reglages">réglages</a> pour estimer votre revenu net.</p></section>`;
  const R = sum(S.factures.filter(f => f.paiement && f.paiement.date.startsWith(m)), f => f.total), X = sum(S.depenses.filter(d => d.date.startsWith(m)), d => d.montant), keep = 1 - c - t, price = S.types[0].prix;
  const line = (l, v) => h`<tr><td>${l}</td><td class="num">${eur(Math.round(v) + 0)}</td></tr>`, need = goal > 0 && keep > 0 && price > 0 ? Math.ceil((goal + X) / keep / price) : 0;
  return h`<section class="card"><h2>Ce qu'il vous reste vraiment, ${long(today(), { month: 'long' })}</h2><table><tbody>${line('Encaissé', R)}${line('Cotisations à mettre de côté', -R * c)}${line('Impôt à mettre de côté', -R * t)}${line('Dépenses', -X)}</tbody><tfoot>${line('Revenu net estimé', R * keep - X)}</tfoot></table>${need > 0 && h`<p style="margin-top:12px">Pour ${eur(goal)} nets ce mois-ci, il faut environ <b>${need} consultations</b> à ${eur(price)}.</p>`}<p class="small muted" style="margin-top:8px">Estimation avec vos taux appliqués aux recettes (logique micro-entreprise). Au régime réel, demandez à votre comptable.</p></section>`;
}

const ICONS = {
  accueil: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', agenda: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', patients: 'M12 11a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.5-7 8-7s8 3 8 7',
  factures: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', compta: 'M5 20V11M12 20V4M19 20v-6', reglages: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3'
};
const icon = k => h`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[k]}"/></svg>`;
function render() {
  if (!S) return;
  const [r, ...a] = route(), pg = Object.hasOwn(P, r) ? r : 'accueil', cur = { patient: 'patients', seance: 'patients' }[pg] || pg;
  $('#app').className = 'shell';
  $('#app').innerHTML = out(h`<nav id="side" aria-label="Menu"><strong>Mon cabinet</strong>${[['accueil', 'Accueil'], ['agenda', 'Agenda'], ['patients', 'Patients'], ['factures', 'Factures'], ['compta', 'Compta'], ['reglages', 'Réglages']].map(([k, t]) => h`<a href="#${k}" ${k === cur ? new Raw('aria-current="page"') : ''}>${icon(k)}${t}</a>`)}<button data-a="lock">${icon('lock')}${demo ? 'Quitter' : 'Verrouiller'}</button></nav><div style="min-width:0"><div class="bar red" id="saveerr" role="alert" hidden></div><div id="fbar" role="alert">${folderBar()}</div>${demo && h`<div class="bar">Démonstration avec des patients fictifs. Rien n'est enregistré.</div>`}<main>${P[pg](...a)}</main></div>`);
}
let lastHash = '';
addEventListener('hashchange', () => { closeModal(); render(); if (lastHash !== location.hash) scrollTo(0, 0); lastHash = location.hash; });
let wasMode = agendaMode();
addEventListener('resize', () => { if (S && agendaMode() !== wasMode) { wasMode = agendaMode(); if (route()[0] === 'agenda') render(); } });

/* ───── Formulaires (boîtes de dialogue) ───── */
const patientPick = id => h`<label class="full">Patient<input name="patient" list="pl" autocomplete="off" value="${id ? label(by('patients', id)) : ''}" placeholder="Tapez un nom"><datalist id="pl">${sorted().map(p => h`<option value="${label(p)}"></option>`)}</datalist></label>`;
const findPatient = t => S.patients.find(p => label(p) === t) || (l => l.length === 1 ? l[0] : null)(S.patients.filter(p => t.trim() && norm(name(p)) === norm(t)));
function rdvForm(r) {
  const ty = S.types.find(t => t.id === r.typeId) || S.types[0];
  modal(h`<h2>${r.id ? 'Rendez-vous' : 'Nouveau rendez-vous'}</h2><form data-f="rdv" data-id="${r.id}"><div class="grid">${patientPick(r.patientId)}
    ${!r.id && h`<details class="full"><summary>Nouveau patient</summary><div class="grid" style="margin-top:10px"><label>Nom<input name="nom"></label><label>Prénom<input name="prenom"></label><label>Téléphone<input name="tel" type="tel"></label></div></details>`}
    <label>Date<input type="date" name="date" value="${r.date}" required></label><label>Heure<input type="time" name="heure" value="${r.heure}" required></label><label>Prestation<select name="typeId" data-a="rdvType">${opts(S.types.map(t => [t.id, t.nom]), r.typeId)}</select></label><label>Durée (min)<input type="number" name="duree" min="5" max="1440" value="${r.duree || ty && ty.duree || 45}" required></label>
    ${r.id && h`<label>État<select name="statut">${opts(Object.entries(STATUTS), r.statut)}</select></label>`}<label class="full">Note, ou motif d'indisponibilité si aucun patient<input name="titre" value="${r.titre}"></label></div><div id="err" role="alert"></div>
    ${r.id && r.patientId && by('patients', r.patientId) && h`<div class="row" style="margin-top:14px"><button type="button" data-a="startSeance" data-id="${r.id}">${S.seances.some(s => s.rdvId === r.id) ? 'Ouvrir la séance' : 'Commencer la séance'}</button><a class="btn" href="#patient/${r.patientId}">Dossier</a>${smsLink(r)}</div>`}
    <div class="acts">${r.id && h`<button type="button" class="d" data-a="delRdv" data-id="${r.id}" style="margin-right:auto">Supprimer</button>`}<button type="button" data-a="close">Fermer</button><button class="p">Enregistrer</button></div></form>`);
}
function invoiceForm(pid, sid) {
  const miss = ['nom', 'adresse', 'ville', 'siret'].filter(k => !String(S.settings[k] || '').trim());
  if (miss.length) return modal(h`<h2>Complétez vos coordonnées</h2><p>Une facture doit porter votre nom, votre adresse et votre SIRET. Renseignez-les une fois dans les réglages.</p><div class="acts"><button data-a="close">Fermer</button><a class="btn" href="#reglages">Ouvrir les réglages</a></div>`);
  const s = sid && by('seances', sid), t = s && by('types', s.typeId) || S.types[0];
  modal(h`<h2>Facture ${nextNumber().numero}</h2><form data-f="invoice" data-s="${sid}"><div class="grid">${patientPick(pid)}<label>Prestation<select name="typeId" data-a="invType">${opts(S.types.map(x => [x.id, x.nom]), t && t.id)}</select></label><label>Date de la séance<input type="date" name="acte" value="${s ? s.date : today()}" required></label><label class="full">Désignation<input name="libelle" value="${t ? act(t) : 'Séance d\'ostéopathie'}" required></label><label>Montant (€)<input name="montant" inputmode="decimal" value="${t ? plain(t.prix) : ''}" required></label><label>Règlement<select name="mode">${opts([...MODES, ['', 'Pas encore réglée']], MODES[0])}</select></label></div><p class="small muted" style="margin-top:12px">Une facture émise ne se modifie plus. En cas d'erreur, elle s'annule par un avoir.</p><div id="err" role="alert"></div><div class="acts"><button type="button" data-a="close">Fermer</button><button class="p">Émettre la facture</button></div></form>`);
}

const F = {
  async create(d) {
    const e = checkNew(d); if (e) return fail(e);
    const raw = rnd(32), code = newCode(), v = { pw: await wrap(raw, d.a), rec: await wrap(raw, code) }, k = await aes(raw), st = initial();
    const enc = await encrypt(k, pack(st)); await write(kv => { kv.put(v, 'vault'); kv.put(enc, 'state'); kv.put(!!d.stay, 'stay'); });
    stayPref = !!d.stay;
    vault = v; key = k; pending = st; lockScreen('code', { code });
  },
  async codeOk() { S = pending; pending = null; stay = stayPref; go('reglages'); enter(); await saveSession(); },
  async unlock(d, f) {
    let k; try { k = await aes(await unwrap(vault.pw, d.a)); } catch { return fail('Mot de passe incorrect.'); }
    S = migrate(unpack(await decrypt(k, await get('kv', 'state')))); key = k; changed = await get('kv', 'unsynced') !== false; lockNote = null; enter();
    if ('stay' in d || f) { stay = stayPref = !!d.stay; await write(kv => kv.put(stay, 'stay')); await saveSession(); }
    await startFolder();
  },
  async recover(d) {
    const e = checkNew(d); if (e) return fail(e);
    let raw; try { raw = await unwrap(vault.rec, cleanCode(d.code)); } catch { return fail('Code de secours incorrect.'); }
    const v = { ...vault, pw: await wrap(raw, d.a) }; await write(kv => kv.put(v, 'vault')); vault = v; await F.unlock(d);
  },
  async changePw(d) {
    const e = checkNew(d); if (e) return fail(e);
    let raw; try { raw = await unwrap(vault.pw, d.old); } catch { return fail('Mot de passe actuel incorrect.'); }
    const v = { ...vault, pw: await wrap(raw, d.a) }; await write(kv => kv.put(v, 'vault')); vault = v; render(); touch();
    tell('Mot de passe changé', 'Vos anciennes sauvegardes s\'ouvrent toujours avec l\'ancien mot de passe. Faites-en une nouvelle dès maintenant.');
  },
  async restore(d) {
    const b = await readBackup(d.file, d.a), keep = await get('kv', 'folder');
    await write((kv, fl) => { kv.clear(); fl.clear(); kv.put(b.vault, 'vault'); kv.put(b.state, 'state'); if (keep) kv.put(keep, 'folder'); kv.put(device, 'device'); kv.put(b.sync ? b.sync.ver : null, 'seen'); kv.put(true, 'unsynced'); b.files.forEach(([id, e]) => fl.put(e, id)); });
    vault = b.vault; key = b.k; S = migrate(b.data); seen = b.sync ? b.sync.ver : null; changed = true; lockNote = null; go('accueil'); enter(); await startFolder();
  },
  patient(d) {
    const dup = S.patients.find(p => norm(p.nom) === norm(d.nom) && norm(p.prenom) === norm(d.prenom) && (p.naissance || '') === d.naissance);
    if (dup) return fail('Ce patient existe déjà.');
    const p = newPatient({ nom: d.nom.trim(), prenom: d.prenom.trim(), naissance: d.naissance, tel: d.tel.trim(), email: d.email.trim() }); touch(); closeModal(); go(`patient/${p.id}/fiche`);
  },
  rdv(d, f) {
    let p = null; const id = f.dataset.id;
    if (d.nom && d.nom.trim()) p = { nom: d.nom.trim(), prenom: d.prenom.trim(), tel: d.tel.trim() };
    else if (d.patient.trim()) { p = findPatient(d.patient); if (!p) return fail('Patient introuvable. Choisissez-le dans la liste ou ouvrez « Nouveau patient ».'); }
    const s = mins(d.heure), e = s + +d.duree, clash = (d.statut || 'prevu') !== 'annule' && S.rdvs.find(r => r.id !== id && r.date === d.date && r.statut !== 'annule' && mins(r.heure) < e && mins(r.heure) + r.duree > s);
    if (clash && f.dataset.ok !== d.date + d.heure + d.duree) { f.dataset.ok = d.date + d.heure + d.duree; return fail(`Ce créneau chevauche le rendez-vous de ${clash.heure}. Enregistrez à nouveau pour confirmer.`); }
    if (p && !p.id) p = newPatient(p);
    const o = { date: d.date, heure: d.heure, duree: +d.duree, typeId: d.typeId, titre: d.titre, patientId: p ? p.id : null, statut: d.statut || 'prevu' };
    if (id) Object.assign(by('rdvs', id), o); else S.rdvs.push({ id: uid(), ...o });
    day = d.date; touch(); closeModal(); render();
  },
  invoice(d, f) {
    const p = findPatient(d.patient), m = cents(d.montant);
    if (!p) return fail('Choisissez un patient dans la liste.');
    if (!(m > 0)) return fail('Montant invalide.');
    const s = S.settings, adr = [p.adresse, [p.cp, p.ville].filter(Boolean).join(' ')].filter(Boolean).join('\n');
    const inv = { id: uid(), type: 'facture', ...nextNumber(), date: today(), acte: d.acte, patientId: p.id, seanceId: f.dataset.s || null, client: { nom: name(p), adresse: adr }, libelle: d.libelle.trim(), total: m, paiement: d.mode ? { mode: d.mode, date: today() } : null,
      emetteur: Object.fromEntries(['nom', 'titre', 'adresse', 'cp', 'ville', 'tel', 'email', 'siret', 'rpps', 'tva'].map(k => [k, s[k]])) };
    S.factures.push(inv); year = inv.annee; touch(); render();
    modal(h`<h2>Facture ${inv.numero} émise</h2><p>${inv.client.nom}, ${eur(inv.total)}</p>${p.email && h`<p class="small muted">Pour l'envoyer : enregistrez d'abord le PDF, puis ouvrez l'e-mail et joignez-le vous-même.</p>`}<div class="acts"><button data-a="close">Fermer</button><button class="p" data-a="printInvoice" data-id="${inv.id}">Imprimer ou enregistrer en PDF</button>${p.email && messageLinks({ email: p.email }, `Votre facture ${inv.numero}`, invoiceMail(inv))}</div>`);
  },
  pay(d, f) { by('factures', f.dataset.id).paiement = { mode: d.mode, date: d.date }; touch(); closeModal(); render(); },
  cancel(d, f) {
    const o = by('factures', f.dataset.id); if (o.annulee) return;
    const a = { ...o, id: uid(), type: 'avoir', ...nextNumber(), date: today(), ref: o.numero, total: -o.total, paiement: o.paiement ? { mode: d.mode, date: today() } : null };
    S.factures.push(a); o.annulee = a.numero; touch(); closeModal(); render();
  },
  depense(d) { const m = cents(d.montant); if (!(m > 0)) return fail('Montant invalide.'); S.depenses.push({ id: uid(), date: d.date, libelle: d.libelle, categorie: d.categorie, mode: d.mode, montant: m }); year = d.date.slice(0, 4); touch(); closeModal(); render(); },
  letter(d) { const s = S.settings; return printDoc(d.titre, h`<div class="r">${sender(s)}<div>${s.ville}, le ${long(today(), { day: 'numeric', month: 'long', year: 'numeric' })}</div></div><h1>${d.titre}</h1><p class="pre" style="margin-top:20pt">${d.texte}</p><p class="foot" style="text-align:right">${s.nom}<br>${s.titre}</p>`); },
  csvMap(d) {
    let n = 0, skip = 0; const seen = new Set(S.patients.map(p => [norm(p.nom), norm(p.prenom), p.naissance || ''].join('|')));
    if (d.nom === '') return fail('Indiquez au moins la colonne du nom.');
    for (const r of csvRows.slice(1)) {
      const o = {}; for (const [k] of FIELDS) if (d[k] !== '') o[k] = (r[+d[k]] || '').trim();
      if (!o.nom) { skip++; continue; }
      if (o.naissance) { const v = toDate(o.naissance), ok = !!v; if (!ok) o.notes = [o.notes, `Date de naissance à vérifier : ${o.naissance}`].filter(Boolean).join('\n'); o.naissance = ok ? v : ''; }
      if (o.sexe) o.sexe = /^(f|mme|mlle|w)/i.test(o.sexe) ? 'F' : /^(m|h)/i.test(o.sexe) ? 'M' : '';
      const k = [norm(o.nom), norm(o.prenom), o.naissance || ''].join('|'); if (seen.has(k)) { skip++; continue; }
      seen.add(k); newPatient(o); n++;
    }
    csvRows = null; touch(); render(); tell('Import terminé', `${n} patient(s) ajouté(s), ${skip} ligne(s) ignorée(s) (déjà présentes ou sans nom).`);
  }
};
F.rdvMap = d => {
  if (d.date === '' || d.nom === '') return fail('Indiquez au moins les colonnes de la date et du nom.');
  const l = []; let bad = 0;
  for (const r of csvRows.slice(1)) {
    const g = k => d[k] === '' ? '' : (r[+d[k]] || '').trim(), date = toDate(g('date')), m = (d.heure === '' ? g('date').replace(/^\S+/, '') : g('heure')).match(/(\d{1,2})\s*[:hH]\s*(\d{2})?/);
    if (!date || !m || +m[1] > 23 || !g('nom')) { bad++; continue; }
    l.push({ date, heure: `${p2(m[1])}:${m[2] || '00'}`, duree: Math.min(1440, parseInt(g('duree')) || 45), annule: /annul|cancel/i.test(g('statut')), g });
  }
  if (!l.length) return fail('Aucune ligne utilisable : vérifiez les colonnes de date et d\'heure.');
  for (const r of l) {
    const nom = r.g('nom'), prenom = r.g('prenom'), nais = toDate(r.g('naissance'));
    r.titre = `${nom} ${prenom}`.trim();
    if (prenom) { // homonymes : la date de naissance départage, sinon on ne choisit pas à la place du praticien
      const c = S.patients.filter(p => norm(p.nom) === norm(nom) && norm(p.prenom) === norm(prenom) && (!nais || !p.naissance || p.naissance === nais));
      if (c.length === 1) r.patient = c[0]; else if (!c.length && !r.annule) { r.patient = newPatient({ nom, prenom, naissance: nais, tel: r.g('tel'), email: r.g('email') }); touch(); }
    }
    r.ext = ['csv', r.date, r.heure, norm(r.titre)].join('|');
  }
  csvRows = null; importRdvs(l); if (bad) $('#dlg p').append(` ${bad} ligne(s) sans date, heure ou nom ont été ignorées.`);
};
let pending = null, csvRows = null;
const FIELDS = [['nom', 'Nom', /^(nom|last ?name|nom de famille|nom.*(usage|patient))/], ['prenom', 'Prénom', /^(prenom|first ?name)/], ['naissance', 'Date de naissance', /naissance|birth|^ddn/], ['sexe', 'Sexe', /sexe|genre|civilite|gender/], ['tel', 'Téléphone', /portable|mobile|tel|phone/], ['email', 'E-mail', /mail|courriel/], ['adresse', 'Adresse', /^(adresse(?!.*mail)|rue|address)/], ['cp', 'Code postal', /postal|^cp|zip/], ['ville', 'Ville', /ville|city|commune/], ['profession', 'Profession', /profession|metier/], ['medecin', 'Médecin traitant', /medecin/], ['antecedents', 'Antécédents', /antecedent/], ['notes', 'Notes', /note|remarque|commentaire/]];
function parseCsv(t) {
  t = t.replace(/^\ufeff/, ''); const first = t.split(/\r?\n/, 1)[0], sep = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0], rows = []; let r = [], c = '', quoted = false;
  for (let i = 0; i < t.length; i++) { const x = t[i];
    if (quoted) { if (x === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else quoted = false; } else c += x; }
    else if (x === '"' && !c) quoted = true; else if (x === sep) { r.push(c); c = ''; } else if (x === '\n') { r.push(c); rows.push(r); r = []; c = ''; } else if (x !== '\r') c += x; }
  if (c || r.length) { r.push(c); rows.push(r); }
  return rows.filter(r => r.some(x => x.trim()));
}

/* ───── Actions (data-a) ───── */
const A = {
  close: closeModal, yes() { const f = onYes; onYes = null; closeModal(); return f && f(); }, lock, lockHome,
  demo() { demo = true; S = demoData(); go('accueil'); enter(); },
  async pickFolder() {
    let d; try { d = await window.showDirectoryPicker({ id: 'sauvegardes', mode: 'readwrite' }); } catch (x) { if (x.name === 'AbortError') return; throw x; }
    await write(kv => kv.put(d, 'folder')); folder = d; setFolder('ok'); await autoBackup(true);
    const upd = $('#dlg').open; if (!upd) render(); // la version de la clé vient d'être reprise : garder ce message
    if (folderState === 'ok' && !upd) tell('Sauvegarde automatique activée', `Une sauvegarde chiffrée est enregistrée dans « ${d.name} ».`);
  },
  async resumeFolder() { await startFolder(); },
  showForeign: () => tell('Dossier d\'un autre espace', 'Pour partager vos données entre deux ordinateurs, le second doit partir des données du premier : verrouillez le logiciel, cliquez sur « Restaurer une sauvegarde » et choisissez « transfert.cabinet » sur la clé. Cela remplace les données de cet ordinateur. Sinon, choisissez un autre dossier dans Réglages.'),
  showDiverge() { modal(h`<h2>Quelle version garder ?</h2><p>La clé a été modifiée ${where(other)}, alors que cet ordinateur avait aussi des modifications pas encore enregistrées sur la clé. Les deux ne peuvent pas être fusionnées.</p><p>La version écartée est conservée sur la clé, dans un fichier « ecarte-… » que vous pourrez restaurer.</p><div id="err" role="alert"></div><div class="acts"><button data-a="close">Plus tard</button><button data-a="keepMine">Garder cet ordinateur</button><button data-a="takeKey">Reprendre la clé</button></div>`); },
  async keepMine() {
    const f = await transferFile(), { head } = await readHead(f); await put(spare(), f);
    seen = head.sync.ver; other = null; changed = true; await write(kv => { kv.put(seen, 'seen'); kv.put(true, 'unsynced'); }); setFolder('ok'); await autoBackup(true);
    if (folderState === 'ok') tell('Version de cet ordinateur gardée', 'La clé est à jour. L\'autre version est conservée à côté.');
  },
  async takeKey() {
    await flush(); if (dirty) throw new Error('Enregistrement local impossible.'); await put(spare(), await makeBackup());
    const f = await transferFile(), { head, pos } = await readHead(f), b = await readBody(f, head, pos, key); await adopt(b); setFolder('ok');
  },
  stopFolder() { ask('Arrêter la sauvegarde automatique ?', 'Les fichiers déjà créés sont conservés.', 'Arrêter', async () => { await write(kv => kv.delete('folder')); folder = null; setFolder(''); render(); }); },
  importRdv() { modal(h`<h2>Importer les rendez-vous Doctolib</h2><p>Choisissez le fichier exporté depuis Doctolib (.ics ou .csv). Vous pouvez refaire un import plus tard : les rendez-vous déjà présents ne sont pas ajoutés en double.</p><input type="file" accept=".ics,.csv,.txt,text/calendar,text/csv" data-a="rdvFile" aria-label="Fichier de rendez-vous"><div id="err" role="alert"></div><div class="acts"><button data-a="close">Fermer</button></div>`); },
  restoreScreen: () => lockScreen('restore'), recoverScreen: () => lockScreen('recover'),
  async backup() { const b = await makeBackup(); download(b, `sauvegarde-${today()}.cabinet`); S.lastBackup = today(); touch(); render(); },
  move(e) { day = addDays(day, +e.dataset.n); render(); }, toToday() { day = today(); render(); },
  slot(e, ev) { const m = Math.max(0, Math.floor((ev.clientY - e.getBoundingClientRect().top) / 15) * 15) + e.dataset.h * 60; rdvForm({ date: e.dataset.d, heure: hm(Math.min(m, 1425)) }); },
  newRdv(e) { rdvForm({ date: route()[0] === 'agenda' ? day : today(), heure: p2(Math.min(23, Math.max(new Date().getHours() + 1, +S.settings.debut))) + ':00', patientId: e.dataset.p }); },
  editRdv(e) { rdvForm(by('rdvs', e.dataset.id)); },
  delRdv(e) { const id = e.dataset.id; ask('Supprimer ce rendez-vous ?', 'Pour garder une trace, choisissez plutôt l\'état « Annulé ».', 'Supprimer', () => { S.rdvs = S.rdvs.filter(r => r.id !== id); touch(); render(); }); },
  startSeance(e) { const r = by('rdvs', e.dataset.id), s = S.seances.find(s => s.rdvId === r.id) || addSeance(r.patientId, { rdvId: r.id, date: r.date, typeId: r.typeId }); r.statut = 'honore'; touch(); closeModal(); go(`seance/${s.id}`); },
  newSeance(e) { const s = addSeance(e.dataset.p, {}); touch(); go(`seance/${s.id}`); },
  delSeance(e) { const s = by('seances', e.dataset.id); ask('Supprimer cette séance ?', 'Son contenu sera définitivement effacé. Les factures sont conservées.', 'Supprimer', () => { S.seances = S.seances.filter(x => x !== s); touch(); go(`patient/${s.patientId}`); }); },
  ptype(e) { pointType = e.dataset.t; render(); },
  addPoint(e, ev) { const b = e.getBoundingClientRect(), s = by('seances', e.dataset.id); (s.points ||= []).push({ x: Math.round((ev.clientX - b.left) / b.width * 290), y: Math.round((ev.clientY - b.top) / b.height * 315), t: pointType }); touch(); e.parentElement.innerHTML = out(bodySvg(s, true)); },
  delPoint(e) { const svg = e.closest('svg'), s = by('seances', svg.dataset.id); s.points.splice(+e.dataset.i, 1); touch(); svg.parentElement.innerHTML = out(bodySvg(s, true)); },
  newPatient() { modal(h`<h2>Nouveau patient</h2><form data-f="patient"><div class="grid"><label>Nom<input name="nom" required></label><label>Prénom<input name="prenom" required></label><label>Date de naissance<input type="date" name="naissance"></label><label>Téléphone<input type="tel" name="tel"></label><label>E-mail<input type="email" name="email"></label></div><div id="err" role="alert"></div><div class="acts"><button type="button" data-a="close">Fermer</button><button class="p">Créer le dossier</button></div></form>`); },
  delPatient(e) { const id = e.dataset.id; ask(`Supprimer le dossier de ${name(by('patients', id))} ?`, 'Fiche, séances, rendez-vous et pièces jointes seront définitivement effacés. Vérifiez la durée de conservation applicable avant de supprimer. Les factures déjà émises sont conservées.', 'Supprimer définitivement', async () => {
    const fs = S.files.filter(f => f.patientId === id); S.patients = S.patients.filter(p => p.id !== id); for (const c of ['seances', 'rdvs', 'files']) S[c] = S[c].filter(x => x.patientId !== id);
    touch(); await flush(); if (!demo && !dirty) await write((kv, fl) => fs.forEach(f => fl.delete(f.id))); go('patients'); }); },
  newInvoice(e) { invoiceForm(e.dataset.p, e.dataset.s || ''); },
  printInvoice(e) { return printInvoice(by('factures', e.dataset.id)); },
  pay(e) { const f = by('factures', e.dataset.id); modal(h`<h2>Encaisser la facture ${f.numero}</h2><p>${f.client.nom}, ${eur(f.total)}</p><form data-f="pay" data-id="${f.id}"><div class="grid"><label>Mode<select name="mode">${opts(MODES)}</select></label><label>Date<input type="date" name="date" value="${today()}" max="${today()}" required></label></div><div class="acts"><button type="button" data-a="close">Fermer</button><button class="p">Enregistrer le paiement</button></div></form>`); },
  remind(e) {
    const f = by('factures', e.dataset.id), p = by('patients', f.patientId), t = `Bonjour ${p ? p.prenom : ''},\n\nSauf erreur de ma part, la facture n° ${f.numero} du ${fr(f.date)}, d'un montant de ${eur(f.total)}, reste à régler. Si le paiement a déjà été fait, merci de ne pas tenir compte de ce message.\n\nBien à vous,\n${S.settings.nom}`;
    modal(h`<h2>Relancer pour la facture ${f.numero}</h2><p style="white-space:pre-wrap">${t}</p><div class="acts"><button data-a="close">Fermer</button>${messageLinks(p, `Facture ${f.numero} à régler`, t)}</div>`);
  },
  useTrame() {
    const t = by('trames', $('#trame').value), s = by('seances', route()[1]); if (!t || !s) return;
    for (const [k] of TFIELDS) if (t[k] && !(s[k] || '').includes(t[k])) s[k] = [s[k], t[k]].filter(Boolean).join('\n\n');
    touch(); render();
  },
  addTrame() { S.trames.push({ id: uid(), nom: 'Nouvelle trame', anamnese: '', tests: '', traitement: '', conseils: '' }); touch(); render(); },
  delTrame(e) { const t = by('trames', e.dataset.id); ask('Supprimer cette trame ?', t.nom, 'Supprimer', () => { S.trames = S.trames.filter(x => x !== t); touch(); render(); }); },
  cancelInvoice(e) { const f = by('factures', e.dataset.id); modal(h`<h2>Annuler la facture ${f.numero} ?</h2><p>Un avoir de ${eur(-f.total)} sera émis. La facture reste visible, comme la comptabilité l'exige.</p><form data-f="cancel" data-id="${f.id}">${f.paiement && h`<label>Remboursement par<select name="mode">${opts(MODES, f.paiement.mode)}</select></label>`}<div class="acts"><button type="button" data-a="close">Retour</button><button class="d">Émettre l'avoir</button></div></form>`); },
  newDep() { modal(h`<h2>Nouvelle dépense</h2><form data-f="depense"><div class="grid"><label>Date<input type="date" name="date" value="${today()}" required></label><label>Montant (€)<input name="montant" inputmode="decimal" required></label><label class="full">Libellé<input name="libelle" required></label><label>Catégorie<select name="categorie">${opts(['Loyer et charges', 'Matériel', 'Déplacements', 'Assurances', 'Cotisations sociales', 'Formation', 'Logiciels et télécom', 'Banque', 'Autre'])}</select></label><label>Mode<select name="mode">${opts([...MODES, 'Prélèvement'])}</select></label></div><div id="err" role="alert"></div><div class="acts"><button type="button" data-a="close">Fermer</button><button class="p">Enregistrer</button></div></form>`); },
  delDep(e) { const id = e.dataset.id, d = by('depenses', id); ask('Supprimer cette dépense ?', `${d.libelle}, ${eur(d.montant)}`, 'Supprimer', () => { S.depenses = S.depenses.filter(x => x.id !== id); touch(); render(); }); },
  csvRec() { const l = S.factures.filter(f => f.paiement && f.paiement.date.startsWith(year)).sort((a, b) => a.paiement.date.localeCompare(b.paiement.date) || a.seq - b.seq); csv([['Date encaissement', 'N° pièce', 'Client', 'Nature', 'Mode', 'Montant'], ...l.map(f => [fr(f.paiement.date), f.numero, f.client.nom, f.libelle, f.paiement.mode, plain(f.total)])], `recettes-${year}.csv`); },
  csvDep() { csv([['Date', 'Libellé', 'Catégorie', 'Mode', 'Montant'], ...S.depenses.filter(d => d.date.startsWith(year)).sort((a, b) => a.date.localeCompare(b.date)).map(d => [fr(d.date), d.libelle, d.categorie, d.mode, plain(d.montant)])], `depenses-${year}.csv`); },
  csvPat() { ask('Exporter sans chiffrement ?', 'Ce fichier sera lisible par toute personne y ayant accès. Supprimez-le après usage.', 'Exporter', () => csv([FIELDS.map(f => f[1]), ...sorted().map(p => FIELDS.map(([k]) => k === 'naissance' ? fr(p[k]) : p[k]))], `patients-${today()}.csv`)); },
  importCsv() { modal(h`<h2>Importer des patients</h2><p>Exportez votre patientèle depuis Milou, Doctolib ou Excel au format CSV, puis choisissez le fichier. La première ligne doit contenir le nom des colonnes.</p><input type="file" accept=".csv,.txt,text/csv" data-a="csvFile" aria-label="Fichier CSV"><div id="err" role="alert"></div><div class="acts"><button data-a="close">Fermer</button></div>`); },
  addType() { S.types.push({ id: uid(), nom: 'Nouvelle prestation', duree: 45, prix: 6500 }); touch(); render(); },
  delType(e) { if (S.types.length < 2) return tell('Impossible', 'Gardez au moins une prestation.'); S.types = S.types.filter(t => t.id !== e.dataset.id); touch(); render(); },
  letter(e) {
    const p = by('patients', e.dataset.id), s = S.seances.filter(s => s.patientId === p.id).sort((a, b) => b.date.localeCompare(a.date))[0], med = e.dataset.k === 'medecin', d = s ? fr(s.date) : '[date]', ne = p.naissance ? ` (date de naissance : ${fr(p.naissance)})` : '';
    const t = med ? `Docteur${p.medecin ? ' ' + p.medecin.replace(/^(dr\.?|docteur)\s+/i, '') : ''},\n\nJ'ai reçu ${p.prenom} ${p.nom}${ne} en consultation le ${d}${s && s.motif ? `, pour le motif suivant : ${s.motif}` : ''}.\n\n${s && s.tests ? `À l'examen : ${s.tests}\n\n` : ''}${s && s.traitement ? `Prise en charge : ${s.traitement}\n\n` : ''}Je vous adresse ce courrier afin de recueillir votre avis.\n\nBien confraternellement,` : `Je soussigné(e) ${S.settings.nom}, ${S.settings.titre}, atteste avoir reçu ${p.prenom} ${p.nom}${ne} en consultation le ${d}.\n\nAttestation établie à la demande de l'intéressé(e) pour faire valoir ce que de droit.`;
    modal(h`<h2>${med ? 'Courrier au médecin' : 'Attestation de présence'}</h2><form data-f="letter"><input type="hidden" name="titre" value="${med ? 'Courrier au médecin traitant' : 'Attestation de présence'}"><label>Texte, modifiable avant impression<textarea name="texte" style="min-height:280px">${t}</textarea></label>${med && h`<p class="small muted">Assurez-vous que le patient est d'accord avant de transmettre ce courrier.</p>`}<div class="acts"><button type="button" data-a="close">Fermer</button><button class="p">Imprimer ou enregistrer en PDF</button></div></form>`);
  },
  printFile(e) {
    const p = by('patients', e.dataset.id), L = { naissance: 'Naissance', tel: 'Téléphone', email: 'E-mail', adresse: 'Adresse', cp: 'Code postal', ville: 'Ville', profession: 'Profession', sport: 'Sport', medecin: 'Médecin', representant: 'Représentant légal', alerte: 'Alerte', antecedents: 'Antécédents', chirurgies: 'Chirurgies', traumas: 'Traumatismes', traitements: 'Traitements, allergies', grossesse: 'Grossesse, naissance', notes: 'Notes' }, M = { motif: 'Motif', evaAvant: 'Douleur avant (/10)', evaApres: 'Douleur après (/10)', anamnese: 'Anamnèse', tests: 'Examen', traitement: 'Traitement', conseils: 'Conseils', suivi: 'Suivi' };
    const ln = (o, m) => Object.entries(m).filter(([k]) => o[k]).map(([k, t]) => h`<p class="pre"><b>${t} :</b> ${k === 'naissance' ? fr(o[k]) : o[k]}</p>`);
    return printDoc(`Dossier ${name(p)}`, h`<h1>${name(p)}</h1><p>Dossier édité le ${fr(today())} par ${S.settings.nom}</p>${ln(p, L)}${S.seances.filter(s => s.patientId === p.id).sort((a, b) => a.date.localeCompare(b.date)).map(s => h`<section><h2>Séance du ${fr(s.date)}</h2>${ln(s, M)}${s.points && s.points.length ? bodySvg(s) : ''}</section>`)}`);
  },
  async openFile(e) {
    const f = by('files', e.dataset.id); if (demo) return;
    const r = await get('files', f.id); if (!r) return tell('Fichier introuvable', 'Cette pièce jointe n\'est plus présente sur cet appareil.');
    const b = new Blob([await decrypt(key, r)], { type: f.type });
    if (/^image\/(jpeg|png|webp|gif)$/.test(f.type)) { const u = URL.createObjectURL(b); modal(h`<h2>${f.nom}</h2><img src="${u}" alt="${f.nom}" style="max-width:100%"><div class="acts"><button class="p" data-a="close">Fermer</button></div>`); $('#dlg').addEventListener('close', () => URL.revokeObjectURL(u), { once: true }); }
    else download(b, f.nom);
  },
  delFile(e) { const f = by('files', e.dataset.id); ask('Supprimer cette pièce jointe ?', f.nom, 'Supprimer', async () => { S.files = S.files.filter(x => x !== f); touch(); await flush(); if (!demo && !dirty) await write((kv, fl) => fl.delete(f.id)); render(); }); }
};
const spare = () => `ecarte-${today()}-${hm(new Date().getHours() * 60 + new Date().getMinutes()).replace(':', 'h')}-${uid().slice(0, 4)}.cabinet`;
const addSeance = (patientId, o) => { const s = { id: uid(), patientId, date: today(), typeId: S.types[0].id, motif: '', evaAvant: '', evaApres: '', anamnese: '', tests: '', traitement: '', conseils: '', suivi: '', points: [], ...o }; S.seances.push(s); return s; };

/* ───── Actions sur changement de valeur ───── */
const C = {
  pickDay(e) { if (e.value) { day = e.value; render(); } }, year(e) { year = e.value; render(); }, fFilter(e) { fFilter = e.value; render(); },
  rdvType(e) { const t = by('types', e.value); if (t) e.form.duree.value = t.duree; },
  invType(e) { const t = by('types', e.value); if (t) { e.form.montant.value = plain(t.prix); e.form.libelle.value = act(t); } },
  async addFile(e) {
    if (demo) return tell('Démonstration', 'Les pièces jointes ne sont pas enregistrées dans la démonstration.');
    const big = [];
    for (const f of [...e.files]) {
      if (f.size > 20 * 1048576) { big.push(f.name); continue; }
      const id = uid(), enc = await encrypt(key, await f.arrayBuffer()); await write((kv, fl) => fl.put(enc, id));
      S.files.push({ id, patientId: e.dataset.id, nom: f.name, type: f.type, taille: f.size, date: today() }); touch();
    }
    await flush(); render(); if (big.length) tell('Fichier trop lourd', `${big.join(', ')} dépasse 20 Mo.`);
  },
  async csvFile(e) {
    csvRows = parseCsv(await readText(e.files[0])); if (csvRows.length < 2) return fail('Aucune ligne trouvée. Vérifiez que le fichier est bien au format CSV.');
    csvForm(FIELDS, 'csvMap');
  },
  async rdvFile(e) {
    const t = await readText(e.files[0]);
    if (/BEGIN:VCALENDAR/i.test(t)) { const l = parseIcs(t); return l.length ? importRdvs(l) : fail('Aucun rendez-vous trouvé dans ce fichier.'); }
    csvRows = parseCsv(t); if (csvRows.length < 2) return fail('Aucune ligne trouvée. Choisissez un fichier .ics ou .csv.');
    csvForm(RFIELDS, 'rdvMap');
  }
};

const guard = async (fn, ...a) => { try { await fn(...a); } catch (x) { console.error(x); if ($('#err')) fail(x.message || String(x)); else tell('Une erreur est survenue', x.message || String(x)); } };
document.addEventListener('click', e => { const t = e.target.closest('[data-a]'); if (t && Object.hasOwn(A, t.dataset.a) && !t.disabled) guard(A[t.dataset.a], t, e); });
document.addEventListener('change', e => { const a = e.target.dataset.a; if (a && Object.hasOwn(C, a)) guard(C[a], e.target); });
document.addEventListener('submit', async e => {
  const f = e.target; if (!f.dataset.f) return; e.preventDefault(); if (f.dataset.busy) return; f.dataset.busy = 1;
  fail(''); const b = [...f.querySelectorAll('button')]; b.forEach(x => { x.disabled = true; });
  await guard(F[f.dataset.f], Object.fromEntries(new FormData(f)), f); delete f.dataset.busy; b.forEach(x => { x.disabled = false; });
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'devname') { device.nom = t.value.trim().slice(0, 40); write(kv => kv.put(device, 'device')); return; }
  if (t.id === 'q') { q = t.value; $('#plist').innerHTML = out(patientList()); return; }
  if (!t.dataset.b || !S) return;
  const [c, id, f] = t.dataset.b.split(':'), o = c === 'settings' ? S.settings : by(c, id); let v = t.value;
  if (t.type === 'number') { v = +v; if (t.value === '' || !Number.isInteger(v) || v < (f === 'debut' ? 0 : 1) || (f === 'debut' && v > 23) || (f === 'fin' && v > 24)) return; }
  if (f === 'prix') { v = cents(v); if (isNaN(v)) return; }
  if (c === 'seances' && f === 'date' && !v) return;
  o[f] = v; touch(); const n = $('#nextnum'); if (n) n.textContent = nextNumber().numero;
});

/* ───── Données fictives ───── */
function demoData() {
  const s = initial(), t = today(); S = s; s.settings.siret = '000 000 000 00000'; s.settings.rpps = '00000000000'; Object.assign(s.settings, { cotis: '25', impot: '5', objectif: '2500' });
  const ps = [['Exemple', 'Camille', '1988-04-12', 'Enseignement', 'Lombalgies récidivantes', ''], ['Modèle', 'Hugo', '1995-09-30', 'Développement web', 'Entorse cheville droite 2019', ''], ['Fictif', 'Jeanne', '1956-01-22', 'Retraite', 'Prothèse de hanche gauche 2021', 'Ostéoporose : pas de technique structurelle'], ['Essai', 'Léo', addDays(t, -75), '', '', '']]
    .map(([nom, prenom, naissance, profession, antecedents, alerte], i) => newPatient({ nom, prenom, naissance, profession, antecedents, alerte, tel: `06 00 00 00 0${i + 1}`, ville: 'Bordeaux', cp: '33000' }));
  ps[1].rappel = t;
  [['09:30', 0], ['11:00', 1], ['15:00', 2]].forEach(([heure, i]) => s.rdvs.push({ id: uid(), date: t, heure, duree: 45, typeId: s.types[0].id, patientId: ps[i].id, titre: '', statut: 'prevu' }));
  s.rdvs.push({ id: uid(), date: addDays(t, 1), heure: '10:00', duree: 45, typeId: s.types[1].id, patientId: ps[3].id, titre: '', statut: 'prevu' }, { id: uid(), date: t, heure: '12:30', duree: 60, typeId: s.types[0].id, patientId: null, titre: 'Déjeuner', statut: 'prevu' });
  const se = addSeance(ps[0].id, { date: addDays(t, -21), motif: 'Douleur lombaire basse droite', evaAvant: '7', evaApres: '3', anamnese: 'Apparue après un déménagement.', tests: 'Restriction L5-S1 à droite.', traitement: 'Travail du bassin et de la charnière lombo-sacrée.', conseils: 'Marche quotidienne, éviter le port de charges 48 h.', points: [{ x: 226, y: 142, t: 'douleur' }, { x: 220, y: 128, t: 'restriction' }] });
  const em = Object.fromEntries(['nom', 'titre', 'adresse', 'cp', 'ville', 'tel', 'email', 'siret', 'rpps', 'tva'].map(k => [k, s.settings[k]]));
  [[0, 'Carte bancaire'], [2, null]].forEach(([i, mode]) => s.factures.push({ id: uid(), type: 'facture', ...nextNumber(), date: t, acte: se.date, patientId: ps[i].id, seanceId: i ? null : se.id, client: { nom: name(ps[i]), adresse: '33000 Bordeaux' }, libelle: act(s.types[0]), total: 6500, paiement: mode && { mode, date: t }, emetteur: em }));
  return s;
}

/* ───── Démarrage ───── */
(async () => {
  try {
    if (!crypto.subtle) throw 0;
    if (navigator.locks) { // un seul onglet à la fois, sinon l'un écraserait l'autre
      const mine = await new Promise((ok, no) => navigator.locks.request('cabinet-osteo', { ifAvailable: true }, l => { ok(!!l); return l && new Promise(() => {}); }).catch(no));
      if (!mine) return lockScreen('blocked');
    }
    db = await openDb(); vault = await get('kv', 'vault') || null; await loadDevice(); stayPref = await get('kv', 'stay') === true;
  } catch { db = null; }
  if (!vault || !await resumeSession()) lockHome();
  if (location.protocol.startsWith('http') && 'serviceWorker' in navigator && db) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
