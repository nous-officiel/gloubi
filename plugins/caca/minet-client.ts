/**
 * Le gros chat, côté client : ses miaulements, ce qu'il dit, les mouches sur ses crottes, la brosse
 * (touche R) et le panneau « combien de crottes, prochain caca dans… ».
 */
import { Color4, ParticleSystem, Vector3, type DynamicTexture } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import type {} from "../son/types.js";
import { CHAT, PORTEE_BROSSE, SALE } from "./chat.js";
import type { Mouche } from "./client.js";
import "./types.js";

/** Un miaulement en ZzFX : ça monte, puis ça retombe en traînant. */
const MIAOU = [1.1, 0.05, 560, 0.06, 0.18, 0.32, 0, 1.8, -5, 2.5, 0, 0, 0, 0, 0, 0, 0, 0.75, 0.06, 0.12];

interface Outils {
  tex: DynamicTexture;
  bulle(ou: { id?: string; point?: Vector3 }, texte: string, couleur?: string, haut?: number, duree?: number): void;
  annoncer(texte: string): void;
  mouche(r: number, h: number): Mouche;
  bourdonne(m: Mouche, cx: number, cy: number, cz: number, temps: number): void;
}

const PAROLES: Record<string, string[]> = {
  envie: ["Miaou… (il cherche un coin)", "Mrrrou ?", "*renifle le sol*"],
  pousse: ["Nnnngh…", "*concentré*", "Mmmmmh…"],
  fier: ["Miaou !", "Mrrraou !", "*très fier de lui*"],
};

