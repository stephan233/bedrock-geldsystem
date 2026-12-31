// Beruf Fischer: Bonus pro geangeltem Fisch.
// Ein Ereignis „Fisch gefangen“ gibt es in der Script API nicht. Erkannt wird es so: Ein Fisch erscheint genau dort, wo der
// Schwimmer eines Fischers im Wasser lag, und der Schwimmer ist danach eingeholt. Hingeworfene Fische zählen dadurch nicht.

import { Player, system, world } from "@minecraft/server";
import { GEWERBE } from "./config.js";
import { buchen, fmt, inventar, TAG_SPERRE_GELD } from "./konto.js";
import { gewerbeVon } from "./berufe.js";

const FISCHE = new Set(["cod", "salmon", "pufferfish", "tropical_fish"].map((x) => `minecraft:${x}`));
const NAH = 2; // Blöcke zwischen Schwimmer und Fisch
const haken = new Map(); // Schwimmer → { p, ort, dim, tick }

const hatAngel = (p) =>
  inventar(p)?.getItem(p.selectedSlotIndex)?.typeId === "minecraft:fishing_rod" ||
  p.getComponent("minecraft:equippable")?.getEquipment("Offhand")?.typeId === "minecraft:fishing_rod";
const abstand = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function werfer(e) {
  const o = e.getComponent("minecraft:projectile")?.owner;
  if (o instanceof Player) return o;
  return world
    .getAllPlayers()
    .filter((p) => p.dimension.id === e.dimension.id && hatAngel(p) && abstand(p.location, e.location) < 4)
    .sort((a, b) => abstand(a.location, e.location) - abstand(b.location, e.location))[0];
}

function verfolge() {
  for (const [e, h] of haken) {
    if (e.isValid) {
      h.ort = { ...e.location };
      h.dim = e.dimension.id;
      h.tick = system.currentTick;
    } else if (system.currentTick - h.tick > 5) haken.delete(e);
  }
}

function fisch(ort, dim) {
  for (const [e, h] of haken) {
    if (h.dim !== dim || abstand(h.ort, ort) > NAH) continue;
    system.runTimeout(() => {
      if (e.isValid || !haken.delete(e)) return; // Schwimmer liegt noch im Wasser, oder schon bezahlt
      const p = h.p;
      const g = GEWERBE.fischer;
      if (!p.isValid || gewerbeVon(p) !== "fischer" || p.getGameMode() === "Creative" || p.hasTag(TAG_SPERRE_GELD)) return;
      buchen(p, g.fisch);
      p.onScreenDisplay.setActionBar(`§a+${fmt(g.fisch)} §7${g.name}`);
    }, 2);
    return;
  }
}

export function initFischer() {
  world.afterEvents.entitySpawn.subscribe(({ entity: e }) => {
    if (!e.isValid) return;
    if (e.typeId === "minecraft:fishing_hook") {
      const p = werfer(e);
      if (p && gewerbeVon(p) === "fischer") haken.set(e, { p, ort: { ...e.location }, dim: e.dimension.id, tick: system.currentTick });
    } else if (haken.size > 0 && e.typeId === "minecraft:item" && FISCHE.has(e.getComponent("minecraft:item")?.itemStack.typeId ?? "")) {
      fisch(e.location, e.dimension.id);
    }
  });
  system.runInterval(verfolge, 1);
}
