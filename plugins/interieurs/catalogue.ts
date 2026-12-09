/**
 * Les modèles du pack Cozy Interiors utilisés ici, avec leur taille en mètres [x, y, z]
 * (largeur, hauteur, profondeur ; le devant regarde vers -z). Fichier : assets/<Nom>.glb.
 * Pour en ajouter un : voir README.md.
 */
export const TAILLES = {
  Bedroom_Armchair_Reading: [0.8, 0.88, 0.73],
  Bedroom_Bed_Double: [1.4, 1.05, 1.99],
  Bedroom_Bed_Single: [0.9, 0.9, 2],
  Bedroom_BedsideTable_Drawer: [0.46, 0.58, 0.4],
  Bedroom_BlanketChest: [0.97, 0.54, 0.52],
  Bedroom_Lamp_Bedside: [0.3, 0.46, 0.29],
  Bedroom_Wardrobe_Double: [1.16, 2.01, 0.64],
  Bedroom_Wardrobe_Narrow: [0.72, 1.54, 0.6],
  Decor_Clock_Round: [0.36, 0.36, 0.05],
  Decor_Doormat: [0.75, 0.02, 0.45],
  Decor_Frame_Medium: [0.46, 0.62, 0.03],
  Decor_Jug_Tulips: [0.31, 0.34, 0.2],
  Decor_Plant_FernStand: [1.02, 0.95, 1.06],
  Decor_Plant_Monstera: [1.04, 1.03, 0.87],
  Decor_Plant_OliveTree: [0.94, 1.45, 0.97],
  Decor_Plant_SnakePlant: [0.26, 0.81, 0.24],
  Decor_Rug_BraidedOval: [1.4, 0.02, 0.9],
  Decor_Rug_Round: [1.6, 0.01, 1.6],
  Decor_Rug_Sheepskin: [0.76, 0.02, 1.17],
  Decor_Rug_SmallRect: [0.8, 0.01, 1.3],
  Kitchen_Base_Sink_1m: [1, 1.14, 0.61],
  Kitchen_Chair: [0.44, 0.92, 0.47],
  Kitchen_Fridge_Retro: [0.7, 1.5, 0.7],
  Kitchen_FruitBowl: [0.32, 0.13, 0.3],
  Kitchen_Kettle: [0.27, 0.23, 0.2],
  Kitchen_RangeCooker: [1, 0.96, 0.68],
  Kitchen_Table: [1.4, 0.75, 0.8],
  Kitchen_WallShelf_Open_0p6m: [0.6, 0.45, 0.22],
  Living_Armchair_Wingback: [0.9, 1.08, 0.92],
  Living_Bookcase_Low: [1.2, 0.9, 0.32],
  Living_Candle_Cluster: [0.23, 0.17, 0.2],
  Living_CoffeeTable: [1.1, 0.42, 0.6],
  Living_Lamp_Floor: [0.43, 1.6, 0.43],
  Living_RockingChair: [0.53, 1.07, 0.9],
  Living_Sofa_Loveseat: [1.45, 0.88, 0.9],
  Living_Sofa_ThreeSeat: [2, 0.85, 0.9],
} satisfies Record<string, [number, number, number]>;

export type Modele = keyof typeof TAILLES;
