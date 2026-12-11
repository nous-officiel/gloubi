/**
 * Changer de pseudo en jeu. Le pseudo vit dans le composant `player` (le cœur le remplit à l'arrivée
 * avec le nom gardé par le navigateur) : on le modifie, et la synchronisation le montre à tous.
 * Le cœur garde ensuite le pseudo avec le compte du joueur (il le retrouve à sa prochaine visite,
 * sur toutes ses machines s'il est connecté).
 */
import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import type {} from "../chat/server.js";
import { DELAI_MS, nettoyer, verifier } from "./regles.js";
import type { Reponse } from "./types.js";

const Changer = z.object({ nom: z.string().max(200) });

export default function setup(ctx: ServerContext) {
  /** Heure du dernier changement, par joueur connecté. */
  const dernier = new Map<string, number>();
  ctx.on("player:leave", ({ id }) => void dernier.delete(id));

  ctx.onMessage("changer", Changer, (from, { nom }) => {
    const players = ctx.component("player")!;
    const moi = players.get(from);
    if (!moi) return;
    const repondre = (r: Reponse) => ctx.sendTo(from, "reponse", r);
    const avant = moi.name;
    const apres = nettoyer(nom);
    const autres: string[] = [];
    for (const [id, p] of players.entries()) if (id !== from) autres.push(p.name);
    const erreur = verifier(apres, avant, autres);
    if (erreur) return repondre({ ok: false, message: erreur });
    const reste = (dernier.get(from) ?? -Infinity) + DELAI_MS - Date.now();
    if (reste > 0) return repondre({ ok: false, message: `Doucement : encore ${Math.ceil(reste / 1000)} s avant de changer à nouveau.` });

    // Les autres plugins peuvent refuser (un pseudo qui appartient à quelqu'un d'absent, par exemple).
    const demande: { id: string; avant: string; apres: string; refus?: string } = { id: from, avant, apres };
    ctx.emit("pseudo:demande", demande);
    if (demande.refus) return repondre({ ok: false, message: demande.refus });

    moi.name = apres;
    dernier.set(from, Date.now());
    ctx.log(`${avant} s'appelle maintenant ${apres}`);
    ctx.emit("pseudo:change", { id: from, avant, apres });
    ctx.emit("chat:annonce", { texte: `📛 ${avant} s'appelle maintenant ${apres}` });
    repondre({ ok: true, message: `Tu t'appelles maintenant ${apres}.`, nom: apres });
  });
}
