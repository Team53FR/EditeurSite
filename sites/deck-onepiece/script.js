// ===== Deck OnePiece — données, par compte =====
//
// Deux listes, chacune rattachée au compte connecté : ce qu'on POSSÈDE, et ce
// qu'on veut dans son DECK. Tout passe par l'API Supabase avec le jeton de
// session ; la RLS garantit en plus qu'un compte ne lit ni n'écrit jamais
// celles d'un autre.

const SUPABASE_URL = "https://uxedmplaeuonhhpxqpse.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_vtFaCnMEFpqYvzzoth9T_w_6XCA4JCt";

// Règles d'un deck One Piece : 50 cartes, 4 exemplaires au plus d'une même
// carte. Le Leader n'est pas compté à part ici.
const TAILLE_DECK = 50;
const MAX_EXEMPLAIRES = 4;

function _jetonCourant() {
  return localStorage.getItem("team53_token") || SUPABASE_ANON_KEY;
}

async function requeteSupabase(chemin, options) {
  options = options || {};
  const reponse = await fetch(`${SUPABASE_URL}/rest/v1/${chemin}`, Object.assign({}, options, {
    headers: Object.assign({
      "apikey": SUPABASE_ANON_KEY,
      "Authorization": `Bearer ${_jetonCourant()}`,
      "Content-Type": "application/json"
    }, options.headers || {})
  }));
  if (!reponse.ok) {
    const corps = await reponse.json().catch(() => null);
    const erreur = new Error((corps && corps.message) || "Une erreur est survenue.");
    erreur.status = reponse.status;
    throw erreur;
  }
  // « return=minimal » répond sans corps : on lit le texte brut.
  const texte = await reponse.text();
  return texte ? JSON.parse(texte) : null;
}

// ----- Session -----

function exigerConnexion() {
  const token = localStorage.getItem("team53_token");
  if (!token || token.split(".").length !== 3) {
    window.location.replace("../../connexion.html");
    return false;
  }
  return true;
}

function monIdentifiant() {
  return localStorage.getItem("team53_id");
}

// L'accès est relu sur le serveur AVANT de refuser l'entrée. La copie locale
// (team53_acces) est celle de la dernière connexion au portail : un accès
// accordé depuis, par l'administrateur, n'y figure pas encore. Refuser sur
// cette copie-là affichait donc un refus à tort, à quelqu'un qui venait
// justement d'être autorisé.
async function verifierAcces() {
  try {
    const lignes = await requeteSupabase(`users?id=eq.${monIdentifiant()}&select=acces`);
    const moi = lignes && lignes[0];
    if (moi) localStorage.setItem("team53_acces", JSON.stringify(Array.isArray(moi.acces) ? moi.acces : []));
  } catch (e) {
    // Hors ligne ou erreur : on se fie à la copie locale, sans bloquer à tort.
  }
  let acces = [];
  try { acces = JSON.parse(localStorage.getItem("team53_acces") || "[]"); } catch (e) {}
  if (!acces.includes("deck-onepiece")) {
    alert("Ce site ne vous est pas (encore) accessible. Demandez l'accès à l'administrateur.");
    window.location.replace("../../tableau-de-bord.html");
    return false;
  }
  return true;
}

// ----- État local, relu depuis la base au chargement -----

let collection = new Map();   // code -> { code, nom, quantite }
let deck = new Map();         // code -> { code, nom, quantite }

function nombreTotal(liste) {
  let total = 0;
  liste.forEach((c) => { total += c.quantite; });
  return total;
}

async function chargerTout() {
  const moi = monIdentifiant();
  const [cartes, lignesDeck] = await Promise.all([
    requeteSupabase(`onepiece_cartes?user_id=eq.${moi}&select=code,nom,quantite&order=code`),
    requeteSupabase(`onepiece_deck?user_id=eq.${moi}&select=code,nom,quantite&order=code`)
  ]);
  collection = new Map(cartes.map((c) => [c.code, c]));
  deck = new Map(lignesDeck.map((c) => [c.code, c]));
}

// ----- Écriture -----
//
// Une quantité à zéro supprime la ligne. Une quantité positive s'écrit par
// upsert sur la clé (compte, code) : l'écriture passe AVANT toute suppression,
// et ne peut donc jamais effacer une carte sans en poser l'état voulu.

async function fixerQuantiteCollection(code, nom, quantite) {
  const moi = monIdentifiant();
  if (quantite <= 0) {
    await requeteSupabase(`onepiece_cartes?user_id=eq.${moi}&code=eq.${encodeURIComponent(code)}`, {
      method: "DELETE", headers: { Prefer: "return=minimal" }
    });
    collection.delete(code);
    return;
  }
  const nomFinal = nom || (collection.get(code) && collection.get(code).nom) || null;
  await requeteSupabase("onepiece_cartes", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([{ user_id: moi, code, nom: nomFinal, quantite, maj_le: new Date().toISOString() }])
  });
  collection.set(code, { code, nom: nomFinal, quantite });
}

async function fixerQuantiteDeck(code, nom, quantite) {
  const moi = monIdentifiant();
  if (quantite <= 0) {
    await requeteSupabase(`onepiece_deck?user_id=eq.${moi}&code=eq.${encodeURIComponent(code)}`, {
      method: "DELETE", headers: { Prefer: "return=minimal" }
    });
    deck.delete(code);
    return;
  }
  // Une carte ne va jamais au-delà de 4 exemplaires dans un deck : la base le
  // refuserait aussi, mais on évite un aller-retour inutile.
  const borne = Math.min(MAX_EXEMPLAIRES, quantite);
  const nomFinal = nom || (deck.get(code) && deck.get(code).nom) || null;
  await requeteSupabase("onepiece_deck", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([{ user_id: moi, code, nom: nomFinal, quantite: borne, maj_le: new Date().toISOString() }])
  });
  deck.set(code, { code, nom: nomFinal, quantite: borne });
}

// Ajoute un exemplaire à la collection. Renvoie la nouvelle quantité.
async function ajouterACollection(code, nom) {
  const actuel = collection.get(code);
  const nouvelle = (actuel ? actuel.quantite : 0) + 1;
  await fixerQuantiteCollection(code, nom, nouvelle);
  return nouvelle;
}

// Ajoute un exemplaire au deck, dans la limite de 4. Renvoie { refuse, quantite }.
async function ajouterAuDeck(code, nom) {
  const actuel = deck.get(code);
  const quantite = actuel ? actuel.quantite : 0;
  if (quantite >= MAX_EXEMPLAIRES) return { refuse: true, quantite };
  await fixerQuantiteDeck(code, nom, quantite + 1);
  return { refuse: false, quantite: quantite + 1 };
}
