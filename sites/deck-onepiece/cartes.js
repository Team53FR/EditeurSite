// ===== Le catalogue des cartes, et l'identification d'une carte =====
//
// Les fiches viennent d'optcgapi.com (base publique, sans clé, ouverte aux
// appels depuis le navigateur) : nom, couleur, coût, puissance, contre,
// familles, effet, rareté, image, cote. Les noms y sont en anglais.
//
// L'identification ne repose plus sur le seul code. Une photo de téléphone
// perd souvent un chiffre du code (« OP18-0?? »), mais l'OCR lit presque
// toujours d'autres indices : l'extension, la puissance, le nom, les
// familles. Croisés avec le catalogue de l'extension, ils désignent une carte
// — et le catalogue écarte tout code qui n'existe pas.

const API_CARTES = "https://optcgapi.com/api";
const DUREE_CACHE_CATALOGUE = 7 * 24 * 3600 * 1000;   // une semaine

// ----- Fiches -----

// Une fiche réduite à ce que le site affiche, avec des noms français.
function ficheDepuisApi(c) {
  return {
    code: c.card_set_id,
    imageId: c.card_image_id,
    nom: c.card_name || "",
    extension: c.set_id || "",
    nomExtension: c.set_name || "",
    couleur: c.card_color || "",
    type: c.card_type || "",
    cout: c.card_cost,
    puissance: c.card_power,
    contre: c.counter_amount,
    vie: c.life,
    attribut: c.attribute || "",
    familles: c.sub_types || "",
    effet: c.card_text || "",
    rarete: c.rarity || "",
    image: c.card_image || "",
    cote: typeof c.market_price === "number" ? c.market_price : null
  };
}

// Une même carte existe en plusieurs illustrations (variantes, parallèles) :
// elles partagent le code. On garde l'illustration de base — celle dont
// l'identifiant d'image EST le code — sinon la première rencontrée.
function fichesDeBase(liste) {
  const parCode = new Map();
  (liste || []).forEach((brute) => {
    const f = brute.code ? brute : ficheDepuisApi(brute);
    if (!f.code) return;
    const deja = parCode.get(f.code);
    if (!deja || (f.imageId === f.code && deja.imageId !== deja.code)) parCode.set(f.code, f);
  });
  return parCode;
}

// « OP18-044 » -> « OP-18 » ; « ST01-012 » -> « ST-01 ».
function extensionDuCode(code) {
  const m = /^([A-Z]{1,3})(\d{2})-\d{3}$/.exec(code || "");
  return m ? m[1] + "-" + m[2] : null;
}

// Les decks de démarrage (ST) ont leur propre adresse dans l'API.
function urlExtension(extension) {
  return API_CARTES + (extension.startsWith("ST-") ? "/decks/" : "/sets/") + extension + "/";
}

const _catalogues = new Map();   // extension -> Promise<Map(code -> fiche)>

function lireCache(cle) {
  try {
    const brut = localStorage.getItem(cle);
    if (!brut) return null;
    const v = JSON.parse(brut);
    if (!v || Date.now() - v.t > DUREE_CACHE_CATALOGUE) return null;
    return v.fiches;
  } catch (e) { return null; }
}

function ecrireCache(cle, fiches) {
  try { localStorage.setItem(cle, JSON.stringify({ t: Date.now(), fiches })); } catch (e) { /* stockage plein : tant pis */ }
}

// Le catalogue d'une extension, gardé une semaine dans le navigateur : on ne
// retélécharge pas 100 Ko à chaque scan.
function chargerExtension(extension) {
  if (!extension) return Promise.resolve(new Map());
  if (_catalogues.has(extension)) return _catalogues.get(extension);
  const cle = "dop_ext_" + extension;
  const enCache = lireCache(cle);
  const promesse = enCache
    ? Promise.resolve(fichesDeBase(enCache))
    : fetch(urlExtension(extension))
        .then((r) => { if (!r.ok) throw new Error("extension " + extension + " introuvable"); return r.json(); })
        .then((liste) => {
          const fiches = [...fichesDeBase(liste).values()];
          ecrireCache(cle, fiches);
          return fichesDeBase(fiches);
        })
        .catch(() => { _catalogues.delete(extension); return new Map(); });
  _catalogues.set(extension, promesse);
  return promesse;
}

