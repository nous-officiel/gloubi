/**
 * L'interface de GloubiCompta 3000 (DOM pur, aucune dépendance). Elle ne
 * modifie jamais le livre elle-même : elle envoie des commandes au serveur
 * (`commander`) et se redessine quand le livre change (`maj`).
 * Tout texte venant des joueurs passe par textContent (via `h`).
 */
import {
  exerciceCourant,
  exercicePour,
  formatMontant,
  type Livre,
  parseMontant,
  type Saisie,
  totaux,
  verifier,
} from "./livre.js";
import { DUREE_MAX, planDe, tableauImmobilisations } from "./immobilisations.js";
import { JOURNAUX_RESERVES } from "./pcg.js";
import {
  balance,
  bilan,
  compteDeResultat,
  declarationTva,
  ecrituresDe,
  fec,
  grandLivre,
  nomFec,
  saisieFacture,
  saisieLiquidationTva,
  saisieReglement,
  TAUX_TVA,
  tableauDeBord,
} from "./rapports.js";
import type { Reponse } from "./server.js";

export interface AppOptions {
  livre(): Livre | undefined;
  commander(type: string, payload: object, fn?: (r: Reponse) => void): void;
  utilisateur(): string;
  fermer(): void;
}

// ---------------------------------------------------------------- petits outils DOM

type Enfant = Node | string | number | null | undefined | false;
type Props<K extends keyof HTMLElementTagNameMap> = Partial<Omit<HTMLElementTagNameMap[K], "style">> & { style?: string };

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props<K> | null, ...enfants: Enfant[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    const { style, ...reste } = props;
    Object.assign(el, reste);
    if (style) el.style.cssText = style;
  }
  for (const e of enfants) if (e !== null && e !== undefined && e !== false) el.append(e instanceof Node ? e : String(e));
  return el;
}

/** Cellule de montant (vide si 0 et `vide`). */
const td$ = (c: number, vide = false) => h("td", { className: `m${c < 0 ? " neg" : ""}` }, vide && c === 0 ? "" : formatMontant(c));
const tdTexte = (t: Enfant, className = "") => h("td", { className }, t);

