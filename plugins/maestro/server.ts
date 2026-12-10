/**
 * Le Maestro Baguette : un chef d'orchestre géant qui dirige avec une baguette de pain.
 * Une espèce du plugin boss (le socle : hall, salle, multiplicateur, fantômes, butin) ; ici, son
 * caractère :
 *
 * - Il danse : à chaque temps, les pantins des joueurs ondulent malgré eux.
 * - Il lance des notes qui poursuivent les joueurs, et fonce de temps en temps (coup de baguette).
 * - Changements de tonalité : à 75 %, 50 % et 25 % de sa vie, la pesanteur change pour tout le
 *   monde (apesanteur, plafond, puis les deux en alternance). Il lâche des miettes magiques.
 * - À zéro, il se relève : « C'était une répétition ! » Le bis : deux têtes, plus rapide.
 * - Chaque coup reçu le fait changer de langue et de couleur. Le Violon Fantôme le ralentit.
 */
import { Quaternion } from "@babylonjs/core";
import type { ServerContext } from "@gloubi/server/context";
import { SCENE } from "../boss/regles.js";
import type { Representation } from "../boss/types.js";
import { ARMES } from "../combat/armes.js";
import type {} from "../combat/types.js";
import type {} from "../physics/types.js";
import type {} from "../render/types.js";

export const MAESTRO = {
  nom: "Le Maestro Baguette",
  /** Points de vie à ×1 (3 joueurs) ; au bis, il revient avec BIS de sa vie. */
  pv: 6000,
  bis: 0.6,
  corps: { diametre: 2.2, hauteur: 9 },
  /** Vitesse de marche, de charge (m/s). */
  marche: 2.6,
  charge: 11,
  /** Dégâts d'une note, d'un coup de baguette. */
  note: 10,
  coup: 22,
  /** Secondes entre deux salves de notes, deux charges (à ×1, avant le bis). */
  salve: 2.6,
  entreCharges: 8,
  /** Vitesse d'une note (m/s) et sa durée de vie (s). */
  vitesseNote: 8,
  vieNote: 5,
};

/** Changements de tonalité : [pesanteur, secondes]. */
const TONALITES: Record<string, { annonce: string; sous: string; phase: string; suite: Array<[number, number]> }> = {
  apesanteur: { annonce: "Changement de tonalité !", sous: "Apesanteur", phase: "apesanteur", suite: [[0.08, 10]] },
  plafond: { annonce: "Si bémol majeur !", sous: "Tout le monde au plafond", phase: "plafond", suite: [[-1, 9]] },
  furioso: { annonce: "Allegro furioso !", sous: "Le haut, le bas, le haut…", phase: "furioso", suite: [[-1, 3], [1, 3], [-1, 3], [1, 3]] },
};

const ENCORE = ["Encore !", "Ancora!", "¡Otra vez!", "Noch einmal!", "Again!", "Ещё раз!", "もう一度!", "Opnieuw!", "Di nuovo!", "Μπίς!", "Jeszcze raz!", "Bis repetita!", "Uudestaan!", "Igen!"];
const TEINTES = ["#f28b82", "#a7ffeb", "#d7aefb", "#fff475", "#ccff90", "#fdcfe8", "#aecbfa", "#ffb74d"];
const NOTES = ["#ff6b6b", "#ffd93d", "#6bcBff", "#c77dff", "#6bff95"];

interface Note {
  id: string;
  vx: number;
  vy: number;
  vz: number;
  cible: string;
  age: number;
}
interface Etat {
  vie: 1 | 2;
  x: number;
  z: number;
  y: number;
  yaw: number;
  but?: { x: number; z: number };
  salve: number;
  charge: number;
  dash?: { dx: number; dz: number; t: number; touches: Set<string> };
  armer?: { cible: string; t: number };
  seuils: Set<number>;
  tonalite: Array<[number, number]>;
  g: number;
  temps: number;
  battement: number;
  ralenti: number;
  cri: number;
  notes: Map<string, Note>;
}

