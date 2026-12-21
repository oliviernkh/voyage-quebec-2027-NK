# Voyage Québec – Été 2027

Carnet de voyage en ligne (Vercel) : une présentation visuelle du tableau de bord tenu à jour chaque semaine par la tâche planifiée « Suivi Voyage Québec 2027 ».

Le dépôt est public : le tableau de bord n'y figure **que chiffré** (`content/dashboard.enc.json`, AES-256-GCM, clé dérivée du mot de passe par PBKDF2-SHA256, 600 000 itérations). Le navigateur le déchiffre et le met en forme localement après saisie du mot de passe.

## Mise à jour (faite par la tâche planifiée)

```bash
MOT_DE_PASSE='…' node scripts/chiffrer.mjs /chemin/vers/index.html   # HTML de l'artefact
git add content/dashboard.enc.json && git commit -m "Mise à jour du carnet" && git push
```

Puis redéploiement Vercel (projet voyage-quebec-2027-nk) depuis la branche poussée.

Le script refuse un fichier qui ne contient pas les repères attendus (`id="maj"`, `id="veille-vols"`, `var PLANNING`, `var CHECKLIST`). Ne jamais ajouter de fichier en clair au dépôt.