async function ficheCarte(code) {
  const cat = await chargerExtension(extensionDuCode(code));
  return cat.get(code) || null;
}

// Les fiches de plusieurs cartes à la fois, extension par extension.
async function fichesPour(codes) {
  const extensions = [...new Set(codes.map(extensionDuCode).filter(Boolean))];
  const catalogues = await Promise.all(extensions.map(chargerExtension));
  const resultat = new Map();
  catalogues.forEach((cat) => cat.forEach((f, code) => { if (codes.includes(code)) resultat.set(code, f); }));
  return resultat;
}

// Tout le catalogue (boosters + decks de démarrage), pour chercher une carte
// par son nom. ~3 Mo : chargé seulement si l'on cherche par nom, une fois.
let _toutLeCatalogue = null;
function chargerToutLeCatalogue() {
  if (_toutLeCatalogue) return _toutLeCatalogue;
  _toutLeCatalogue = Promise.all([
    fetch(API_CARTES + "/allSetCards/").then((r) => r.json()).catch(() => []),
    fetch(API_CARTES + "/allSTCards/").then((r) => r.json()).catch(() => [])
  ]).then(([a, b]) => fichesDeBase(a.concat(b)));
  return _toutLeCatalogue;
}

// ----- Identification par indices (fonctions pures) -----

