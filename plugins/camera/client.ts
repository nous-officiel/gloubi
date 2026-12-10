/**
 * La caméra à la troisième personne.
 *
 * - Elle suit la tête du joueur local, un peu au-dessus. Molette : plus près, plus loin (bornée,
 *   en douceur). Clic glissé, ou souris capturée (un autre plugin la capture, ex. combat) : tourner.
 * - Elle ne traverse rien : un rayon part du joueur vers la caméra ; s'il touche un mur, un toit
 *   ou le sol, la caméra se pose juste devant (et ressort doucement quand la voie se libère).
 * - Visée : un plugin qui écoute "camera:reglage" peut la passer par-dessus l'épaule, la
 *   rapprocher, resserrer le champ. Le centre de l'écran (le viseur) est alors à droite de la
 *   tête : on voit son personnage ET ce qu'on vise.
 *
 * La direction de la caméra (`ctx.camera.alpha`) reste celle que lit le plugin movement.
 */
import { type AbstractMesh, type ArcRotateCameraPointersInput, Vector3 } from "@babylonjs/core";
import type { ClientContext, Pose } from "@gloubi/client/context";
import type {} from "../peeps/types.js";
import type {} from "../physics/types.js";
import "./types.js";

const DISTANCE = 7; // distance de départ (m)
const PRES = 2.5;
const LOIN = 16;
const HAUTEUR = 0.8; // le point regardé, au-dessus du centre de la tête
const EPAULE_X = 1.25; // décalage à droite, par-dessus l'épaule
const EPAULE_Y = 0.6;
const MARGE = 0.2; // distance gardée avec un mur, en plus de l'épaisseur de la caméra
const LEVE_Y = 1.2; // le nez en l'air : de combien le point regardé monte (la tête reste sous l'écran)
const RAYON = 0.3; // « épaisseur » de la caméra : elle ne frôle jamais un mur ni le sol
const SOURIS = 0.0024; // rad par pixel, souris capturée

