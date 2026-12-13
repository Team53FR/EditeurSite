// ===== Lecture du code imprimé sur une carte =====
//
// Chaque carte One Piece porte, en bas à droite, un code du type « OP18-044 »
// (série, numéro). C'est lui qui identifie la carte : le nom, lui, est trop
// souvent illisible sur une photo prise à la volée.
//
// Ce fichier ne sait PAS voir une carte. Il sait lire un texte et en tirer le
// code. La caméra et l'OCR (Tesseract, chargé depuis le CDN) ne servent qu'à
// obtenir ce texte.

// Préfixes des séries connues : booster (OP), starter (ST), extension (EB),
// promo (P, PRB). Un préfixe inconnu n'est pas une carte : on l'ignore.
const PREFIXES_CARTE = ["OP", "ST", "EB", "PRB", "P"];

// Une lecture OCR se trompe souvent sur les mêmes caractères. On corrige ce
// qui est sans ambiguïté DANS la forme attendue, sans jamais inventer un code.
function corrigerCaracteres(texte) {
  // Ce qui se trouve dans un groupe de chiffres ne peut être que des chiffres.
  // (Le motif de lireCode ne laisse passer que ces caractères-là.)
  return texte
    .replace(/O/g, "0")
    .replace(/[IL|]/g, "1")
    .replace(/S/g, "5");
}

// Extrait un code de carte d'un texte brut d'OCR. Renvoie « OP18-044 » ou
// null. Tolère les espaces, les tirets manquants, les minuscules et les
// confusions O/0 fréquentes sur le préfixe comme sur les chiffres.
//
// On NE retire PAS les espaces avant de chercher : « OP18-044 5 » (le coût
// lu juste après) deviendrait « OP18-0445 », et le code serait perdu. Les
// espaces sont donc tolérés DANS le motif, à l'intérieur du code seulement.
function lireCode(texte) {
  if (!texte) return null;
  const haut = String(texte).toUpperCase()
    // Un préfixe lu « 0P » est en réalité « OP », en début de mot.
    .replace(/(^|[^A-Z0-9])0P(?=\s*[0-9O])/g, "$1OP");
  const c = "[0-9OIL|S]";   // caractère pouvant être une confusion de chiffre
  const e = "[ \\t]*";      // espaces tolérés à l'intérieur du code
  const motif = new RegExp(
    "(?<![A-Z])(OP|ST|EB|PRB|P)" + e +
    "(" + c + ")" + e + "(" + c + ")" + e + "-?" + e +
    "(" + c + ")" + e + "(" + c + ")" + e + "(" + c + ")" +
    "(?![0-9OIL|S])", "g");
  let m;
  while ((m = motif.exec(haut))) {
    const prefixe = m[1];
    if (!PREFIXES_CARTE.includes(prefixe)) continue;
    const serie = corrigerCaracteres(m[2] + m[3]);
    const numero = corrigerCaracteres(m[4] + m[5] + m[6]);
    if (!/^\d{2}$/.test(serie) || !/^\d{3}$/.test(numero)) continue;
    return prefixe + serie + "-" + numero;
  }
  return null;
}

// Plusieurs passes d'OCR peuvent lire des codes différents. On retient le
// plus souvent lu : une seule lecture fausse ne doit pas décider seule.
function choisirCode(lectures) {
  const compte = new Map();
  lectures.forEach((l) => {
    const code = lireCode(l);
    if (code) compte.set(code, (compte.get(code) || 0) + 1);
  });
  let meilleur = null, votes = 0;
  compte.forEach((n, code) => { if (n > votes) { meilleur = code; votes = n; } });
  return meilleur ? { code: meilleur, votes: votes } : null;
}

// ----- Caméra et OCR (navigateur uniquement) -----

let _worker = null;
let _workerEnCours = null;

// Le moteur OCR pèse plusieurs méga-octets : on ne le charge qu'au premier
// besoin, une fois pour toute la visite.
function moteurOCR() {
  if (_worker) return Promise.resolve(_worker);
  if (_workerEnCours) return _workerEnCours;
  if (typeof Tesseract === "undefined") {
    return Promise.reject(new Error("Le lecteur de texte n'a pas pu être chargé. Vérifiez la connexion, ou saisissez le code à la main."));
  }
  _workerEnCours = Tesseract.createWorker("eng", 1, {
    langPath: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/",
    logger: () => {}
  }).then(async (w) => {
    await w.setParameters({ tessedit_pageseg_mode: "11" });
    _worker = w;
    return w;
  });
  return _workerEnCours;
}

