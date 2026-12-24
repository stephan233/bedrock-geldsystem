// /geld:selbsttest – nur für die Serverkonsole: prüft hoch über dem Startpunkt Teile, die von der Minecraft-Version
// abhängen (Gruppentruhe, Buch, Blöcke, Items). Das Ergebnis steht im Log, alles wird wieder aufgeräumt.

import { BlockPermutation, EnchantmentTypes, ItemStack, system, world } from "@minecraft/server";
import { mitLager } from "./gruppentruhe.js";

const GEBIET = "geld_selbsttest";
const warte = (t) => new Promise((r) => void system.runTimeout(() => r(undefined), t));

export async function selbsttest() {
  const dim = world.getDimension("overworld");
  const s = world.getDefaultSpawnLocation();
  const ort = { x: s.x, y: dim.heightRange.max - 6, z: s.z };
  const log = (name, ok, mehr = "") => console.warn(`[Selbsttest] ${ok ? "ok" : "FEHLER"} ${name} ${mehr}`);
  const pruefe = (name, tun) => {
    try {
      const r = tun();
      log(name, r === true, r === true ? "" : String(r));
    } catch (e) {
      log(name, false, String(e));
    }
  };
  dim.runCommand(`tickingarea add circle ${ort.x} 0 ${ort.z} 1 ${GEBIET}`);
  try {
    for (let i = 0; i < 40 && !dim.getBlock(ort); i++) await warte(5);
    if (!dim.getBlock(ort)) return log("Gebiet geladen", false);

    pruefe("Gruppentruhe", () => {
      const schwert = new ItemStack("minecraft:diamond_sword", 1);
      schwert.nameTag = "Test";
      schwert.getComponent("minecraft:enchantable")?.addEnchantment({ type: EnchantmentTypes.get("sharpness"), level: 3 });
      schwert.getComponent("minecraft:durability").damage = 7;
      mitLager(dim, ort, undefined, "geld:selbsttest_a", (c) => {
        c.setItem(0, schwert);
        c.setItem(26, new ItemStack("minecraft:dirt", 64));
      });
      mitLager(dim, ort, "geld:selbsttest_a", "geld:selbsttest_b", (c) => c.setItem(26, undefined));
      return mitLager(dim, ort, "geld:selbsttest_b", undefined, (c) => {
        const x = c.getItem(0);
        const stufe = x?.getComponent("minecraft:enchantable")?.getEnchantment("sharpness")?.level;
        const schaden = x?.getComponent("minecraft:durability")?.damage;
        return (c.size === 27 && x?.nameTag === "Test" && stufe === 3 && schaden === 7 && !c.getItem(26)) || `Größe ${c.size}, ${x?.typeId}, ${x?.nameTag}, ${stufe}, ${schaden}`;
      });
    });
    pruefe("Lager aufgeräumt", () => dim.getEntities({ type: "geld:lager" }).length === 0);
    pruefe("Buch", () => {
      dim.runCommand(`loot spawn ${ort.x} ${ort.y} ${ort.z} loot "geld/handbuch"`);
      const da = dim.getEntities({ type: "minecraft:item", location: ort, maxDistance: 4 });
      const typ = da[0]?.getComponent("minecraft:item")?.itemStack.typeId;
      da.forEach((e) => e.remove());
      return typ === "minecraft:written_book" || `${da.length} Items, ${typ}`;
    });
    pruefe("Kuscheltier", () => {
      const b = dim.getBlock(ort);
      b.setPermutation(BlockPermutation.resolve("geld:kuscheltier", /** @type {any} */ ({ "geld:richtung": 2, "geld:bett": true })));
      const ok = b.typeId === "geld:kuscheltier" && b.permutation.getState(/** @type {any} */ ("geld:bett")) === true;
      b.setType("minecraft:air");
      return ok || b.typeId;
    });
    pruefe("Rahmen", () => typeof BlockPermutation.resolve("minecraft:frame").getState("facing_direction") === "number");
    pruefe("Bett", () => {
      const p = BlockPermutation.resolve("minecraft:bed");
      return (typeof p.getState("head_piece_bit") === "boolean" && typeof p.getState("direction") === "number") || JSON.stringify(p.getAllStates());
    });
    for (const id of ["schnurrbart", "kreditkarte", "wintermuetze", "kuscheltier", "zylinder", "peruecke"]) pruefe(id, () => new ItemStack(`geld:${id}`, 1).typeId === `geld:${id}`);
  } finally {
    for (const id of ["geld:selbsttest_a", "geld:selbsttest_b"]) world.structureManager.delete(id);
    dim.runCommand(`tickingarea remove ${GEBIET}`);
    console.warn("[Selbsttest] fertig");
  }
}
