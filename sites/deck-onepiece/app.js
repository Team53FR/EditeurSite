// ===== Deck OnePiece — interface =====
//
// Pensée pour le téléphone : la barre d'onglets est en bas (sous le pouce),
// la visée se lance seule à l'ouverture de la longue-vue, et une carte
// s'ouvre en « avis de recherche » qui monte du bas de l'écran.
//
// Tout ce qui vient de la base ou du catalogue passe par textContent : rien
// n'est jamais interprété comme du HTML.

const $ = (id) => document.getElementById(id);

let streamCamera = null;
let viseeActive = false;
let codeOuvert = null;           // la carte affichée dans l'avis de recherche
const fiches = new Map();        // code -> fiche du catalogue (affichage)
let filtreCouleur = "";

const COULEURS = { Red: "Rouge", Green: "Vert", Blue: "Bleu", Purple: "Violet", Black: "Noir", Yellow: "Jaune" };
const TYPES = { Leader: "Leader", Character: "Personnage", Event: "Événement", Stage: "Lieu" };
// Les attributs, tels qu'imprimés sur les cartes françaises.
const ATTRIBUTS = { Slash: "Taille", Strike: "Frappe", Ranged: "Distance", Special: "Spécial", Wisdom: "Sagesse" };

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

function formaterCote(n) {
  if (typeof n !== "number") return null;
  return n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " $";
}

function nomDe(code) {
  const f = fiches.get(code);
  const enBase = collection.get(code) || deck.get(code);
  return (f && f.nom) || (enBase && enBase.nom) || code;
}

function vibrer() { try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) {} }

// Les fiches du catalogue pour une liste de codes, extension par extension.
async function completerFiches(codes) {
  const manquants = codes.filter((c) => !fiches.has(c));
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
  ["scanner", "collection", "deck"].forEach((v) => { $("vue-" + v).hidden = v !== nom; });
  // Hors de la longue-vue, on éteint la caméra : batterie et vie privée.
  if (nom !== "scanner") fermerCamera();
  if (nom === "collection") rendreCollection();
  if (nom === "deck") rendreDeck();
  window.scrollTo(0, 0);
}

function majCompteurs() {
  const t = nombreTotal(collection);
  $("compteurTresor").textContent = t ? String(t) : "";
  const d = nombreTotal(deck);
  $("compteurDeck").textContent = d ? d + "/" + TAILLE_DECK : "";
}

// ----- Avis de recherche (une carte dans une liste) -----

function affiche(code, badge, etiquette, classeEtiquette) {
  const f = fiches.get(code);
  const li = element("li", "affiche");
  const b = element("button", "affiche-bouton");
  b.type = "button";
  b.setAttribute("aria-label", nomDe(code) + ", " + code + (badge ? ", " + badge : ""));
  b.appendChild(element("span", "affiche-titre", "WANTED"));
  const cadre = element("span", "affiche-cadre");
  if (f && f.image) {
    const img = element("img");
    img.src = f.image;
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    // Image introuvable : la tête de mort plutôt qu'un cadre vide pour toujours.
    img.onerror = () => { img.replaceWith(element("span", "affiche-vide", "☠")); };
    cadre.appendChild(img);
  } else {
    cadre.appendChild(element("span", "affiche-vide", "☠"));
  }
  b.appendChild(cadre);
  b.appendChild(element("span", "affiche-nom", nomDe(code)));
  b.appendChild(element("span", "affiche-code", code));
  if (badge) b.appendChild(element("span", "affiche-badge", badge));
  if (etiquette) b.appendChild(element("span", "affiche-etiquette " + (classeEtiquette || ""), etiquette));
  couleursDe(f).forEach((c) => b.classList.add("couleur-" + c.toLowerCase()));
  b.addEventListener("click", () => ouvrirFiche(code));
  li.appendChild(b);
  return li;
}

// ----- Le trésor -----

