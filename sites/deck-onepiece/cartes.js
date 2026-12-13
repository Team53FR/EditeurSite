// ===== Le catalogue des cartes (en français), et l'identification =====
//
// Les fiches viennent de la liste officielle française, recopiée dans
// catalogue/ par outils/maj-catalogue.mjs : un fichier par extension, et un
// index. Le site officiel refuse les appels venant d'un autre site ; le site
// lit donc ces fichiers depuis sa propre adresse.
//
// Une carte = une VARIANTE : OP18-061 (normale), OP18-061_p1 (illustration
// alternative), ST34-004_p1 (SP), DON-001 (carte DON!!). Toutes les variantes
// d'un même numéro partagent nom, coût, effet… mais chacune a son image, sa
// cote et son propre nombre d'exemplaires dans le deck.
//
// La cote est la cote américaine (TCGplayer) convertie en euros : il n'existe
// pas de cote française en accès libre.

const DOSSIER_CATALOGUE = "catalogue/";

// ----- Accès au catalogue -----

let _index = null;
const _series = new Map();   // fichier -> Promise<Array<fiche>>

function chargerIndex() {
  if (!_index) {
    _index = fetch(DOSSIER_CATALOGUE + "index.json")
      .then((r) => { if (!r.ok) throw new Error("catalogue introuvable"); return r.json(); })
      .catch((e) => { _index = null; throw e; });
  }
  return _index;
}

// Les cartes d'une extension (le fichier, tel que l'index le nomme).
function chargerSerie(fichier) {
  if (!_series.has(fichier)) {
    _series.set(fichier, fetch(DOSSIER_CATALOGUE + fichier)
      .then((r) => { if (!r.ok) throw new Error(fichier + " introuvable"); return r.json(); })
      .catch((e) => { _series.delete(fichier); throw e; }));
  }
  return _series.get(fichier);
}

// « OP18-061_p1 » -> « OP18-061 ».
function codeDe(id) { return String(id || "").split("_")[0]; }

// Toutes les variantes d'un numéro, où qu'elles soient sorties : une SP peut
// être rangée dans une autre extension que la carte de base (ST34-004_p1 est
// dans OP-18). Triées : la normale d'abord.
async function variantesDe(code) {
  const index = await chargerIndex();
  const fichiers = (index.codes && index.codes[code]) || [];
  const listes = await Promise.all(fichiers.map(chargerSerie));
  const vues = new Map();
  listes.forEach((l) => l.forEach((f) => { if (f.code === code && !vues.has(f.id)) vues.set(f.id, f); }));
  return [...vues.values()].sort((a, b) => (a.id === code ? -1 : b.id === code ? 1 : a.id.localeCompare(b.id)));
}

async function ficheCarte(id) {
  const v = await variantesDe(codeDe(id));
  return v.find((f) => f.id === id) || null;
}

// Les fiches de plusieurs variantes à la fois.
async function fichesPour(ids) {
  const codes = [...new Set(ids.map(codeDe))];
  const resultat = new Map();
  const toutes = await Promise.all(codes.map((c) => variantesDe(c).catch(() => [])));
  toutes.forEach((liste) => liste.forEach((f) => { if (ids.includes(f.id)) resultat.set(f.id, f); }));
  return resultat;
}