function aujourdhui(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const dateFr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

function telecharger(nom: string, contenu: string, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([contenu], { type }));
  const a = h("a", { href: url, download: nom });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Les écouteurs DOM ne sont pas surveillés par gloubi : on affiche l'erreur au lieu de la perdre. */
function sur<E extends Event>(fn: (e: E) => void): (e: E) => void {
  return (e) => {
    try {
      fn(e);
    } catch (err) {
      console.error("[compta]", err);
      alert(`GloubiCompta : erreur interne (${err instanceof Error ? err.message : String(err)})`);
    }
  };
}

interface Vue {
  el: HTMLElement;
  maj(): void;
}

type Onglet = "tableau" | "saisie" | "journal" | "grandlivre" | "balance" | "bilan" | "resultat" | "tva" | "immos" | "plan" | "exercices";
const ONGLETS: Array<[Onglet, string]> = [
  ["tableau", "Tableau de bord"],
  ["saisie", "Saisie"],
  ["journal", "Journaux"],
  ["grandlivre", "Grand livre"],
  ["balance", "Balance"],
  ["bilan", "Bilan"],
  ["resultat", "Résultat"],
  ["tva", "TVA"],
  ["immos", "Immobilisations"],
  ["plan", "Plan comptable"],
  ["exercices", "Exercices"],
];

// ---------------------------------------------------------------- application

export function creerApp(o: AppOptions) {
  const L = () => o.livre();
  const root = h("div", { className: "gc", tabIndex: -1, hidden: true });

  // Le clavier reste dans le logiciel (pas de déplacement ni de chat en tapant).
  root.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") o.fermer();
  });
  root.addEventListener("mousedown", () => {
    if (!root.contains(document.activeElement)) root.focus();
  });

  const comptesListe = h("datalist", { id: "gc-comptes" });
  const choixExercice = h("select", { title: "Exercice affiché" });
  let exercice = "";
  const soc = h("span", { className: "soc" });
  const nav = h("nav");
  const main = h("main");
  const msg = h("span", { className: "msg" });
  const pied = h("span");
  root.append(
    comptesListe,
    h(
      "header",
      null,
      h("span", { className: "logo" }, "GloubiCompta 3000"),
      soc,
      h("span", { className: "sp" }),
      h("label", { style: "flex-direction:row;align-items:center;gap:6px" }, "Exercice", choixExercice),
      h("button", { className: "btn sec", title: "Fermer (Échap)", onclick: () => o.fermer() }, "✕"),
    ),
    nav,
    main,
    h("footer", null, pied, msg),
  );

  const message = (texte: string, ok = true) => {
    msg.textContent = texte;
    msg.className = `msg ${ok ? "ok" : "ko"}`;
  };
  /** Envoie une commande et affiche la réponse dans la barre d'état. */
  const commander = (type: string, payload: object, siOk?: () => void) => {
    message("…");
    o.commander(type, payload, (r) => {
      message(r.message, r.ok);
      if (r.ok) siOk?.();
    });
  };

  choixExercice.onchange = sur(() => {
    exercice = choixExercice.value;
    rafraichir();
  });

  // ---------------------------------------------------------------- vues

  const vues = {} as Record<Onglet, Vue>;
  let courant: Onglet = "tableau";
  const boutons = new Map<Onglet, HTMLButtonElement>();
  for (const [id, titre] of ONGLETS) {
    const b = h("button", { onclick: sur(() => aller(id)) }, titre);
    boutons.set(id, b);
    nav.append(b);
  }

  function aller(id: Onglet) {
    courant = id;
    for (const [k, b] of boutons) b.classList.toggle("on", k === id);
    main.replaceChildren(vues[id].el);
    vues[id].maj();
  }

  /** Lien vers le grand livre d'un compte. */
  const lienCompte = (compte: string) =>
    h(
      "span",
      {
        className: "c",
        title: L()?.comptes[compte] ?? "",
        onclick: sur(() => {
          grandLivreVue.voir(compte);
          aller("grandlivre");
        }),
      },
      compte,
    );

  // ----- Tableau de bord
  vues.tableau = (() => {
    const el = h("div");
    return {
      el,
      maj() {
        const livre = L();
        if (!livre) return;
        const t = tableauDeBord(livre, exercice);
        const tuile = (titre: string, v: number) => h("div", { className: "tile" }, h("span", null, titre), h("b", { className: v < 0 ? "neg" : "" }, `${formatMontant(v)} €`));
        // Produits et charges par mois.
        const ex = livre.exercices.find((e) => e.id === exercice)!;
        const mois: Array<{ m: string; p: number; ch: number }> = [];
        for (let i = 0; i < 12; i++) {
          const d = new Date(`${ex.debut}T00:00:00Z`);
          d.setUTCMonth(d.getUTCMonth() + i);
          mois.push({ m: d.toISOString().slice(0, 7), p: 0, ch: 0 });
        }
        for (const e of ecrituresDe(livre, { exercice })) {
          if (e.journal === "CL") continue;
          const m = mois.find((x) => x.m === e.date.slice(0, 7));
          if (!m) continue;
          for (const l of e.lignes) {
            if (l.compte.startsWith("7")) m.p += l.credit - l.debit;
            if (l.compte.startsWith("6")) m.ch += l.debit - l.credit;
          }
        }
        const max = Math.max(1, ...mois.flatMap((m) => [m.p, m.ch]));
        const barres = h(
          "div",
          { className: "bars" },
          ...mois.map((m) =>
            h(
              "div",
              { title: `${m.m} : produits ${formatMontant(m.p)} €, charges ${formatMontant(m.ch)} €` },
              h("i", { className: "p", style: `height:${(Math.max(0, m.p) / max) * 100}%` }),
              h("i", { className: "ch", style: `height:${(Math.max(0, m.ch) / max) * 100}%` }),
              h("small", null, m.m.slice(5)),
            ),
          ),
        );
        const dernieres = [...livre.ecritures].reverse().slice(0, 8);
        const anomalies = verifier(livre);
        el.replaceChildren(
          h("h2", null, `Tableau de bord — exercice ${exercice}`),
          h(
            "div",
            { className: "tiles" },
            tuile("Trésorerie (banque + caisse)", t.tresorerie),
            tuile("Chiffre d'affaires", t.chiffreAffaires),
            tuile(t.resultat >= 0 ? "Bénéfice" : "Perte", t.resultat),
            tuile("Créances clients", t.creancesClients),
            tuile("Dettes fournisseurs", t.dettesFournisseurs),
            tuile(t.tva >= 0 ? "TVA à reverser" : "Crédit de TVA", t.tva),
          ),
          h("div", { className: "cols" },
            h("div", null, h("h3", null, "Produits (vert) et charges (rouge) par mois"), barres),
            h(
              "div",
              null,
              h("h3", null, "Dernières écritures"),
              h(
                "table",
                null,
                h("tbody", null, ...dernieres.map((e) => h("tr", null, tdTexte(dateFr(e.date)), tdTexte(`${e.journal}-${e.numero}`), tdTexte(e.libelle), td$(totaux(e.lignes).debit), tdTexte(e.auteur, "dim")))),
              ),
              dernieres.length === 0 ? h("p", { className: "dim" }, "Aucune écriture. Va dans « Saisie » pour commencer !") : null,
            ),
          ),
          h("p", { style: "margin-top:24px" },
            "Intégrité du livre : ",
            anomalies.length === 0 ? h("span", { className: "badge ok" }, "OK") : h("span", { className: "badge ko" }, anomalies.join(" · ")),
            h("span", { className: "dim" }, ` — ${t.nbEcritures} écriture(s) sur l'exercice, ${livre.ecritures.length} au total.`),
          ),
        );
      },
    };
  })();

  // ----- Saisie
  const saisieVue = (() => {
    const journal = h("select");
    const date = h("input", { type: "date" });
    const piece = h("input", { placeholder: "auto", maxLength: 30, style: "width:110px" });
    const libelle = h("input", { maxLength: 120, style: "width:min(420px,60vw)", placeholder: "ex. Facture Dupont n°42" });
    const tbody = h("tbody");
    const totalD = h("td", { className: "m" });
    const totalC = h("td", { className: "m" });
    const ecart = h("span", { className: "ecart" });
    const valider = h("button", { className: "btn" }, "Valider l'écriture (Ctrl+Entrée)");

    interface LigneForm { tr: HTMLTableRowElement; compte: HTMLInputElement; aide: HTMLElement; libelle: HTMLInputElement; debit: HTMLInputElement; credit: HTMLInputElement }
    const lignes: LigneForm[] = [];

    const montantTexte = (c: number) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");
    function ajouter(init?: Saisie["lignes"][number]) {
      const f: LigneForm = {
        tr: h("tr"),
        compte: h("input", { placeholder: "compte", maxLength: 20, value: init?.compte ?? "" }),
        aide: h("div", { className: "dim", style: "font-size:11px" }),
        libelle: h("input", { maxLength: 80, placeholder: "(libellé de l'écriture)", value: init?.libelle ?? "" }),
        debit: h("input", { inputMode: "decimal", value: montantTexte(init?.debit ?? 0) }),
        credit: h("input", { inputMode: "decimal", value: montantTexte(init?.credit ?? 0) }),
      };
      f.compte.setAttribute("list", "gc-comptes");
      const suppr = h("button", { className: "btn sec mini", title: "Supprimer la ligne", tabIndex: -1 }, "✕");
      suppr.onclick = sur(() => {
        lignes.splice(lignes.indexOf(f), 1);
        f.tr.remove();
        recalculer();
      });
      f.compte.oninput = f.debit.oninput = f.credit.oninput = sur(() => recalculer());
      f.compte.onblur = sur(() => {
        f.compte.value = f.compte.value.trim().toUpperCase();
        recalculer();
      });
      f.tr.append(h("td", { className: "cpt" }, f.compte, f.aide), h("td", null, f.libelle), h("td", { className: "mt" }, f.debit), h("td", { className: "mt" }, f.credit), h("td", null, suppr));
      lignes.push(f);
      tbody.append(f.tr);
      return f;
    }

    function lire(): Saisie | string {
      const out: Saisie["lignes"] = [];
      for (const [i, f] of lignes.entries()) {
        const vide = !f.compte.value.trim() && !f.debit.value.trim() && !f.credit.value.trim();
        if (vide) continue;
        const debit = parseMontant(f.debit.value);
        const credit = parseMontant(f.credit.value);
        if (Number.isNaN(debit) || Number.isNaN(credit)) return `ligne ${i + 1} : montant illisible (ex. 1234,56)`;
        out.push({ compte: f.compte.value.trim().toUpperCase(), debit, credit, libelle: f.libelle.value.trim() || undefined });
      }
      return { journal: journal.value, date: date.value, piece: piece.value.trim() || undefined, libelle: libelle.value, lignes: out };
    }

    function recalculer() {
      const livre = L();
      let d = 0;
      let c = 0;
      for (const f of lignes) {
        d += parseMontant(f.debit.value) || 0;
        c += parseMontant(f.credit.value) || 0;
        const n = f.compte.value.trim().toUpperCase();
        f.aide.textContent = n ? (livre?.comptes[n] ?? "⚠ compte inconnu (crée-le dans « Plan comptable »)") : "";
      }
      totalD.textContent = formatMontant(d);
      totalC.textContent = formatMontant(c);
      const ok = d === c && d > 0;
      ecart.textContent = d === c ? (d > 0 ? "Équilibrée ✓" : "") : `Écart : ${formatMontant(d - c)}`;
      ecart.className = `ecart ${ok ? "ok" : "ko"}`;
      valider.disabled = !ok;
    }

    function remplir(s: Saisie) {
      // L'onglet n'a peut-être jamais été affiché : la liste des journaux se complète au prochain maj.
      if (![...journal.options].some((x) => x.value === s.journal)) journal.append(h("option", { value: s.journal }, s.journal));
      journal.value = s.journal;
      if (s.date) {
        date.value = s.date;
        initialise = true;
      }
      if (s.piece) piece.value = s.piece;
      if (s.libelle) libelle.value = s.libelle;
      lignes.splice(0).forEach((f) => f.tr.remove());
      for (const l of s.lignes) ajouter(l);
      if (lignes.length < 2) ajouter();
      recalculer();
    }

    function vider() {
      piece.value = "";
      libelle.value = "";
      remplir({ journal: journal.value, date: date.value, libelle: "", lignes: [] });
      ajouter();
      libelle.focus();
    }

    /** Équilibre : met l'écart sur la dernière ligne vide (ou en crée une). */
    const equilibrer = sur(() => {
      const s = lire();
      if (typeof s === "string") return message(s, false);
      const t = totaux(s.lignes);
      if (t.debit === t.credit) return;
      const f = lignes.find((x) => !x.debit.value.trim() && !x.credit.value.trim()) ?? ajouter();
      const diff = t.debit - t.credit;
      (diff > 0 ? f.credit : f.debit).value = montantTexte(Math.abs(diff));
      recalculer();
      f.compte.focus();
    });

    valider.onclick = sur(() => {
      const s = lire();
      if (typeof s === "string") return message(s, false);
      commander("ecrire", s, vider);
    });

    // --- assistant
    const typeAss = h("select", null, ...[["vente", "Facture de vente"], ["achat", "Facture d'achat"], ["encaissement", "Encaissement client"], ["decaissement", "Paiement fournisseur"], ["salaire", "Versement de salaire"]].map(([v, t]) => h("option", { value: v! }, t)));
    const tiers = h("input", { value: "411", maxLength: 20, style: "width:120px" });
    const compteAss = h("input", { value: "706", maxLength: 20, style: "width:120px" });
    const tresorerie = h("select", null, h("option", { value: "512" }, "512 Banque"), h("option", { value: "530" }, "530 Caisse"));
    const montant = h("input", { inputMode: "decimal", placeholder: "0,00", style: "width:120px" });
    const taux = h("select", null, ...TAUX_TVA.map((t) => h("option", { value: String(t) }, `${(t / 100).toLocaleString("fr-FR")} %`)));
    tiers.setAttribute("list", "gc-comptes");
    compteAss.setAttribute("list", "gc-comptes");
    const champCompte = h("label", null, "Compte de produit / charge", compteAss);
    const champTaux = h("label", null, "TVA", taux);
    const champTreso = h("label", null, "Trésorerie", tresorerie);
    const champMontant = h("label", null, "Montant HT", montant);
    const adapter = () => {
      const facture = typeAss.value === "vente" || typeAss.value === "achat";
      champCompte.hidden = champTaux.hidden = !facture;
      champTreso.hidden = facture;
      champMontant.firstChild!.textContent = facture ? "Montant HT" : "Montant TTC";
      const client = typeAss.value === "vente" || typeAss.value === "encaissement";
      if (/^4[012]/.test(tiers.value)) tiers.value = (typeAss.value === "salaire" ? "421" : client ? "411" : "401") + tiers.value.slice(3);
      if (typeAss.value === "vente" && compteAss.value.startsWith("6")) compteAss.value = "706";
      if (typeAss.value === "achat" && compteAss.value.startsWith("7")) compteAss.value = "607";
    };
    typeAss.onchange = sur(adapter);
    const preparer = h("button", { className: "btn sec" }, "Préparer l'écriture ↓");
    preparer.onclick = sur(() => {
      const m = parseMontant(montant.value);
      if (Number.isNaN(m) || m <= 0) return message("montant invalide", false);
      const base = { date: date.value, piece: piece.value.trim() || undefined, libelle: libelle.value || `${typeAss.selectedOptions[0]!.text}${typeAss.value === "salaire" ? ` ${tiers.value.slice(3)}` : ""}`, tiers: tiers.value.trim().toUpperCase() };
      const s =
        typeAss.value === "vente" || typeAss.value === "achat"
          ? saisieFacture({ ...base, sens: typeAss.value, compte: compteAss.value.trim().toUpperCase(), ht: m, taux: Number(taux.value) })
          : saisieReglement({ ...base, sens: typeAss.value === "encaissement" ? "encaissement" : "decaissement", tresorerie: tresorerie.value, montant: m });
      remplir(s);
      message("Écriture préparée : vérifie-la puis valide.");
    });
    adapter();

    const el = h(
      "div",
      null,
      h("h2", null, "Saisie d'une écriture"),
      h("div", { className: "box" },
        h("div", { className: "row", style: "margin:0" },
          h("b", { style: "align-self:center;color:#cfe0ff" }, "Assistant"), h("label", null, "Opération", typeAss), h("label", null, "Compte de tiers", tiers),
          champCompte, champTreso, champMontant, champTaux, preparer),
      ),
      h("div", { className: "row" }, h("label", null, "Journal", journal), h("label", null, "Date", date), h("label", null, "Pièce", piece), h("label", null, "Libellé", libelle)),
      h(
        "table",
        { className: "lines" },
        h("thead", null, h("tr", null, h("th", null, "Compte"), h("th", null, "Libellé de ligne"), h("th", { className: "m" }, "Débit"), h("th", { className: "m" }, "Crédit"), h("th"))),
        tbody,
        h("tfoot", null, h("tr", { className: "tot" }, h("td", null, "Totaux"), h("td", null, ecart), totalD, totalC, h("td"))),
      ),
      h("div", { className: "row", style: "margin-top:10px" },
        h("button", { className: "btn sec", onclick: sur(() => void ajouter().compte.focus()) }, "+ Ligne"),
        h("button", { className: "btn sec", onclick: equilibrer, title: "Reporte l'écart sur une ligne vide" }, "⚖ Équilibrer"),
        h("button", { className: "btn sec", onclick: sur(vider) }, "Effacer"),
        h("span", { className: "sp", style: "flex:1" }),
        valider,
      ),
      h("p", { className: "dim" }, "Une écriture validée ne se modifie plus : pour la corriger, extourne-la depuis « Journaux » puis saisis la bonne. Montants : 1234,56."),
    );
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !valider.disabled) valider.click();
    });
    let initialise = false;
    remplir({ journal: "OD", date: "", libelle: "", lignes: [] });

    return {
      el,
      remplir,
      maj() {
        const livre = L();
        if (!livre) return;
        const garde = journal.value;
        journal.replaceChildren(...Object.entries(livre.journaux).filter(([c]) => !JOURNAUX_RESERVES.has(c)).map(([c, t]) => h("option", { value: c }, `${c} — ${t}`)));
        journal.value = garde && livre.journaux[garde] ? garde : "OD";
        if (!initialise) {
          initialise = true;
          const j = exercicePour(livre, aujourdhui());
          date.value = j && !j.cloture ? aujourdhui() : (livre.exercices.find((e) => !e.cloture)?.debut ?? "");
        }
        recalculer();
      },
    };
  })();
  vues.saisie = saisieVue;

  // ----- Journaux
  vues.journal = (() => {
    const filtreJ = h("select");
    const cherche = h("input", { placeholder: "libellé, pièce, compte, auteur…", style: "width:240px" });
    const du = h("input", { type: "date" });
    const au = h("input", { type: "date" });
    const zone = h("div");
    const el = h("div", null, h("h2", null, "Journaux"), h("div", { className: "row" }, h("label", null, "Journal", filtreJ), h("label", null, "Recherche", cherche), h("label", null, "Du", du), h("label", null, "Au", au)), zone);
    const vue: Vue = {
      el,
      maj() {
        const livre = L();
        if (!livre) return;
        const garde = filtreJ.value;
        filtreJ.replaceChildren(h("option", { value: "" }, "Tous"), ...Object.entries(livre.journaux).map(([c, t]) => h("option", { value: c }, `${c} — ${t}`)));
        filtreJ.value = garde;
        const q = cherche.value.trim().toLowerCase();
        const liste = ecrituresDe(livre, { exercice, journal: filtreJ.value || undefined, du: du.value || undefined, au: au.value || undefined })
          .filter((e) => !q || [e.libelle, e.piece, e.auteur, `${e.journal}-${e.numero}`, ...e.lignes.map((l) => `${l.compte} ${l.libelle ?? ""}`)].some((t) => t.toLowerCase().includes(q)))
          .sort((a, b) => b.date.localeCompare(a.date) || b.valideeLe - a.valideeLe);
        const MAX = 200;
        const tbody = h("tbody");
        for (const e of liste.slice(0, MAX)) {
          const t = totaux(e.lignes);
          const actions = h("td");
          if (!e.extourneePar && !e.extourneDe && !JOURNAUX_RESERVES.has(e.journal)) {
            actions.append(
              h("button", {
                className: "btn danger mini",
                title: "Passe l'écriture inverse, à la même date",
                onclick: sur(() => {
                  if (confirm(`Extourner ${e.journal}-${e.numero} « ${e.libelle} » ?`)) commander("extourner", { id: e.id, date: e.date });
                }),
              }, "Extourner"),
            );
          }
          const etat = e.extourneePar ? h("span", { className: "badge ko" }, "extournée") : e.extourneDe ? h("span", { className: "badge" }, "extourne") : null;
          tbody.append(
            h("tr", { className: `sep${e.extourneePar ? " x" : ""}` },
              tdTexte(dateFr(e.date)), tdTexte(h("b", null, `${e.journal}-${e.numero}`)), tdTexte(e.piece, "dim"),
              tdTexte(h("span", null, h("b", null, e.libelle), " ", etat, h("span", { className: "dim" }, ` — ${e.auteur}`))),
              td$(t.debit), td$(t.credit), actions),
          );
          for (const l of e.lignes) {
            tbody.append(h("tr", null, h("td"), h("td"), h("td"), tdTexte(h("span", null, lienCompte(l.compte), " ", h("span", { className: "dim" }, l.libelle ?? livre.comptes[l.compte] ?? ""), l.lettre ? h("span", { className: "badge", style: "margin-left:6px" }, l.lettre) : null)), td$(l.debit, true), td$(l.credit, true), h("td")));
          }
        }
        const tot = totaux(liste.flatMap((e) => e.lignes));
        zone.replaceChildren(
          h("table", null,
            h("thead", null, h("tr", null, h("th", null, "Date"), h("th", null, "N°"), h("th", null, "Pièce"), h("th", null, "Libellé / compte"), h("th", { className: "m" }, "Débit"), h("th", { className: "m" }, "Crédit"), h("th"))),
            tbody,
            h("tfoot", null, h("tr", { className: "tot" }, h("td", { colSpan: 4 }, `${liste.length} écriture(s)${liste.length > MAX ? ` (${MAX} affichées)` : ""}`), td$(tot.debit), td$(tot.credit), h("td"))),
          ),
        );
      },
    };
    filtreJ.onchange = du.onchange = au.onchange = sur(() => vue.maj());
    cherche.oninput = sur(() => vue.maj());
    return vue;
  })();

  // ----- Grand livre et lettrage
  const grandLivreVue = (() => {
    const compte = h("input", { placeholder: "ex. 411 ou 512", maxLength: 20, style: "width:140px", value: "411" });
    compte.setAttribute("list", "gc-comptes");
    const nonLettrees = h("input", { type: "checkbox" });
    const zone = h("div");
    const selection = new Set<string>();
    const el = h("div", null, h("h2", null, "Grand livre et lettrage"),
      h("div", { className: "row" }, h("label", null, "Compte (ou début de numéro)", compte), h("label", { style: "flex-direction:row;align-items:center;gap:4px" }, nonLettrees, "non lettrées seulement")), zone);
    const vue = {
      el,
      voir(c: string) {
        compte.value = c;
        selection.clear();
      },
      maj() {
        const livre = L();
        if (!livre) return;
        const prefixe = compte.value.trim().toUpperCase();
        const lignes = prefixe ? grandLivre(livre, prefixe, { exercice }) : [];
        const tbody = h("tbody");
        const cles = new Set(lignes.map((l) => `${l.ecriture.id}#${l.index}`));
        for (const k of [...selection]) if (!cles.has(k)) selection.delete(k);
        for (const l of lignes) {
          if (nonLettrees.checked && l.lettre) continue;
          const cle = `${l.ecriture.id}#${l.index}`;
          const coche = h("input", { type: "checkbox", checked: selection.has(cle), disabled: !!l.lettre });
          coche.onchange = sur(() => {
            if (coche.checked) selection.add(cle);
            else selection.delete(cle);
            majSelection();
          });
          tbody.append(h("tr", null, tdTexte(dateFr(l.ecriture.date)), tdTexte(`${l.ecriture.journal}-${l.ecriture.numero}`), tdTexte(l.ecriture.piece, "dim"), tdTexte(lienCompte(l.compte)), tdTexte(l.libelle), td$(l.debit, true), td$(l.credit, true), td$(l.cumul), tdTexte(l.lettre ? h("span", { className: "badge" }, l.lettre) : ""), h("td", null, coche)));
        }
        const t = totaux(lignes);
        const infoSel = h("span");
        const lettrer = h("button", { className: "btn" }, "Lettrer la sélection");
        const majSelection = () => {
          const sel = lignes.filter((l) => selection.has(`${l.ecriture.id}#${l.index}`));
          const s = totaux(sel);
          infoSel.textContent = `Sélection : ${sel.length} ligne(s), débit ${formatMontant(s.debit)}, crédit ${formatMontant(s.credit)}, écart ${formatMontant(s.debit - s.credit)}`;
          lettrer.disabled = sel.length < 2 || s.debit !== s.credit;
        };
        lettrer.onclick = sur(() => {
          const refs = [...selection].map((k) => {
            const [ecriture, ligne] = k.split("#");
            return { ecriture: ecriture!, ligne: Number(ligne) };
          });
          commander("lettrer", { lignes: refs }, () => selection.clear());
        });
        majSelection();
        const codes = [...new Set(lignes.filter((l) => l.lettre).map((l) => `${l.compte}/${l.lettre}`))];
        const choixCode = h("select", null, ...codes.map((c) => h("option", { value: c }, c)));
        const delettrer = h("button", { className: "btn sec", disabled: codes.length === 0 }, "Délettrer");
        delettrer.onclick = sur(() => {
          const [c, lettre] = choixCode.value.split("/");
          if (c && lettre) commander("delettrer", { compte: c, lettre });
        });
        zone.replaceChildren(
          prefixe && !Object.keys(livre.comptes).some((c) => c.startsWith(prefixe)) ? h("p", { className: "dim" }, "Aucun compte ne commence par ce numéro.") : "",
          h("table", null,
            h("thead", null, h("tr", null, ...["Date", "N°", "Pièce", "Compte", "Libellé"].map((x) => h("th", null, x)), ...["Débit", "Crédit", "Solde"].map((x) => h("th", { className: "m" }, x)), h("th", null, "Let."), h("th"))),
            tbody,
            h("tfoot", null, h("tr", { className: "tot" }, h("td", { colSpan: 5 }, `${lignes.length} ligne(s)`), td$(t.debit), td$(t.credit), td$(t.debit - t.credit), h("td"), h("td"))),
          ),
          h("div", { className: "row", style: "margin-top:10px" }, infoSel, lettrer, h("span", { style: "flex:1" }), choixCode, delettrer),
          h("p", { className: "dim" }, "Lettrer = rapprocher une facture et son règlement : coche des lignes d'un même compte dont le débit égale le crédit."),
        );
      },
    };
    compte.oninput = nonLettrees.onchange = sur(() => vue.maj());
    return vue;
  })();
  vues.grandlivre = grandLivreVue;

  // ----- Balance
  vues.balance = (() => {
    const au = h("input", { type: "date" });
    const zone = h("div");
    let derniere: ReturnType<typeof balance> | undefined;
    const exporter = h("button", { className: "btn sec" }, "Exporter en CSV");
    exporter.onclick = sur(() => {
      if (!derniere) return;
      const csv = ["Compte;Intitulé;Débit;Crédit;Solde", ...derniere.lignes.map((l) => [l.compte, `"${l.libelle.replaceAll('"', '""')}"`, l.debit, l.credit, l.solde].map((x) => (typeof x === "number" ? (x / 100).toFixed(2).replace(".", ",") : x)).join(";"))];
      telecharger(`balance-${exercice}.csv`, "﻿" + csv.join("\r\n"), "text/csv;charset=utf-8");
    });
    const el = h("div", null, h("h2", null, "Balance générale"), h("div", { className: "row" }, h("label", null, "Arrêtée au (facultatif)", au), exporter), zone);
    const vue: Vue = {
      el,
      maj() {
        const livre = L();
        if (!livre) return;
        const b = (derniere = balance(livre, { exercice, au: au.value || undefined }));
        const tbody = h("tbody");
        const classes = ["Capitaux", "Immobilisations", "Stocks", "Tiers", "Financier", "Charges", "Produits"];
        let classe = "";
        let sous = { d: 0, c: 0, sd: 0, sc: 0 };
        const fermer = () => {
          if (classe) tbody.append(h("tr", { className: "tot" }, h("td", { colSpan: 2 }, `Total classe ${classe}`), td$(sous.d), td$(sous.c), td$(sous.sd), td$(sous.sc)));
        };
        for (const l of b.lignes) {
          if (l.compte[0] !== classe) {
            fermer();
            classe = l.compte[0]!;
            sous = { d: 0, c: 0, sd: 0, sc: 0 };
            tbody.append(h("tr", { className: "cls" }, h("td", { colSpan: 6 }, `Classe ${classe} — ${classes[Number(classe) - 1] ?? ""}`)));
          }
          const sd = l.solde > 0 ? l.solde : 0;
          const sc = l.solde < 0 ? -l.solde : 0;
          sous = { d: sous.d + l.debit, c: sous.c + l.credit, sd: sous.sd + sd, sc: sous.sc + sc };
          tbody.append(h("tr", null, tdTexte(lienCompte(l.compte)), tdTexte(l.libelle), td$(l.debit, true), td$(l.credit, true), td$(sd, true), td$(sc, true)));
        }
        fermer();
        const sd = b.lignes.reduce((t, l) => t + Math.max(0, l.solde), 0);
        const sc = b.lignes.reduce((t, l) => t + Math.max(0, -l.solde), 0);
        zone.replaceChildren(
          h("table", null,
            h("thead", null, h("tr", null, h("th", null, "Compte"), h("th", null, "Intitulé"), ...["Mouvements débit", "Mouvements crédit", "Solde débiteur", "Solde créditeur"].map((x) => h("th", { className: "m" }, x)))),
            tbody,
            h("tfoot", null, h("tr", { className: "tot" }, h("td", { colSpan: 2 }, "TOTAL GÉNÉRAL"), td$(b.debit), td$(b.credit), td$(sd), td$(sc))),
          ),
          h("p", null, b.debit === b.credit ? h("span", { className: "badge ok" }, "Balance équilibrée") : h("span", { className: "badge ko" }, "Balance déséquilibrée !")),
        );
      },
    };
    au.onchange = sur(() => vue.maj());
    return vue;
  })();

  // ----- Bilan
  vues.bilan = (() => {
    const el = h("div");
    return {
      el,
      maj() {
        const livre = L();
        if (!livre) return;
        const b = bilan(livre, { exercice });
        const cote = (titre: string, lignes: Array<{ rubrique: string; montant: number }>, total: number) =>
          h("div", null, h("h3", null, titre), h("table", null, h("tbody", null, ...lignes.map((l) => h("tr", null, tdTexte(l.rubrique, l.montant === 0 ? "dim" : ""), td$(l.montant)))), h("tfoot", null, h("tr", { className: "tot" }, h("td", null, `TOTAL ${titre.toUpperCase()}`), td$(total)))));
        const ex = livre.exercices.find((e) => e.id === exercice);
        el.replaceChildren(
          h("h2", null, `Bilan au ${ex ? dateFr(ex.fin) : "?"}${ex?.cloture ? "" : " (provisoire)"}`),
          h("div", { className: "cols" }, cote("Actif", b.actif, b.totalActif), cote("Passif", b.passif, b.totalPassif)),
          h("p", null, b.totalActif === b.totalPassif ? h("span", { className: "badge ok" }, "Actif = Passif") : h("span", { className: "badge ko" }, "Bilan déséquilibré !")),
        );
      },
    };
  })();

  // ----- Compte de résultat et SIG
  vues.resultat = (() => {
    const el = h("div");
    return {
      el,
      maj() {
        const livre = L();
        if (!livre) return;
        const cr = compteDeResultat(livre, { exercice });
        const cote = (titre: string, lignes: Array<{ poste: string; montant: number }>, total: number) =>
          h("div", null, h("h3", null, titre), h("table", null, h("tbody", null, ...lignes.map((l) => h("tr", null, tdTexte(l.poste, l.montant === 0 ? "dim" : ""), td$(l.montant)))), h("tfoot", null, h("tr", { className: "tot" }, h("td", null, `Total ${titre.toLowerCase()}`), td$(total)))));
        el.replaceChildren(
          h("h2", null, `Compte de résultat — exercice ${exercice}`),
          h("div", { className: "cols" }, cote("Charges", cr.charges, cr.totalCharges), cote("Produits", cr.produits, cr.totalProduits)),
          h("p", null, h("b", null, cr.resultat >= 0 ? "Bénéfice : " : "Perte : "), h("b", { className: cr.resultat < 0 ? "neg" : "" }, `${formatMontant(cr.resultat)} €`)),
          h("h3", null, "Soldes intermédiaires de gestion"),
          h("table", { style: "max-width:520px" }, h("tbody", null, ...cr.sig.map((s, i) => h("tr", { className: i === cr.sig.length - 1 ? "tot" : "" }, tdTexte(s.solde), td$(s.montant))))),
        );
      },
    };
  })();

  // ----- TVA
  vues.tva = (() => {
    const au = h("input", { type: "date" });
    const zone = h("div");
    const el = h("div", null, h("h2", null, "Déclaration de TVA (régime réel, CA3 simplifiée)"), h("div", { className: "row" }, h("label", null, "Soldes arrêtés au", au)), zone);
    const vue: Vue = {
      el,
      maj() {
        const livre = L();
        if (!livre) return;
        if (!au.value) au.value = aujourdhui();
        const d = declarationTva(livre, au.value);
        const ligne = (t: string, m: number, cls = "") => h("tr", { className: cls }, tdTexte(t), td$(m));
        const liquider = h("button", { className: "btn" }, "Préparer l'écriture de liquidation →");
        liquider.onclick = sur(() => {
          const s = saisieLiquidationTva(d);
          if (!s) return message("Rien à liquider : les comptes de TVA sont soldés.", false);
          saisieVue.remplir(s);
          aller("saisie");
          message("Écriture de liquidation préparée : vérifie-la puis valide.");
        });
        zone.replaceChildren(
          h("table", { style: "max-width:560px" },
            h("tbody", null,
              ligne("TVA collectée (44571)", d.collectee),
              ligne("TVA déductible sur immobilisations (44562)", d.deductibleImmobilisations),
              ligne("TVA déductible sur biens et services (44566)", d.deductibleAutres),
              ligne("Crédit de TVA antérieur (44567)", d.creditAnterieur),
              ligne(d.net >= 0 ? "TVA NETTE À PAYER" : "CRÉDIT DE TVA À REPORTER", Math.abs(d.net), "tot"),
            ),
          ),
          h("div", { className: "row", style: "margin-top:12px" }, liquider),
          h("p", { className: "dim" }, "La liquidation solde les comptes de TVA vers 44551 (TVA à décaisser) ou 44567 (crédit). Le paiement se saisit ensuite en banque : 44551 au débit, 512 au crédit."),
        );
      },
    };
    au.onchange = sur(() => vue.maj());
    return vue;
  })();

  // ----- Immobilisations et amortissements
  vues.immos = (() => {
    const libelle = h("input", { maxLength: 80, placeholder: "ex. Serveur de jeu", style: "width:220px" });
    const compte = h("input", { maxLength: 20, value: "2183", style: "width:100px" });
    compte.setAttribute("list", "gc-comptes");
    const mes = h("input", { type: "date" });
    const valeur = h("input", { inputMode: "decimal", placeholder: "0,00", style: "width:120px" });
    const duree = h("input", { type: "number", min: "1", max: String(DUREE_MAX), value: "3", style: "width:70px" });
    const mode = h("select", null, h("option", { value: "lineaire" }, "Linéaire"), h("option", { value: "degressif" }, "Dégressif"));
    const anterieur = h("input", { inputMode: "decimal", placeholder: "0,00", style: "width:110px", title: "Amortissements déjà pratiqués avant l'entrée dans GloubiCompta" });
    const achat = h("input", { type: "checkbox", checked: true });
    const enregistrer = h("button", { className: "btn" }, "Enregistrer le bien");
    enregistrer.onclick = sur(() => {
      const v = parseMontant(valeur.value);
      const a = parseMontant(anterieur.value);
      if (Number.isNaN(v) || Number.isNaN(a)) return message("montant illisible (ex. 1234,56)", false);
      const bien = { libelle: libelle.value, compte: compte.value.trim().toUpperCase(), miseEnService: mes.value, valeur: v, duree: Number(duree.value), mode: mode.value, anterieur: a };
      commander("immo", bien, () => {
        if (achat.checked) {
          saisieVue.remplir(saisieFacture({ sens: "achat", date: bien.miseEnService, libelle: bien.libelle.trim(), tiers: "404", compte: bien.compte, ht: v, taux: 2000 }));
          aller("saisie");
          message("Bien enregistré. Vérifie l'écriture d'achat préparée (fournisseur d'immobilisations 404, TVA 20 %) puis valide-la.");
        }
        libelle.value = valeur.value = anterieur.value = "";
      });
    });

    const cede = h("select", { style: "min-width:200px" });
    const dateCession = h("input", { type: "date" });
    const prix = h("input", { inputMode: "decimal", placeholder: "0,00 = mise au rebut", style: "width:150px" });
    const ceder = h("button", { className: "btn danger" }, "Sortir de l'actif");
    ceder.onclick = sur(() => {
      const p = parseMontant(prix.value);
      if (Number.isNaN(p)) return message("prix illisible", false);
      if (!cede.value) return message("aucun bien à céder", false);
      if (!confirm(`${p > 0 ? `Céder pour ${formatMontant(p)} € HT` : "Mettre au rebut"} « ${cede.selectedOptions[0]?.text} » le ${dateCession.value ? dateFr(dateCession.value) : "?"} ?`)) return;
      commander("ceder", { id: cede.value, date: dateCession.value, prix: p }, () => void (prix.value = ""));
    });

    const plansOuverts = new Set<string>();
    const zone = h("div");
    const el = h("div", null,
      h("h2", null, "Immobilisations et amortissements"),
      h("div", { className: "box" },
        h("div", { className: "row", style: "margin:0" },
          h("label", null, "Bien", libelle), h("label", null, "Compte (2…)", compte), h("label", null, "Mise en service", mes),
          h("label", null, "Valeur HT", valeur), h("label", null, "Durée (ans)", duree), h("label", null, "Mode", mode), h("label", null, "Amort. antérieurs", anterieur),
          h("label", { style: "flex-direction:row;align-items:center;gap:4px" }, achat, "préparer l'écriture d'achat"), enregistrer)),
      zone,
      h("div", { className: "box" },
        h("div", { className: "row", style: "margin:0" },
          h("b", { style: "align-self:center;color:#cfe0ff" }, "Cession / mise au rebut"), h("label", null, "Bien", cede), h("label", null, "Date", dateCession), h("label", null, "Prix de cession HT", prix), ceder)),
      h("p", { className: "dim" }, "Linéaire : prorata au jour près (année de 360 jours). Dégressif : coefficient 1,25 / 1,75 / 2,25 selon la durée, prorata au mois, bascule en linéaire en fin de plan. La dotation d'un exercice rattrape d'éventuels oublis. Une cession passe la dotation complémentaire, sort le bien (VNC en 675) et constate le prix (462 / 775)."),
    );

    const vue: Vue = {
      el,
      maj() {
        const livre = L();
        if (!livre) return;
        if (!mes.value) mes.value = aujourdhui();
        if (!dateCession.value) dateCession.value = aujourdhui();
        const garde = cede.value;
        const actifs = livre.immobilisations.filter((i) => !i.cession);
        cede.replaceChildren(...actifs.map((i) => h("option", { value: i.id }, `${i.libelle} (${i.compte})`)));
        if (actifs.some((i) => i.id === garde)) cede.value = garde;

        const ex = livre.exercices.find((e) => e.id === exercice);
        const lignes = tableauImmobilisations(livre, exercice);
        const aPasser = lignes.reduce((t, l) => t + l.aPasser, 0);
        const doter = h("button", { className: "btn", disabled: aPasser === 0 || !!ex?.cloture }, `Passer les dotations ${exercice} (${formatMontant(aPasser)} €)`);
        doter.onclick = sur(() => commander("dotations", { exercice }));

        const tbody = h("tbody");
        for (const l of lignes) {
          const im = l.im;
          const voir = h("button", { className: "btn sec mini" }, plansOuverts.has(im.id) ? "Plan ▴" : "Plan ▾");
          voir.onclick = sur(() => {
            if (plansOuverts.has(im.id)) plansOuverts.delete(im.id);
            else plansOuverts.add(im.id);
            vue.maj();
          });
          const actions = h("td", null, voir);
          if (im.dotations.length === 0 && !im.cession) {
            actions.append(" ", h("button", {
              className: "btn sec mini",
              title: "Retirer ce bien du registre (aucune écriture ne le concerne)",
              onclick: sur(() => void (confirm(`Retirer « ${im.libelle} » du registre ?`) && commander("immo-suppr", { id: im.id }))),
            }, "✕"));
          }
          const dotation = h("td", { className: "m" }, formatMontant(l.dotationPassee + l.aPasser), l.aPasser > 0 ? h("div", { className: "dim", style: "font-size:11px" }, `dont ${formatMontant(l.aPasser)} à passer`) : null);
          const badge = h("span", { className: `badge${l.etat === "en service" ? " ok" : ""}` }, l.etat);
          tbody.append(h("tr", null,
            tdTexte(h("b", null, im.libelle)), tdTexte(lienCompte(im.compte)), tdTexte(dateFr(im.miseEnService)),
            tdTexte(`${im.mode === "lineaire" ? "Linéaire" : "Dégressif"} ${im.duree} an${im.duree > 1 ? "s" : ""}`),
            td$(im.valeur), td$(l.debut), dotation, td$(l.fin), td$(l.vnc), tdTexte(badge), actions));
          if (plansOuverts.has(im.id)) {
            const plan = planDe(livre, im);
            tbody.append(h("tr", null, h("td", { colSpan: 11 },
              h("table", { style: "max-width:640px;margin:4px 0 8px 24px" },
                h("thead", null, h("tr", null, h("th", null, "Exercice"), ...["Dotation", "Cumul", "VNC"].map((x) => h("th", { className: "m" }, x)))),
                h("tbody", null, ...plan.map((p) => h("tr", { className: p.debut === ex?.debut ? "cls" : "" }, tdTexte(`${dateFr(p.debut)} → ${dateFr(p.fin)}`), td$(p.dotation), td$(p.cumul), td$(p.vnc))))),
              im.anterieur ? h("p", { className: "dim" }, `Amortissements antérieurs à l'entrée dans le logiciel : ${formatMontant(im.anterieur)} €.`) : null,
              im.cession ? h("p", { className: "dim" }, `Sorti de l'actif le ${dateFr(im.cession.date)} pour ${formatMontant(im.cession.prix)} € HT.`) : null,
            )));
          }
        }
        const tot = (f: (l: (typeof lignes)[number]) => number) => td$(lignes.reduce((t, l) => t + f(l), 0));
        zone.replaceChildren(
          h("div", { className: "row" }, doter, ex?.cloture ? h("span", { className: "dim" }, "exercice clôturé") : null),
          lignes.length === 0
            ? h("p", { className: "dim" }, `Aucune immobilisation sur l'exercice ${exercice}. Enregistre un bien ci-dessus.`)
            : h("table", null,
                h("thead", null, h("tr", null, ...["Bien", "Compte", "Mise en service", "Plan"].map((x) => h("th", null, x)), ...["Valeur", "Amort. début", "Dotation", "Amort. fin", "VNC"].map((x) => h("th", { className: "m" }, x)), h("th", null, "État"), h("th"))),
                tbody,
                h("tfoot", null, h("tr", { className: "tot" }, h("td", { colSpan: 4 }, `${lignes.length} bien(s)`), tot((l) => l.im.valeur), tot((l) => l.debut), tot((l) => l.dotationPassee + l.aPasser), tot((l) => l.fin), tot((l) => l.vnc), h("td"), h("td"))),
              ),
        );
      },
    };
    return vue;
  })();

  // ----- Plan comptable et journaux
  vues.plan = (() => {
    const cherche = h("input", { placeholder: "numéro ou intitulé", style: "width:220px" });
    const numero = h("input", { placeholder: "ex. 411DUPONT", maxLength: 20, style: "width:140px" });
    const intitule = h("input", { placeholder: "ex. Client Dupont", maxLength: 80, style: "width:260px" });
    const code = h("input", { placeholder: "ex. BQ2", maxLength: 4, style: "width:80px" });
    const libJ = h("input", { placeholder: "ex. Banque n°2", maxLength: 60, style: "width:200px" });
    const zone = h("div");
    const journaux = h("div");
    const el = h("div", null,
      h("h2", null, "Plan comptable"),
      h("div", { className: "box" }, h("div", { className: "row", style: "margin:0" },
        h("label", null, "Numéro", numero), h("label", null, "Intitulé", intitule),
        h("button", { className: "btn", onclick: sur(() => commander("compte", { numero: numero.value, libelle: intitule.value }, () => { numero.value = intitule.value = ""; })) }, "Créer / renommer le compte"),
        h("span", { className: "dim" }, "Comptes de tiers : 411 + nom (clients), 401 + nom (fournisseurs)."))),
      h("div", { className: "row" }, h("label", null, "Filtrer", cherche)),
      zone,
      h("h3", null, "Journaux"),
      journaux,
      h("div", { className: "row" }, h("label", null, "Code", code), h("label", null, "Libellé", libJ), h("button", { className: "btn sec", onclick: sur(() => commander("journal", { code: code.value, libelle: libJ.value }, () => { code.value = libJ.value = ""; })) }, "Créer le journal")),
    );
    const vue: Vue = {
      el,
      maj() {
        const livre = L();
        if (!livre) return;
        const q = cherche.value.trim().toLowerCase();
        const soldes = new Map(balance(livre, { exercice }).lignes.map((l) => [l.compte, l.solde]));
        const comptes = Object.entries(livre.comptes).filter(([n, t]) => !q || n.toLowerCase().startsWith(q) || t.toLowerCase().includes(q)).sort(([a], [b]) => a.localeCompare(b));
        zone.replaceChildren(
          h("table", null,
            h("thead", null, h("tr", null, h("th", null, "Compte"), h("th", null, "Intitulé"), h("th", { className: "m" }, `Solde ${exercice}`), h("th"))),
            h("tbody", null, ...comptes.map(([n, t]) => h("tr", null, tdTexte(lienCompte(n)), tdTexte(t), td$(soldes.get(n) ?? 0, true), h("td", null, h("button", { className: "btn sec mini", onclick: sur(() => { numero.value = n; intitule.value = t; intitule.focus(); }) }, "Renommer"))))),
          ),
        );
        journaux.replaceChildren(h("table", { style: "max-width:520px" }, h("tbody", null, ...Object.entries(livre.journaux).map(([c, t]) => h("tr", null, tdTexte(h("b", null, c)), tdTexte(t), tdTexte(JOURNAUX_RESERVES.has(c) ? "réservé au logiciel" : "", "dim"))))));
      },
    };
    cherche.oninput = sur(() => vue.maj());
    return vue;
  })();

  // ----- Exercices, société, exports
  vues.exercices = (() => {
    const nom = h("input", { maxLength: 60, style: "width:240px" });
    const zone = h("div");
    const el = h("div", null,
      h("h2", null, "Exercices et paramètres"),
      zone,
      h("h3", null, "Société"),
      h("div", { className: "row" }, h("label", null, "Raison sociale", nom), h("button", { className: "btn sec", onclick: sur(() => commander("societe", { nom: nom.value })) }, "Enregistrer")),
    );
    return {
      el,
      maj() {
        const livre = L();
        if (!livre) return;
        if (document.activeElement !== nom) nom.value = livre.societe;
        const premierOuvert = livre.exercices.find((e) => !e.cloture);
        const tbody = h("tbody");
        for (const ex of livre.exercices) {
          const n = livre.ecritures.filter((e) => e.exercice === ex.id).length;
          const actions = h("td", null, h("button", { className: "btn sec mini", onclick: sur(() => telecharger(nomFec(livre, ex.id), fec(livre, ex.id))) }, "FEC"));
          if (ex === premierOuvert) {
            actions.append(" ", h("button", {
              className: "btn danger mini",
              onclick: sur(() => {
                const r = compteDeResultat(livre, { exercice: ex.id }).resultat;
                const oubli = tableauImmobilisations(livre, ex.id).reduce((t, l) => t + l.aPasser, 0);
                const alerte = oubli > 0 ? `\n\n⚠ Dotations aux amortissements non passées : ${formatMontant(oubli)} € (onglet Immobilisations).` : "";
                if (!confirm(`Clôturer l'exercice ${ex.id} ?${alerte}\n\nRésultat : ${formatMontant(r)} €.\nPlus aucune écriture ne pourra y être passée. Les soldes de bilan seront reportés en à-nouveaux.`)) return;
                if (prompt(`Tape ${ex.id} pour confirmer la clôture définitive :`) !== ex.id) return message("Clôture annulée.", false);
                commander("cloturer", { exercice: ex.id });
              }),
            }, "Clôturer"));
          }
          tbody.append(h("tr", null, tdTexte(h("b", null, ex.id)), tdTexte(dateFr(ex.debut)), tdTexte(dateFr(ex.fin)), tdTexte(ex.cloture ? h("span", { className: "badge" }, "clôturé") : h("span", { className: "badge ok" }, "ouvert")), tdTexte(n, "m"), td$(compteDeResultat(livre, { exercice: ex.id }).resultat), actions));
        }
        zone.replaceChildren(
          h("table", null, h("thead", null, h("tr", null, ...["Exercice", "Début", "Fin", "État", "Écritures", "Résultat", ""].map((x) => h("th", null, x)))), tbody),
          h("div", { className: "row", style: "margin-top:10px" },
            h("button", { className: "btn sec", onclick: sur(() => commander("exercice-suivant", { confirmer: true })) }, "Ouvrir l'exercice suivant"),
            h("span", { className: "dim" }, "FEC : Fichier des Écritures Comptables, le format que demande l'administration fiscale."),
          ),
        );
      },
    };
  })();

  // ---------------------------------------------------------------- mise à jour

  function rafraichir() {
    const livre = L();
    if (!livre) {
      main.replaceChildren(h("p", { className: "dim" }, "Connexion au serveur comptable…"));
      return;
    }
    if (!livre.exercices.some((e) => e.id === exercice)) exercice = exerciceCourant(livre).id;
    choixExercice.replaceChildren(...livre.exercices.map((e) => h("option", { value: e.id }, `${e.id}${e.cloture ? " (clôturé)" : ""}`)));
    choixExercice.value = exercice;
    soc.textContent = livre.societe;
    pied.textContent = `Utilisateur : ${o.utilisateur()} · livre rév. ${livre.rev} · ${livre.ecritures.length} écriture(s)`;
    comptesListe.replaceChildren(...Object.entries(livre.comptes).map(([n, t]) => h("option", { value: n, label: `${n} ${t}` })));
    if (main.firstChild !== vues[courant].el) main.replaceChildren(vues[courant].el);
    vues[courant].maj();
  }

  for (const [k, b] of boutons) b.classList.toggle("on", k === courant);

  return {
    el: root,
    /** Le livre a changé (ou vient d'arriver). */
    maj: () => {
      if (!root.hidden) rafraichir();
    },
    ouvrir() {
      root.hidden = false;
      rafraichir();
      root.focus();
    },
    fermer() {
      root.hidden = true;
    },
    get ouvert() {
      return !root.hidden;
    },
  };
}
