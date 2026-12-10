/**
 * Le côté business du Centre spatial : contrats de mise en orbite, prix, et écritures pour la compta.
 * Fonctions pures (testées dans fusee.test.ts). Montants en centimes, comme la compta.
 */
import type { Conception, Orbite, Resultat } from "./physique.js";

export const TVA = 0.2;
/** Réglages modifiables (tests, ou un autre plugin qui veut une économie plus dure). */
export const REGLAGES = {
  /** Le prix catalogue d'une fusée (bilan().prix, en € gloubiques) × ce facteur = prix HT en euros. */
  facteurPrix: 1,
  /** Pénalité de retard / perte du satellite : part de la prime. */
  penalite: 0.1,
  /** Tolérance sur l'altitude visée par le client (±). */
  tolerance: 0.2,
  /** Nombre de contrats proposés en même temps. */
  offres: 3,
};

export interface Contrat {
  id: string;
  client: string;
  satellite: string;
  /** Masse du satellite (kg) : la charge utile doit être au moins celle-ci. */
  masse: number;
  /** Altitude d'orbite demandée (m). */
  altitude: number;
  /** Prime HT (centimes) versée si le satellite arrive sur la bonne orbite. */
  prime: number;
}

const CLIENTS = ["GloubiSat", "Télé-Gloubi", "Météo Marmite", "Agence spatiale de l'Île Sauvage", "Gloubinet (internet par satellite)", "Institut du Champignon cosmique", "Les Pigeons Voyageurs Associés", "Banque gloubique (satellite espion)"];
const SATELLITES = ["Gloub-Sat", "Marmite-Obs", "Touille-1", "Champi-Sonde", "Flipper Orbital", "Pigeon-X", "Œil-du-Contrôleur", "Gloubiscope", "Grève-Sat", "Archi-Pélagos"];
const pick = <T>(l: T[], r: () => number) => l[Math.floor(r() * l.length) % l.length]!;

/** Prime d'un contrat (centimes HT) : de quoi payer une fusée qui en est capable, avec de la marge. */
export function prime(masse: number, altitude: number): number {
  const euros = 12_000 + masse * 1.2 * (1 + Math.max(0, altitude - 200_000) / 1_000_000);
  return Math.round(euros / 50) * 50 * 100;
}

/** Un contrat au hasard. Masses de 1 t à 55 t : il faut une vraie fusée. */
export function nouveauContrat(n: number, r: () => number = Math.random): Contrat {
  const gros = r();
  const masse = Math.round((gros < 0.5 ? 1_000 + r() * 9_000 : gros < 0.85 ? 8_000 + r() * 6_000 : 20_000 + r() * 35_000) / 100) * 100;
  const altitude = Math.round((200 + r() * 400) / 10) * 10_000;
  return {
    id: `C${n}`,
    client: pick(CLIENTS, r),
    satellite: `${pick(SATELLITES, r)} ${1 + Math.floor(r() * 9)}`,
    masse,
    altitude,
    prime: prime(masse, altitude),
  };
}

/** Le contrat est-il rempli ? (fusée en orbite, assez de charge, bonne altitude). */
export function contratRempli(k: Contrat, c: Conception, resultat: Resultat, o: Orbite): boolean {
  if (resultat !== "orbite" || c.charge < k.masse) return false;
  const tol = k.altitude * REGLAGES.tolerance;
  return o.perigee >= k.altitude - tol && o.apogee <= k.altitude + tol;
}

/** Prix HT (centimes) d'une fusée dont le bilan donne `prixCatalogue` € gloubiques. */
export const prixHT = (prixCatalogue: number) => Math.max(100, Math.round(prixCatalogue * REGLAGES.facteurPrix * 100));

export interface Ligne {
  compte: string;
  debit: number;
  credit: number;
  libelle?: string;
}
export interface Ecriture {
  journal: string;
  piece: string;
  libelle: string;
  lignes: Ligne[];
}

/** Achat du lanceur au fournisseur, payé comptant : 604 + 44566 / 512. */
export function ecritureAchat(n: number, nom: string, ht: number): Ecriture {
  const tva = Math.round(ht * TVA);
  return {
    journal: "AC",
    piece: `FUS-${n}`,
    libelle: `Achat du lanceur « ${nom} » (Gloubi Spatial Industries)`.slice(0, 120),
    lignes: [
      { compte: "604", debit: ht, credit: 0, libelle: "Lanceur spatial (consommé au lancement)" },
      { compte: "44566", debit: tva, credit: 0 },
      { compte: "512", debit: 0, credit: ht + tva },
    ],
  };
}

/** Contrat rempli : le client paie la prime, TVA en plus : 512 / 706 + 44571. */
export function ecritureVente(n: number, k: Contrat): Ecriture {
  const tva = Math.round(k.prime * TVA);
  return {
    journal: "VE",
    piece: `SAT-${n}`,
    libelle: `Mise en orbite de ${k.satellite} pour ${k.client}`.slice(0, 120),
    lignes: [
      { compte: "512", debit: k.prime + tva, credit: 0 },
      { compte: "706", debit: 0, credit: k.prime, libelle: "Prestation de lancement" },
      { compte: "44571", debit: 0, credit: tva },
    ],
  };
}

/** Contrat raté : pénalité contractuelle payée au client (6711 / 512). */
export function ecriturePenalite(n: number, k: Contrat): Ecriture {
  const montant = Math.max(100, Math.round(k.prime * REGLAGES.penalite));
  return {
    journal: "BQ",
    piece: `PEN-${n}`,
    libelle: `Pénalité : ${k.satellite} n'a pas atteint son orbite (${k.client})`.slice(0, 120),
    lignes: [
      { compte: "6711", debit: montant, credit: 0 },
      { compte: "512", debit: 0, credit: montant },
    ],
  };
}
export const COMPTES_A_CREER = { "6711": "Pénalités sur marchés" };

/** 1234567 centimes → « 12 345,67 € ». */
export const euros = (c: number) => `${(c / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