// Comment désigner une variante, en une ou deux mots.
function libelleVariante(f) {
  if (!f) return "";
  if (f.categorie === "DON!!") return "DON!!";
  const n = (f.id.match(/_p(\d+)$/) || [])[1];
  if (/SP/.test(f.rarete)) return "SP";
  if (f.rarete === "TR") return "TR";
  if (n) return "Alternative" + (Number(n) > 1 ? " " + n : "");
  return "Normale";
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

// « OP18-044 » -> « OP-18 ».
function extensionDuCode(code) {
  const m = /^([A-Z]{1,3})(\d{2})-\d{3}/.exec(code || "");
  return m ? m[1] + "-" + m[2] : null;
}

// Ce que l'OCR a lu, rangé en indices exploitables.
function extraireIndices(textes) {
  const tout = (textes || []).filter(Boolean).join(" ");
  const codes = new Set();
  (textes || []).concat([tout]).forEach((t) => { const c = lireCode(t); if (c) codes.add(c); });

  // L'extension seule (« OP18- » dont la fin s'est perdue).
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

// Combien de cartes portent chaque mot (nom et types) : un mot rare désigne
// une carte, un mot fréquent (« Saint », « Monkey ») presque rien.
function frequencesDesMots(fiches) {
  const df = new Map();
  fiches.forEach((f) => {
    motsSignificatifs(f.nom + " " + f.familles).forEach((w) => df.set(w, (df.get(w) || 0) + 1));
  });
  return df;
}

const BONUS_CODE = 100;

// Points d'une carte face aux indices lus.
function scorerCarte(fiche, indices, df) {
  const rarete = (w) => 1 / Math.max(1, (df && df.get(w)) || 1);
  let score = 0;
  if (indices.codes.includes(fiche.code)) score += BONUS_CODE;
  if (indices.nombres.includes(fiche.code.slice(-3))) score += 4;
  if (fiche.puissance && Number(fiche.puissance) >= 1000 && indices.nombres.includes(String(fiche.puissance))) score += 2;
  motsSignificatifs(fiche.nom).forEach((w) => {
    if (meilleureRessemblance(w, indices.mots) >= 0.75) score += 3 * rarete(w);
  });
  motsSignificatifs(fiche.familles).forEach((w) => {
    if (meilleureRessemblance(w, indices.mots) >= 0.8) score += 1.5 * rarete(w);
  });
  return Math.round(score * 100) / 100;
}

// Le classement des cartes (une par numéro) face aux indices.
// Renvoie { fiche, score, certain, ecart, candidats } ou null.
//
// Un code lu en entier ne suffit PLUS à lui seul : l'OCR lit parfois un code
// complet mais faux (mesuré : « OP13-014 » pour « OP18-044 »), et il existe
// au catalogue. Il faut donc qu'un autre indice le confirme (nom, puissance,
// type). Lors de la toute dernière lecture (`final`), un code non contredit
// est accepté : aucun autre indice ne viendra plus.
function identifierParmi(fiches, indices, final) {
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
  const ecart = Math.round((premier.score - (second ? second.score : 0)) * 100) / 100;
  // Ce qui confirme une carte EN DEHORS de son code. Quand le code a été lu,
  // son numéro (« 044 ») l'a été avec lui : le compter serait faire confirmer
  // une lecture par elle-même — c'est ainsi qu'un code faux (« OP13-014 »)
  // se trouvait validé.
  const corroboration = (c) => {
    const lu = indices.codes.includes(c.fiche.code);
    const numero = lu && indices.nombres.includes(c.fiche.code.slice(-3)) ? 4 : 0;
    return Math.round((c.score - (lu ? BONUS_CODE : 0) - numero) * 100) / 100;
  };

  let certain;
  if (premier.score >= BONUS_CODE) {
    // Le code lu ET confirmé par au moins un autre indice, que nulle autre
    // carte n'a mieux. À indices égaux, le code départage (« Catarina Devon »
    // ressemble au nom lu, mais n'a pas le code).
    const rival = classement.find((c) => c !== premier && c.score >= 3);
    const rivalCorrobore = rival ? corroboration(rival) : 0;
    certain = (corroboration(premier) >= 1.5 && corroboration(premier) >= rivalCorrobore) ||
              (final && !rival);
  } else {
    certain = premier.score >= 5 && ecart >= 3;
  }
  const candidats = classement.filter((c) => c.score >= 3).slice(0, 3).map((c) => c.fiche);
  return { fiche: premier.fiche, score: premier.score, certain, ecart, candidats };
}

// Les cartes d'une extension, une par numéro (la variante normale) : c'est à
// ce niveau que l'on identifie ; l'utilisateur choisit ensuite la variante.
async function numerosDeLExtension(extension) {
  const index = await chargerIndex();
  const prefixe = extension.replace("-", "") + "-";
  const fichiers = new Set();
  Object.keys(index.codes || {}).forEach((code) => {
    if (code.startsWith(prefixe)) index.codes[code].forEach((f) => fichiers.add(f));
  });
  const listes = await Promise.all([...fichiers].map(chargerSerie));
  const parCode = new Map();
  listes.forEach((l) => l.forEach((f) => {
    if (!f.code.startsWith(prefixe)) return;
    const deja = parCode.get(f.code);
    if (!deja || (f.id === f.code && deja.id !== deja.code)) parCode.set(f.code, f);
  }));
  return parCode;
}

// Identifie une carte à partir des textes lus. Renvoie :
//   { code, fiche, certain: true }               — carte trouvée
//   { certain: false, candidats: [fiche, ...] }   — à faire choisir
//   { code, fiche: null, certain: false }         — code lu, absent du catalogue
//   null                                          — rien d'exploitable
async function identifierCarte(textes, options) {
  const final = !!(options && options.final);
  const indices = extraireIndices(textes);
  let meilleursCandidats = [];
  for (const ext of indices.extensions) {
    const catalogue = await numerosDeLExtension(ext);
    if (!catalogue.size) continue;
    const r = identifierParmi(catalogue, indices, final);
    if (!r) continue;
    if (r.certain) return { code: r.fiche.code, fiche: r.fiche, certain: true, indices };
    if (r.candidats.length > meilleursCandidats.length) meilleursCandidats = r.candidats;
  }
  if (meilleursCandidats.length) return { certain: false, candidats: meilleursCandidats, indices };
  if (indices.codes.length) return { code: indices.codes[0], fiche: null, certain: false, candidats: [], indices };
  return null;
}

// Lit une carte passe après passe, et s'ARRÊTE dès qu'elle est identifiée.
// Chaque passe coûte environ une seconde : souvent la première suffit.
// `continuer()` permet d'interrompre (la visée a été arrêtée entre-temps).
async function reconnaitreCarte(source, cadre, rapide, continuer) {
  const lectures = [];
  const passes = passesLecture(rapide);
  let dernier = null;
  for (let i = 0; i < passes.length; i++) {
    if (continuer && !continuer()) return null;
    lectures.push(...await lirePasse(source, cadre, passes[i]));
    const final = !rapide && i === passes.length - 1;
    const r = await identifierCarte(lectures, { final });
    if (r && r.certain) return Object.assign(r, { passes: i + 1 });
    dernier = r;
  }
  return dernier;
}
