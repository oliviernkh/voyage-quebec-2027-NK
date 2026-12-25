// Chiffre un fichier JSON de contenu complémentaire (ex. comparatif des vols) avec le mot de passe du carnet.
// Usage : MOT_DE_PASSE='...' node scripts/chiffrer-json.mjs <source.json> <nom>   → content/<nom>.enc.json
import { readFileSync, writeFileSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';

const [src, nom] = process.argv.slice(2);
const pwd = process.env.MOT_DE_PASSE;
if (!src || !nom || !pwd || !/^[a-z0-9-]+$/.test(nom)) {
  console.error("Usage : MOT_DE_PASSE='...' node scripts/chiffrer-json.mjs <source.json> <nom>");
  process.exit(1);
}
const texte = readFileSync(src, 'utf8');
JSON.parse(texte); // refuse un JSON invalide
const ITER = 600000, enc = new TextEncoder();
const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
const base = await crypto.subtle.importKey('raw', enc.encode(pwd), 'PBKDF2', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(texte));
const b64 = (u) => Buffer.from(u).toString('base64');
writeFileSync(new URL(`../content/${nom}.enc.json`, import.meta.url),
  JSON.stringify({ v: 2, kdf: 'PBKDF2-SHA256', iter: ITER, alg: 'AES-256-GCM', salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(ct)) }));
console.log(`content/${nom}.enc.json écrit.`);
