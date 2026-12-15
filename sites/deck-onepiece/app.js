// ===== Deck OnePiece — interface =====
//
// Pensée pour le téléphone : la barre d'onglets est en bas (sous le pouce),
// la visée se lance seule à l'ouverture de la longue-vue, et tout s'ouvre dans
// une feuille qui monte du bas de l'écran : la fiche d'une carte, le choix
// entre cartes candidates, et le catalogue par extension.
//
// Une carte = une VARIANTE (OP18-061, OP18-061_p1, ST34-004_p1, DON-001) :
// c'est cet identifiant qui est enregistré dans le deck.
//
// Tout ce qui vient de la base ou du catalogue passe par textContent : rien
// n'est jamais interprété comme du HTML.

const $ = (id) => document.getElementById(id);

let streamCamera = null;
let viseeActive = false;
let codeOuvert = null;           // la variante affichée dans la fiche
const fiches = new Map();        // id de variante -> fiche du catalogue
let filtreCouleur = "";
let filtreRarete = "";

// La feuille du bas garde une petite pile d'écrans, pour revenir en arrière :
// extensions -> cartes d'une extension -> fiche.
let pile = [];

// Les couleurs du jeu, telles qu'écrites sur les cartes françaises, et la
// classe CSS qui les dessine.
const COULEURS = { Rouge: "red", Vert: "green", Bleu: "blue", Violet: "purple", Noir: "black", Jaune: "yellow" };

// Les raretés, dans l'ordre où on les propose. Le catalogue écrit « SP CARD »,
// « SP R », « SR SP »… : toutes les spéciales sont regroupées sous « SP ».
const RARETES = [
  ["C", "Commune"], ["UC", "Peu commune"], ["R", "Rare"], ["SR", "Super rare"],
  ["SEC", "Secrète"], ["L", "Leader"], ["P", "Promo"], ["SP", "Spéciale"],
  ["TR", "Treasure"], ["DON!!", "DON!!"]
];

// ----- Petits outils -----

function element(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined && texte !== null) e.textContent = texte;
  return e;
}

function dire(texte, genre) {
  const m = $("messageScan");
  m.textContent = texte || "";
  m.className = "message" + (genre ? " " + genre : "");
}

function etat(texte) { $("etatScan").textContent = texte || ""; }

function couleursDe(fiche) {
  return String((fiche && fiche.couleur) || "").split(/[\s/]+/).filter((c) => COULEURS[c]);
}

// La famille de rareté d'une fiche, ou "" si elle n'en porte pas.
function rareteDe(fiche) {
  const r = String((fiche && fiche.rarete) || "").trim();
  if (!r) return "";
  return /SP/.test(r) ? "SP" : r;
}

const euros = (n) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";

function formaterCote(f) {
  return f && typeof f.coteEur === "number" ? "≈ " + euros(f.coteEur) : null;
}

function nomDe(id) {
  const f = fiches.get(id);
  const enBase = deck.get(id);
  return (f && f.nom) || (enBase && enBase.nom) || id;
}

function vibrer() { try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) {} }

async function completerFiches(ids) {
  const manquants = ids.filter((c) => !fiches.has(c));
  if (!manquants.length) return;
  const trouvees = await fichesPour(manquants);
  trouvees.forEach((f, c) => fiches.set(c, f));
}

// ----- Onglets -----

function montrerVue(nom) {
  document.querySelectorAll(".onglet").forEach((b) => {
    const actif = b.dataset.vue === nom;
    b.classList.toggle("actif", actif);
    b.setAttribute("aria-selected", actif ? "true" : "false");
  });
  ["scanner", "deck"].forEach((v) => { $("vue-" + v).hidden = v !== nom; });
  // Hors de la longue-vue, on éteint la caméra : batterie et vie privée.
  if (nom !== "scanner") fermerCamera();
  if (nom === "deck") rendreDeck();
  window.scrollTo(0, 0);
}

function majCompteurs() {
  const t = nombreTotal(deck);
  $("compteurDeck").textContent = t ? String(t) : "";
}

// ----- Avis de recherche (une carte dans une liste) -----

// Le site officiel français interdit d'afficher ses images ailleurs que chez
// lui (« Cross-Origin-Resource-Policy: same-site ») : le navigateur les bloque.
// Un relais d'images public (wsrv.nl) les sert sans cette restriction, et
// réduites à la taille utile. S'il échoue, on se rabat sur le visuel anglais.
const RELAIS_IMAGES = "https://wsrv.nl/?output=webp&url=";
const SITE_OFFICIEL = /^https:\/\/fr\.onepiece-cardgame\.com\//;

