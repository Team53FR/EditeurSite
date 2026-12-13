// ===== Mise à jour du catalogue français des cartes =====
//
// Lit la liste officielle des cartes en français (fr.onepiece-cardgame.com)
// et en tire un fichier JSON par extension dans ../catalogue/, plus un index.
// Le site lit ensuite ces fichiers depuis sa propre adresse : le site officiel
// refuse les appels venant d'un autre site (pas de CORS), ce qui interdit de
// l'interroger depuis le navigateur.
//
// À relancer à chaque nouvelle extension :
//     node sites/deck-onepiece/outils/maj-catalogue.mjs
//
// Les requêtes sont espacées : une page par seconde, pas davantage.

import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = "https://fr.onepiece-cardgame.com";
const DOSSIER = join(dirname(fileURLToPath(import.meta.url)), "..", "catalogue");
const PAUSE_MS = 1000;

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function decoder(t) {
  return String(t || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

// Le contenu d'un bloc <div class="NOM">…</div>, sans son titre <h3>.
function champ(bloc, classe) {
  const m = bloc.match(new RegExp('<div class="' + classe + '">([\\s\\S]*?)</div>'));
  if (!m) return null;
  return decoder(m[1].replace(/<h3>[\s\S]*?<\/h3>/, ""));
}

function nombreOuNull(v) {
  if (v === null || v === undefined || v === "-" || v === "") return null;
  const n = Number(String(v).replace(/[^\d-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

// Une carte (une variante) de la liste officielle.
function lireCarte(id, bloc) {
  const info = [...(bloc.match(/<div class="infoCol">([\s\S]*?)<\/div>/) || ["", ""])[1].matchAll(/<span>([\s\S]*?)<\/span>/g)]
    .map((m) => decoder(m[1]));
  const coutBloc = bloc.match(/<div class="cost"><h3>([^<]*)<\/h3>([\s\S]*?)<\/div>/);
  const estVie = coutBloc && /vie/i.test(coutBloc[1]);
  const valeurCout = coutBloc ? decoder(coutBloc[2]) : null;
  const attributs = [...bloc.matchAll(/<i>([^<]+)<\/i>/g)].map((m) => decoder(m[1]));
  const image = (bloc.match(/data-src="([^"]+)"/) || [])[1] || "";
  const produit = champ(bloc, "getInfo");
  return {
    id,                                   // OP18-061_p1 : la variante
    code: info[0] || id.split("_")[0],    // OP18-061 : le numéro imprimé
    rarete: info[1] || "",
    categorie: info[2] || "",             // LEADER, PERSONNAGE, ÉVÉNEMENT, LIEU
    nom: decoder((bloc.match(/<div class="cardName">([\s\S]*?)<\/div>/) || [])[1]),
    cout: estVie ? null : nombreOuNull(valeurCout),
    vie: estVie ? nombreOuNull(valeurCout) : null,
    attribut: attributs.join("/"),
    puissance: nombreOuNull(champ(bloc, "power")),
    contre: nombreOuNull(champ(bloc, "counter")),
    couleur: champ(bloc, "color") || "",
    familles: champ(bloc, "feature") || "",
    effet: champ(bloc, "text") || "",
    declencheur: champ(bloc, "trigger") || "",
    produit: produit ? produit.split("\n")[0].replace(/\s*CARTES.*$/, "").trim() : "",
    image: image ? new URL(image.replace(/^\.\.\//, "/"), SITE + "/cardlist/").href : ""
  };
}

function lireCartes(html) {
  const cartes = [];
  const motif = /<dl class="modalCol" id="([^"]+)">([\s\S]*?)<\/dl>/g;
  let m;
  while ((m = motif.exec(html))) cartes.push(lireCarte(m[1], m[2]));
  return cartes;
}

// « BOOSTER -LA DOMINATION DE DIEU- [OP-18] » -> { code: "OP-18", nom, categorie }
function lireSerie(valeur, libelle) {
  // Deux passes : le site échappe certains libellés deux fois (« &amp;apos; »).
  const texte = decoder(decoder(libelle)).replace(/\s+/g, " ");
  const crochets = texte.match(/\[([^\]]+)\]\s*$/);
  const code = crochets ? crochets[1].trim()
    : /promo/i.test(texte) ? "PROMO" : /autres produits/i.test(texte) ? "AUTRES" : "S" + valeur;
  const sansCode = texte.replace(/\[[^\]]+\]\s*$/, "").trim();
  const parties = sansCode.match(/^(.*?)\s*-(.*)-\s*$/);
  return {
    id: valeur,
    code,
    categorie: parties ? parties[1].trim() : "",
    nom: parties ? parties[2].trim() : sansCode,
    fichier: code.replace(/[^A-Za-z0-9-]/g, "_") + ".json"
  };
}

async function lirePage(url) {
  const r = await fetch(url, { headers: { "User-Agent": "deck-onepiece (catalogue personnel)" } });
  if (!r.ok) throw new Error(url + " : HTTP " + r.status);
  return r.text();
}

async function principal() {
  mkdirSync(DOSSIER, { recursive: true });

  // « --cotes-seules » : ne relit PAS le site officiel ; repart des fichiers
  // déjà présents et ne refait que les cotes, les images et les cartes DON!!.
  if (process.argv.includes("--cotes-seules")) {
    const ancien = JSON.parse(readFileSync(join(DOSSIER, "index.json"), "utf8"));
    const index = { maj: ancien.maj, series: ancien.series.filter((s) => s.code !== "DON") };
    return completer(index);
  }

  const accueil = await lirePage(SITE + "/cardlist/");
  const select = accueil.match(/<select[^>]*name="series"[^>]*>([\s\S]*?)<\/select>/);
  if (!select) throw new Error("liste des extensions introuvable : la page officielle a changé");
  const series = [...select[1].matchAll(/<option value="(\d+)"[^>]*>([\s\S]*?)<\/option>/g)]
    .map((m) => lireSerie(m[1], m[2]));
  console.log(series.length + " extensions");

  const index = { maj: new Date().toISOString().slice(0, 10), series: [] };
  for (const s of series) {
    await pause(PAUSE_MS);
    const cartes = lireCartes(await lirePage(SITE + "/cardlist/?series=" + s.id));
    writeFileSync(join(DOSSIER, s.fichier), JSON.stringify(cartes));
    index.series.push(Object.assign({}, s, { nb: cartes.length }));
    console.log("  " + s.code.padEnd(10) + String(cartes.length).padStart(4) + " cartes  " + s.nom);
  }
  return completer(index);
}

async function completer(index) {
  // ----- Cotes, images et cartes DON!! (base publique optcgapi.com) -----
  //
  // Il n'existe pas de cote française ouverte (Cardmarket n'a pas d'accès
  // public). On reporte donc la cote américaine (TCGplayer, en dollars) sur
  // chaque variante, par son identifiant d'image, convertie en euros au taux
  // BCE du jour. Le site l'affiche comme telle, pas comme une cote française.
  const [boosters, decks, dons, taux] = await Promise.all([
    fetch("https://optcgapi.com/api/allSetCards/").then((r) => r.json()),
    fetch("https://optcgapi.com/api/allSTCards/").then((r) => r.json()),
    fetch("https://optcgapi.com/api/allDonCards/").then((r) => r.json()),
    fetch("https://api.frankfurter.app/latest?from=USD&to=EUR").then((r) => r.json())
  ]);
  const usdVersEur = taux && taux.rates && taux.rates.EUR;
  // Deux entrées partagent parfois un identifiant d'image (Saint Shamrock
  // alternative ET sa version dorée) : on garde la moins chère, qui est la
  // variante standard. La version dorée, absente sous son propre identifiant,
  // reste sans cote plutôt que d'en recevoir une fausse.
  const coteParImage = new Map();
  // L'image AFFICHABLE. Le site officiel envoie « Cross-Origin-Resource-Policy:
  // same-site » : les navigateurs refusent d'afficher ses images sur un autre
  // site, donc sur le nôtre. Celles de la base publique, elles, s'affichent
  // partout — en version anglaise, marquées « SAMPLE ». On garde les deux :
  // `image` (officielle, française) et `imageAffichable`.
  const imageParId = new Map();
  for (const c of boosters.concat(decks)) {
    if (!c.card_image_id) continue;
    if (c.card_image && !imageParId.has(c.card_image_id)) imageParId.set(c.card_image_id, c.card_image);
    if (typeof c.market_price !== "number") continue;
    const deja = coteParImage.get(c.card_image_id);
    if (deja === undefined || c.market_price < deja) coteParImage.set(c.card_image_id, c.market_price);
  }
  const avecCote = (carte, usd) => Object.assign(carte, {
    coteUsd: typeof usd === "number" ? usd : null,
    coteEur: typeof usd === "number" && usdVersEur ? Math.round(usd * usdVersEur * 100) / 100 : null
  });

  let affichables = 0, total = 0;
  for (const s of index.series) {
    const cartes = JSON.parse(readFileSync(join(DOSSIER, s.fichier), "utf8"));
    cartes.forEach((c) => {
      avecCote(c, coteParImage.get(c.id));
      // La variante exacte, sinon la carte de base (même illustration de
      // principe, mieux que rien), sinon aucune.
      c.imageAffichable = imageParId.get(c.id) || imageParId.get(c.code) || "";
      total++;
      if (c.imageAffichable) affichables++;
    });
    writeFileSync(join(DOSSIER, s.fichier), JSON.stringify(cartes));
  }
  console.log("images affichables : " + affichables + " / " + total);

  // Les cartes DON!! n'ont ni numéro imprimé ni fiche dans la liste officielle :
  // elles viennent de la base publique, avec un identifiant DON-001, DON-002…
  const cartesDon = dons.map((c, i) => avecCote({
    id: "DON-" + String(i + 1).padStart(3, "0"),
    code: "DON-" + String(i + 1).padStart(3, "0"),
    rarete: "DON!!",
    categorie: "DON!!",
    nom: String(c.card_name || "").replace(/^DON!! Card/i, "Carte DON!!"),
    cout: null, vie: null, attribut: "", puissance: null, contre: null,
    couleur: "", familles: "", effet: "Votre tour +1000", declencheur: "",
    produit: "", image: c.card_image || "", imageAffichable: c.card_image || ""
  }, c.market_price));
  writeFileSync(join(DOSSIER, "DON.json"), JSON.stringify(cartesDon));
  index.series.push({ id: "don", code: "DON", categorie: "CARTES DON!!", nom: "Cartes DON!!", fichier: "DON.json", nb: cartesDon.length });
  index.cote = { source: "TCGplayer via optcgapi.com", tauxUsdEur: usdVersEur || null, date: (taux && taux.date) || null };
  console.log("cotes : " + coteParImage.size + " images cotées, 1 $ = " + usdVersEur + " € ; DON!! : " + cartesDon.length);

  // Où trouver chaque numéro de carte : une variante peut sortir dans une
  // autre extension que la carte de base (les SP, les réimpressions).
  const ouTrouver = {};
  for (const s of index.series) {
    const cartes = JSON.parse(readFileSync(join(DOSSIER, s.fichier), "utf8"));
    for (const c of cartes) {
      ouTrouver[c.code] = ouTrouver[c.code] || [];
      if (!ouTrouver[c.code].includes(s.fichier)) ouTrouver[c.code].push(s.fichier);
    }
  }
  index.codes = ouTrouver;
  writeFileSync(join(DOSSIER, "index.json"), JSON.stringify(index));
  console.log("index : " + Object.keys(ouTrouver).length + " numéros de carte");
}

principal().catch((e) => { console.error("ÉCHEC : " + e.message); process.exit(1); });