function normaliserTexte(t) {
  return String(t || "")
    .toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function distanceEdition(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prec = new Array(n + 1);
  for (let j = 0; j <= n; j++) prec[j] = j;
  for (let i = 1; i <= m; i++) {
    const cour = [i];
    for (let j = 1; j <= n; j++) {
      cour[j] = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prec = cour;
  }
  return prec[n];
}

function similarite(a, b) {
  const l = Math.max(a.length, b.length);
  return l ? 1 - distanceEdition(a, b) / l : 1;
}

// Ce que l'OCR a lu, rangé en indices exploitables.
function extraireIndices(textes) {
  const tout = (textes || []).filter(Boolean).join(" ");
  const codes = new Set();
  (textes || []).concat([tout]).forEach((t) => { const c = lireCode(t); if (c) codes.add(c); });

  // Extension seule (« OP18- » dont la fin s'est perdue) : les confusions de
  // chiffres de l'OCR sont corrigées comme pour un code complet.
  const extensions = new Set();
  codes.forEach((c) => extensions.add(extensionDuCode(c)));
  const motif = /(?<![A-Z])(OP|ST|EB|PRB)[ \t]*([0-9OIL|S])[ \t]*([0-9OIL|S])(?![0-9])/g;
  let m;
  const haut = tout.toUpperCase().replace(/(^|[^A-Z0-9])0P(?=\s*[0-9O])/g, "$1OP");
  while ((m = motif.exec(haut))) {
    const serie = corrigerCaracteres(m[2] + m[3]);
    if (/^\d{2}$/.test(serie)) extensions.add(m[1] + "-" + serie);
  }

  const mots = new Set();
  const nombres = new Set();
  normaliserTexte(tout).split(" ").forEach((w) => {
    if (/^\d+$/.test(w)) nombres.add(w);
    else if (w.length >= 4) mots.add(w);
  });
  return { codes: [...codes], extensions: [...extensions], mots: [...mots], nombres: [...nombres] };
}

// Meilleure ressemblance entre un mot de la fiche et les mots lus.
function meilleureRessemblance(mot, mots) {
  let meilleur = 0;
  for (const m of mots) {
    const s = similarite(mot, m);
    if (s > meilleur) meilleur = s;
    if (meilleur === 1) break;
  }
  return meilleur;
}

const motsSignificatifs = (texte) =>
  [...new Set(normaliserTexte(texte).split(" ").filter((w) => w.length >= 4))];

// Combien de cartes de l'extension portent chaque mot (nom et familles).
// Un mot rare désigne une carte ; un mot fréquent (« Miss » : 6 cartes
// d'OP-18, « Saint » : 7) ne désigne presque rien.
function frequencesDesMots(fiches) {
  const df = new Map();
  fiches.forEach((f) => {
    motsSignificatifs(f.nom + " " + f.familles).forEach((w) => df.set(w, (df.get(w) || 0) + 1));
  });
  return df;
}

// Points d'une carte du catalogue face aux indices lus.
function scorerCarte(fiche, indices, df) {
  const rarete = (w) => 1 / Math.max(1, (df && df.get(w)) || 1);
  let score = 0;
  if (indices.codes.includes(fiche.code)) score += 100;

  const numero = fiche.code.slice(-3);
  if (indices.nombres.includes(numero)) score += 4;

  if (fiche.puissance && Number(fiche.puissance) >= 1000 && indices.nombres.includes(String(fiche.puissance))) score += 2;

  // Le nom : chaque mot retrouvé, même mal lu ou traduit (« Catharina » sur
  // la carte française, « Katherina » dans la base anglaise), pondéré par sa
  // rareté dans l'extension.
  motsSignificatifs(fiche.nom).forEach((w) => {
    if (meilleureRessemblance(w, indices.mots) >= 0.75) score += 3 * rarete(w);
  });
  // Les familles (« Baroque Works ») : moins décisives, souvent partagées.
  motsSignificatifs(fiche.familles).forEach((w) => {
    if (meilleureRessemblance(w, indices.mots) >= 0.8) score += 1.5 * rarete(w);
  });
  return Math.round(score * 100) / 100;
}

// Le classement des cartes de l'extension face aux indices.
// Renvoie { fiche, score, certain, ecart, candidats } ou null.
//   certain   : la première se détache assez pour être retenue sans demander ;
//   candidats : les meilleures, à proposer au choix quand ce n'est pas certain.
function identifierParmi(fiches, indices) {
  const liste = fiches instanceof Map ? [...fiches.values()] : fiches;
  const df = frequencesDesMots(liste);
  const classement = [];
  liste.forEach((f) => {
    const s = scorerCarte(f, indices, df);
    if (s > 0) classement.push({ fiche: f, score: s });
  });
  if (!classement.length) return null;
  classement.sort((a, b) => b.score - a.score);
  const [premier, second] = classement;
  // Arrondi comme les scores : 5,68 − 2,68 donne 2,9999999 en virgule
  // flottante, et ferait basculer la décision d'un rien.
  const ecart = Math.round((premier.score - (second ? second.score : 0)) * 100) / 100;
  // Un code lu en entier ET présent au catalogue suffit. Sinon il faut au
  // moins deux indices concordants (score >= 5 : un nom rare + la puissance,
  // ou deux mots rares du nom) ET une avance nette sur la suivante. Un seul
  // mot ressemblant peut être une coïncidence : « Catharina » ressemble autant
  // à « Katherina » qu'à « Catarina Devon ».
  const certain = premier.score >= 100 || (premier.score >= 5 && ecart >= 3);
  // À proposer : seulement les cartes qui ont au moins un indice propre (un
  // mot rare du nom, le numéro) — la puissance seule (2 points) est partagée
  // par trop de cartes pour mériter d'être montrée.
  const candidats = classement.filter((c) => c.score >= 3).slice(0, 3).map((c) => c.fiche);
  return { fiche: premier.fiche, score: premier.score, certain, ecart, candidats };
}

// Identifie une carte à partir des textes lus. Renvoie :
//   { code, fiche, certain: true }               — carte trouvée
//   { certain: false, candidats: [fiche, ...] }   — à faire choisir
//   { code, fiche: null, certain: false }         — code lu, absent du catalogue
//   null                                          — rien d'exploitable
async function identifierCarte(textes) {
  const indices = extraireIndices(textes);
  let meilleursCandidats = [];
  for (const ext of indices.extensions) {
    const catalogue = await chargerExtension(ext);
    if (!catalogue.size) continue;
    const r = identifierParmi(catalogue, indices);
    if (!r) continue;
    if (r.certain) return { code: r.fiche.code, fiche: r.fiche, certain: true, indices };
    if (r.candidats.length > meilleursCandidats.length) meilleursCandidats = r.candidats;
  }
  if (meilleursCandidats.length) return { certain: false, candidats: meilleursCandidats, indices };
  // Un code lu en entier mais absent du catalogue (promo, carte trop récente) :
  // on le propose quand même, sans fiche.
  if (indices.codes.length) return { code: indices.codes[0], fiche: null, certain: false, candidats: [], indices };
  return null;
}
