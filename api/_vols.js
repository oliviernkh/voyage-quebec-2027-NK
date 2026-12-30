// Vols réels via Google Flights (SerpApi, clé SERPAPI_KEY) : 2 recherches aller simple par question (aller puis retour).
const MODELE_EXTRAIT = process.env.MISTRAL_MODEL_PETIT || 'mistral-small-latest';

// 1) Un petit modèle dit si la question demande des vols, et lesquels.
export async function demandeVols(historique, appelMistral) {
  const consigne = `Aujourd'hui : ${new Date().toISOString().slice(0, 10)}. Si le dernier message demande des vols (horaires, liste, prix) entre deux villes à des dates précises, réponds par le JSON {"vols":{"depart":"code IATA d'aéroport ou de ville (ex. CDG, PAR)","arrivee":"code IATA (ex. YUL, YQB)","aller":"AAAA-MM-JJ","retour":"AAAA-MM-JJ ou null","adultes":2,"enfants":3,"direct":true}} ; adultes et enfants : reprends ceux de la conversation, sinon 2 adultes et 3 enfants (la famille du carnet) ; direct : true si l'utilisateur demande des vols directs ou sans escale. Sinon, ou si le dernier message demande seulement de mettre en forme, résumer ou exporter en PDF une réponse déjà donnée, réponds {"vols":null}.`;
  const texte = await appelMistral(MODELE_EXTRAIT, [{ role: 'system', content: consigne }, ...historique.slice(-4)]);
  try {
    const v = JSON.parse(texte).vols;
    const iata = x => typeof x === 'string' && /^[A-Z]{3}$/.test(x.trim().toUpperCase()) ? x.trim().toUpperCase() : null;
    const date = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null;
    if (!v || !iata(v.depart) || !iata(v.arrivee) || !date(v.aller)) return null;
    const n = (x, d) => Math.max(0, Math.min(9, parseInt(x, 10) || d));
    return { depart: iata(v.depart), arrivee: iata(v.arrivee), aller: date(v.aller), retour: date(v.retour), adultes: Math.max(1, n(v.adultes, 1)), enfants: n(v.enfants, 0), direct: !!v.direct };
  } catch { return null; }
}

// 2) Recherche Google Flights pour un trajet aller simple.
async function unSens(de, vers, date, q) {
  const p = new URLSearchParams({ engine: 'google_flights', type: '2', departure_id: de, arrival_id: vers, outbound_date: date,
    adults: String(q.adultes), children: String(q.enfants), currency: 'EUR', hl: 'fr', gl: 'fr', api_key: process.env.SERPAPI_KEY });
  if (q.direct) p.set('stops', '1');
  const r = await fetch('https://serpapi.com/search.json?' + p, { signal: AbortSignal.timeout(30000) }).catch(() => null);
  if (!r || !r.ok) return { erreur: r ? 'HTTP ' + r.status : 'pas de réponse' };
  return resumer(await r.json());
}

// Garde l'essentiel de chaque itinéraire : vols (compagnie, numéro, heures), durée, escales, prix total pour tous les passagers.
export function resumer(j) {
  if (j.error) return { erreur: String(j.error).slice(0, 200) };
  const tout = [...(j.best_flights || []), ...(j.other_flights || [])];
  return {
    itineraires: tout.slice(0, 25).map(it => ({
      vols: (it.flights || []).map(f => ({ compagnie: f.airline, numero: f.flight_number, de: f.departure_airport?.id, depart: f.departure_airport?.time,
        vers: f.arrival_airport?.id, arrivee: f.arrival_airport?.time, duree_min: f.duration, avion: f.airplane })),
      escales: (it.layovers || []).length, duree_totale_min: it.total_duration, prix_eur_total: it.price ?? 'non affiché'
    }))
  };
}

export async function chercherVols(q) {
  const [aller, retour] = await Promise.all([unSens(q.depart, q.arrivee, q.aller, q), q.retour ? unSens(q.arrivee, q.depart, q.retour, q) : null]);
  return { source: 'Google Flights (via SerpApi), relevé le ' + new Date().toISOString().slice(0, 10), demande: q, aller, retour,
    note: 'Prix en euros pour tous les passagers, en aller simple à chaque sens (un aller-retour acheté ensemble peut coûter moins cher). Google Flights couvre la plupart des compagnies mais pas forcément toutes.' };
}
