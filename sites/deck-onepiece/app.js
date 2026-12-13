// ===== Deck OnePiece — interface =====
//
// Tout ce qui vient de la base (noms, codes) passe par textContent : rien
// n'est jamais interprété comme du HTML.

const $ = (id) => document.getElementById(id);

let codeCourant = null;   // la carte affichée dans le panneau de résultat
let streamCamera = null;

// ----- Messages -----

function dire(texte, genre) {
  const m = $("messageScan");
  m.textContent = texte || "";
  m.className = "message" + (genre ? " " + genre : "");
}

function element(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined && texte !== null) e.textContent = texte;
  return e;
}

// ----- Onglets -----

function montrerVue(nom) {
  document.querySelectorAll(".onglet").forEach((b) => {
    const actif = b.dataset.vue === nom;
    b.classList.toggle("actif", actif);
    b.setAttribute("aria-selected", actif ? "true" : "false");
  });
  ["scanner", "collection", "deck"].forEach((v) => {
    $("vue-" + v).hidden = v !== nom;
  });
  if (nom === "collection") rendreCollection();
  if (nom === "deck") rendreDeck();
}

// ----- Ma collection -----

function rendreCollection() {
  const liste = $("listeCollection");
  liste.textContent = "";
  const filtre = $("filtreCollection").value.trim().toLowerCase();
  const cartes = [...collection.values()].filter((c) =>
    !filtre || c.code.toLowerCase().includes(filtre) || (c.nom || "").toLowerCase().includes(filtre));

  $("bilanCollection").textContent =
    collection.size + " carte" + (collection.size > 1 ? "s" : "") + " différente" + (collection.size > 1 ? "s" : "") +
    " · " + nombreTotal(collection) + " exemplaire" + (nombreTotal(collection) > 1 ? "s" : "");

  if (!cartes.length) {
    liste.appendChild(element("li", "vide",
      collection.size ? "Aucune carte ne correspond à la recherche." : "Ta collection est vide. Scanne ta première carte."));
    return;
  }

  cartes.forEach((c) => {
    const li = element("li", "ligne");
    const texte = element("div", "texte");
    texte.appendChild(element("strong", "code", c.code));
    if (c.nom) texte.appendChild(element("span", "nom", c.nom));
    const dansDeck = deck.get(c.code);
    if (dansDeck) texte.appendChild(element("span", "etiquette", "dans le deck ×" + dansDeck.quantite));
    li.appendChild(texte);

    const cmd = element("div", "commandes");
    cmd.appendChild(bouton("−", "Retirer un exemplaire", () => changer(() => fixerQuantiteCollection(c.code, c.nom, c.quantite - 1))));
    cmd.appendChild(element("span", "quantite", "×" + c.quantite));
    cmd.appendChild(bouton("+", "Ajouter un exemplaire", () => changer(() => fixerQuantiteCollection(c.code, c.nom, c.quantite + 1))));
    cmd.appendChild(bouton("🗑", "Supprimer de la collection", () => {
      if (confirm("Retirer « " + c.code + " » de ta collection ?")) {
        changer(() => fixerQuantiteCollection(c.code, c.nom, 0));
      }
    }, "supprimer"));
    li.appendChild(cmd);
    liste.appendChild(li);
  });
}

// ----- Mon deck -----

