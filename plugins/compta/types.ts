import type { Ecriture, Saisie } from "./livre.js";

declare module "@gloubi/shared" {
  interface Components {
    /**
     * Un écran d'ordinateur : s'en approcher et appuyer sur E ouvre le logiciel.
     * N'importe quel plugin peut en poser un (entité avec `transform`, idéalement une `shape`) :
     *   ctx.component("ordinateur")?.add(id, { logiciel: "compta" });
     * L'écran s'affiche sur la face -z locale de l'entité ; `sx`/`sy` de sa `shape` donnent sa taille.
     */
    ordinateur: { logiciel: string };
  }
  interface GameEvents {
    /** Serveur : une écriture vient d'être validée (saisie, extourne, clôture…). */
    "compta:ecriture": { ecriture: Ecriture };
    /**
     * Serveur : demande à la compta d'enregistrer une écriture (ex. une boutique qui vend
     * quelque chose). Après `emit`, `resultat` dit si c'est passé :
     *   const d = { saisie, auteur: "boutique" }; ctx.emit("compta:enregistrer", d);
     *   if (d.resultat?.ok) …
     */
    "compta:enregistrer": { saisie: Saisie; auteur?: string; resultat?: { ok: true; id: string } | { ok: false; erreur: string } };
  }
}
export {};
