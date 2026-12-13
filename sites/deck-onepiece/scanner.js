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
  }).then((w) => { _worker = w; return w; });
  return _workerEnCours;
}

// Découpe une zone de l'image (fractions de la largeur et de la hauteur),
// l'agrandit et la passe en noir et blanc. Le code est petit : sans ce
// traitement, la lecture échoue sur une photo ordinaire.
function zoneCode(source, x0, y0, x1, y1, echelle, seuil) {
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
    const v = luminance < seuil ? 0 : 255;
    p[i] = p[i + 1] = p[i + 2] = v;
  }
  g.putImageData(d, 0, 0);
  return c;
}

// Les deux zones qui ont donné un code juste sur la photo de test : la carte
// entière, et le coin bas-droit agrandi.
const ZONES_LECTURE = [
  { x0: 0, y0: 0, x1: 1, y1: 1, echelle: 1, seuil: 150 },
  { x0: 0.62, y0: 0.78, x1: 1, y1: 0.92, echelle: 3, seuil: 150 }
];

// Lit le code sur une image, une vidéo ou un canvas. Renvoie { code, votes }
// ou null si rien de reconnaissable n'a été lu.
async function reconnaitreCode(source) {
  const moteur = await moteurOCR();
  await moteur.setParameters({ tessedit_pageseg_mode: "11" });
  const lectures = [];
  for (const z of ZONES_LECTURE) {
    const zone = zoneCode(source, z.x0, z.y0, z.x1, z.y1, z.echelle, z.seuil);
    const r = await moteur.recognize(zone);
    lectures.push(r.data.text);
    (r.data.words || []).forEach((w) => lectures.push(w.text));
  }
  return choisirCode(lectures);
}
