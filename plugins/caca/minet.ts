/**
 * Le gros chat, côté serveur : il se promène sur la Place, s'accroupit quand c'est l'heure, et
 * laisse une crotte derrière lui. Les crottes durent (stockage) jusqu'à ce qu'un joueur les brosse.
 */
import { Quaternion, Vector3 } from "@babylonjs/core";
import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import type {} from "../render/types.js";
import { CHAT, DERRIERE, RECHARGE_BROSSE, SALE, type Crotte, aPortee, emplacement, libre, piecesChat, piecesCrotte, QUEUE, rattrapage, taille, toucheCrotte } from "./chat.js";
import "./types.js";

interface Etat {
  derniere: number;
  crottes: Crotte[];
}

type Phase = { nom: "promene"; vers: { x: number; z: number } } | { nom: "assis"; reste: number } | { nom: "envie"; vers: { x: number; z: number } } | { nom: "pousse"; reste: number };

/** Installe le chat ; renvoie de quoi savoir si un joueur a le pied dans une crotte. */
export function installerChat(ctx: ServerContext) {
  const chats = ctx.defineComponent("chatGeant", { action: "string", prochain: "number", crottes: "uint16" });
  const crottesC = ctx.defineComponent("crotte", { sale: "uint8" });
  const charge = ctx.store.get<Etat>("chat");
  const etat: Etat = charge ?? { derniere: Date.now() - (CHAT.periode - CHAT.premier) * 1000, crottes: [] };

  /** racine -> crotte et ses pièces. */
  const crottes = new Map<string, Crotte & { pieces: string[] }>();
  const sauver = () => {
    etat.crottes = [...crottes.values()].map(({ x, z, sale }) => ({ x, z, sale }));
    ctx.store.set("chat", etat);
  };

  const formerCrotte = (c: Crotte & { pieces: string[] }) => {
    const t = ctx.component("transform")!;
    const shapes = ctx.component("shape");
    piecesCrotte(taille(c.sale)).forEach((p, i) => {
      const id = c.pieces[i]!;
      const tr = t.get(id);
      if (tr) tr.y = p.y;
      const s = shapes?.get(id);
      if (s) Object.assign(s, { sx: p.forme.sx, sy: p.forme.sy, sz: p.forme.sz });
    });
  };

  const poser = (x: number, z: number, sale = SALE) => {
    const t = ctx.component("transform")!;
    const shapes = ctx.component("shape");
    const lacet = Math.random() * Math.PI * 2;
    const pieces = piecesCrotte(taille(sale)).map((p) => {
      const id = ctx.world.create();
      t.add(id, { x, y: p.y, z, qx: 0, qy: Math.sin(lacet / 2), qz: 0, qw: Math.cos(lacet / 2) });
      shapes?.add(id, { glow: 0, ...p.forme });
      return id;
    });
    const c = { x, z, sale, pieces };
    crottes.set(pieces[0]!, c);
    crottesC.add(pieces[0]!, { sale });
    return pieces[0]!;
  };

  const enlever = (racine: string) => {
    const c = crottes.get(racine);
    if (!c) return;
    for (const id of c.pieces) ctx.world.destroy(id);
    crottes.delete(racine);
  };

  // --- Le chat. --------------------------------------------------------------------------------------
  const pieces = piecesChat();
  const ids: string[] = [];
  const chat = { x: 8, z: -2, cap: 0, pas: 0 };
  let phase: Phase = { nom: "assis", reste: 3 };
  const q = new Quaternion();
  const qQueue = new Quaternion();
  const bout = new Vector3();
  const queue = pieces.find((p) => p.tangage !== undefined)!;

  const auHasard = () => {
    const r = (CHAT.zone - 2) * Math.sqrt(Math.random());
    const a = Math.random() * Math.PI * 2;
    return { x: Math.cos(a) * r, z: Math.sin(a) * r };
  };

  const placer = () => {
    const t = ctx.component("transform")!;
    const cos = Math.cos(chat.cap);
    const sin = Math.sin(chat.cap);
    const accroupi = phase.nom === "pousse" ? -0.35 : 0;
    const marche = phase.nom === "promene" || phase.nom === "envie";
    // Le bout de la queue, au bout de la queue (levée quand il pousse).
    Quaternion.RotationYawPitchRollToRef(0, phase.nom === "pousse" ? -1.1 : queue.tangage!, 0, qQueue);
    new Vector3(0, QUEUE / 2, 0).rotateByQuaternionToRef(qQueue, bout);
    bout.addInPlaceFromFloats(queue.x, queue.y, queue.z);
    pieces.forEach((piece, i) => {
      const tr = t.get(ids[i]!);
      if (!tr) return;
      const p = piece.bout ? { ...piece, x: bout.x, y: bout.y, z: bout.z } : piece;
      let dy = p.patte ? 0 : accroupi + (marche ? Math.abs(Math.sin(chat.pas)) * 0.06 : 0);
      if (p.patte && marche) dy = Math.max(0, Math.sin(chat.pas * p.patte)) * 0.18;
      let tangage = p.tangage ?? 0;
      if (phase.nom === "pousse" && p.tangage !== undefined) tangage = -1.1; // la queue se lève
      Quaternion.RotationYawPitchRollToRef(chat.cap, tangage, 0, q);
      Object.assign(tr, { x: chat.x + p.x * cos + p.z * sin, y: p.y + dy, z: chat.z - p.x * sin + p.z * cos, qx: q.x, qy: q.y, qz: q.z, qw: q.w });
    });
  };

  const dire = (action: string) => {
    const c = chats.get(ids[0]!);
    if (c) c.action = action;
  };
  const resume = () => {
    const c = chats.get(ids[0]!);
    if (!c) return;
    c.prochain = Math.round((etat.derniere + CHAT.periode * 1000) / 1000);
    c.crottes = crottes.size;
  };

  ctx.on("world:ready", () => {
    const t = ctx.component("transform")!;
    const shapes = ctx.component("shape");
    for (const p of pieces) {
      const id = ctx.world.create();
      t.add(id, { x: chat.x, y: p.y, z: chat.z });
      shapes?.add(id, { glow: 0, ...p.forme });
      ids.push(id);
    }
    chats.add(ids[0]!, { action: "assis", prochain: 0, crottes: 0 });
    placer();

    // Les crottes d'avant, puis celles qu'il a faites pendant que le serveur dormait.
    for (const c of etat.crottes) poser(c.x, c.z, c.sale);
    const r = rattrapage(etat.derniere, Date.now(), crottes.size);
    for (let i = 0; i < r.n; i++) {
      const p = emplacement(Math.random, [...crottes.values()]);
      if (p) poser(p.x, p.z);
    }
    etat.derniere = r.derniere;
    sauver();
    resume();
    ctx.log(`${CHAT.nom} est sur la Place : ${crottes.size} crotte(s)${r.n ? `, dont ${r.n} faites pendant l'absence du serveur` : ""}`);
  });

  ctx.on("tick", ({ dt }) => {
    if (!ids.length) return;
    // C'est l'heure ? Il choisit son coin et y va.
    if (phase.nom !== "envie" && phase.nom !== "pousse" && Date.now() >= etat.derniere + CHAT.periode * 1000) {
      etat.derniere += CHAT.periode * 1000;
      if (Date.now() > etat.derniere + CHAT.periode * 1000) etat.derniere = Date.now(); // jamais de rafale
      sauver();
      resume();
      const coin = crottes.size < CHAT.max ? emplacement(Math.random, [...crottes.values()]) : undefined;
      if (coin) {
        phase = { nom: "envie", vers: coin };
        dire("envie");
      }
    }

    if (phase.nom === "assis") {
      phase.reste -= dt;
      if (phase.reste <= 0) {
        phase = { nom: "promene", vers: auHasard() };
        dire("promene");
      }
    } else if (phase.nom === "pousse") {
      phase.reste -= dt;
      if (phase.reste <= 0) {
        // Derrière lui, sous la queue (ou là où il est, si c'est déjà pris).
        let x = chat.x + Math.sin(chat.cap) * DERRIERE;
        let z = chat.z + Math.cos(chat.cap) * DERRIERE;
        if (!libre(x, z, [...crottes.values()])) [x, z] = [chat.x, chat.z];
        const id = poser(x, z);
        sauver();
        resume();
        ctx.broadcast("plop", { x, z });
        ctx.emit("caca:plop", { id, total: crottes.size });
        phase = { nom: "assis", reste: 4 };
        dire("fier");
      }
    } else {
      const vers = phase.vers;
      const dx = vers.x - chat.x;
      const dz = vers.z - chat.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.2) {
        if (phase.nom === "envie") {
          phase = { nom: "pousse", reste: CHAT.pousse };
          dire("pousse");
        } else {
          phase = { nom: "assis", reste: 3 + Math.random() * 6 };
          dire("assis");
        }
      } else {
        // Il tourne doucement vers où il va, et avance d'autant mieux qu'il est en face.
        const voulu = Math.atan2(dx, dz);
        let ecart = voulu - chat.cap;
        while (ecart > Math.PI) ecart -= Math.PI * 2;
        while (ecart < -Math.PI) ecart += Math.PI * 2;
        chat.cap += Math.max(-2.5 * dt, Math.min(2.5 * dt, ecart));
        const pas = Math.min(d, CHAT.vitesse * dt * Math.max(0, Math.cos(ecart)));
        chat.x += Math.sin(chat.cap) * pas;
        chat.z += Math.cos(chat.cap) * pas;
        chat.pas += pas * 3.2;
      }
    }
    placer();

  });

  // --- Le nettoyage : R, trois coups de brosse. ------------------------------------------------------
  const recharge = new Map<string, number>();
  ctx.on("player:leave", ({ id }) => void recharge.delete(id));
  ctx.onMessage("frotter", z.object({}).optional(), (id) => {
    const maintenant = Date.now();
    if (maintenant < (recharge.get(id) ?? 0)) return;
    recharge.set(id, maintenant + RECHARGE_BROSSE * 1000);
    const tr = ctx.component("transform")!.get(id);
    if (!tr) return;
    const trouve = aPortee(crottes.entries(), tr.x, tr.z);
    if (!trouve) {
      ctx.sendTo(id, "rien", {});
      return;
    }
    const [racine, c] = trouve;
    c.sale--;
    const cc = crottesC.get(racine);
    if (cc) cc.sale = Math.max(0, c.sale);
    if (c.sale > 0) {
      formerCrotte(c);
      sauver();
      ctx.broadcast("frotte", { de: id, x: c.x, z: c.z, fini: false });
      return;
    }
    enlever(racine);
    sauver();
    resume();
    const compte = ctx.compte(id);
    const perso = (compte ? (ctx.store.get<number>(`nettoyes:${compte}`) ?? 0) : 0) + 1;
    if (compte) ctx.store.set(`nettoyes:${compte}`, perso);
    ctx.broadcast("frotte", { de: id, x: c.x, z: c.z, fini: true });
    ctx.sendTo(id, "nettoye", { perso, restantes: crottes.size });
    ctx.emit("caca:nettoye", { id, restantes: crottes.size });
  });

  return {
    dansUneCrotte: (x: number, y: number, z: number) => {
      for (const c of crottes.values()) if (toucheCrotte(c, x, y, z)) return true;
      return false;
    },
  };
}