export default function setup(ctx: ServerContext) {
  const etats = new Map<string, Etat>();
  const T = () => ctx.component("transform")!;
  const hasard = (a: number) => (Math.random() - 0.5) * 2 * a;

  const sol = (r: Representation, z: number) => r.centre.y + (z < r.centre.z + SCENE.z ? SCENE.y : 0);
  const demiH = MAESTRO.corps.hauteur / 2;

  function tonalite(r: Representation, e: Etat, nom: string) {
    const t = TONALITES[nom]!;
    e.tonalite = t.suite.map(([g, s]) => [g, s]);
    r.annonce(t.annonce, t.sous);
    r.dire(t.annonce);
    const b = ctx.component("boss")?.get(r.boss);
    if (b) b.phase = t.phase;
    r.miettes();
  }

  function lancerNotes(r: Representation, e: Etat, haut: { x: number; y: number; z: number }) {
    const vivants = r.vivants();
    if (vivants.length === 0) return;
    const n = Math.min(8, (1 + Math.floor(r.mult * 1.2)) * (e.vie === 2 ? 2 : 1));
    for (let k = 0; k < n; k++) {
      const cible = vivants[k % vivants.length]!;
      const ct = T().get(cible);
      if (!ct) continue;
      const id = ctx.world.create();
      const dx = ct.x - haut.x + hasard(2);
      const dy = ct.y - haut.y + hasard(1);
      const dz = ct.z - haut.z + hasard(2);
      const d = Math.hypot(dx, dy, dz) || 1;
      T().add(id, { x: haut.x + hasard(0.8), y: haut.y, z: haut.z + hasard(0.8) });
      ctx.component("shape")?.add(id, { kind: "sphere", sx: 0.7, sy: 0.7, sz: 0.7, color: NOTES[Math.floor(Math.random() * NOTES.length)]!, glow: 1 });
      const v = MAESTRO.vitesseNote;
      e.notes.set(id, { id, vx: (dx / d) * v, vy: (dy / d) * v, vz: (dz / d) * v, cible, age: 0 });
    }
    ctx.broadcast("notes", { boss: r.boss, n });
  }

  function bougerNotes(r: Representation, e: Etat, dt: number) {
    for (const [id, n] of e.notes) {
      const t = T().get(id);
      n.age += dt;
      const ct = T().get(n.cible);
      if (!t || n.age > MAESTRO.vieNote || !r.vivants().includes(n.cible) || !ct) {
        e.notes.delete(id);
        ctx.world.destroy(id);
        continue;
      }
      // Elle poursuit sa cible, en tournant doucement.
      const dx = ct.x - t.x;
      const dy = ct.y - t.y;
      const dz = ct.z - t.z;
      const d = Math.hypot(dx, dy, dz) || 1;
      const v = MAESTRO.vitesseNote;
      const k = Math.min(1, dt * 1.3);
      n.vx += ((dx / d) * v - n.vx) * k;
      n.vy += ((dy / d) * v - n.vy) * k;
      n.vz += ((dz / d) * v - n.vz) * k;
      t.x += n.vx * dt;
      t.y += n.vy * dt;
      t.z += n.vz * dt;
      for (const id2 of r.vivants()) {
        const pt = T().get(id2);
        if (!pt || Math.hypot(pt.x - t.x, pt.y - t.y, pt.z - t.z) > 1.1) continue;
        ctx.emit("combat:degats", { id: id2, montant: MAESTRO.note, par: r.boss, cause: "note" });
        ctx.emit("physics:impulse", { id: id2, x: n.vx * 0.15, y: 1.5, z: n.vz * 0.15 });
        e.notes.delete(id);
        ctx.world.destroy(id);
        break;
      }
    }
  }

  function viser(r: Representation, e: Etat): string | undefined {
    let best: string | undefined;
    let dmin = Infinity;
    for (const id of r.vivants()) {
      const t = T().get(id);
      if (!t) continue;
      const d = Math.hypot(t.x - e.x, t.z - e.z);
      if (d < dmin) {
        dmin = d;
        best = id;
      }
    }
    return best;
  }

  ctx.emit("boss:espece", {
    id: "maestro",
    espece: {
      nom: MAESTRO.nom,
      lieu: { x: 0, z: -100, rot: 0, nom: "L'Opéra", couleur: "#d8c3a5", accent: "#ffcc4d" },
      pv: MAESTRO.pv,
      corps: MAESTRO.corps,
      uniques: ["baguette", "violon", "diapason", "cape"],
      dessin: "M10 92 L46 34 M8 88 L16 94 M60 74 L60 36 L88 28 L88 66 M60 44 L88 36 M54 74 A6 5 0 1 1 53.99 74 M82 66 A6 5 0 1 1 81.99 66",

      debut(r) {
        const t = T().get(r.boss)!;
        etats.set(r.boss, {
          vie: 1,
          x: t.x,
          z: t.z,
          y: t.y,
          yaw: 0,
          salve: 3,
          charge: MAESTRO.entreCharges,
          seuils: new Set(),
          tonalite: [],
          g: 1,
          temps: 0,
          battement: 0,
          ralenti: 0,
          cri: 0,
          notes: new Map(),
        });
        r.dire("Mesdames, messieurs… en place !");
        const b = ctx.component("boss")?.get(r.boss);
        if (b) b.phase = "danse";
      },

      tick(r, dt) {
        const e = etats.get(r.boss);
        const t = T().get(r.boss);
        const vie = ctx.component("vie")?.get(r.boss);
        const b = ctx.component("boss")?.get(r.boss);
        if (!e || !t || !vie || !b) return;
        e.temps += dt;
        const cadence = (0.6 + 0.4 * r.mult) * (e.vie === 2 ? 1.35 : 1);
        const lent = e.temps < e.ralenti ? 0.4 : 1;

        // Changements de tonalité, aux seuils de vie.
        const part = vie.pv / vie.max;
        const seuils: Array<[number, string]> = e.vie === 1 ? [[0.75, "apesanteur"], [0.5, "plafond"], [0.25, "furioso"]] : [[0.5, "furioso"]];
        for (const [s, nom] of seuils) {
          if (part <= s && !e.seuils.has(s)) {
            e.seuils.add(s);
            tonalite(r, e, nom);
          }
        }
        if (e.tonalite.length > 0) {
          const pas = e.tonalite[0]!;
          e.g = pas[0];
          pas[1] -= dt;
          if (pas[1] <= 0) e.tonalite.shift();
        } else {
          e.g = 1;
          if (b.phase !== "danse" && b.phase !== "bis") b.phase = e.vie === 2 ? "bis" : "danse";
        }
        r.gravite(e.g);

        // Marcher (ou foncer) dans la salle.
        const cible = viser(r, e);
        const ct = cible ? T().get(cible) : undefined;
        const bornes = { x: r.demi.x - 2.5, z0: r.centre.z - r.demi.z + 3, z1: r.centre.z + 7 };
        if (e.dash) {
          e.dash.t -= dt;
          e.x += e.dash.dx * MAESTRO.charge * lent * dt;
          e.z += e.dash.dz * MAESTRO.charge * lent * dt;
          for (const id of r.vivants()) {
            const pt = T().get(id);
            if (!pt || e.dash.touches.has(id)) continue;
            if (Math.hypot(pt.x - e.x, pt.z - e.z) < MAESTRO.corps.diametre / 2 + 0.9 && Math.abs(pt.y - e.y) < demiH + 1) {
              e.dash.touches.add(id);
              ctx.emit("combat:degats", { id, montant: MAESTRO.coup, par: r.boss, cause: "baguette" });
              ctx.emit("physics:launch", { id, x: e.dash.dx * 10, y: 5 * Math.sign(e.g || 1), z: e.dash.dz * 10 });
            }
          }
          if (e.dash.t <= 0) e.dash = undefined;
        } else if (e.armer) {
          e.armer.t -= dt;
          if (e.armer.t <= 0) {
            const at = T().get(e.armer.cible);
            if (at) {
              const dx = at.x - e.x;
              const dz = at.z - e.z;
              const d = Math.hypot(dx, dz) || 1;
              e.dash = { dx: dx / d, dz: dz / d, t: Math.min(1.6, d / MAESTRO.charge + 0.3), touches: new Set() };
            }
            e.armer = undefined;
          }
        } else {
          if (!e.but || Math.hypot(e.but.x - e.x, e.but.z - e.z) < 0.5) {
            // Il rôde autour des joueurs, sans leur coller dessus.
            const bx = ct ? ct.x + hasard(6) : r.centre.x + hasard(bornes.x);
            const bz = ct ? ct.z - 4 + hasard(3) : r.centre.z + hasard(6);
            e.but = { x: bx, z: bz };
          }
          const dx = e.but.x - e.x;
          const dz = e.but.z - e.z;
          const d = Math.hypot(dx, dz) || 1;
          const pas = Math.min(d, MAESTRO.marche * lent * cadence * dt);
          e.x += (dx / d) * pas;
          e.z += (dz / d) * pas;
          e.charge -= dt * cadence;
          if (e.charge <= 0 && cible) {
            e.charge = MAESTRO.entreCharges;
            e.armer = { cible, t: 0.8 };
            r.dire("Fortissimo !");
            ctx.broadcast("geste", { boss: r.boss, geste: "armer" }); // le client lève la baguette
          }
        }
        e.x = Math.max(r.centre.x - bornes.x, Math.min(r.centre.x + bornes.x, e.x));
        e.z = Math.max(bornes.z0, Math.min(bornes.z1, e.z));

        // Hauteur : sur le sol (ou la scène), ou pendu au plafond quand la pesanteur s'inverse.
        const hautPlafond = r.centre.y + r.demi.h - demiH - 0.3;
        const danse = e.vie === 1 || e.g === 1 ? Math.abs(Math.sin(e.temps * Math.PI * 1.6)) * 0.5 : 0;
        const vise = e.g < 0 ? hautPlafond - danse : sol(r, e.z) + demiH + danse;
        e.y += (vise - e.y) * Math.min(1, dt * 3);
        if (ct) e.yaw = Math.atan2(ct.x - e.x, ct.z - e.z);
        const balance = Math.sin(e.temps * Math.PI * 1.6) * 0.12;
        const q = Quaternion.RotationYawPitchRoll(e.yaw, 0, balance + (e.g < 0 ? Math.PI : 0));
        Object.assign(t, { x: e.x, y: e.y, z: e.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w });

        // La danse : à chaque temps, les pantins ondulent.
        e.battement -= dt;
        if (e.battement <= 0) {
          e.battement = 0.625;
          const sens = Math.floor(e.temps / 0.625) % 2 === 0 ? 1 : -1;
          for (const id of r.vivants()) {
            for (const [pid, p] of ctx.component("peepPart")?.entries() ?? []) {
              if (p.owner !== id) continue;
              ctx.emit("physics:impulse", { id: pid, x: sens * 0.9, y: 0.5, z: -sens * 0.5 });
            }
          }
        }

        // Les notes.
        e.salve -= dt * cadence;
        if (e.salve <= 0) {
          e.salve = MAESTRO.salve;
          lancerNotes(r, e, { x: e.x, y: e.y + (e.g < 0 ? -demiH + 1 : demiH - 1), z: e.z });
        }
        bougerNotes(r, e, dt);
      },

      ko(r) {
        const e = etats.get(r.boss);
        const vie = ctx.component("vie")?.get(r.boss);
        if (!e || !vie || e.vie === 2) return true;
        e.vie = 2;
        e.seuils.clear();
        e.tonalite = [];
        vie.pv = Math.round(vie.max * MAESTRO.bis);
        const b = ctx.component("boss")?.get(r.boss);
        if (b) {
          b.phase = "bis";
          b.teinte = "";
        }
        r.dire("C'était une répétition !");
        r.annonce("« C'était une répétition ! »", "Le Maestro revient pour le bis, à deux têtes.");
        r.miettes();
        r.miettes();
        return false;
      },

      fin(r) {
        const e = etats.get(r.boss);
        if (e) for (const id of e.notes.keys()) ctx.world.destroy(id);
        etats.delete(r.boss);
      },
    },
  });

  // Chaque coup : une autre langue, une autre couleur. Le Violon Fantôme le ralentit.
  ctx.on("combat:degats", (d) => {
    const e = etats.get(d.id);
    if (!e || !(d.montant > 0)) return;
    const s = d.arme ? ARMES[d.arme]?.ralentit : undefined;
    if (s) e.ralenti = e.temps + s;
    if (e.temps < e.cri) return;
    e.cri = e.temps + 1.2;
    const b = ctx.component("boss")?.get(d.id);
    if (!b) return;
    b.message = ENCORE[Math.floor(Math.random() * ENCORE.length)]!;
    b.teinte = TEINTES[Math.floor(Math.random() * TEINTES.length)]!;
  });
}
