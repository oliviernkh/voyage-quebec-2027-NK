// Propositions de modification du voyage : création, liste, validation à deux, refus, intégration.
import { autorise, lireStock, modifierStock, valideurs, egal, nouvelId, nettoyerChangements } from './_commun.js';

function publique(p) {
  return { id: p.id, titre: p.titre, resume: p.resume, changements: p.changements, auteur: p.auteur, creeLe: p.creeLe,
    statut: p.statut, validations: p.validations, refusePar: p.refusePar || null, annulePar: p.annulePar || null, valideeLe: p.valideeLe || null, integreeLe: p.integreeLe || null };
}

export default async function handler(req, res) {
  if (!(await autorise(req, res))) return;
  const b = req.body || {};
  const vs = valideurs();
  try {
    if (b.action === 'lister') {
      const { donnees } = await lireStock();
      return res.json({ valideurs: vs.map(v => ({ id: v.id, nom: v.nom })), propositions: donnees.propositions.map(publique) });
    }

    if (b.action === 'creer') {
      const p = b.proposition || {};
      const changements = nettoyerChangements(p.changements, b.ids);
      if (!changements.length) return res.status(400).json({ erreur: 'La proposition ne contient aucun changement applicable.' });
      const prop = {
        id: nouvelId(), titre: String(p.titre || 'Proposition').slice(0, 140), resume: String(p.resume || '').slice(0, 800),
        changements, auteur: String(b.auteur || '').slice(0, 40), creeLe: new Date().toISOString(),
        statut: 'en_attente', validations: {}
      };
      await modifierStock(d => { d.propositions.push(prop); });
      return res.json({ proposition: publique(prop) });
    }

    if (b.action === 'valider' || b.action === 'refuser' || b.action === 'annuler') {
      const v = vs.find(x => x.id === b.qui);
      if (!v || !egal(b.code, v.code)) return res.status(403).json({ erreur: 'Code personnel incorrect.' });
      const prop = await modifierStock(d => {
        const p = d.propositions.find(x => x.id === b.id);
        if (!p || p.statut !== 'en_attente') return null;
        if (b.action === 'refuser') { p.statut = 'refusee'; p.refusePar = v.nom; return p; }
        if (b.action === 'annuler') { p.statut = 'annulee'; p.annulePar = v.nom; p.annuleeLe = new Date().toISOString(); return p; }
        p.validations[v.id] = new Date().toISOString();
        if (vs.every(x => p.validations[x.id])) { p.statut = 'validee'; p.valideeLe = new Date().toISOString(); }
        return p;
      });
      if (!prop) return res.status(409).json({ erreur: 'Cette proposition n’est plus en attente.' });
      return res.json({ proposition: publique(prop) });
    }

    // Utilisé par la tâche planifiée une fois la proposition reportée dans le tableau de bord.
    if (b.action === 'integrer') {
      const prop = await modifierStock(d => {
        const p = d.propositions.find(x => x.id === b.id);
        if (!p || p.statut !== 'validee') return null;
        p.statut = 'integree'; p.integreeLe = new Date().toISOString();
        return p;
      });
      if (!prop) return res.status(409).json({ erreur: 'Proposition introuvable ou non validée.' });
      return res.json({ proposition: publique(prop) });
    }

    return res.status(400).json({ erreur: 'Action inconnue.' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ erreur: 'Le stockage des propositions ne répond pas. Réessayez dans un instant.' });
  }
}