function sourcesImage(f, largeur) {
  const sources = [];
  if (f.image && SITE_OFFICIEL.test(f.image)) {
    sources.push(RELAIS_IMAGES + encodeURIComponent(f.image.replace(/^https:\/\//, "")) + "&w=" + largeur);
  } else if (f.image) {
    sources.push(f.image);
  }
  if (f.imageAffichable && !sources.includes(f.imageAffichable)) sources.push(f.imageAffichable);
  return sources;
}

function imageCarte(f, alt, largeur) {
  const sources = f ? sourcesImage(f, largeur || 300) : [];
  if (!sources.length) return element("span", "affiche-vide", "☠");
  const img = element("img");
  let essai = 0;
  img.src = sources[0];
  img.alt = alt || "";
  img.loading = "lazy";
  img.decoding = "async";
  // Source suivante ; plus aucune : la tête de mort plutôt qu'un cadre vide.
  img.onerror = () => {
    essai++;
    if (essai < sources.length) img.src = sources[essai];
    else img.replaceWith(element("span", "affiche-vide", "☠"));
  };
  return img;
}

function affiche(id, badge, action) {
  const f = fiches.get(id);
  const li = element("li", "affiche");
  const b = element("button", "affiche-bouton");
  b.type = "button";
  b.setAttribute("aria-label", nomDe(id) + ", " + id + (badge ? ", " + badge : ""));
  b.appendChild(element("span", "affiche-titre", "WANTED"));
  const cadre = element("span", "affiche-cadre");
  cadre.appendChild(imageCarte(f));
  b.appendChild(cadre);
  b.appendChild(element("span", "affiche-nom", nomDe(id)));
  const variante = libelleVariante(f);
  b.appendChild(element("span", "affiche-code", (f ? f.code : id) + (variante && variante !== "Normale" ? " · " + variante : "")));
  if (badge) b.appendChild(element("span", "affiche-badge", badge));
  couleursDe(f).forEach((c) => b.classList.add("couleur-" + COULEURS[c]));
  b.addEventListener("click", action || (() => ouvrirFiche(id)));
  li.appendChild(b);
  return li;
}

function bilan(zone, chiffres) {
  zone.textContent = "";
  chiffres.forEach(([l, v]) => {
    const bloc = element("div", "chiffre");
    bloc.appendChild(element("span", "chiffre-valeur", v));
    bloc.appendChild(element("span", "chiffre-libelle", l));
    zone.appendChild(bloc);
  });
}

// ----- Mon deck : les cartes possédées -----

function rendreDeck() {
  const liste = $("listeDeck");
  liste.textContent = "";
  const cartes = [...deck.values()];
  const valeur = cartes.reduce((s, c) => {
    const f = fiches.get(c.code);
    return s + (f && typeof f.coteEur === "number" ? f.coteEur * c.quantite : 0);
  }, 0);
  bilan($("bilanDeck"), [
    ["Cartes", String(deck.size)],
    ["Exemplaires", String(nombreTotal(deck))],
    ["Valeur", valeur ? "≈ " + euros(valeur) : "—"]
  ]);

  // Les pastilles de couleur : seulement celles présentes dans le deck.
  const zone = $("couleursDeck");
  zone.textContent = "";
  const presentes = new Set();
  cartes.forEach((c) => couleursDe(fiches.get(c.code)).forEach((x) => presentes.add(x)));
  if (presentes.size > 1) {
    [["", "Toutes"]].concat([...presentes].map((c) => [c, c])).forEach(([cle, libelle]) => {
      const p = element("button", "pastille" + (cle ? " couleur-" + COULEURS[cle] : "") + (filtreCouleur === cle ? " active" : ""), libelle);
      p.type = "button";
      p.setAttribute("aria-pressed", filtreCouleur === cle ? "true" : "false");
      p.addEventListener("click", () => { filtreCouleur = cle; rendreDeck(); });
      zone.appendChild(p);
    });
  } else {
    filtreCouleur = "";
  }

  // Les pastilles de rareté : seulement celles présentes dans le deck, avec
  // le nombre de cartes de chacune.
  const zoneRarete = $("raretesDeck");
  zoneRarete.textContent = "";
  const parRarete = new Map();
  cartes.forEach((c) => {
    const r = rareteDe(fiches.get(c.code));
    if (r) parRarete.set(r, (parRarete.get(r) || 0) + 1);
  });
  const raretes = RARETES.filter(([cle]) => parRarete.has(cle));
  if (raretes.length > 1) {
    [["", "Toutes raretés", cartes.length]].concat(raretes.map(([cle, nom]) => [cle, nom, parRarete.get(cle)])).forEach(([cle, libelle, n]) => {
      const p = element("button", "pastille pastille-rarete" + (filtreRarete === cle ? " active" : ""), libelle + (cle ? " · " + n : ""));
      p.type = "button";
      p.setAttribute("aria-pressed", filtreRarete === cle ? "true" : "false");
      p.addEventListener("click", () => { filtreRarete = cle; rendreDeck(); });
      zoneRarete.appendChild(p);
    });
  } else {
    filtreRarete = "";
  }

  const filtre = $("filtreDeck").value.trim().toLowerCase();
  const visibles = cartes.filter((c) => {
    if (filtreCouleur && !couleursDe(fiches.get(c.code)).includes(filtreCouleur)) return false;
    if (filtreRarete && rareteDe(fiches.get(c.code)) !== filtreRarete) return false;
    if (!filtre) return true;
    return c.code.toLowerCase().includes(filtre) || nomDe(c.code).toLowerCase().includes(filtre);
  });

  if (!visibles.length) {
    liste.appendChild(element("li", "vide",
      deck.size ? "Aucune carte ne correspond." : "Ton deck est vide. Pars repérer ta première carte !"));
  } else {
    visibles.forEach((c) => liste.appendChild(affiche(c.code, "×" + c.quantite)));
  }
  majCompteurs();
}

// ----- La feuille du bas -----

function ouvrirFeuille(ecran, remplacer) {
  arreterVisee();
  if (remplacer) pile = [];
  pile.push(ecran);
  $("voile").hidden = false;
  $("feuille").hidden = false;
  document.body.classList.add("feuille-ouverte");
  return rendreFeuille();
}

async function rendreFeuille() {
  const ecran = pile[pile.length - 1];
  codeOuvert = ecran && ecran.type === "fiche" ? ecran.id : null;
  const zone = $("feuilleContenu");
  zone.textContent = "";
  if (pile.length > 1) {
    const retour = element("button", "retour-feuille", "‹ Retour");
    retour.type = "button";
    retour.addEventListener("click", () => { pile.pop(); rendreFeuille(); });
    zone.appendChild(retour);
  }
  if (!ecran) return;
  if (ecran.type === "fiche") return rendreFiche(zone, ecran);
  if (ecran.type === "choix") return rendreChoix(zone, ecran);
  if (ecran.type === "extensions") return rendreExtensions(zone);
  if (ecran.type === "extension") return rendreExtension(zone, ecran);
}

function fermerFiche() {
  pile = [];
  codeOuvert = null;
  $("feuille").hidden = true;
  $("voile").hidden = true;
  document.body.classList.remove("feuille-ouverte");
}

// ----- La fiche d'une carte (et de ses variantes) -----

function ligneInfo(table, libelle, valeur) {
  if (valeur === null || valeur === undefined || valeur === "") return;
  table.appendChild(element("dt", null, libelle));
  table.appendChild(element("dd", null, String(valeur)));
}

function compteur(libelle, valeur, moins, plus) {
  const bloc = element("div", "compteur-ligne");
  const texte = element("div", "compteur-texte");
  texte.appendChild(element("span", "compteur-libelle", libelle));
  bloc.appendChild(texte);
  const cmd = element("div", "stepper");
  const bm = element("button", "stepper-bouton", "−");
  bm.type = "button";
  bm.setAttribute("aria-label", "Retirer un exemplaire");
  bm.disabled = valeur <= 0;
  bm.addEventListener("click", moins);
  const bp = element("button", "stepper-bouton plus", "+");
  bp.type = "button";
  bp.setAttribute("aria-label", "Ajouter un exemplaire");
  bp.addEventListener("click", plus);
  cmd.appendChild(bm);
  cmd.appendChild(element("span", "stepper-valeur", String(valeur)));
  cmd.appendChild(bp);
  bloc.appendChild(cmd);
  return bloc;
}

function ouvrirFiche(id, ficheConnue, depuisScan) {
  if (ficheConnue) fiches.set(ficheConnue.id, ficheConnue);
  // Depuis le scan, la fiche remplace tout ; depuis une liste, elle s'empile.
  return ouvrirFeuille({ type: "fiche", id, depuisScan: !!depuisScan }, !!depuisScan || $("feuille").hidden);
}

async function rendreFiche(zone, ecran) {
  const id = ecran.id;
  let variantes = [];
  try { variantes = await variantesDe(codeDe(id)); } catch (e) { /* catalogue indisponible */ }
  variantes.forEach((v) => fiches.set(v.id, v));
  if (!fiches.has(id) && variantes.length) {
    // Le scan désigne un numéro : on ouvre sa variante normale.
    ecran.id = variantes[0].id;
    return rendreFeuille();
  }
  if (codeOuvert !== id && codeOuvert !== null) return;   // l'écran a changé entre-temps
  const f = fiches.get(id);

  const poster = element("article", "poster");
  couleursDe(f).forEach((c) => poster.classList.add("couleur-" + COULEURS[c]));
  poster.appendChild(element("p", "poster-wanted", "WANTED"));
  const cadre = element("div", "poster-cadre");
  cadre.appendChild(imageCarte(f, "Carte " + nomDe(id), 600));
  poster.appendChild(cadre);
  poster.appendChild(element("p", "poster-mention", "DEAD OR ALIVE"));
  const titre = element("h2", "poster-nom", nomDe(id));
  titre.id = "ficheNom";
  poster.appendChild(titre);
  poster.appendChild(element("p", "poster-code",
    (f ? f.code : id) + (f && f.rarete ? " · " + f.rarete : "") + (f ? " · " + libelleVariante(f) : "")));
  const cote = formaterCote(f);
  if (cote) {
    const prime = element("p", "poster-prime");
    prime.appendChild(element("span", "prime-libelle", "Prime"));
    prime.appendChild(element("span", "prime-valeur", cote));
    poster.appendChild(prime);
  }
  zone.appendChild(poster);

  // Les variantes : chacune est une carte à part, avec son propre compteur.
  if (variantes.length > 1) {
    const possedeUne = variantes.some((v) => deck.has(v.id));
    zone.appendChild(element("p", "variantes-titre",
      ecran.depuisScan && !possedeUne ? "Plusieurs versions existent : touche la tienne." : "Versions de cette carte"));
    const ruban = element("div", "variantes");
    variantes.forEach((v) => {
      const b = element("button", "variante" + (v.id === id ? " active" : ""));
      b.type = "button";
      b.setAttribute("aria-pressed", v.id === id ? "true" : "false");
      b.setAttribute("aria-label", libelleVariante(v) + (deck.has(v.id) ? ", possédée ×" + deck.get(v.id).quantite : ""));
      const vignette = element("span", "variante-image");
      vignette.appendChild(imageCarte(v, "", 160));
      b.appendChild(vignette);
      b.appendChild(element("span", "variante-libelle", libelleVariante(v)));
      if (deck.has(v.id)) b.appendChild(element("span", "variante-badge", "×" + deck.get(v.id).quantite));
      b.addEventListener("click", () => { ecran.id = v.id; rendreFeuille(); });
      ruban.appendChild(b);
    });
    zone.appendChild(ruban);
  }

  // Le verdict, en grand : c'est la question qu'on se pose.
  const possedee = deck.get(id);
  zone.appendChild(element("p", "verdict " + (possedee ? "deja" : "neuve"),
    possedee ? "✓ Déjà dans ton deck — ×" + possedee.quantite : "✦ Nouvelle prise ! Pas encore dans ton deck."));

  const nom = (f && f.nom) || (possedee && possedee.nom) || null;
  const q = possedee ? possedee.quantite : 0;
  if (!q) {
    const ajouter = element("button", "bouton sceau ajout-deck", "⚓ Ajouter à mon deck");
    ajouter.type = "button";
    ajouter.addEventListener("click", () => modifier(() => fixerQuantite(id, nom, 1)));
    zone.appendChild(ajouter);
  } else {
    const compteurs = element("div", "compteurs");
    compteurs.appendChild(compteur("⚓ Exemplaires dans mon deck", q,
      () => modifier(() => fixerQuantite(id, nom, q - 1)),
      () => modifier(() => fixerQuantite(id, nom, q + 1))));
    zone.appendChild(compteurs);
  }

  if (f) {
    const infos = element("dl", "infos");
    ligneInfo(infos, "Catégorie", f.categorie ? f.categorie.charAt(0) + f.categorie.slice(1).toLowerCase() : "");
    ligneInfo(infos, "Couleur", f.couleur);
    ligneInfo(infos, "Coût", f.cout);
    ligneInfo(infos, "Vie", f.vie);
    ligneInfo(infos, "Puissance", f.puissance);
    ligneInfo(infos, "Contre", f.contre ? "+" + f.contre : "");
    ligneInfo(infos, "Attribut", f.attribut);
    ligneInfo(infos, "Types", f.familles);
    ligneInfo(infos, "Sortie", f.produit);
    zone.appendChild(infos);
    if (f.effet) zone.appendChild(element("p", "effet", f.effet));
    if (f.declencheur) zone.appendChild(element("p", "effet", "[Déclenchement] " + f.declencheur));
    zone.appendChild(element("p", "source",
      cote ? "Cote : prix américain (TCGplayer) converti en euros — il n'existe pas de cote française en accès libre."
           : "Pas de cote connue pour cette version."));
  } else {
    zone.appendChild(element("p", "note-fiche", "Cette carte n'est pas (encore) dans le catalogue : seul son code est connu."));
  }

  if (ecran.depuisScan) {
    const autre = element("button", "bouton sceau", "🔭 Repérer une autre carte");
    autre.type = "button";
    autre.addEventListener("click", () => { fermerFiche(); montrerVue("scanner"); demarrerSiCameraOuverte(); });
    const actions = element("div", "actions-fiche");
    actions.appendChild(autre);
    zone.appendChild(actions);
  }
}

// Une erreur de la base, dite en clair. La plus probable au premier usage :
// le script SQL du site n'a pas été exécuté, et la table n'existe pas.
function messageErreur(e) {
  const brut = (e && e.message) || "";
  if (/schema cache|does not exist|relation .* does not exist/i.test(brut)) {
    return "La base du site n'est pas encore prête (table « onepiece_cartes » absente). " +
      "Il faut exécuter une fois sites/deck-onepiece/supabase/schema.sql dans Supabase.";
  }
  return brut || "Une erreur est survenue.";
}

// Une écriture, puis la feuille et la liste se redessinent.
async function modifier(ecriture) {
  try {
    await ecriture();
    vibrer();
  } catch (e) {
    alert("Enregistrement impossible : " + messageErreur(e));
  }
  if (!$("feuille").hidden) rendreFeuille();
  rendreDeck();
}

// ----- Choix entre cartes candidates -----

function afficherChoix(candidats) {
  candidats.forEach((f) => fiches.set(f.id, f));
  return ouvrirFeuille({ type: "choix", candidats }, true);
}

function rendreChoix(zone, ecran) {
  zone.appendChild(element("h2", "choix-titre", "Laquelle as-tu en main ?"));
  zone.appendChild(element("p", "choix-texte", "La lecture hésite entre ces cartes. Touche la bonne."));
  const grille = element("ul", "mur choix");
  ecran.candidats.forEach((f) => grille.appendChild(affiche(f.id, null,
    () => ouvrirFeuille({ type: "fiche", id: f.id, depuisScan: true }, true))));
  zone.appendChild(grille);
  const aucune = element("button", "bouton secondaire", "Aucune : je réessaie");
  aucune.type = "button";
  aucune.addEventListener("click", () => { fermerFiche(); demarrerSiCameraOuverte(); });
  zone.appendChild(aucune);
}

// ----- Le catalogue : toutes les extensions, puis toutes leurs cartes -----

function ouvrirCatalogue() {
  return ouvrirFeuille({ type: "extensions" }, true);
}

// Combien de cartes (variantes) du deck viennent de cette extension.
function possedeesDans(index, fichier) {
  let n = 0;
  deck.forEach((c) => {
    const ou = index.codes && index.codes[codeDe(c.code)];
    if (ou && ou.includes(fichier)) n++;
  });
  return n;
}

async function rendreExtensions(zone) {
  zone.appendChild(element("h2", "choix-titre", "Le registre des extensions"));
  zone.appendChild(element("p", "choix-texte", "Touche une extension pour voir toutes ses cartes, versions spéciales comprises."));
  let index;
  try { index = await chargerIndex(); }
  catch (e) { zone.appendChild(element("p", "note-fiche", "Le catalogue n'a pas pu être chargé.")); return; }
  // Regroupées par famille de produits, dans l'ordre de l'index (le plus récent d'abord).
  const groupes = new Map();
  index.series.forEach((s) => {
    const g = /DECK/i.test(s.categorie) ? "Decks de démarrage" : s.categorie === "CARTES DON!!" ? "Cartes DON!!"
      : /promo|autres/i.test(s.nom) ? "Promos et autres" : s.categorie.charAt(0) + s.categorie.slice(1).toLowerCase() + "s";
    if (!groupes.has(g)) groupes.set(g, []);
    groupes.get(g).push(s);
  });
  // Les boosters d'abord : c'est là que sont la plupart des cartes.
  const ORDRE = ["Boosters", "Extra boosters", "Premium boosters", "Decks de démarrage", "Promos et autres", "Cartes DON!!"];
  const rang = (g) => (ORDRE.indexOf(g) === -1 ? ORDRE.length : ORDRE.indexOf(g));
  [...groupes.entries()].sort((a, b) => rang(a[0]) - rang(b[0])).forEach(([titre, liste]) => {
    zone.appendChild(element("h3", "groupe-extensions", titre));
    const ul = element("ul", "extensions");
    liste.forEach((s) => {
      const li = element("li");
      const b = element("button", "extension");
      b.type = "button";
      b.appendChild(element("span", "extension-code", s.code));
      b.appendChild(element("span", "extension-nom", s.nom));
      const n = possedeesDans(index, s.fichier);
      b.appendChild(element("span", "extension-nb", (n ? n + " / " : "") + s.nb));
      b.addEventListener("click", () => ouvrirFeuille({ type: "extension", fichier: s.fichier, titre: s.code + " — " + s.nom, filtre: "" }));
      li.appendChild(b);
      ul.appendChild(li);
    });
    zone.appendChild(ul);
  });
}

async function rendreExtension(zone, ecran) {
  zone.appendChild(element("h2", "choix-titre", ecran.titre));
  const champ = element("input", "filtre");
  champ.type = "search";
  champ.placeholder = "Numéro ou nom (ex. 061, Icebarg)";
  champ.setAttribute("aria-label", "Filtrer les cartes de l'extension");
  champ.value = ecran.filtre;
  zone.appendChild(champ);
  const grille = element("ul", "mur");
  zone.appendChild(grille);
  let cartes;
  try { cartes = await chargerSerie(ecran.fichier); }
  catch (e) { grille.appendChild(element("li", "vide", "Cette extension n'a pas pu être chargée.")); return; }
  cartes.forEach((f) => fiches.set(f.id, f));
  const dessiner = () => {
    grille.textContent = "";
    const q = normaliserTexte(champ.value);
    const visibles = cartes.filter((f) => !q || normaliserTexte(f.id + " " + f.nom).includes(q));
    if (!visibles.length) grille.appendChild(element("li", "vide", "Aucune carte ne correspond."));
    visibles.forEach((f) => grille.appendChild(affiche(f.id, deck.has(f.id) ? "×" + deck.get(f.id).quantite : null)));
  };
  champ.addEventListener("input", () => { ecran.filtre = champ.value; dessiner(); });
  dessiner();
}

// ----- Ce que donne une lecture -----

function traiterIdentification(r) {
  if (!r) return false;
  if (r.certain) { vibrer(); ouvrirFiche(r.code, null, true); return true; }
  if (r.candidats && r.candidats.length) { vibrer(); afficherChoix(r.candidats); return true; }
  if (r.code) { ouvrirFiche(r.code, null, true); return true; }
  return false;
}

// Lecture complète (photo, ou appui sur le déclencheur) : toutes les passes
// si besoin, mais on s'arrête dès que la carte est identifiée.
async function lireCompletement(source, cadre) {
  arreterVisee();
  $("btnCapturer").disabled = true;
  dire("");
  etat("Lecture de la carte…");
  try {
    if (mesurerNettete(source, cadre) < SEUIL_NETTETE) etat("Image un peu floue… je tente quand même.");
    const r = await reconnaitreCarte(source, cadre, false);
    etat("");
    if (!traiterIdentification(r)) {
      dire("Carte non reconnue. Plus de lumière, moins de reflets, la carte bien dans le cadre — ou passe par « Catalogue ».", "erreur");
      demarrerSiCameraOuverte();
    }
  } catch (e) {
    etat("");
    dire(e.message, "erreur");
  } finally {
    $("btnCapturer").disabled = !streamCamera;
  }
}

// ----- La longue-vue (caméra) -----

// En dessous de ce score (variance du laplacien, voir mesurerNettete),
// l'image est trop floue pour être lue. Calibré sur une photo nette (≈ 1000).
const SEUIL_NETTETE = 120;

function cadreVideo() {
  const flux = $("flux");
  return cadreCarte(flux.videoWidth, flux.videoHeight);
}

// Place le guide, et dimensionne la longue-vue aux proportions EXACTES de la
// vidéo : c'est ce qui garantit que le cadre affiché correspond à la zone lue.
// Sa largeur est bornée pour que la vidéo ET la barre de boutons tiennent à
// l'écran.
const PLACE_HORS_VIDEO = 300;   // en-tête, état, boutons, barre du bas (px)
function placerGuide() {
  const flux = $("flux");
  if (!flux.videoWidth) return;
  const c = cadreVideo();
  const g = $("guide");
  g.style.left = (c.x0 * 100) + "%";
  g.style.top = (c.y0 * 100) + "%";
  g.style.width = ((c.x1 - c.x0) * 100) + "%";
  g.style.height = ((c.y1 - c.y0) * 100) + "%";
  const vue = $("cadreCamera");
  const ratio = flux.videoWidth / flux.videoHeight;
  const hauteurMax = Math.max(240, window.innerHeight - PLACE_HORS_VIDEO);
  const largeurDispo = vue.parentElement.clientWidth;
  vue.style.aspectRatio = flux.videoWidth + " / " + flux.videoHeight;
  vue.style.width = Math.min(largeurDispo, hauteurMax * ratio) + "px";
  g.hidden = false;
}

async function regagnerLaMiseAuPoint(x, y) {
  if (!streamCamera) return;
  const piste = streamCamera.getVideoTracks()[0];
  if (!piste || !piste.getCapabilities) return;
  const cap = piste.getCapabilities();
  try {
    if (x !== undefined && cap.focusMode && cap.focusMode.includes("single-shot")) {
      await piste.applyConstraints({ advanced: [{ focusMode: "single-shot", pointsOfInterest: [{ x, y }] }] });
      await new Promise((r) => setTimeout(r, 900));
    }
    if (cap.focusMode && cap.focusMode.includes("continuous")) {
      await piste.applyConstraints({ advanced: [{ focusMode: "continuous" }] });
    }
  } catch (e) { /* réglage non pris en charge par cet appareil */ }
}

async function ouvrirCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    dire("La caméra n'est pas accessible ici. Utilise « Photo » ou « Catalogue ».", "attention");
    return;
  }
  try {
    // 4K demandé : à 1080p, la carte n'occupe que ~900 px et son code devient
    // difficile à lire. Le navigateur prend le meilleur format disponible.
    streamCamera = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } },
      audio: false
    });
    const flux = $("flux");
    flux.srcObject = streamCamera;
    await flux.play();
    flux.hidden = false;
    placerGuide();
    $("pasDeCamera").hidden = true;
    $("btnCapturer").disabled = false;
    $("cadreCamera").classList.add("ouverte");
    regagnerLaMiseAuPoint();
    dire("");
    // Le moteur OCR se charge pendant que l'on cadre la carte.
    moteurOCR().catch(() => {});
    boucleVisee();
  } catch (e) {
    dire("Caméra refusée ou indisponible (" + (e.name || "erreur") + "). Utilise « Photo » ou « Catalogue ».", "erreur");
  }
}