function rendreCollection() {
  const liste = $("listeCollection");
  liste.textContent = "";
  const cartes = [...collection.values()];
  const prime = cartes.reduce((s, c) => {
    const f = fiches.get(c.code);
    return s + (f && typeof f.cote === "number" ? f.cote * c.quantite : 0);
  }, 0);

  const bilan = $("bilanCollection");
  bilan.textContent = "";
  [["Cartes", String(collection.size)],
   ["Exemplaires", String(nombreTotal(collection))],
   ["Prime du trésor", formaterCote(prime) || "—"]].forEach(([l, v]) => {
    const bloc = element("div", "chiffre");
    bloc.appendChild(element("span", "chiffre-valeur", v));
    bloc.appendChild(element("span", "chiffre-libelle", l));
    bilan.appendChild(bloc);
  });

  // Les pastilles de couleur : seulement celles présentes dans le trésor.
  const zone = $("couleursCollection");
  zone.textContent = "";
  const presentes = new Set();
  cartes.forEach((c) => couleursDe(fiches.get(c.code)).forEach((x) => presentes.add(x)));
  if (presentes.size > 1) {
    [["", "Toutes"]].concat([...presentes].map((c) => [c, COULEURS[c]])).forEach(([cle, libelle]) => {
      const p = element("button", "pastille" + (cle ? " couleur-" + cle.toLowerCase() : "") + (filtreCouleur === cle ? " active" : ""), libelle);
      p.type = "button";
      p.setAttribute("aria-pressed", filtreCouleur === cle ? "true" : "false");
      p.addEventListener("click", () => { filtreCouleur = cle; rendreCollection(); });
      zone.appendChild(p);
    });
  } else {
    filtreCouleur = "";
  }

  const filtre = $("filtreCollection").value.trim().toLowerCase();
  const visibles = cartes.filter((c) => {
    if (filtreCouleur && !couleursDe(fiches.get(c.code)).includes(filtreCouleur)) return false;
    if (!filtre) return true;
    return c.code.toLowerCase().includes(filtre) || nomDe(c.code).toLowerCase().includes(filtre);
  });

  if (!visibles.length) {
    liste.appendChild(element("li", "vide",
      collection.size ? "Aucune carte ne correspond." : "Ton trésor est vide. Pars repérer ta première carte !"));
  } else {
    visibles.forEach((c) => {
      const d = deck.get(c.code);
      liste.appendChild(affiche(c.code, "×" + c.quantite, d ? "⚓ deck ×" + d.quantite : "", "dans-deck"));
    });
  }
  majCompteurs();
}

// ----- Le deck -----

function rendreDeck() {
  const liste = $("listeDeck");
  liste.textContent = "";
  const total = nombreTotal(deck);
  const manquants = [...deck.values()].reduce((s, d) => {
    const p = collection.get(d.code) ? collection.get(d.code).quantite : 0;
    return s + Math.max(0, d.quantite - p);
  }, 0);

  const bilan = $("bilanDeck");
  bilan.textContent = "";
  [["Cartes", total + " / " + TAILLE_DECK],
   ["À trouver", String(manquants)],
   ["Différentes", String(deck.size)]].forEach(([l, v]) => {
    const bloc = element("div", "chiffre");
    bloc.appendChild(element("span", "chiffre-valeur", v));
    bloc.appendChild(element("span", "chiffre-libelle", l));
    bilan.appendChild(bloc);
  });
  $("remplissageDeck").style.width = Math.min(100, (total / TAILLE_DECK) * 100) + "%";

  const trop = total > TAILLE_DECK;
  $("avertissementDeck").hidden = !trop;
  $("avertissementDeck").textContent = trop
    ? "Le deck dépasse " + TAILLE_DECK + " cartes : retires-en " + (total - TAILLE_DECK) + "." : "";

  if (!deck.size) {
    liste.appendChild(element("li", "vide", "Ton deck est vide. Repère une carte puis « Embarquer » dans le deck."));
  } else {
    [...deck.values()].forEach((d) => {
      const p = collection.get(d.code) ? collection.get(d.code).quantite : 0;
      const ok = p >= d.quantite;
      liste.appendChild(affiche(d.code, "×" + d.quantite,
        ok ? "✓ en main" : (p ? "manque " + (d.quantite - p) : "à trouver"), ok ? "possede" : "manque"));
    });
  }
  majCompteurs();
}

// ----- La fiche (avis de recherche qui monte du bas) -----

function ligneInfo(table, libelle, valeur) {
  if (valeur === null || valeur === undefined || valeur === "") return;
  const dt = element("dt", null, libelle);
  const dd = element("dd", null, String(valeur));
  table.appendChild(dt);
  table.appendChild(dd);
}

