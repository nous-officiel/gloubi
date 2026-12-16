import { randomBytes } from "node:crypto";
import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import { gamme, instruments, portee } from "./musique.js";
import { longueurCode, profils } from "./profils.js";

type Session = {
  secret: string;
  expire: number;
  lie: boolean;
  tour: number;
  prochain: number;
  rythme: number;
};

const requete = z.union([z.strictObject({
  action: z.literal("note"),
  secret: z.string().regex(/^[a-f0-9]{48}$/),
  instrument: z.number().int().min(0).lt(instruments.length),
  note: z.number().int().min(0).lt(gamme.length),
}), z.strictObject({
  secret: z.string().max(48).regex(/^[a-f0-9]+$/),
  action: z.enum(["lier", "etat", "passer", "aimer", "repondre", "fin"]),
  tour: z.number().int().nonnegative().optional(),
  choix: z.union([z.literal(0), z.literal(1)]).optional(),
})]);
const cle = () => randomBytes(24).toString("hex");

export default function setup(ctx: ServerContext) {
  // Une entrée au maximum par joueur connecté. Aucun jeton de compte ne quitte le PC.
  const sessions = new Map<string, Session>();
  function fermer(id: string) {
    if (sessions.delete(id)) ctx.sendTo(id, "ferme");
  }
  ctx.on("player:leave", ({ id }) => { sessions.delete(id); });
  ctx.on("tick", ({ tick }) => {
    if (tick % 30 === 0) for (const [id, s] of sessions) if (Date.now() >= s.expire) fermer(id);
  });
  ctx.onMessage("fin", z.strictObject({}), fermer);
  ctx.onMessage("ouvrir", z.strictObject({ renouveler: z.boolean().optional() }), (id, demande) => {
    const actuel = sessions.get(id);
    if (actuel && actuel.expire > Date.now() && (actuel.lie || !demande?.renouveler)) {
      if (actuel.lie) ctx.sendTo(id, "lie");
      else ctx.sendTo(id, "qr", { secret: actuel.secret, duree: actuel.expire - Date.now() });
      return;
    }
    const secret = cle();
    sessions.set(id, { secret, expire: Date.now() + 180_000, lie: false, tour: 0, prochain: 0, rythme: 0 });
    ctx.sendTo(id, "qr", { secret, duree: 180_000 });
  });

  ctx.onPost(body => {
    const r = requete.safeParse(body);
    if (!r.success) return;
    const { secret, action } = r.data;
    // Le code court ne permet ni de reprendre ni de piloter une session liée.
    const manuel = action === "lier" && secret.length === longueurCode;
    if (!manuel && secret.length !== 48) return;
    const correspondances = [...sessions].filter(([, s]) =>
      manuel ? !s.lie && s.secret.startsWith(secret) : s.secret === secret);
    if (correspondances.length !== 1) return;
    const paire = correspondances[0];
    const now = Date.now();
    if (!paire || paire[1].expire <= now) return;
    const [id, s] = paire;
    if (action === "lier") {
      if (s.lie) return;
      s.secret = cle(); // le QR est immédiatement inutilisable
      s.lie = true;
      s.expire = now + 30 * 60_000;
      ctx.sendTo(id, "lie");
      return { secret: s.secret, tour: 0 };
    }
    if (!s.lie) return;
    if (r.data.action === "note") {
      // Trois touches simultanées, puis une nouvelle place toutes les 125 ms.
      const rythme = Math.max(s.rythme, now);
      if (rythme > now + 250) return { attente: true };
      s.rythme = rythme + 125;
      const poses = ctx.component("transform");
      const source = poses?.get(id);
      if (!source) return { attente: true };
      const { note, instrument } = r.data;
      for (const joueur of ctx.world.query("player", "transform")) {
        const p = poses!.get(joueur);
        if (p && Math.hypot(source.x-p.x, source.y-p.y, source.z-p.z) < portee) {
          ctx.sendTo(joueur, "note", { id, note, instrument });
        }
      }
      return { attente: false };
    }
    const { tour, choix } = r.data;
    if (action === "fin") {
      fermer(id);
      return { fin: true };
    }
    // Tour pair = carte, impair = dialogue. Un double envoi ne rejoue jamais la scène.
    if (action === "etat" || tour !== s.tour) return { tour: s.tour };
    if (now < s.prochain) return { tour, attente: true };
    if (tour % 2 === 0 && (action === "aimer" || action === "passer")) {
      s.tour += action === "aimer" ? 1 : 2;
    } else if (tour % 2 === 1 && action === "repondre" && choix !== undefined) {
      const index = Math.floor(tour / 2) % profils.length;
      s.tour++;
      ctx.broadcast("rencard", { id, index });
      ctx.sendTo(id, "chute", { index, choix });
      s.prochain = now + 2500;
      return { tour: s.tour, reponse: profils[index]!.choix[choix]![1] };
    } else return;
    s.prochain = now + 180;
    return { tour: s.tour };
  });
}
