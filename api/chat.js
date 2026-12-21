// Assistant de voyage (Mistral) : répond aux questions et prépare des propositions de modification.
import { autorise, nettoyerChangements } from './_commun.js';

const MODELE = process.env.MISTRAL_MODEL || 'mistral-large-latest';
const URL_API = (process.env.MISTRAL_API_URL || 'https://api.mistral.ai') + '/v1/chat/completions';

const CONSIGNES = `Tu es l'assistant du carnet de voyage d'une famille au Québec pendant l'été 2027. Les contraintes du voyage (dates, budget, régime alimentaire, préférences) figurent dans les données du carnet.
Tu réponds en français, brièvement, en phrases complètes, sans jargon.
Règles strictes :
- Tu t'appuies UNIQUEMENT sur les données du carnet fournies ci-dessous. Tu n'inventes jamais un prix, une disponibilité, un horaire, un numéro de téléphone ni une adresse. Si une information manque, dis-le et propose de l'ajouter comme point à vérifier.
- Tu ne réserves rien et tu ne contactes personne.
- Quand l'utilisateur demande de changer quelque chose (étape, dates, hébergement, tâche, rappel, décision, point de vigilance, affaire à emporter), prépare une proposition. Elle ne sera appliquée qu'après validation par les deux parents : dis-le.
- Si la demande est une simple question, "proposition" vaut null.
Réponds toujours par un objet JSON de la forme :
{"reponse": "texte pour l'utilisateur", "proposition": null | {"titre": "titre court", "resume": "ce qui change et pourquoi, en une ou deux phrases", "changements": [ ... ]}}
Chaque changement est l'un de :
- {"op":"modifier","cible":"planning","id":"<id d'étape>","champ":"dates|etape|hebergement|repas|note|nights","valeur":"..."}
- {"op":"modifier","cible":"checklist","id":"<id de tâche>","champ":"label|detail|deadlineLabel|deadlineDate","valeur":"..."} (deadlineDate au format AAAA-MM-JJ)
- {"op":"supprimer","cible":"checklist"|"planning","id":"<id>"}
- {"op":"ajouter","cible":"checklist","item":{"cat":"<catégorie existante>","label":"...","detail":"...","deadlineDate":"AAAA-MM-JJ facultatif","deadlineLabel":"..."}}
- {"op":"ajouter","cible":"planning","item":{"etape":"...","dates":"...","nights":"2","hebergement":"...","repas":"...","note":"...","apres":"<id de l'étape après laquelle insérer>"}}
- {"op":"ajouter","cible":"vigilance","item":{"titre":"...","texte":"..."}}
- {"op":"ajouter","cible":"decision","item":{"texte":"..."}}
- {"op":"ajouter","cible":"pack","item":{"label":"..."}}
Utilise uniquement des id présents dans les données. Quand tu changes les dates d'une étape, ajoute TOUJOURS un changement "nights" pour cette étape si son nombre de nuits change (nombre entier). Vérifie que le total des nuits reste celui du carnet ou signale l'écart.`;

export default async function handler(req, res) {
  if (!(await autorise(req, res))) return;
  if (!process.env.MISTRAL_API_KEY) return res.status(503).json({ erreur: 'La clé Mistral n’est pas encore configurée dans Vercel.' });
  const b = req.body || {};
  const historique = (Array.isArray(b.messages) ? b.messages : []).slice(-12)
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map(m => ({ role: m.role, content: m.content.slice(0, 4000) }));
  if (!historique.length || historique[historique.length - 1].role !== 'user') return res.status(400).json({ erreur: 'Message vide.' });

  const contexte = JSON.stringify(b.carnet || {}).slice(0, 60000);
  const aPropos = b.aPropos ? `\nL'utilisateur commente cet élément du carnet : ${String(b.aPropos).slice(0, 600)}` : '';
  const messages = [{ role: 'system', content: CONSIGNES + `\nAujourd'hui : ${new Date().toISOString().slice(0, 10)}.\nDonnées du carnet (JSON) :\n${contexte}${aPropos}` }, ...historique];

  try {
    const r = await fetch(URL_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.MISTRAL_API_KEY },
      body: JSON.stringify({ model: MODELE, messages, temperature: 0.2, max_tokens: 6000, response_format: { type: 'json_object' } }),
      signal: AbortSignal.timeout(55000)
    });
    if (!r.ok) {
      console.error('Mistral', r.status, await r.text());
      return res.status(502).json({ erreur: r.status === 401 ? 'La clé Mistral est refusée.' : 'L’assistant ne répond pas pour le moment.' });
    }
    const j = await r.json();
    // Le contenu peut être une chaîne ou une liste de blocs (dont un bloc « thinking » à ignorer).
    const brut = j.choices?.[0]?.message?.content;
    const texte = typeof brut === 'string' ? brut
      : Array.isArray(brut) ? brut.filter(c => c && c.type === 'text').map(c => c.text).join('') : '';
    let sortie;
    try { sortie = JSON.parse(texte); } catch { sortie = { reponse: texte, proposition: null }; }
    let proposition = null;
    if (sortie.proposition && typeof sortie.proposition === 'object') {
      const changements = nettoyerChangements(sortie.proposition.changements, b.ids);
      if (changements.length) proposition = { titre: String(sortie.proposition.titre || 'Proposition').slice(0, 140), resume: String(sortie.proposition.resume || '').slice(0, 800), changements };
    }
    return res.json({ reponse: String(sortie.reponse || '').slice(0, 4000), proposition });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ erreur: 'L’assistant ne répond pas pour le moment.' });
  }
}
