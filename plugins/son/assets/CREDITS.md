# D'où viennent ces fichiers

Tous dans le domaine public (CC0). Tous passés par le même traitement : mono 44,1 kHz, silence de
tête coupé, passe-haut (enlève le grave inutile et le décalage du zéro), passe-bas entre 3,5 et
8 kHz selon le son (plus d'aigus qui piquent), fondu de fin, puis mis au même volume : la fenêtre
de 50 ms la plus forte vise -17 dBFS (jusqu'à 4 dB de moins pour les sons fréquents ou
cliquetants), pics sous -3 dBFS.

## Kenney (www.kenney.nl), packs complets publiés sur OpenGameArt

- Sci-fi Sounds (https://opengameart.org/content/sci-fi-sounds)
  - `tir.ogg` : laserSmall_000
  - `rafale.ogg` : laserSmall_003, coupé à 110 ms (la mitraillette tire 11 fois par seconde)
  - `explosion.ogg` : lowFrequency_explosion_001
  - `decollage.ogg` : thrusterFire_001, 3,5 s
- Interface Sounds (https://opengameart.org/content/interface-sounds)
  - `arme.ogg` : switch_002
  - `declic.ogg` : switch_006
  - `clic.ogg` : select_002
  - `bonus.ogg` : confirmation_001
  - `erreur.ogg` : error_008
  - `annonce.ogg` : glass_001
  - `sonnerie.ogg` : glass_006 puis la même une tierce plus bas 160 ms après (un « ding-dong »)
- RPG Audio (https://opengameart.org/content/50-rpg-sound-effects)
  - `aie.ogg` : dropLeather
  - `vente.ogg` : handleCoins2
  - `ecriture.ogg` : bookPlace1
  - `ouvrir.ogg` : bookOpen
  - `fermer.ogg` : bookClose
- Casino Audio (https://opengameart.org/content/54-casino-sound-effects-cards-dice-chips)
  - `achat.ogg` : chips-stack-3
- Digital Audio (https://opengameart.org/content/63-digital-sound-effects-lasers-phasers-space-etc)
  - `magie.ogg` : phaserUp3
- Starter kits sur GitHub (KenneyNL)
  - `saut.ogg` : jump, `atterrir.ogg` : land, `piece.ogg` : coin, `casse.ogg` : break (kenney-platformer)
  - `pop.ogg` : placement-a, `fiche.ogg` : placement-c, `raccroche.ogg` : removal-b (kenney-city)
  - `choc.ogg` : impact (kenney-racing)
  - `attaque.ogg` : enemy_attack, `elan.ogg` : jump_a (kenney-fps)

## Brian MacIntosh (BMacZero), Bubble Sound Effects (https://opengameart.org/content/bubble-sound-effects)

- `bulle.ogg` : bubbles-single2
- `vidange.ogg` : bubbles-loop1-amp, de 1,5 s à 4,5 s

## Fabriqué ici (ffmpeg), libre

- `souffle.ogg` : bruit rose filtré autour de 900 Hz, qui monte puis s'efface
