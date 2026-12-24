// Creeper-Kuscheltier: kleiner Block zum Hinstellen. Mit dem Kuscheltier ein Bett anklicken legt es aufs Kissen.

import { BlockPermutation, ItemStack, system, world } from "@minecraft/server";
import { entferne, inventar } from "./konto.js";
import { richtungZu, VORNE } from "./automat.js";

const KUSCHELTIER = "geld:kuscheltier";
const BETT = "minecraft:bed";
const RINGSUM = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }];

function setze(block, richtung, imBett) {
  block.setPermutation(BlockPermutation.resolve(KUSCHELTIER, /** @type {any} */ ({ "geld:richtung": richtung, "geld:bett": imBett })));
}
const istKissen = (b) => b.permutation.getState("head_piece_bit") === true;
const bettrichtung = (b) => b.permutation.getState("direction");

/** Beide Hälften des Betts und die Richtung vom Fuß zum Kissen. */
function bettVon(block) {
  const kissen = istKissen(block);
  for (const v of RINGSUM) {
    const b = block.offset({ x: v.x, y: 0, z: v.z });
    if (b?.typeId !== BETT || istKissen(b) === kissen || bettrichtung(b) !== bettrichtung(block)) continue;
    return kissen ? { kopf: block, zum: { x: -v.x, z: -v.z } } : { kopf: b, zum: v };
  }
  return undefined;
}

function insBett(p, block) {
  const bett = bettVon(block);
  const platz = bett?.kopf.above();
  if (!platz?.isAir) return;
  const inHand = inventar(p)?.getItem(p.selectedSlotIndex);
  if (inHand?.typeId !== KUSCHELTIER) return;
  // Im Bett liegt der Kopf auf der Rückseite, daher zeigt „vorne“ zum Fußende
  const r = VORNE.findIndex((v) => v.x === -bett.zum.x && v.z === -bett.zum.z);
  setze(platz, Math.max(0, r), true);
  if (p.getGameMode() !== "Creative") entferne(p, KUSCHELTIER, 1);
}

export function initKuscheltier() {
  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    if (ev.itemStack?.typeId !== KUSCHELTIER || ev.block.typeId !== BETT) return;
    ev.cancel = true; // nicht schlafen gehen
    const { player: p, block } = ev;
    if (ev.isFirstEvent) system.run(() => insBett(p, block));
  });
  world.afterEvents.playerPlaceBlock.subscribe(({ player: p, block }) => {
    if (block.typeId === KUSCHELTIER) setze(block, richtungZu(p), false);
  });
  // Bett weg → Kuscheltier fällt herunter
  world.afterEvents.playerBreakBlock.subscribe(({ block, brokenBlockPermutation: alt }) => {
    if (alt.type.id !== BETT) return;
    for (const v of [{ x: 0, z: 0 }, ...RINGSUM]) {
      const b = block.offset({ x: v.x, y: 1, z: v.z });
      if (b?.typeId !== KUSCHELTIER || b.permutation.getState(/** @type {any} */ ("geld:bett")) !== true || b.below()?.typeId === BETT) continue;
      b.setType("minecraft:air");
      b.dimension.spawnItem(new ItemStack(KUSCHELTIER, 1), b.center());
    }
  });
}
