// Outils partagés des fonctions : contrôle d'accès, stockage des propositions, règles de modification.
import { timingSafeEqual, randomUUID, createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { get, head, put, BlobPreconditionFailedError, BlobNotFoundError } from '@vercel/blob';

const FICHIER = 'propositions.json';

export function egal(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function valideurs() {
  try { return JSON.parse(process.env.VALIDEURS || '[]'); } catch { return []; }
}

// Vérifie le mot de passe du site ; renvoie false et répond 401 sinon.
// Sans variable SITE_PASSWORD, le mot de passe est vérifié en déchiffrant le carnet publié :
// c'est le même mot de passe, et il n'a pas à être recopié dans Vercel.
const DEJA_VERIFIES = new Set();
async function dechiffreLeCarnet(mdp) {
  const empreinte = createHash('sha256').update(mdp).digest('hex');
  if (DEJA_VERIFIES.has(empreinte)) return true;
  try {
    const pack = JSON.parse(readFileSync(join(process.cwd(), 'content', 'dashboard.enc.json'), 'utf8'));
    const b64 = x => Buffer.from(x, 'base64');
    const base = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(mdp), 'PBKDF2', false, ['deriveKey']);
    const cle = await webcrypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(pack.salt), iterations: pack.iter },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(pack.iv) }, cle, b64(pack.data));
    DEJA_VERIFIES.add(empreinte);
    return true;
  } catch { return false; }
}

export async function autorise(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ erreur: 'Méthode non permise.' }); return false; }
  const mdp = String((req.body && req.body.motDePasse) || '').slice(0, 200);
  const ok = mdp && (process.env.SITE_PASSWORD ? egal(mdp, process.env.SITE_PASSWORD) : await dechiffreLeCarnet(mdp));
  if (!ok) {
    res.status(401).json({ erreur: 'Mot de passe du site incorrect.' });
    return false;
  }
  return true;
}

// STOCK_LOCAL (chemin de fichier) : stockage sur disque, pour les essais en local uniquement.
export async function lireStock() {
  if (process.env.STOCK_LOCAL) {
    const fs = await import('node:fs');
    if (!fs.existsSync(process.env.STOCK_LOCAL)) return { etag: null, donnees: { propositions: [] } };
    return { etag: 'local', donnees: JSON.parse(fs.readFileSync(process.env.STOCK_LOCAL, 'utf8')) };
  }
  // L'etag de lecture (get) peut différer de celui qu'attend put({ ifMatch }) : on prend celui de l'API, lu avant le contenu.
  let etag;
  try { etag = (await head(FICHIER)).etag; } catch (e) {
    if (e instanceof BlobNotFoundError) return { etag: null, donnees: { propositions: [] } };
    throw e;
  }
  const r = await get(FICHIER, { access: 'private', useCache: false });
  if (!r) return { etag: null, donnees: { propositions: [] } };
  if (r.blob.etag !== etag) console.log('etag get/head différents', r.blob.etag, etag);
  const texte = await new Response(r.stream).text();
  return { etag, donnees: JSON.parse(texte) };
}

// Lit, modifie et réécrit le fichier, en recommençant si quelqu'un a écrit entre-temps.
export async function modifierStock(fn) {
  for (let essai = 0; essai < 4; essai++) {
    const { etag, donnees } = await lireStock();
    const resultat = fn(donnees);
    if (process.env.STOCK_LOCAL) {
      (await import('node:fs')).writeFileSync(process.env.STOCK_LOCAL, JSON.stringify(donnees));
      return resultat;
    }
    const opts = { access: 'private', contentType: 'application/json', addRandomSuffix: false, cacheControlMaxAge: 60 };
    if (etag) opts.ifMatch = etag; else opts.allowOverwrite = true;
    try {
      await put(FICHIER, JSON.stringify(donnees), opts);
      return resultat;
    } catch (e) {
      if (!(e instanceof BlobPreconditionFailedError)) throw e;
    }
  }
  throw new Error('Écriture concurrente, réessayez.');
}

export const nouvelId = () => randomUUID();

// Champs modifiables par une proposition.
export const CHAMPS = {
  planning: ['dates', 'etape', 'hebergement', 'repas', 'note', 'nights'],
  checklist: ['label', 'detail', 'deadlineLabel', 'deadlineDate']
};
const CIBLES_AJOUT = ['checklist', 'vigilance', 'decision', 'pack', 'planning'];

// Coupe proprement (à la fin d'un mot, avec « … ») au-delà de n caractères.
const court = (v, n = 2000) => {
  const t = String(v == null ? '' : v).trim();
  if (t.length <= n) return t;
  const c = t.slice(0, n - 1), i = c.lastIndexOf(' ');
  return (i > n * 0.6 ? c.slice(0, i) : c).replace(/[\s,;:–-]+$/, '') + '…';
};

// Nettoie et vérifie la liste de changements ; ids = { planning: [...], checklist: [...] } connus.
export function nettoyerChangements(liste, ids) {
  const out = [];
  for (const c of Array.isArray(liste) ? liste.slice(0, 12) : []) {
    if (!c || typeof c !== 'object') continue;
    if (c.op === 'modifier' && CHAMPS[c.cible] && CHAMPS[c.cible].includes(c.champ)) {
      if (ids && ids[c.cible] && !ids[c.cible].includes(c.id)) continue;
      let valeur = court(c.valeur);
      if (c.champ === 'deadlineDate' && !/^\d{4}-\d{2}-\d{2}$/.test(valeur)) continue;
      if (c.champ === 'nights') { const n = parseInt(valeur, 10); if (!(n >= 1 && n <= 21)) continue; valeur = String(n); }
      out.push({ op: 'modifier', cible: c.cible, id: court(c.id, 80), champ: c.champ, valeur });
    } else if (c.op === 'supprimer' && (c.cible === 'checklist' || c.cible === 'planning')) {
      if (ids && ids[c.cible] && !ids[c.cible].includes(c.id)) continue;
      out.push({ op: 'supprimer', cible: c.cible, id: court(c.id, 80) });
    } else if (c.op === 'ajouter' && CIBLES_AJOUT.includes(c.cible) && c.item && typeof c.item === 'object') {
      const i = c.item, item = {};
      for (const k of ['cat', 'label', 'detail', 'deadlineLabel', 'deadlineDate', 'titre', 'texte', 'dates', 'etape', 'hebergement', 'repas', 'note', 'nights', 'apres']) {
        if (i[k] != null && i[k] !== '') item[k] = court(i[k]);
      }
      if (item.deadlineDate && !/^\d{4}-\d{2}-\d{2}$/.test(item.deadlineDate)) delete item.deadlineDate;
      const requis = { checklist: 'label', vigilance: 'texte', decision: 'texte', pack: 'label', planning: 'etape' }[c.cible];
      if (!item[requis]) continue;
      out.push({ op: 'ajouter', cible: c.cible, item });
    }
  }
  return out;
}