function compteur(libelle, valeur, max, moins, plus, note) {
  const bloc = element("div", "compteur-ligne");
  const texte = element("div", "compteur-texte");
  texte.appendChild(element("span", "compteur-libelle", libelle));
  if (note) texte.appendChild(element("span", "compteur-note", note));
  bloc.appendChild(texte);
  const cmd = element("div", "stepper");
  const bm = element("button", "stepper-bouton", "−");
  bm.type = "button";
  bm.setAttribute("aria-label", "Retirer un exemplaire — " + libelle);
  bm.disabled = valeur <= 0;
  bm.addEventListener("click", moins);
  const v = element("span", "stepper-valeur", String(valeur));
  const bp = element("button", "stepper-bouton plus", "+");
  bp.type = "button";
  bp.setAttribute("aria-label", "Ajouter un exemplaire — " + libelle);
  bp.disabled = valeur >= max;
  bp.addEventListener("click", plus);
  cmd.appendChild(bm); cmd.appendChild(v); cmd.appendChild(bp);
  bloc.appendChild(cmd);
  return bloc;
}

async function ouvrirFiche(code, ficheConnue) {
  arreterVisee();
  codeOuvert = code;
  if (ficheConnue) fiches.set(code, ficheConnue);
  $("voile").hidden = false;
  $("feuille").hidden = false;
  document.body.classList.add("feuille-ouverte");
  rendreFiche();
  if (!fiches.has(code)) {
    const f = await ficheCarte(code);
    if (f) fiches.set(code, f);
    if (codeOuvert === code) rendreFiche();
  }
  $("btnFermerFiche").focus();
}

function rendreFiche() {
  const code = codeOuvert;
  const f = fiches.get(code);
  const zone = $("feuilleContenu");
  zone.textContent = "";

  const poster = element("article", "poster");
  couleursDe(f).forEach((c) => poster.classList.add("couleur-" + c.toLowerCase()));
  poster.appendChild(element("p", "poster-wanted", "WANTED"));
  const cadre = element("div", "poster-cadre");
  if (f && f.image) {
    const img = element("img");
    img.src = f.image;
    img.alt = "Carte " + (f.nom || code);
    cadre.appendChild(img);
  } else {
    cadre.appendChild(element("span", "affiche-vide", "☠"));
  }
  poster.appendChild(cadre);
  poster.appendChild(element("p", "poster-mention", "DEAD OR ALIVE"));
  const titre = element("h2", "poster-nom", (f && f.nom) || nomDe(code));
  titre.id = "ficheNom";
  poster.appendChild(titre);
  poster.appendChild(element("p", "poster-code", code + (f && f.rarete ? " · " + f.rarete : "")));
  const cote = f ? formaterCote(f.cote) : null;
  if (cote) {
    const prime = element("p", "poster-prime");
    prime.appendChild(element("span", "prime-libelle", "Prime"));
    prime.appendChild(element("span", "prime-valeur", cote));
    poster.appendChild(prime);
  }
  zone.appendChild(poster);

  // Le verdict, en premier et en grand : c'est la question qu'on se pose.
  const possedee = collection.get(code);
  zone.appendChild(element("p", "verdict " + (possedee ? "deja" : "neuve"),
    possedee ? "✓ Déjà dans ton trésor — ×" + possedee.quantite : "✦ Nouvelle prise ! Pas encore dans ton trésor."));

  // Les compteurs : on ajoute ou retire d'un pouce, sans quitter la fiche.
  const nom = (f && f.nom) || (possedee && possedee.nom) || null;
  const qT = possedee ? possedee.quantite : 0;
  const dansDeck = deck.get(code);
  const qD = dansDeck ? dansDeck.quantite : 0;
  const totalDeck = nombreTotal(deck);
  const maxDeck = Math.min(MAX_EXEMPLAIRES, qD + Math.max(0, TAILLE_DECK - totalDeck));
  const noteDeck = qD >= MAX_EXEMPLAIRES ? "4 exemplaires : le maximum"
    : totalDeck >= TAILLE_DECK && !qD ? "Deck plein (" + TAILLE_DECK + ")" : "4 exemplaires au plus";
  const compteurs = element("div", "compteurs");
  compteurs.appendChild(compteur("💰 Mon trésor", qT, 999,
    () => modifier(() => fixerQuantiteCollection(code, nom, qT - 1)),
    () => modifier(() => fixerQuantiteCollection(code, nom, qT + 1))));
  compteurs.appendChild(compteur("⚓ Mon deck", qD, maxDeck,
    () => modifier(() => fixerQuantiteDeck(code, nom, qD - 1)),
    () => modifier(() => fixerQuantiteDeck(code, nom, qD + 1)), noteDeck));
  zone.appendChild(compteurs);

  if (f) {
    const infos = element("dl", "infos");
    ligneInfo(infos, "Couleur", couleursDe(f).map((c) => COULEURS[c]).join(" / "));
    ligneInfo(infos, "Type", TYPES[f.type] || f.type);
    ligneInfo(infos, "Coût", f.cout);
    ligneInfo(infos, "Vie", f.vie);
    ligneInfo(infos, "Puissance", f.puissance);
    ligneInfo(infos, "Contre", f.contre ? "+" + f.contre : "");
    ligneInfo(infos, "Attribut", String(f.attribut || "").split(/\s*\/\s*/).map((a) => ATTRIBUTS[a] || a).join(" / "));
    ligneInfo(infos, "Familles", f.familles);
    ligneInfo(infos, "Extension", f.nomExtension ? f.nomExtension + " (" + f.extension + ")" : "");
    zone.appendChild(infos);
    if (f.effet) zone.appendChild(element("p", "effet", f.effet));
    zone.appendChild(element("p", "source", "Fiche et cote : optcgapi.com (textes en anglais)."));
  } else {
    zone.appendChild(element("p", "note-fiche", "Cette carte n'est pas (encore) dans le catalogue : seul son code est connu."));
  }

  const actions = element("div", "actions-fiche");
  const autre = element("button", "bouton sceau", "🔭 Repérer une autre carte");
  autre.type = "button";
  autre.addEventListener("click", () => { fermerFiche(); montrerVue("scanner"); demarrerSiCameraOuverte(); });
  actions.appendChild(autre);
  zone.appendChild(actions);
}

