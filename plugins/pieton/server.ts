/**
 * Piéton : en bas, on marche.
 *
 * Sur les îles flottantes, un joueur est un peep (plugin peeps) : il roule sur sa grosse tête, son
 * corps en pantin derrière lui. Quand il descend et approche du sol (l'Île Sauvage, 150 m plus
 * bas), il se change en piéton : son pantin est rangé (`peep.pantin` = false) et client.ts le
 * dessine debout, qui marche, court et saute. Remonté (Rayon du phare, réapparition), il
 * redevient un peep.
 *
 * Son corps physique ne change pas : c'est toujours la boule du joueur, que `movement` et
 * `physics` pilotent (même vitesse, même saut, même prédiction). Ce qui change, c'est qu'on ne
 * la voit plus rouler : le piéton se tient debout dessus et regarde où il va.
 *
 * Chargé après physics (dont il se sert pour chercher le sol) : peeps range ou remonte le pantin
 * au pas suivant.
 */
import type { ServerContext } from "@gloubi/server/context";
import type {} from "../peeps/types.js";
import type {} from "../physics/types.js";
import { aplatir, haut, LOIN, PLANETE } from "../physics/planete.js";
import { doitMarcher, SOL_PROCHE, SOUS_LES_ILES } from "./regles.js";
import "./types.js";

export default function setup(ctx: ServerContext) {
  const pietons = ctx.defineComponent("pieton", { depuis: "uint32" });

  /** Distance du sol sous le joueur (Infinity si rien à moins de SOL_PROCHE). */
  function sol(id: string, x: number, y: number, z: number): number {
    const ignore = [id];
    for (const [pid, p] of ctx.component("peepPart")?.entries() ?? []) if (p.owner === id) ignore.push(pid);
    const u = haut(x, y, z, { x: 0, y: 0, z: 0 });
    const q: Parameters<typeof ctx.emit<"physics:raycast">>[1] = { from: { x, y, z }, to: { x: x - u.x * SOL_PROCHE, y: y - u.y * SOL_PROCHE, z: z - u.z * SOL_PROCHE }, ignore };
    ctx.emit("physics:raycast", q);
    return q.hit ? q.hit.distance : Infinity;
  }

  /** Faux dans les salles hors du monde (très loin de la planète), où l'on se téléporte. */
  const surPlanete = (x: number, y: number, z: number) => !PLANETE || Math.hypot(x - PLANETE.x, y - PLANETE.y, z - PLANETE.z) <= PLANETE.rayon * LOIN;

  ctx.on("tick", ({ tick }) => {
    const peeps = ctx.component("peep");
    const transforms = ctx.component("transform")!;
    if (!peeps) return;
    for (const id of ctx.world.query("player", "transform")) {
      const peep = peeps.get(id);
      if (!peep) continue;
      const t = transforms.get(id)!;
      const etait = pietons.has(id);
      const hauteur = aplatir({ x: t.x, y: t.y, z: t.z }).y;
      // Le rayon ne part que pour ceux qui sont déjà descendus sous les îles.
      const proche = !etait && hauteur < SOUS_LES_ILES ? sol(id, t.x, t.y, t.z) : Infinity;
      const sera = doitMarcher(etait, hauteur, proche, surPlanete(t.x, t.y, t.z));
      if (sera === etait) continue;
      if (sera) pietons.add(id, { depuis: tick });
      else pietons.remove(id);
      peep.pantin = !sera;
      ctx.emit("pieton:change", { id, pieton: sera });
      // Le « pouf » de la transformation, chez tous ceux qui le voient.
      ctx.broadcast("pouf", { id, pieton: sera });
    }
  });

  ctx.on("player:leave", ({ id }) => void pietons.remove(id));
}