function rendreDeck() {
  const liste = $("listeDeck");
  liste.textContent = "";
  const total = nombreTotal(deck);
  const manquants = [...deck.values()].reduce((somme, d) => {
    const possedes = collection.get(d.code) ? collection.get(d.code).quantite : 0;
    return somme + Math.max(0, d.quantite - possedes);
  }, 0);

  let bilan = total + " / " + TAILLE_DECK + " cartes";
  if (total > 0 && total < TAILLE_DECK) bilan += " · il en manque " + (TAILLE_DECK - total);
  if (manquants > 0) bilan += " · il te manque " + manquants + " exemplaire" + (manquants > 1 ? "s" : "") + " pour jouer ce deck";
  $("bilanDeck").textContent = bilan;
  $("remplissageDeck").style.width = Math.min(100, (total / TAILLE_DECK) * 100) + "%";

  const trop = total > TAILLE_DECK;
  $("avertissementDeck").hidden = !trop;
  $("avertissementDeck").textContent = trop
    ? "Le deck dépasse " + TAILLE_DECK + " cartes : retires-en " + (total - TAILLE_DECK) + " pour pouvoir le jouer."
    : "";

  if (!deck.size) {
    liste.appendChild(element("li", "vide", "Ton deck est vide. Scanne une carte puis « Ajouter à mon deck »."));
    return;
  }

  [...deck.values()].forEach((d) => {
    const possedes = collection.get(d.code) ? collection.get(d.code).quantite : 0;
    const li = element("li", "ligne");
    const texte = element("div", "texte");
    texte.appendChild(element("strong", "code", d.code));
    if (d.nom) texte.appendChild(element("span", "nom", d.nom));
    const statut = possedes >= d.quantite
      ? element("span", "etiquette possede", "✓ possédée (" + possedes + "/" + d.quantite + ")")
      : element("span", "etiquette manque", possedes
          ? "manque " + (d.quantite - possedes) + " (" + possedes + "/" + d.quantite + ")"
          : "non possédée");
    texte.appendChild(statut);
    li.appendChild(texte);

    const cmd = element("div", "commandes");
    cmd.appendChild(bouton("−", "Retirer un exemplaire du deck", () => changer(() => fixerQuantiteDeck(d.code, d.nom, d.quantite - 1))));
    cmd.appendChild(element("span", "quantite", "×" + d.quantite));
    const plein = d.quantite >= MAX_EXEMPLAIRES;
    const plus = bouton("+", plein ? "Maximum 4 exemplaires dans un deck" : "Ajouter un exemplaire au deck",
      () => changer(() => fixerQuantiteDeck(d.code, d.nom, d.quantite + 1)));
    plus.disabled = plein;
    cmd.appendChild(plus);
    cmd.appendChild(bouton("🗑", "Retirer du deck", () => changer(() => fixerQuantiteDeck(d.code, d.nom, 0)), "supprimer"));
    li.appendChild(cmd);
    liste.appendChild(li);
  });
}

function bouton(texte, titre, action, classe) {
  const b = element("button", "bouton-petit" + (classe ? " " + classe : ""), texte);
  b.type = "button";
  b.title = titre;
  b.setAttribute("aria-label", titre);
  b.addEventListener("click", action);
  return b;
}

// Toute modification passe ici : on écrit, puis on redessine tout, car une
// carte de la collection apparaît aussi dans le deck et inversement.
async function changer(ecriture) {
  try {
    await ecriture();
    rafraichirTout();
  } catch (e) {
    alert("Enregistrement impossible : " + e.message);
  }
}

function rafraichirTout() {
  rendreCollection();
  rendreDeck();
  if (codeCourant) afficherStatut(codeCourant);
}

// ----- Résultat d'un scan -----

function afficherCode(code, votes) {
  codeCourant = code;
  $("codeLu").textContent = code;
  const connue = collection.get(code) || deck.get(code);
  $("champNom").value = (connue && connue.nom) || "";
  $("resultat").hidden = false;
  afficherStatut(code);
  $("resultat").scrollIntoView({ behavior: "smooth", block: "nearest" });
  dire(votes && votes < 2 ? "Code lu une seule fois : vérifie qu'il correspond à la carte." : "", votes && votes < 2 ? "attention" : "");
}

function afficherStatut(code) {
  const possedee = collection.get(code);
  const statut = $("statutCarte");
  statut.className = "statut " + (possedee ? "deja" : "neuve");
  statut.textContent = possedee
    ? "✓ Déjà dans ta collection : ×" + possedee.quantite
    : "Pas encore dans ta collection.";

  const dansDeck = deck.get(code);
  const total = nombreTotal(deck);
  const btnDeck = $("btnAjouterDeck");
  let note = "";
  let bloque = false;
  if (dansDeck && dansDeck.quantite >= MAX_EXEMPLAIRES) {
    note = "Déjà 4 exemplaires dans ton deck : c'est le maximum.";
    bloque = true;
  } else if (total >= TAILLE_DECK) {
    note = "Ton deck est plein (" + TAILLE_DECK + " cartes).";
    bloque = true;
  } else if (dansDeck) {
    note = "Dans ton deck : ×" + dansDeck.quantite + " — on en ajoute un.";
  }
  btnDeck.disabled = bloque;
  $("noteDeck").textContent = note;
}