export function installerChat(ctx: ClientContext, o: Outils) {
  const { scene } = ctx;
  ctx.emit("son:definir", { nom: "miaou", son: MIAOU });
  const crottes = ctx.component("crotte");
  const chats = ctx.component("chatGeant");
  const transforms = ctx.component("transform");

  // Une mouche par crotte, pour les MOUCHES premières : au-delà, la Place en est déjà noire, et
  // chaque mouche coûte une image de plus à dessiner.
  const MOUCHES = 60;
  const mouches = new Map<string, Mouche>();
  crottes.onAdd((_c, id) => {
    if (!mouches.has(id) && mouches.size < MOUCHES) mouches.set(id, o.mouche(0.35 + Math.random() * 0.25, 0.4 + Math.random() * 0.4));
  });
  crottes.onRemove((_c, id) => {
    mouches.get(id)?.mesh.dispose();
    mouches.delete(id);
  });

  // Des étincelles de propre, à chaque coup de brosse.
  const brillant = new ParticleSystem("caca-brosse", 120, scene);
  brillant.particleTexture = o.tex;
  brillant.createSphereEmitter(0.4);
  brillant.emitter = new Vector3();
  brillant.minEmitPower = 1;
  brillant.maxEmitPower = 2.5;
  brillant.minLifeTime = 0.3;
  brillant.maxLifeTime = 0.7;
  brillant.minSize = 0.06;
  brillant.maxSize = 0.14;
  brillant.gravity = new Vector3(0, -4, 0);
  brillant.color1 = new Color4(0.7, 0.95, 1, 1);
  brillant.color2 = new Color4(1, 1, 1, 1);
  brillant.colorDead = new Color4(0.6, 0.9, 1, 0);
  brillant.emitRate = 0;
  brillant.start();

  ctx.onMessage<{ x: number; z: number }>("plop", ({ x, z }) => {
    const p = new Vector3(x, 0.4, z);
    ctx.emit("son:jouer", { son: "prout", sur: chatId(), volume: 0.9, hauteur: 0.6 });
    o.bulle({ point: p }, "PLOP !", "#d9a066", 0.6, 1800);
  });
  ctx.onMessage<{ de: string; x: number; z: number; fini: boolean }>("frotte", ({ de, x, z, fini }) => {
    (brillant.emitter as Vector3).set(x, 0.4, z);
    brillant.manualEmitCount = fini ? 60 : 20;
    ctx.emit("son:jouer", { son: fini ? "magie" : "bulle", sur: de, volume: fini ? 0.7 : 0.5 });
    o.bulle({ point: new Vector3(x, 0.6, z) }, fini ? "✨ PROPRE !" : "frotte frotte", fini ? "#9fe8ff" : "#ffffff", 0.4, 1000);
  });
  ctx.onMessage<{ perso: number; restantes: number }>("nettoye", ({ perso, restantes }) =>
    o.annoncer(`✨ Crotte nettoyée ! ${perso} en tout pour toi. ${restantes === 0 ? "La Place est propre !" : `Encore ${restantes} sur la Place.`}`),
  );
  ctx.onMessage("rien", () => o.annoncer(`🧹 Pas de crotte à portée de brosse : approche-toi à moins de ${PORTEE_BROSSE} m.`));

  addEventListener("keydown", (e) => {
    try {
      if (e.code !== "KeyR" || e.repeat) return;
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement) return;
      ctx.send("frotter", {});
    } catch (err) {
      console.error("[caca]", err);
    }
  });

  // Le panneau du bas : l'état de la Place, et l'astuce quand une crotte est à portée.
  const panneau = document.createElement("div");
  panneau.setAttribute("style", "position:absolute;left:50%;bottom:44px;transform:translateX(-50%);padding:5px 12px;border-radius:10px;background:rgba(60,35,15,.82);color:#ffeccc;font:600 13px system-ui,sans-serif;white-space:nowrap");
  panneau.hidden = true;
  ctx.ui.append(panneau);
  ctx.emit("ecran:placer", { el: panneau, zone: "encours", ton: "info" });

  const chatId = () => {
    for (const [id] of chats.entries()) return id;
    return undefined;
  };
  let action = "";
  let prochainMiaou = performance.now() + 8000;

  return {
    image(temps: number) {
      for (const [id, m] of mouches) {
        const t = transforms.get(id);
        if (t) o.bourdonne(m, t.x, 0, t.z, temps);
      }

      const id = chatId();
      const c = id ? chats.get(id) : undefined;
      const moi = ctx.pose(ctx.selfId);
      if (!c || !id) return void (panneau.hidden = true);

      // Ce qu'il dit, quand il change d'humeur ; et un miaulement de temps en temps.
      if (c.action !== action) {
        action = c.action;
        const p = PAROLES[action];
        if (p) o.bulle({ id }, p[Math.floor(Math.random() * p.length)]!, "#ffd08a", 3.4, 2600);
        if (action === "fier") ctx.emit("son:jouer", { son: "miaou", sur: id, volume: 1 });
      }
      const chat = ctx.pose(id);
      if (performance.now() > prochainMiaou) {
        prochainMiaou = performance.now() + 15000 + Math.random() * 25000;
        if (chat && moi && Math.hypot(chat.x - moi.x, chat.z - moi.z) < 30) {
          ctx.emit("son:jouer", { son: "miaou", sur: id, volume: 0.8, hauteur: 0.9 + Math.random() * 0.3 });
          o.bulle({ id }, "Miaou", "#ffd08a", 3.4, 1600);
        }
      }

      // Le panneau, seulement sur la Place.
      if (!moi || Math.hypot(moi.x, moi.z) > 26 || Math.abs(moi.y) > 10) return void (panneau.hidden = true);
      let proche: number | undefined;
      let d = PORTEE_BROSSE;
      for (const [cid, cr] of crottes.entries()) {
        const t = transforms.get(cid);
        if (!t) continue;
        const di = Math.hypot(t.x - moi.x, t.z - moi.z);
        if (di <= d) [d, proche] = [di, cr.sale];
      }
      const min = Math.max(0, Math.ceil((c.prochain * 1000 - Date.now()) / 60000));
      const texte =
        proche !== undefined
          ? `🧹 R : nettoyer la crotte (encore ${proche} coup${proche > 1 ? "s" : ""} de brosse sur ${SALE})`
          : `🐈 ${CHAT.nom} · 💩 ${c.crottes} crotte${c.crottes > 1 ? "s" : ""} sur la Place · prochain caca dans ${min} min`;
      if (panneau.textContent !== texte) panneau.textContent = texte;
      panneau.hidden = false;
    },
  };
}
