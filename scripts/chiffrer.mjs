// Chiffre le suivi Markdown pour publication.
// Usage : MOT_DE_PASSE='...' node scripts/chiffrer.mjs /chemin/vers/Suivi_Quebec_2027.md
// Produit content/suivi.enc.json (AES-256-GCM, clé dérivée par PBKDF2-SHA256).
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';

const src = process.argv[2];
const pwd = process.env.MOT_DE_PASSE;
if (!src || !pwd) {
  console.error("Usage : MOT_DE_PASSE='...' node scripts/chiffrer.mjs <fichier.md>");
  process.exit(1);
}
const ITER = 600000;
const enc = new TextEncoder();
const salt = crypto.getRandomValues(new Uint8Array(16));
const iv = crypto.getRandomValues(new Uint8Array(12));
const base = await crypto.subtle.importKey('raw', enc.encode(pwd), 'PBKDF2', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey(
  { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER },
  base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, readFileSync(src));
const b64 = (u) => Buffer.from(u).toString('base64');
const out = {
  v: 1, kdf: 'PBKDF2-SHA256', iter: ITER, alg: 'AES-256-GCM',
  salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(ct)),
  maj: statSync(src).mtime.toISOString()
};
writeFileSync(new URL('../content/suivi.enc.json', import.meta.url), JSON.stringify(out));
console.log('content/suivi.enc.json écrit (' + out.data.length + ' caractères chiffrés).');