async function ajouterCollection() {
  const nom = $("champNom").value.trim();
  try {
    const nouvelle = await ajouterACollection(codeCourant, nom);
    dire("Ajouté : tu en as " + nouvelle + " dans ta collection.", "ok");
    rafraichirTout();
  } catch (e) {
    dire("Enregistrement impossible : " + e.message, "erreur");
  }
}

async function ajouterDeck() {
  const nom = $("champNom").value.trim();
  try {
    const r = await ajouterAuDeck(codeCourant, nom);
    if (r.refuse) {
      dire("Maximum 4 exemplaires d'une même carte dans un deck.", "attention");
      return;
    }
    dire("Ajouté au deck : ×" + r.quantite + ".", "ok");
    rafraichirTout();
  } catch (e) {
    dire("Enregistrement impossible : " + e.message, "erreur");
  }
}

// ----- Lecture d'une carte -----

function occupe(actif) {
  ["btnCapturer", "btnCamera"].forEach((id) => { $(id).disabled = actif; });
  document.body.classList.toggle("occupe", actif);
}

// En dessous de ce score (variance du laplacien, voir mesurerNettete), la
// lecture est presque toujours vouée à l'échec. Calibré sur une photo nette de
// carte : voir le banc de test.
const SEUIL_NETTETE = 120;

async function lireDepuis(source, cadre) {
  occupe(true);
  dire("Lecture de la carte… (la première fois, le lecteur se charge)");
  try {
    if (mesurerNettete(source, cadre) < SEUIL_NETTETE) {
      dire("Image un peu floue. Tiens le téléphone stable, rapproche-toi du code, puis tape sur la carte pour faire le point.", "attention");
    }
    const r = await reconnaitreCode(source, cadre);
    if (!r) {
      dire("Je n'arrive pas à lire le code. Améliore la lumière, évite les reflets, cadre bien la carte ou saisis le code à la main.", "erreur");
      return;
    }
    afficherCode(r.code, r.votes);
  } catch (e) {
    dire(e.message, "erreur");
  } finally {
    occupe(false);
  }
}

// Cadrage de la carte dans la vidéo, en fractions : le même que le guide
// affiché, et donc la zone lue.
function cadreVideo() {
  const flux = $("flux");
  return cadreCarte(flux.videoWidth, flux.videoHeight);
}

// Le guide suit le format réel de la vidéo : c'est lui qui dit où cadrer.
function placerGuide() {
  const flux = $("flux");
  const c = cadreVideo();
  const g = $("guide");
  g.style.left = (c.x0 * 100) + "%";
  g.style.top = (c.y0 * 100) + "%";
  g.style.width = ((c.x1 - c.x0) * 100) + "%";
  g.style.height = ((c.y1 - c.y0) * 100) + "%";
  $("cadreCamera").style.aspectRatio = flux.videoWidth + " / " + flux.videoHeight;
  g.hidden = false;
}

// Une meilleure netteté : mise au point continue, et, si le téléphone sait,
// un point de mise au point choisi par l'utilisateur. Chaque réglage est
// optionnel : un navigateur qui ne les connaît pas garde son comportement.
async function regagnerLaMiseAuPoint(x, y) {
  if (!streamCamera) return;
  const piste = streamCamera.getVideoTracks()[0];
  if (!piste || !piste.getCapabilities) return;
  const cap = piste.getCapabilities();
  const avance = [];
  if (x !== undefined && cap.focusMode && cap.focusMode.includes("single-shot")) {
    avance.push({ focusMode: "single-shot", pointsOfInterest: [{ x: x, y: y }] });
  }
  try {
    if (avance.length) {
      await piste.applyConstraints({ advanced: avance });
      await new Promise((r) => setTimeout(r, 900));
    }
    if (cap.focusMode && cap.focusMode.includes("continuous")) {
      await piste.applyConstraints({ advanced: [{ focusMode: "continuous" }] });
    }
  } catch (e) {
    // Pas de réglage possible sur cet appareil : on reste sur le réglage actuel.
  }
}

