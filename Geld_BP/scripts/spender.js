// Werfer und Spender, die aufeinander zeigen, darf nur ein Operator bauen. Baut ein Spieler so etwas (oder schiebt es ein
// Kolben zusammen), dreht sich der Block, der auf den anderen zeigt, zu einer freien Seite. Gibt es keine, geht er kaputt.

import { ItemStack, system, world } from "@minecraft/server";
import { istOperator } from "./konto.js";

const SPENDER = new Set(["minecraft:dispenser", "minecraft:dropper"]);
// Reihenfolge = Wert von facing_direction
const SEITEN = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]].map(([x, y, z]) => ({ x, y, z }));

const ist = (b) => SPENDER.has(b?.typeId ?? "");
function daneben(block, seite) {
  try {
    return block.offset(SEITEN[seite]);
  } catch {
    return undefined; // Weltgrenze oder nicht geladen
  }
}
const richtung = (b) => Number(b.permutation.getState("facing_direction"));
const zeigtAufSpender = (b) => ist(b) && ist(daneben(b, richtung(b)));

function nimmInhalt(block) {
  const c = block.getComponent("minecraft:inventory")?.container;
  const items = [];
  for (let i = 0; c && i < c.size; i++) {
    items.push(c.getItem(i));
    c.setItem(i, undefined);
  }
  return items;
}

/** true, wenn der Block geändert wurde. */
function berichtige(block) {
  if (!zeigtAufSpender(block)) return false;
  const typeId = block.typeId;
  const frei = SEITEN.findIndex((_, i) => daneben(block, i)?.isAir === true);
  const items = nimmInhalt(block);
  if (frei >= 0) {
    block.setPermutation(block.permutation.withState("facing_direction", frei));
    const c = block.getComponent("minecraft:inventory")?.container;
    items.forEach((s, i) => {
      if (!s) return;
      if (c) c.setItem(i, s);
      else block.dimension.spawnItem(s, block.center());
    });
    return true;
  }
  block.setType("minecraft:air");
  for (const s of [new ItemStack(typeId, 1), ...items]) if (s) block.dimension.spawnItem(s, block.center());
  return true;
}

/** Prüft den Block und alle, die auf ihn zeigen könnten. */
export function pruefe(block) {
  if (!ist(block)) return false;
  let geaendert = berichtige(block);
  for (let i = 0; i < SEITEN.length && ist(block); i++) {
    const n = daneben(block, i);
    if (ist(n) && richtung(n) === (i ^ 1)) geaendert = berichtige(n) || geaendert;
  }
  return geaendert;
}

export function initSpender() {
  world.afterEvents.playerPlaceBlock.subscribe(({ player: p, block }) => {
    if (!ist(block) || istOperator(p)) return;
    if (pruefe(block)) p.sendMessage("§eWerfer und Spender dürfen nicht aufeinander zeigen. Das dürfen nur Operatoren bauen.");
  });
  world.afterEvents.pistonActivate.subscribe(({ piston, dimension }) => {
    const orte = piston.getAttachedBlocksLocations();
    if (orte.length === 0) return;
    system.runTimeout(() => {
      for (const o of orte) {
        for (const v of [{ x: 0, y: 0, z: 0 }, ...SEITEN]) {
          try {
            const b = dimension.getBlock({ x: o.x + v.x, y: o.y + v.y, z: o.z + v.z });
            if (b) pruefe(b);
          } catch {
            // nicht geladen
          }
        }
      }
    }, 6); // Kolben ist dann fertig
  });
}
