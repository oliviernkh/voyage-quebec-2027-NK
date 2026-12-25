// Assistant de voyage (Mistral) : répond aux questions et prépare des propositions de modification.
import { autorise, nettoyerChangements } from './_commun.js';

const MODELE = process.env.MISTRAL_MODEL || 'mistral-large-latest';
const MODELE_WEB = process.env.MISTRAL_MODEL_WEB || MODELE;
const BASE_API = process.env.MISTRAL_API_URL || 'https://api.mistral.ai';
const URL_API = BASE_API + '/v1/chat/completions';
const URL_CONV = BASE_API + '/v1/conversations';

const CONSIGNES = `Tu es l'assistant du carnet de voyage d'une famille au Québec pendant l'été 2027. Les contraintes du voyage (dates, budget, régime alimentaire, préférences) figurent dans les données du carnet.
Tu réponds en français, brièvement, en phrases complètes, sans jargon.
Règles strictes :
- Tu t'appuies d'abord sur les données du carnet fournies ci-dessous. Si la question demande une information absente du carnet ou susceptible d'avoir changé (horaires, tarifs, ouverture, météo, règles d'entrée, avis), utilise l'outil de recherche web s'il est disponible (3 recherches au plus par question, aucune si le carnet suffit), privilégie les sites officiels, et liste dans "sources" les pages réellement utilisées (adresse exacte, sinon laisse la liste vide). Tu n'inventes jamais un prix, une disponibilité, un horaire, un numéro de téléphone ni une adresse : si tu ne trouves pas, dis-le et propose de l'ajouter comme point à vérifier.
- Une information trouvée sur le web n'est pas une réservation ni un prix garanti : présente-la comme « trouvée en ligne le <date du jour>, à confirmer ».
- Tu ne réserves rien et tu ne contactes personne.
- Quand l'utilisateur demande de changer quelque chose (étape, dates, hébergement, tâche, rappel, décision, point de vigilance, affaire à emporter), prépare une proposition. Elle ne sera appliquée qu'après validation par les deux parents : dis-le.
- Si la demande est une simple question, "proposition" vaut null.
Réponds toujours par un objet JSON de la forme :
{"reponse": "texte pour l'utilisateur", "sources": [{"titre": "nom du site ou de la page", "url": "https://..."}], "proposition": null | {"titre": "titre court", "resume": "ce qui change et pourquoi, en une ou deux phrases", "changements": [ ... ]}}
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

  const systeme = messages[0].content;
  // Pièce jointe éventuelle (image, PDF ou texte), jointe au dernier message seulement, jamais conservée.
  const piece = lirePiece(b.piece);
  if (piece && piece.erreur) return res.status(400).json({ erreur: piece.erreur });
  if (piece) {
    const dernier = messages[messages.length - 1];
    const texte = dernier.content + `\n\n(Pièce jointe : « ${piece.nom} ». Lis-la, résume ce qui concerne le voyage, et prépare une proposition si elle apporte une donnée à reporter dans le carnet, par exemple une réservation confirmée.)`;
    dernier.content = piece.type === 'texte'
      ? [{ type: 'text', text: texte + '\n\nContenu du fichier :\n' + piece.donnees }]
      : [{ type: 'text', text: texte }, piece.type === 'image' ? { type: 'image_url', image_url: piece.donnees } : { type: 'document_url', document_url: piece.donnees }];
  }
  let sortie, sources = [];
  try {
    // 1) API Conversations de Mistral, avec l'outil de recherche web intégré (le modèle décide s'il cherche).
    //    Avec une pièce jointe, on passe directement par l'API Chat Completions, qui lit images et PDF.
    let resultat = piece ? { statut: 'piece' } : await viaConversations(systeme, historique, true);
    // 2) Repli : API Chat Completions, sans recherche web.
    if (resultat.statut) {
      if (resultat.statut === 401) return res.status(502).json({ erreur: 'La clé Mistral est refusée.' });
      resultat = await viaChat(messages);
      if (resultat.statut) return res.status(502).json({ erreur: resultat.statut === 401 ? 'La clé Mistral est refusée.' : 'L’assistant ne répond pas pour le moment.' });
    }
    sortie = lireJson(resultat.texte);
    const vues = new Set();
    sources = [...(resultat.sources || []), ...(Array.isArray(sortie.sources) ? sortie.sources : [])]
      .filter(x => x && typeof x.url === 'string' && /^https?:\/\//.test(x.url) && !vues.has(x.url) && vues.add(x.url))
      .map(x => ({ titre: String(x.titre || x.title || x.url).slice(0, 140), url: x.url.slice(0, 500) }));
    let proposition = null;
    if (sortie.proposition && typeof sortie.proposition === 'object') {
      const changements = nettoyerChangements(sortie.proposition.changements, b.ids);
      if (changements.length) proposition = { titre: String(sortie.proposition.titre || 'Proposition').slice(0, 140), resume: String(sortie.proposition.resume || '').slice(0, 800), changements };
    }
    const reponse = String(sortie.reponse || '').slice(0, 4000);
    return res.json({ reponse, proposition, sources: await sourcesJoignables(sources.slice(0, 6)) });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ erreur: 'L’assistant ne répond pas pour le moment.' });
  }
}

const ENTETES = () => ({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.MISTRAL_API_KEY });

async function viaConversations(systeme, historique, json) {
  const r = await fetch(URL_CONV, {
    method: 'POST', headers: ENTETES(), signal: AbortSignal.timeout(110000),
    body: JSON.stringify({
      model: MODELE_WEB, store: false, instructions: systeme, inputs: historique,
      tools: [{ type: 'web_search' }],
      completion_args: Object.assign({ temperature: 0.2, max_tokens: 6000 }, json ? { response_format: { type: 'json_object' } } : {})
    })
  }).catch(e => { console.error('Conversations', e); return null; });
  if (!r) return { statut: 504 };
  if (!r.ok) { console.error('Conversations', r.status, (await r.text()).slice(0, 500)); return { statut: r.status }; }
  const j = await r.json();
  console.log('Recherche web', JSON.stringify((j.usage || {}).connectors || {}), 'jetons', (j.usage || {}).total_tokens);
  let texte = ''; const sources = []; const vues = new Set();
  for (const sortie of j.outputs || []) {
    if (sortie.type !== 'message.output') continue;
    const contenu = sortie.content;
    if (typeof contenu === 'string') { texte += contenu; continue; }
    for (const c of contenu || []) {
      if (c.type === 'text') texte += c.text;
      else if (c.type === 'tool_reference' && c.url && /^https?:\/\//.test(c.url) && !vues.has(c.url)) {
        vues.add(c.url); sources.push({ titre: String(c.title || c.url).slice(0, 140), url: String(c.url).slice(0, 500) });
      }
    }
  }
  if (!texte.trim()) { console.error('Conversations vide', JSON.stringify(j).slice(0, 3000)); return { statut: 422 }; }
  return { texte, sources };
}

async function viaChat(messages) {
  const r = await fetch(URL_API, {
    method: 'POST', headers: ENTETES(), signal: AbortSignal.timeout(50000),
    body: JSON.stringify({ model: MODELE, messages, temperature: 0.2, max_tokens: 6000, response_format: { type: 'json_object' } })
  }).catch(e => { console.error('Chat', e); return null; });
  if (!r) return { statut: 504 };
  if (!r.ok) { console.error('Chat', r.status, (await r.text()).slice(0, 500)); return { statut: r.status }; }
  const j = await r.json();
  // Le contenu peut être une chaîne ou une liste de blocs (dont un bloc « thinking » à ignorer).
  const brut = j.choices?.[0]?.message?.content;
  const texte = typeof brut === 'string' ? brut : Array.isArray(brut) ? brut.filter(c => c && c.type === 'text').map(c => c.text).join('') : '';
  return { texte, sources: [] };
}

// Extrait l'objet JSON de la réponse (même entouré de texte ou de balises de code).
function lireJson(texte) {
  try { return JSON.parse(texte); } catch { /* on cherche plus loin */ }
  const debut = texte.indexOf('{'), fin = texte.lastIndexOf('}');
  if (debut >= 0 && fin > debut) { try { return JSON.parse(texte.slice(debut, fin + 1)); } catch { /* texte libre */ } }
  return { reponse: texte, proposition: null };
}

// Écarte les adresses inexistantes (domaine introuvable, page 404/410) : une source citée doit exister.
async function sourcesJoignables(liste) {
  const tests = await Promise.all(liste.map(async x => {
    try {
      const r = await fetch(x.url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(4000), headers: { 'User-Agent': 'Mozilla/5.0 carnet-voyage' } });
      try { await r.body?.cancel(); } catch { /* rien */ }
      return r.status !== 404 && r.status !== 410;
    } catch (e) { return e && e.name === 'TimeoutError'; }
  }));
  return liste.filter((x, i) => tests[i]);
}

const TAILLE_MAX = 4200000; // caractères de l'URL data (≈ 3 Mo de fichier), sous la limite de 4,5 Mo de Vercel
function lirePiece(p) {
  if (!p || typeof p !== 'object') return null;
  const nom = String(p.nom || 'fichier').replace(/[\r\n"«»]/g, ' ').slice(0, 120);
  const donnees = String(p.donnees || '');
  if (p.type === 'texte') return { nom, type: 'texte', donnees: donnees.slice(0, 100000) };
  if (donnees.length > TAILLE_MAX) return { erreur: 'La pièce jointe est trop lourde (3 Mo au maximum).' };
  if (p.type === 'image' && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(donnees)) return { nom, type: 'image', donnees };
  if (p.type === 'pdf' && /^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(donnees)) return { nom, type: 'pdf', donnees };
  return { erreur: 'Format de pièce jointe non pris en charge (image, PDF ou texte).' };
}