function fermerFiche() {
  codeOuvert = null;
  $("feuille").hidden = true;
  $("voile").hidden = true;
  document.body.classList.remove("feuille-ouverte");
}

// Une écriture, puis tout se redessine : une carte du trésor apparaît aussi
// dans le deck et inversement.
async function modifier(ecriture) {
  try {
    await ecriture();
    vibrer();
  } catch (e) {
    alert("Enregistrement impossible : " + e.message);
  }
  if (codeOuvert) rendreFiche();
  rendreCollection();
  rendreDeck();
}

// ----- Choix entre cartes candidates -----

function afficherChoix(candidats) {
  arreterVisee();
  codeOuvert = null;
  candidats.forEach((f) => fiches.set(f.code, f));
  const zone = $("feuilleContenu");
  zone.textContent = "";
  zone.appendChild(element("h2", "choix-titre", "Laquelle as-tu en main ?"));
  zone.appendChild(element("p", "choix-texte", "La lecture hésite entre ces cartes. Touche la bonne."));
  const grille = element("ul", "mur choix");
  // Les fiches candidates sont déjà en mémoire (ci-dessus) : le clic d'une
  // affiche ouvre donc directement la bonne fiche.
  candidats.forEach((f) => grille.appendChild(affiche(f.code)));
  zone.appendChild(grille);
  const aucune = element("button", "bouton secondaire", "Aucune : je réessaie");
  aucune.type = "button";
  aucune.addEventListener("click", () => { fermerFiche(); demarrerSiCameraOuverte(); });
  zone.appendChild(aucune);
  $("voile").hidden = false;
  $("feuille").hidden = false;
  document.body.classList.add("feuille-ouverte");
}

// ----- Ce que donne une lecture -----

function traiterIdentification(r) {
  if (!r) return false;
  if (r.certain) { vibrer(); ouvrirFiche(r.code, r.fiche); return true; }
  if (r.candidats && r.candidats.length) { vibrer(); afficherChoix(r.candidats); return true; }
  if (r.code) { ouvrirFiche(r.code, null); return true; }
  return false;
}

