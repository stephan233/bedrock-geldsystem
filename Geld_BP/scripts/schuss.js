// Verzauberte Armbrüste sehen durch das Resource Pack wie Blaster aus. Mit „Schnellladen“ fliegen die Pfeile als rote
// Schüsse: Der Pfeil bekommt einen unsichtbaren Namen, an dem ihn das Resource Pack erkennt, und zieht eine Spur.

import { Player, system, world } from "@minecraft/server";
import { inventar } from "./konto.js";

const NAME = "§c";
const fliegend = new Map(); // Pfeil → Tick, ab dem Schluss ist

export function schnellladen(s) {
  if (s?.typeId !== "minecraft:crossbow") return false;
  return s.getComponent("minecraft:enchantable")?.getEnchantment("quick_charge") !== undefined;
}

function istBlaster(p) {
  const hand = inventar(p)?.getItem(p.selectedSlotIndex);
  if (hand?.typeId === "minecraft:crossbow") return schnellladen(hand);
  return schnellladen(p.getComponent("minecraft:equippable")?.getEquipment("Offhand"));
}

function spur() {
  for (const [e, ende] of fliegend) {
    if (!e.isValid || system.currentTick > ende) {
      fliegend.delete(e);
      continue;
    }
    try {
      const l = e.location;
      const v = e.getVelocity();
      for (let i = 0; i < 3; i++) e.dimension.spawnParticle("geld:schuss", { x: l.x - (v.x * i) / 3, y: l.y - (v.y * i) / 3, z: l.z - (v.z * i) / 3 });
    } catch {
      fliegend.delete(e); // außerhalb der geladenen Welt
    }
  }
}

export function initSchuss() {
  world.afterEvents.entitySpawn.subscribe(({ entity: e }) => {
    if (!e.isValid || e.typeId !== "minecraft:arrow") return;
    const p = e.getComponent("minecraft:projectile")?.owner;
    if (!(p instanceof Player) || !istBlaster(p)) return;
    e.nameTag = NAME;
    fliegend.set(e, system.currentTick + 60);
  });
  // Steckt der Pfeil, ist er wieder ein normaler Pfeil
  world.afterEvents.projectileHitBlock.subscribe(({ projectile: e }) => {
    if (!fliegend.delete(e) && !(e.isValid && e.nameTag === NAME)) return;
    if (e.isValid) e.nameTag = "";
  });
  system.runInterval(spur, 1);
}