// Découpe une zone de l'image (fractions de la largeur et de la hauteur),
// l'agrandit et la passe en noir et blanc. Le code est petit : sans ce
// traitement, la lecture échoue sur une photo ordinaire.
// `inverse` : le nom de la carte est souvent écrit en BLANC sur un bandeau de
// couleur. Après seuillage, c'est du blanc sur noir, que l'OCR lit mal : on
// inverse alors pour lui rendre du noir sur blanc.
function zoneCode(source, x0, y0, x1, y1, echelle, seuil, inverse) {
  const W = source.naturalWidth || source.videoWidth || source.width;
  const H = source.naturalHeight || source.videoHeight || source.height;
  const c = document.createElement("canvas");
  const w = Math.max(1, Math.round((x1 - x0) * W * echelle));
  const h = Math.max(1, Math.round((y1 - y0) * H * echelle));
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  g.drawImage(source, x0 * W, y0 * H, (x1 - x0) * W, (y1 - y0) * H, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const luminance = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2];
    const v = (luminance < seuil) !== !!inverse ? 0 : 255;
    p[i] = p[i + 1] = p[i + 2] = v;
  }
  g.putImageData(d, 0, 0);
  return c;
}

// Les deux zones qui ont donné un code juste sur la photo de test, exprimées
// PAR RAPPORT À LA CARTE (0..1 = toute la carte) : la carte entière, et le
// coin bas-droit agrandi, où est imprimé le code.
//
//   pied  : le bandeau du nom et des familles. Le nom est souvent en BLANC
//           sur couleur : on le lit aussi en inversé.
//   code  : le coin bas-droit, où est imprimé le code — lu à plusieurs
//           agrandissements, c'est là que le détail compte.
//   carte : la carte entière, pour la puissance et ce qui aurait échappé.
//
// `rapide` : les zones lues pendant la visée en direct, où chaque seconde
// compte. Une photo, elle, est lue en entier.
const ZONES_LECTURE = [
  { nom: "pied", x0: 0.04, y0: 0.80, x1: 0.96, y1: 0.97, echelle: 2, seuil: 150, rapide: true, inverses: [false, true] },
  { nom: "code", x0: 0.62, y0: 0.78, x1: 1, y1: 0.92, echelle: 3, seuil: 150, rapide: true, multi: true },
  { nom: "carte", x0: 0, y0: 0, x1: 1, y1: 1, echelle: 1, seuil: 150, rapide: false }
];

// ----- Le cadre de la carte -----
//
// Une carte à jouer fait 5 × 7 (ratio 5/7). Le guide affiché à l'écran et la
// zone réellement lue sont calculés ici, à partir des dimensions de la vidéo,
// pour que ce que l'utilisateur voit dans le cadre soit exactement ce qui est
// lu. La carte occupe la plus grande place possible, avec une marge.
const RATIO_CARTE = 5 / 7;

// Renvoie la zone de l'image (fractions 0..1) où se trouve la carte cadrée.
function cadreCarte(largeur, hauteur) {
  // Hauteur voulue : 84 % de l'image, sans dépasser 92 % de la largeur.
  const hauteurPx = Math.min(0.84 * hauteur, 0.92 * largeur / RATIO_CARTE);
  const largeurPx = hauteurPx * RATIO_CARTE;
  const x0 = (largeur - largeurPx) / 2 / largeur;
  const y0 = (hauteur - hauteurPx) / 2 / hauteur;
  return {
    x0: x0,
    y0: y0,
    x1: 1 - x0,
    y1: 1 - y0
  };
}

// Compose une zone exprimée par rapport à la carte avec le cadre de la carte
// dans l'image : résultat exprimé par rapport à l'image entière.
function composerZone(cadre, zone) {
  const l = cadre.x1 - cadre.x0, h = cadre.y1 - cadre.y0;
  return {
    x0: cadre.x0 + zone.x0 * l,
    y0: cadre.y0 + zone.y0 * h,
    x1: cadre.x0 + zone.x1 * l,
    y1: cadre.y0 + zone.y1 * h
  };
}

// Lit le code sur une image, une vidéo ou un canvas. `cadre` (optionnel)
// restreint la lecture à la carte cadrée : moins de bruit, et le code est
// lu à pleine résolution. Renvoie { code, votes } ou null.
// Largeur visée, en pixels, pour la zone du code avant l'OCR. L'OCR lit mal
// les caractères de moins de ~20 px de haut : on agrandit la zone jusqu'à cette
// largeur, sans jamais dépasser ×4 (au-delà, l'agrandissement n'ajoute que du
// flou). Une zone déjà assez large garde son agrandissement de base.
const LARGEUR_ZONE_CIBLE = 1700;

function echelleZone(source, r0, base) {
  const W = source.naturalWidth || source.videoWidth || source.width;
  const largeurPx = (r0.x1 - r0.x0) * W;
  if (!largeurPx) return base;
  return Math.min(4, Math.max(base, LARGEUR_ZONE_CIBLE / largeurPx));
}