// Lecture complète (photo, ou appui sur le déclencheur).
async function lireCompletement(source, cadre) {
  arreterVisee();
  $("btnCapturer").disabled = true;
  dire("");
  etat("Lecture de la carte…");
  try {
    if (mesurerNettete(source, cadre) < SEUIL_NETTETE) {
      etat("Image un peu floue… je tente quand même.");
    }
    const r = await identifierCarte(await lireTextes(source, cadre, false));
    if (!traiterIdentification(r)) {
      etat("");
      dire("Carte non reconnue. Plus de lumière, moins de reflets, la carte bien dans le cadre — ou cherche-la par son code.", "erreur");
      demarrerSiCameraOuverte();
    } else {
      etat("");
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
// l'écran : une caméra en portrait (9:16) donnerait sinon une longue-vue plus
// haute que le téléphone, et le déclencheur passerait sous la ligne de
// flottaison.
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
    dire("La caméra n'est pas accessible ici. Utilise « Photo » ou « Chercher ».", "attention");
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
    boucleVisee();
  } catch (e) {
    dire("Caméra refusée ou indisponible (" + (e.name || "erreur") + "). Utilise « Photo » ou « Chercher ».", "erreur");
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

// La visée en direct : on lit la carte cadrée en boucle, et l'on s'arrête dès
// qu'elle est reconnue. Une image floue est sautée sans la passer à l'OCR.
async function boucleVisee() {
  if (viseeActive) return;
  viseeActive = true;
  $("cadreCamera").classList.add("cherche");
  let hesitations = 0;
  while (viseeActive && streamCamera && !$("vue-scanner").hidden && $("feuille").hidden) {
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
      r = await identifierCarte(await lireTextes(flux, cadre, true));
    } catch (e) {
      etat("");
      dire(e.message, "erreur");
      break;
    }
    if (!viseeActive) break;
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

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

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

// ----- Recherche par code ou par nom -----

let _minuterieRecherche = null;

function basculerRecherche() {
  const f = $("formCode");
  f.hidden = !f.hidden;
  if (!f.hidden) $("champCode").focus();
}

function suggestionsVides(texte) {
  const ul = $("suggestions");
  ul.textContent = "";
  if (texte) ul.appendChild(element("li", "suggestion-info", texte));
}

async function chercher() {
  const saisie = $("champCode").value.trim();
  const code = lireCode(saisie);
  if (code) { suggestionsVides(""); ouvrirFiche(code); return; }
  if (saisie.length < 3) { suggestionsVides(saisie ? "Encore quelques lettres…" : ""); return; }
  suggestionsVides("Recherche dans le catalogue…");
  const catalogue = await chargerToutLeCatalogue();
  if ($("champCode").value.trim() !== saisie) return;   // la saisie a changé entre-temps
  const q = normaliserTexte(saisie);
  const trouvees = [...catalogue.values()]
    .filter((f) => normaliserTexte(f.nom).includes(q) || f.code.toLowerCase().includes(q))
    .slice(0, 12);
  const ul = $("suggestions");
  ul.textContent = "";
  if (!trouvees.length) { suggestionsVides("Aucune carte trouvée."); return; }
  trouvees.forEach((f) => {
    const li = element("li");
    const b = element("button", "suggestion");
    b.type = "button";
    if (f.image) {
      const img = element("img");
      img.src = f.image; img.alt = ""; img.loading = "lazy";
      b.appendChild(img);
    }
    const t = element("span", "suggestion-texte");
    t.appendChild(element("strong", null, f.nom));
    t.appendChild(element("span", null, f.code + (collection.get(f.code) ? " · ✓ ×" + collection.get(f.code).quantite : "")));
    b.appendChild(t);
    b.addEventListener("click", () => ouvrirFiche(f.code, f));
    li.appendChild(b);
    ul.appendChild(li);
  });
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
  $("btnRecherche").addEventListener("click", basculerRecherche);
  $("formCode").addEventListener("submit", (e) => { e.preventDefault(); chercher(); });
  $("champCode").addEventListener("input", () => {
    clearTimeout(_minuterieRecherche);
    _minuterieRecherche = setTimeout(chercher, 350);
  });
  $("filtreCollection").addEventListener("input", rendreCollection);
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
    await completerFiches([...collection.keys(), ...deck.keys()]);
  } catch (e) {
    dire("Impossible de charger tes cartes : " + e.message, "erreur");
  }
  rendreCollection();
  rendreDeck();
});
