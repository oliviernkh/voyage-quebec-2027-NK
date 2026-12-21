// Chiffre le tableau de bord (HTML de l'artefact) pour publication sur le site.
// Usage : MOT_DE_PASSE='...' node scripts/chiffrer.mjs <tableau-de-bord.html>
// Produit content/dashboard.enc.json (AES-256-GCM, clé dérivée par PBKDF2-SHA256).
import { readFileSync, writeFileSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';

const src = process.argv[2];
const pwd = process.env.MOT_DE_PASSE;
if (!src || !pwd) {
  console.error("Usage : MOT_DE_PASSE='...' node scripts/chiffrer.mjs <tableau-de-bord.html>");
  process.exit(1);
}
const html = readFileSync(src, 'utf8');
for (const marque of ['id="maj"', 'id="veille-vols"', 'var PLANNING', 'var CHECKLIST']) {
  if (!html.includes(marque)) {
    console.error('Fichier inattendu : repère ' + marque + ' absent. Rien n’a été écrit.');
    process.exit(2);
  }
}
const ITER = 600000;
const enc = new TextEncoder();
const salt = crypto.getRandomValues(new Uint8Array(16));
const iv = crypto.getRandomValues(new Uint8Array(12));
const base = await crypto.subtle.importKey('raw', enc.encode(pwd), 'PBKDF2', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey(
  { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER },
  base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(html));
const b64 = (u) => Buffer.from(u).toString('base64');
const out = { v: 2, kdf: 'PBKDF2-SHA256', iter: ITER, alg: 'AES-256-GCM', salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(ct)) };
writeFileSync(new URL('../content/dashboard.enc.json', import.meta.url), JSON.stringify(out));
console.log('content/dashboard.enc.json écrit.');