function fermerCamera() {
  arreterVisee();
  if (streamCamera) streamCamera.getTracks().forEach((t) => t.stop());
  streamCamera = null;
  const flux = $("flux");
  flux.srcObject = null;
  flux.hidden = true;
  $("guide").hidden = true;
  $("pasDeCamera").hidden = false;
  $("btnCapturer").disabled = true;
  $("cadreCamera").classList.remove("ouverte");
  $("cadreCamera").style.aspectRatio = "";
  $("cadreCamera").style.width = "";
  etat("");
}

function arreterVisee() {
  viseeActive = false;
  $("cadreCamera").classList.remove("cherche");
}

function demarrerSiCameraOuverte() {
  if (streamCamera && !viseeActive) boucleVisee();
}

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

// La visée en direct : on lit la carte cadrée en boucle, passe par passe, et
// l'on s'arrête dès qu'elle est reconnue — souvent à la première passe.
// Une image floue est sautée sans la passer à l'OCR.
async function boucleVisee() {
  if (viseeActive) return;
  viseeActive = true;
  $("cadreCamera").classList.add("cherche");
  let hesitations = 0;
  const continuer = () => viseeActive && !!streamCamera && $("feuille").hidden;
  while (continuer() && !$("vue-scanner").hidden) {
    const flux = $("flux");
    if (flux.readyState < 2 || !flux.videoWidth) { await attendre(200); continue; }
    const cadre = cadreVideo();
    if (mesurerNettete(flux, cadre) < SEUIL_NETTETE) {
      etat("Image floue — tiens le téléphone stable, ou touche la carte pour faire le point.");
      await attendre(350);
      continue;
    }
    etat("Recherche de la carte…");
    let r = null;
    try {
      r = await reconnaitreCarte(flux, cadre, true, continuer);
    } catch (e) {
      etat("");
      dire(e.message, "erreur");
      break;
    }
    if (!continuer()) break;
    if (r && r.certain) { traiterIdentification(r); break; }
    // Des candidates deux fois de suite : on laisse l'utilisateur choisir.
    if (r && r.candidats && r.candidats.length) {
      hesitations++;
      if (hesitations >= 2) { traiterIdentification(r); break; }
      etat("Presque… garde la carte immobile.");
    } else {
      hesitations = 0;
      etat("Je ne vois pas encore la carte — cadre-la bien, nom et code visibles.");
    }
  }
  viseeActive = false;
  $("cadreCamera").classList.remove("cherche");
}