export default function setup(ctx: ClientContext) {
  const { camera, canvas } = ctx;
  camera.inputs.removeByType("ArcRotateCameraMouseWheelInput"); // la molette, c'est nous
  camera.lowerRadiusLimit = 0.15;
  camera.upperRadiusLimit = LOIN + 1;
  camera.lowerBetaLimit = 0.2; // presque à la verticale au-dessus
  // Jusque sous la tête : on peut regarder droit en l'air (le ciel, ses constellations). Le sol
  // arrête la caméra, qui vient alors se coller au joueur (devenu transparent).
  camera.upperBetaLimit = Math.PI - 0.03;
  camera.minZ = 0.05; // pas de mur « coupé » quand la caméra s'en approche
  camera.radius = DISTANCE;
  camera.beta = 1.2;

  let voulue = DISTANCE; // choisie à la molette
  let lisse = DISTANCE; // celle d'aujourd'hui, en douceur
  let epaule = 0;
  let sensibilite = 1;
  let redresse = 0;

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      voulue = Math.min(LOIN, Math.max(PRES, voulue * (e.deltaY > 0 ? 1.15 : 1 / 1.15)));
    },
    { passive: false },
  );

  // Souris capturée (pointer lock) : la souris tourne la caméra directement, sans glisser.
  const capture = () => document.pointerLockElement === canvas;
  const pointeurs = () => camera.inputs.attached.pointers as ArcRotateCameraPointersInput | undefined;
  let avant: [number, number] | undefined;
  document.addEventListener("pointerlockchange", () => {
    const p = pointeurs();
    if (!p) return;
    if (capture() && !avant) {
      avant = [p.angularSensibilityX, p.angularSensibilityY];
      p.angularSensibilityX = p.angularSensibilityY = Number.POSITIVE_INFINITY; // sinon on tournerait deux fois en tirant
    } else if (!capture() && avant) {
      [p.angularSensibilityX, p.angularSensibilityY] = avant;
      avant = undefined;
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!capture()) return;
    camera.alpha -= e.movementX * SOURIS * sensibilite;
    camera.beta = Math.min(camera.upperBetaLimit!, Math.max(camera.lowerBetaLimit!, camera.beta - e.movementY * SOURIS * sensibilite));
  });

  const pose: Pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  const tete = new Vector3();
  const pivot = new Vector3();
  const vers = new Vector3();
  const haut = new Vector3();
  const cote = new Vector3();
  const decale = new Vector3();

  /** Distance libre de `de` vers `dir` (au plus `max`), sans compter le joueur ni les autres. */
  function libre(de: Vector3, dir: Vector3, max: number, ignore: string[]): number {
    const q: { from: Vector3Like; to: Vector3Like; ignore: string[]; hit?: { distance: number } } = {
      from: { x: de.x, y: de.y, z: de.z },
      to: { x: de.x + dir.x * max, y: de.y + dir.y * max, z: de.z + dir.z * max },
      ignore,
    };
    ctx.emit("physics:raycast", q as never);
    return q.hit ? q.hit.distance : max;
  }

  ctx.onFrame((dtMs) => {
    const dt = Math.min(0.1, dtMs / 1000);
    const p = ctx.selfId ? ctx.pose(ctx.selfId, pose) : undefined;
    if (!p) return;

    const r = { epaule: 0, fov: 0.8, sensibilite: 1 } as { epaule: number; distance?: number; fov: number; sensibilite: number };
    ctx.emit("camera:reglage", r);
    const voulu = Math.max(0, Math.min(1, r.epaule));
    // En passant à l'épaule, on remet la caméra presque à l'horizontale (une fois : la souris décide ensuite).
    if (voulu > 0.5 && epaule <= 0.5) redresse = 0.6;
    if (redresse > 0) {
      redresse -= dt;
      camera.beta += (1.42 - camera.beta) * Math.min(1, dt * 6);
    }
    epaule += (voulu - epaule) * Math.min(1, dt * 8);
    sensibilite = r.sensibilite;
    camera.fov += (r.fov - camera.fov) * Math.min(1, dt * 10);
    // Le nez en l'air : la caméra vient se mettre au-dessus de la tête (vue subjective), sinon,
    // coincée sous le joueur par le sol, elle ne verrait que lui.
    const leve = Math.min(1, Math.max(0, (camera.beta - 1.7) / 0.4));
    const nez = leve * leve * (3 - 2 * leve);
    const distance = (r.distance ?? voulue) * (1 - nez) + 0.3 * nez;

    // Les corps des joueurs (têtes et pantins) n'arrêtent pas la caméra.
    const ignore: string[] = [];
    for (const [id] of ctx.component("player").entries()) ignore.push(id);
    for (const [id] of ctx.component("peepPart").entries()) ignore.push(id);

    // Le point regardé : au-dessus de la tête, décalé vers l'épaule droite.
    const a = camera.alpha;
    const droiteX = -Math.sin(a);
    const droiteZ = Math.cos(a);
    tete.set(p.x, p.y, p.z);
    pivot.set(p.x + droiteX * EPAULE_X * epaule, p.y + HAUTEUR + (EPAULE_Y - HAUTEUR) * epaule + LEVE_Y * nez, p.z + droiteZ * EPAULE_X * epaule);
    // Un mur juste à droite : l'épaule rentre.
    pivot.subtractToRef(tete, vers);
    const ecart = vers.length();
    if (ecart > 0.01) {
      vers.scaleInPlace(1 / ecart);
      const d = libre(tete, vers, ecart + MARGE, ignore);
      if (d < ecart + MARGE) tete.addToRef(vers.scaleInPlace(Math.max(0, d - MARGE)), pivot);
    }

    // De là vers la caméra : on s'arrête devant le premier obstacle. Cinq rayons (le centre, et
    // décalés en haut, en bas, à gauche, à droite) : une caméra épaisse, qui ne rase rien.
    const b = camera.beta;
    vers.set(Math.cos(a) * Math.sin(b), Math.cos(b), Math.sin(a) * Math.sin(b));
    haut.set(-Math.cos(a) * Math.cos(b), Math.sin(b), -Math.sin(a) * Math.cos(b)).scaleInPlace(RAYON);
    cote.set(droiteX * RAYON, 0, droiteZ * RAYON);
    let place = libre(pivot, vers, distance + MARGE, ignore);
    for (const [k, d] of [[1, haut], [-1, haut], [1, cote], [-1, cote]] as const) {
      pivot.addToRef(d.scaleToRef(k, decale), decale);
      place = Math.min(place, libre(decale, vers, place, ignore));
    }
    place = Math.max(0.2, place - MARGE);
    const but = Math.min(distance, place);
    // Rentrer d'un coup (jamais à travers un mur), ressortir en douceur.
    lisse = but < lisse ? but : lisse + (but - lisse) * Math.min(1, dt * 5);

    camera.target.copyFrom(pivot);
    camera.radius = lisse;
    camera.inertialRadiusOffset = 0;

    // Caméra collée au joueur (dans un couloir, contre un mur) : il devient transparent, pour
    // qu'on voie ce qu'il y a devant. Tout mesh dont le nom contient son id (shape-, peep-…).
    if ((sienAge -= dt) <= 0) {
      sienAge = 1;
      siens = ctx.scene.meshes.filter((m) => m.name.includes(ctx.selfId));
    }
    const vu = Math.max(0.2, Math.min(1, (lisse + epaule * 0.6 - 0.9) / 1.1));
    // (Laissé tel quel quand la caméra est loin : un autre plugin peut jouer sur la visibilité.)
    if (vu < 1 || dernierVu < 1) for (const m of siens) if (!m.isDisposed()) m.visibility = vu;
    dernierVu = vu;
  });
  let dernierVu = 1;
  let siens: AbstractMesh[] = [];
  let sienAge = 0;
}

type Vector3Like = { x: number; y: number; z: number };