async function ouvrirCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    dire("La caméra n'est pas accessible ici. Utilise « Prendre une photo » ou saisis le code.", "attention");
    return;
  }
  try {
    // Haute définition demandée : le navigateur prend ce qu'il a de mieux,
    // jusqu'à 1080p. Le cadrage et la lecture se font à cette résolution.
    // 4K demandé : à 1080p, une carte ne fait que ~900 px de haut et son code
    // devient illisible pour l'OCR (mesuré). Le navigateur prend le meilleur
    // format que l'appareil propose ; sur la plupart des téléphones, c'est 4K.
    streamCamera = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 3840 },
        height: { ideal: 2160 }
      },
      audio: false
    });
    const flux = $("flux");
    flux.srcObject = streamCamera;
    await flux.play();
    flux.hidden = false;
    placerGuide();
    $("pasDeCamera").hidden = true;
    $("btnCamera").hidden = true;
    $("btnCapturer").hidden = false;
    $("aideCamera").hidden = false;
    regagnerLaMiseAuPoint();
    dire("");
  } catch (e) {
    dire("Caméra refusée ou indisponible (" + (e.name || "erreur") + "). Utilise « Prendre une photo » ou saisis le code.", "erreur");
  }
}

// Toucher la vidéo fait le point à cet endroit : le code est petit, et c'est
// souvent lui qui flou, pas le reste.
function toucherPourFaireLePoint(evenement) {
  const flux = $("flux");
  if (!streamCamera || flux.hidden) return;
  const r = flux.getBoundingClientRect();
  const x = (evenement.clientX - r.left) / r.width;
  const y = (evenement.clientY - r.top) / r.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return;
  regagnerLaMiseAuPoint(x, y);
}

function capturer() {
  const flux = $("flux");
  if (flux.readyState < 2 || !flux.videoWidth) {
    dire("La caméra n'a pas encore d'image. Patiente une seconde.", "attention");
    return;
  }
  // On lit la carte cadrée, à la résolution native de la vidéo.
  lireDepuis(flux, cadreVideo());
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
    await lireDepuis(img, null);
  } catch (e) {
    dire("Cette image n'a pas pu être ouverte.", "erreur");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function codeSaisi(evenement) {
  evenement.preventDefault();
  const saisie = $("champCode").value;
  const code = lireCode(saisie);
  if (!code) {
    dire("Ce n'est pas un code de carte reconnu. Il ressemble à OP18-044.", "erreur");
    return;
  }
  $("champCode").value = "";
  afficherCode(code, null);
}

// ----- Démarrage -----

document.addEventListener("DOMContentLoaded", async () => {
  if (!exigerConnexion()) return;
  if (!(await verifierAcces())) return;

  document.querySelectorAll(".onglet").forEach((b) => {
    b.addEventListener("click", () => montrerVue(b.dataset.vue));
  });
  $("btnCamera").addEventListener("click", ouvrirCamera);
  $("btnCapturer").addEventListener("click", capturer);
  $("flux").addEventListener("click", toucherPourFaireLePoint);
  $("fichierPhoto").addEventListener("change", photoChoisie);
  $("formCode").addEventListener("submit", codeSaisi);
  $("btnPlusCollection").addEventListener("click", ajouterCollection);
  $("btnAjouterDeck").addEventListener("click", ajouterDeck);
  $("filtreCollection").addEventListener("input", rendreCollection);

  // On coupe la caméra en quittant la page : sinon le voyant reste allumé.
  window.addEventListener("pagehide", () => {
    if (streamCamera) streamCamera.getTracks().forEach((t) => t.stop());
  });

  try {
    await chargerTout();
    rafraichirTout();
  } catch (e) {
    dire("Impossible de charger tes cartes : " + e.message, "erreur");
  }
});