function toucherPourFaireLePoint(evenement) {
  const flux = $("flux");
  if (!streamCamera || flux.hidden) return;
  const r = flux.getBoundingClientRect();
  const x = (evenement.clientX - r.left) / r.width;
  const y = (evenement.clientY - r.top) / r.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return;
  regagnerLaMiseAuPoint(x, y);
  etat("Mise au point…");
}

function capturer() {
  const flux = $("flux");
  if (!streamCamera || flux.readyState < 2 || !flux.videoWidth) return;
  lireCompletement(flux, cadreVideo());
}

async function photoChoisie(evenement) {
  const fichier = evenement.target.files && evenement.target.files[0];
  evenement.target.value = "";
  if (!fichier) return;
  const url = URL.createObjectURL(fichier);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // Une photo prise à la main n'est pas cadrée : on lit toute l'image.
    await lireCompletement(img, null);
  } catch (e) {
    dire("Cette image n'a pas pu être ouverte.", "erreur");
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ----- Démarrage -----

document.addEventListener("DOMContentLoaded", async () => {
  if (!exigerConnexion()) return;
  if (!(await verifierAcces())) return;

  document.querySelectorAll(".onglet").forEach((b) => b.addEventListener("click", () => montrerVue(b.dataset.vue)));
  $("btnCamera").addEventListener("click", ouvrirCamera);
  $("btnCapturer").addEventListener("click", capturer);
  $("flux").addEventListener("click", toucherPourFaireLePoint);
  $("fichierPhoto").addEventListener("change", photoChoisie);
  $("btnCatalogue").addEventListener("click", ouvrirCatalogue);
  $("filtreDeck").addEventListener("input", rendreDeck);
  $("btnFermerFiche").addEventListener("click", () => { fermerFiche(); demarrerSiCameraOuverte(); });
  $("voile").addEventListener("click", () => { fermerFiche(); demarrerSiCameraOuverte(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("feuille").hidden) { fermerFiche(); demarrerSiCameraOuverte(); }
  });
  // Le téléphone pivote : la vidéo change de proportions, le guide suit.
  window.addEventListener("resize", () => { if (streamCamera) placerGuide(); });
  // On coupe la caméra en quittant la page ou en la masquant.
  window.addEventListener("pagehide", fermerCamera);
  document.addEventListener("visibilitychange", () => { if (document.hidden) fermerCamera(); });

  try {
    await chargerTout();
    await completerFiches([...deck.keys()]);
  } catch (e) {
    dire("Impossible de charger tes cartes : " + messageErreur(e), "erreur");
  }
  rendreDeck();
});