// Une seule passe à un agrandissement donné est fragile : à x3, l'OCR colle
// parfois un « 0 » parasite au code (mesuré : « OP18-0440D »), alors qu'à x2,5
// il lit juste. On lit donc le coin du code à trois agrandissements voisins,
// et le vote entre les lectures décide.
const FACTEURS_AGRANDISSEMENT_CODE = [0.75, 1, 1.25];

// Les passes de lecture, DANS L'ORDRE où elles rapportent le plus. Chaque
// lecture OCR coûte environ une seconde, quelle que soit la taille de l'image
// (mesuré) : c'est leur NOMBRE qui fait la lenteur. On lit donc d'abord ce qui
// identifie le plus souvent la carte à lui seul, et l'on s'arrête dès que
// c'est certain (voir reconnaitreCarte, dans cartes.js).
//
//   1. le coin du code (« OP18-044 »), souvent suffisant à lui seul ;
//   2. le nom, écrit en blanc sur le bandeau : lu en inversé ;
//   3. le pied de carte en normal (types, code) ;
//   puis, pour une lecture complète seulement, le code à d'autres
//   agrandissements et la carte entière (puissance).
function passesLecture(rapide) {
  const z = (nom) => ZONES_LECTURE.find((x) => x.nom === nom);
  const passes = [
    { zone: z("code"), facteur: 1, inverse: false },
    { zone: z("pied"), facteur: 1, inverse: true },
    { zone: z("pied"), facteur: 1, inverse: false }
  ];
  if (!rapide) {
    FACTEURS_AGRANDISSEMENT_CODE.filter((f) => f !== 1)
      .forEach((f) => passes.push({ zone: z("code"), facteur: f, inverse: false }));
    passes.push({ zone: z("carte"), facteur: 1, inverse: false });
  }
  return passes;
}

// Une passe : la zone découpée, agrandie, seuillée, puis lue. Renvoie les
// textes lus (le texte entier, puis chaque mot).
async function lirePasse(source, cadre, passe) {
  const moteur = await moteurOCR();
  const base = cadre || { x0: 0, y0: 0, x1: 1, y1: 1 };
  const r0 = composerZone(base, passe.zone);
  const e = Math.min(4, Math.max(1, echelleZone(source, r0, passe.zone.echelle) * passe.facteur));
  const zone = zoneCode(source, r0.x0, r0.y0, r0.x1, r0.y1, e, passe.zone.seuil, passe.inverse);
  const r = await moteur.recognize(zone);
  return [r.data.text].concat((r.data.words || []).map((w) => w.text));
}

// Toutes les passes, sans s'arrêter (pour reconnaitreCode et les bancs).
async function lireTextes(source, cadre, rapide) {
  const lectures = [];
  for (const p of passesLecture(rapide)) lectures.push(...await lirePasse(source, cadre, p));
  return lectures;
}

// Le code seul, par vote entre les lectures (sans catalogue).
async function reconnaitreCode(source, cadre) {
  return choisirCode(await lireTextes(source, cadre, false));
}

// ----- Netteté -----
//
// Une photo floue ne se lit presque jamais : inutile de la passer à l'OCR
// sans le dire à l'utilisateur. On mesure la netteté comme la variance du
// laplacien en niveaux de gris : une image nette a des contours francs, donc
// une grande variance ; une image floue lisse tout, donc une variance faible.
// Le calcul se fait sur une version réduite (≈ 480 px), ce qui le rend
// insensible au bruit du capteur et rapide.
const LARGEUR_MESURE_NETTETE = 480;

function mesurerNettete(source, cadre) {
  const W = source.naturalWidth || source.videoWidth || source.width;
  const H = source.naturalHeight || source.videoHeight || source.height;
  const c = cadre || { x0: 0, y0: 0, x1: 1, y1: 1 };
  const sw = (c.x1 - c.x0) * W, sh = (c.y1 - c.y0) * H;
  const w = Math.min(LARGEUR_MESURE_NETTETE, Math.round(sw));
  const h = Math.max(1, Math.round(sh * w / sw));
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const g = cv.getContext("2d");
  g.drawImage(source, c.x0 * W, c.y0 * H, sw, sh, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const gris = new Float32Array(w * h);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    gris[j] = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
  }
  // Variance du laplacien, sur l'intérieur de l'image (les bords faussent).
  let somme = 0, somme2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const k = y * w + x;
      const lap = 4 * gris[k] - gris[k - 1] - gris[k + 1] - gris[k - w] - gris[k + w];
      somme += lap; somme2 += lap * lap; n++;
    }
  }
  if (!n) return 0;
  const moyenne = somme / n;
  return somme2 / n - moyenne * moyenne;
}
