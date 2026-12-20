# Voyage Québec – Été 2027

Site statique de suivi de préparation du voyage, hébergé sur Vercel.

Le dépôt est public : le document de suivi n'y figure **que chiffré** (`content/suivi.enc.json`, AES-256-GCM, clé dérivée du mot de passe par PBKDF2-SHA256, 600 000 itérations). Le navigateur le déchiffre localement après saisie du mot de passe ; le mot de passe n'est stocké nulle part dans ce dépôt.

## Mettre à jour le suivi

```bash
MOT_DE_PASSE='…' node scripts/chiffrer.mjs /chemin/vers/Suivi_Quebec_2027.md
git add content/suivi.enc.json && git commit -m "Mise à jour du suivi" && git push
```

Ne jamais ajouter le fichier Markdown en clair au dépôt (`content/suivi.md` est ignoré par git).

## Fichiers

- `index.html`, `style.css`, `app.js` : page, compte à rebours, échéances (reprises du §2bis du suivi), écran de mot de passe.
- `vendor/marked.umd.js` : [marked](https://github.com/markedjs/marked) (licence MIT, `vendor/LICENSE`), conversion Markdown → HTML dans le navigateur.
- `scripts/chiffrer.mjs` : chiffrement du suivi (Node 18+).
