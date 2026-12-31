// Pflanzer: Stab aus dem Kreativmodus, nur für Operatoren. Klick auf einen Grasblock pflanzt eine kleine Eiche.
// Eigene Verzauberungen erlaubt Minecraft Bedrock nicht, deshalb ist es ein eigenes, glänzendes Item.

import { BlockPermutation, system, world } from "@minecraft/server";
import { fehler, istOperator } from "./konto.js";

const PFLANZER = "geld:pflanzer";
const PFLANZE = /short_grass|tall_grass|fern|flower|dandelion|poppy|tulip|daisy|orchid|allium|bluet|snow_layer|leaf_litter|petals/;
const frei = (b) => b !== undefined && (b.isAir || PFLANZE.test(b.typeId) || b.typeId.endsWith("_leaves"));

export function pflanze(gras) {
  const hoehe = 4 + Math.floor(Math.random() * 2);
  for (let y = 1; y <= hoehe + 1; y++) if (!frei(gras.above(y))) return false;
  const stamm = BlockPermutation.resolve("minecraft:oak_log");
  const laub = BlockPermutation.resolve("minecraft:oak_leaves");
  for (let i = -3; i <= 0; i++) {
    const r = i < -1 ? 2 : 1;
    for (let x = -r; x <= r; x++)
      for (let z = -r; z <= r; z++) {
        if (Math.abs(x) === r && Math.abs(z) === r && (i === 0 || Math.random() < 0.5)) continue;
        const b = gras.offset({ x, y: hoehe + 1 + i, z });
        if (b?.isAir) b.setPermutation(laub);
      }
  }
  for (let y = 1; y <= hoehe; y++) gras.above(y).setPermutation(stamm);
  gras.setType("minecraft:dirt");
  return true;
}

export function initPflanzer() {
  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    if (ev.itemStack?.typeId !== PFLANZER) return;
    ev.cancel = true;
    if (!ev.isFirstEvent) return;
    const { player: p, block } = ev;
    system.run(() => {
      if (!istOperator(p)) return fehler(p, "Der Pflanzer funktioniert nur bei Operatoren.");
      const gras = PFLANZE.test(block.typeId) ? block.below() : block;
      if (gras?.typeId !== "minecraft:grass_block") return fehler(p, "Klick auf einen Grasblock.");
      if (!pflanze(gras)) return fehler(p, "Über dem Grasblock ist zu wenig Platz (6 Blöcke).");
    });
  });
}
