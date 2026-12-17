import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import { MeshBuilder, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import type {} from "../son/types.js";
import "./types.js";

/**
 * Côté joueur : le HUD de course (chrono, porte suivante, flèche vers elle),
 * la santiag elle-même (une botte à hélice, dessinée sous chaque cavalier) et
 * les commandes : E monter/descendre, Espace grimper (tenu), Maj boost.
 *
 * Le vol est prédit par le plugin `physics` : on pilote seulement les entrées
 * (`move.jump` renvoyé à chaque image tant qu'on vole, `santiag.boost`), le
 * serveur fait foi. Constantes partagées avec server.ts (TREMPLIN) : si tu en
 * changes une, change-la des deux côtés.
 */

const TREMPLIN = { x: 16, z: 8 };

type Porte = [number, number, number];

// Sons (paramètres ZzFX, joués par le plugin son).
// Sons du plugin son.
const ENVOLE = "souffle";
const DING = "piece";
const PIED = "atterrir";

/** Vrai si l'utilisateur tape dans un champ (chat…) : on ignore alors le clavier. */
const isTyping = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable === true;
};

export default function setup(ctx: ClientContext) {
  const montes = ctx.component("santiagMonte");
  const poses = ctx.component("transform");

  // ---------- le circuit, envoyé par le serveur à l'arrivée ----------
  let portes: Porte[] = [];
  ctx.onMessage<{ tremplin: Porte; portes: Porte[] }>("santiag:circuit", ({ portes: p }) => {
    portes = p;
    enCourse.total = p.length;
  });
  const sonne = (son: string, volume: number, hauteur = 1) => ctx.emit("son:jouer", { son, volume, hauteur });

  // ---------- retour textuel (toasts) ----------
  const toast = document.createElement("div");
  toast.style.cssText =
    "position:absolute;top:48px;left:50%;transform:translateX(-50%);max-width:60%;padding:6px 14px;border-radius:6px;" +
    "background:rgba(26,16,8,.85);color:#f3e5c0;font:14px Georgia,serif;transition:opacity .5s;opacity:0;text-align:center";
  ctx.ui.appendChild(toast);
  let hideAt = 0;
  const say = (text: string, ok = true) => {
    const n = { texte: text, icone: "🤠", ton: ok ? ("neutre" as const) : ("alerte" as const), duree: ok ? 3.5 : 5, vue: false };
    ctx.emit("ecran:notif", n); // rangée à droite par le plugin ecran, s'il est là
    if (n.vue) return;
    toast.textContent = text;
    toast.style.border = ok ? "1px solid #c9a227" : "1px solid #a03030";
    toast.style.opacity = "1";
    hideAt = performance.now() + (ok ? 3500 : 5000);
  };

  ctx.onMessage<{ texte: string }>("santiag:info", ({ texte }) => say(texte));
  ctx.onMessage<{ nom: string; temps: number; record: number; battu: boolean }>("santiag:tour", ({ nom, temps, record, battu }) => {
    const s = (temps / 1000).toFixed(2);
    const moi = nom === ctx.component("player").get(ctx.selfId)?.name;
    if (moi) {
      say(`Tour bouclé : ${s} s ${battu ? "— record personnel !" : `(record : ${(record / 1000).toFixed(2)} s)`}`, true);
      sonne(DING, 0.9);
      setTimeout(() => sonne(DING, 0.9, 1.5), 160);
      enCourse.depart = null; // le prochain passage de la porte 1 relance un tour
      enCourse.porte = 1;
    } else {
      say(`${nom} boucle un tour de santiag en ${s} s${battu ? " — record !" : ""}`);
      sonne(DING, 0.4);
    }
  });

  // ---------- HUD de course ----------
  const box = document.createElement("div");
  box.style.cssText =
    "position:absolute;top:12px;left:12px;padding:8px 14px;border-radius:6px;background:rgba(26,16,8,.7);" +
    "color:#f3e5c0;font:14px Georgia,serif;text-align:left;display:none";
  ctx.ui.appendChild(box);
  const chronoEl = document.createElement("div");
  const porteEl = document.createElement("div");
  const fleche = document.createElement("div");
  fleche.style.cssText = "position:absolute;top:96px;left:12px;width:0;height:0;display:none;" +
    "border-left:11px solid transparent;border-right:11px solid transparent;border-bottom:20px solid #ff5a1f;";
  ctx.ui.appendChild(fleche);
  const distEl = document.createElement("div");
  box.appendChild(chronoEl);
  box.appendChild(porteEl);
  box.appendChild(distEl);
  // Avec le plugin ecran : le chrono dans « En cours », et la flèche vers la porte suivante dessous.
  const rangeBox = { el: box, zone: "encours" as const, ordre: -10, place: false };
  ctx.emit("ecran:placer", rangeBox);
  if (rangeBox.place) {
    fleche.style.position = "relative";
    fleche.style.left = "10px";
    fleche.style.top = "0";
    fleche.style.margin = "8px 0 2px";
    box.appendChild(fleche);
  }

  const enCourse = { monte: false, porte: 1, total: 9, depart: null as number | null, temps: 0 };
  const secondes = (ms: number) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(2).padStart(5, "0")}`;

  ctx.onMessage("santiag:monte", () => {
    enCourse.monte = true;
    enCourse.porte = 1;
    enCourse.depart = null;
    enCourse.temps = 0;
    box.style.display = "block";
    sonne(ENVOLE, 0.7);
  });
  ctx.onMessage<{ passe: number; total: number }>("santiag:porte", ({ passe, total }) => {
    enCourse.total = total;
    if (passe === 1) enCourse.depart = performance.now();
    else sonne(DING, 0.8);
    enCourse.porte = passe + 1;
  });
  ctx.onMessage("santiag:démonte", () => {
    enCourse.monte = false;
    enCourse.depart = null;
    box.style.display = "none";
    fleche.style.display = "none";
    sonne(PIED, 0.6);
  });

  // ---------- les commandes : E (monter/descendre), Espace (grimper), Maj (boost) ----------
  const inputS = ctx.input("santiag");
  const inputM = ctx.input("move");
  const maj = new Set<string>();
  window.addEventListener("keydown", (e) => {
    if (isTyping()) return;
    const k = e.key.toLowerCase();
    if (k === "e" && !maj.has("e")) inputS.monte = true; // un appui = un ordre
    maj.add(k);
  });
  window.addEventListener("keyup", (e) => void maj.delete(e.key.toLowerCase()));
  window.addEventListener("blur", () => maj.clear());

  // ---------- la santiag : une botte à hélice sous chaque cavalier ----------
  const boots = new Map<string, { node: TransformNode; helice: TransformNode; last: Vector3; vy: number; yaw: number }>();

  const bootNode = (entity: string) => {
    const node = new TransformNode(`santiag-${entity}`, ctx.scene);
    const mat = (color: string) => {
      const m = new StandardMaterial(`santiag-${entity}-${color}`, ctx.scene);
      m.diffuseColor = m.diffuseColor.set(
        parseInt(color.slice(1, 3), 16) / 255,
        parseInt(color.slice(3, 5), 16) / 255,
        parseInt(color.slice(5, 7), 16) / 255,
      );
      return m;
    };
    const cuir = mat("#7a4522");
    const sombre = mat("#241207");
    const laiton = mat("#c9a227");
    const put = (name: string, sx: number, sy: number, sz: number, x: number, y: number, z: number, material: StandardMaterial, rx = 0) => {
      const b = MeshBuilder.CreateBox(`santiag-${entity}-${name}`, { width: sx, height: sy, depth: sz }, ctx.scene);
      b.position.set(x, y, z);
      b.rotation.x = rx;
      b.material = material;
      b.parent = node;
      return b;
    };
    put("pied", 1.1, 0.4, 0.5, 0, -0.18, 0.12, cuir);
    put("semelle", 1.16, 0.14, 0.55, 0, -0.44, 0.12, sombre);
    put("talon", 0.34, 0.4, 0.45, 0, -0.32, -0.34, sombre);
    put("fut", 0.52, 0.9, 0.52, 0, 0.4, -0.26, cuir, 0.2);
    put("revers", 0.58, 0.16, 0.58, 0, 0.84, -0.35, mat("#3d2311"), 0.2);
    const eperon = MeshBuilder.CreateCylinder(`santiag-${entity}-eperon`, { diameter: 0.34, height: 0.06 }, ctx.scene);
    eperon.rotation.z = Math.PI / 2;
    eperon.position.set(0, -0.3, -0.6);
    eperon.material = laiton;
    eperon.parent = node;
    const mat2 = MeshBuilder.CreateCylinder(`santiag-${entity}-mat`, { diameter: 0.08, height: 0.5 }, ctx.scene);
    mat2.position.set(0, 1.15, -0.3);
    mat2.material = sombre;
    mat2.parent = node;
    const helice = new TransformNode(`santiag-${entity}-helice`, ctx.scene);
    helice.position.set(0, 1.42, -0.3);
    helice.parent = node;
    const pale = MeshBuilder.CreateBox(`santiag-${entity}-pale`, { width: 1.5, height: 0.06, depth: 0.14 }, ctx.scene);
    pale.material = laiton;
    pale.parent = helice;
    return { node, helice, last: new Vector3(), vy: 0, yaw: 0 };
  };

  // ---------- boucle d'affichage ----------
  ctx.onFrame(() => {
    if (hideAt && performance.now() > hideAt) {
      toast.style.opacity = "0";
      hideAt = 0;
    }

    // Commandes tenues : seulement en santiag (sinon, movement gère tout).
    let enSelle = false;
    for (const [, monte] of montes.entries()) if (monte.cavalier === ctx.selfId) enSelle = true;
    inputS.boost = enSelle && (maj.has("shift") || maj.has("maj"));
    if (enSelle) inputM.jump = maj.has(" ");

    // Les santiags : une par composant, suivant son cavalier.
    const vus = new Set<string>();
    for (const [entity, monte] of montes.entries()) {
      vus.add(entity);
      let boot = boots.get(entity);
      if (!boot) {
        boot = bootNode(entity);
        boots.set(entity, boot);
      }
      const p = ctx.pose(monte.cavalier);
      if (!p) continue;
      const premiere = boot.last.x === 0 && boot.last.y === 0 && boot.last.z === 0;
      const dx = p.x - boot.last.x;
      const dz = p.z - boot.last.z;
      const dy = p.y - boot.last.y;
      boot.last.set(p.x, p.y, p.z);
      if (premiere) continue;
      boot.vy = boot.vy * 0.8 + dy * 12;
      const cible = Math.hypot(dx, dz) > 0.05 ? Math.atan2(dx, dz) : boot.yaw;
      let delta = cible - boot.yaw;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      boot.yaw += delta * 0.25;
      boot.node.position.set(p.x, p.y - 0.95, p.z);
      boot.node.rotation.y = boot.yaw;
      boot.node.rotation.z = Math.max(-0.7, Math.min(0.7, -delta * 6)); // penche dans les virages
      boot.node.rotation.x = Math.max(-0.4, Math.min(0.4, -boot.vy * 0.03)); // pique du nez en descente
      boot.helice.rotation.y += inputS.boost ? 0.9 : 0.5;
    }
    for (const [entity, boot] of boots) {
      if (!vus.has(entity)) {
        boot.node.dispose(false, true);
        boots.delete(entity);
      }
    }

    // Le HUD de course.
    if (!enCourse.monte) return;
    const me = poses.get(ctx.selfId);
    if (enCourse.depart !== null) enCourse.temps = performance.now() - enCourse.depart;
    chronoEl.textContent = enCourse.depart !== null ? secondes(enCourse.temps) : "—:——.——";
    porteEl.textContent = `Porte ${enCourse.porte}/${enCourse.total}`;
    const porte = portes[enCourse.porte - 1];
    if (me && porte) {
      const dx = porte[0] - me.x;
      const dz = porte[2] - me.z;
      const d = Math.hypot(dx, porte[1] - me.y, dz);
      distEl.textContent = `${Math.round(d)} m — alt. ${Math.round(porte[1])} m`;
      const a = ctx.camera.alpha;
      const fx = -Math.cos(a), fz = -Math.sin(a);
      const rx = -Math.sin(a), rz = Math.cos(a);
      const len = Math.hypot(dx, dz) || 1;
      const avant = (dx * fx + dz * fz) / len;
      const cote = (dx * rx + dz * rz) / len;
      fleche.style.display = "block";
      fleche.style.transform = `rotate(${(Math.atan2(cote, avant) * 180) / Math.PI}deg)`;
      if (!rangeBox.place) {
        fleche.style.left = "26px";
        fleche.style.top = "110px";
      }
      fleche.style.transformOrigin = "11px 20px";
    } else {
      fleche.style.display = "none";
    }
  });
}
