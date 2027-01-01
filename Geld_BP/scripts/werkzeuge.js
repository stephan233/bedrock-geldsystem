// Sprenkel-Werkzeuge: Hauptgewinn der Überraschungseier, nicht im Shop zu kaufen, gehen nie kaputt.
//   Spitzhacke  baut 3 × 3 Blöcke ab: aufrecht, wenn man nach vorn schaut, liegend beim Blick nach oben oder unten
//   Axt         fällt den ganzen Baum (nur die Stämme). Blockhäuser bleiben stehen: Es müssen gewachsene Blätter dran sein,
//               und von Spielern gesetzte Stämme zählen nicht.
// Verschont werden fremde Bereiche, Behälter und alles aus diesem Pack.

import { ItemStack, Player, system, world } from "@minecraft/server";
import { abbauBonus, istGesetzt, istStamm, zahleBonus } from "./abbau.js";
import { darfBauen } from "./bereiche.js";
import { blickrichtung } from "./partikel.js";

export const SPITZHACKE = "geld:spitzhacke";
export const AXT = "geld:axt";
export const WERKZEUGE = { [SPITZHACKE]: "Sprenkel-Spitzhacke", [AXT]: "Sprenkel-Axt" };

const STEIL = 45; // Grad: ab hier liegt die Fläche
const ABBAUBAR = ["minecraft:is_pickaxe_item_destructible", "minecraft:is_shovel_item_destructible", "stone", "metal", "dirt", "sand", "gravel"];
const SCHONEN = /^geld:|^minecraft:bedrock$|chest|spawner|vault|beacon|door|piston|portal|reinforced|command|structure|barrier|jigsaw|light_block|allow|deny|border/;
const MAX_STAEMME = 250;
const MAX_ABSTAND = 8; // Blöcke seitlich vom abgebauten Stamm
const MIN_BLAETTER = 4;
const NETHERBLAETTER = new Set(["minecraft:nether_wart_block", "minecraft:warped_wart_block", "minecraft:shroomlight"]);
const ERFAHRUNG = { coal: [0, 2], lapis: [2, 5], redstone: [1, 5], diamond: [3, 7], emerald: [3, 7], quartz: [2, 5], nether_gold: [0, 1] };

const RINGSUM = [];
for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) RINGSUM.push({ x, y, z });

export const abbaubar = (perm) => ABBAUBAR.some((t) => perm.hasTag(t));

/** Die acht Blöcke um den mittleren, je nach Blick. neigung: −90 = nach oben, 90 = nach unten. */
export function flaeche(neigung, richtung) {
  const um = RINGSUM.filter((v) => v.x === 0 || v.y === 0 || v.z === 0);
  if (Math.abs(neigung) > STEIL) return um.filter((v) => v.y === 0);
  return Math.abs(richtung.x) > Math.abs(richtung.z) ? um.filter((v) => v.x === 0) : um.filter((v) => v.z === 0);
}

/** Was der Block mit einem Netheritwerkzeug und den Verzauberungen von `hand` hergibt. */
export function beute(block, hand) {
  const w = new ItemStack(hand.typeId === AXT ? "minecraft:netherite_axe" : "minecraft:netherite_pickaxe", 1);
  const ziel = w.getComponent("minecraft:enchantable");
  for (const v of hand.getComponent("minecraft:enchantable")?.getEnchantments() ?? []) ziel?.addEnchantment(v);
  return world.getLootTableManager().generateLootFromBlock(block, w) ?? [];
}

function erfahrung(typeId, hand) {
  if (!typeId.endsWith("_ore") || hand.getComponent("minecraft:enchantable")?.getEnchantment("silk_touch")) return 0;
  const [, [min, max]] = Object.entries(ERFAHRUNG).find(([k]) => typeId.includes(k)) ?? ["", [0, 0]];
  return min + Math.floor(Math.random() * (max - min + 1));
}

/** Baut die Blöcke ab. Die Beute liegt gesammelt da, wo der Spieler abgebaut hat. */
function abbauen(p, bloecke, hand, ort) {
  const kreativ = p.getGameMode() === "Creative";
  const stapel = [];
  let bonus = 0;
  let punkte = 0;
  for (const b of bloecke) {
    const typeId = b.typeId;
    if (!kreativ) {
      for (const s of beute(b, hand)) {
        const da = stapel.find((x) => x.amount + s.amount <= x.maxAmount && x.isStackableWith(s));
        if (da) da.amount += s.amount;
        else stapel.push(s);
      }
      punkte += erfahrung(typeId, hand);
    }
    bonus += abbauBonus(p, b, typeId);
    b.setType("minecraft:air");
  }
  for (const s of stapel) p.dimension.spawnItem(s, ort);
  if (punkte > 0) p.addExperience(punkte);
  zahleBonus(p, bonus);
}

const verschont = (p, b) => SCHONEN.test(b.typeId) || b.getComponent("minecraft:inventory") !== undefined || !darfBauen(p, b);

function drei(p, block, hand, blick) {
  const um = flaeche(blick.neigung, blick.richtung)
    .map((v) => block.offset(v))
    .filter((b) => b && !b.isAir && abbaubar(b.permutation) && !verschont(p, b));
  abbauen(p, um, hand, block.center());
}

const istBlatt = (b) => NETHERBLAETTER.has(b.typeId) || (/leaves/.test(b.typeId) && b.permutation.getState("persistent_bit") === false);

/** Alle Stämme, die mit dem abgebauten zusammenhängen. Leer, wenn es kein gewachsener Baum ist. */
export function baum(block, typeId) {
  const key = (b) => `${b.location.x} ${b.location.y} ${b.location.z}`;
  const gesehen = new Set([key(block)]);
  const staemme = [];
  let blaetter = 0;
  const offen = [block];
  for (let b = offen.pop(); b && staemme.length < MAX_STAEMME; b = offen.pop()) {
    for (const v of RINGSUM) {
      const n = b.offset(v);
      if (!n || gesehen.has(key(n))) continue;
      gesehen.add(key(n));
      if (istBlatt(n)) blaetter++;
      const weit = Math.max(Math.abs(n.location.x - block.location.x), Math.abs(n.location.z - block.location.z)) > MAX_ABSTAND;
      if (n.typeId !== typeId || weit || istGesetzt(n)) continue;
      staemme.push(n);
      offen.push(n);
    }
  }
  return blaetter >= MIN_BLAETTER ? staemme : [];
}

/** Vor initAbbau starten: Danach ist vergessen, ob der abgebaute Block von einem Spieler war. */
export function initWerkzeuge() {
  world.afterEvents.playerBreakBlock.subscribe(({ player: p, block, brokenBlockPermutation: alt, itemStackBeforeBreak: hand }) => {
    if (!(p instanceof Player) || !hand) return;
    const typeId = alt.type.id;
    const spitzhacke = hand.typeId === SPITZHACKE && abbaubar(alt);
    const axt = hand.typeId === AXT && istStamm(typeId) && !istGesetzt(block);
    if (!spitzhacke && !axt) return;
    const blick = { neigung: p.getRotation().x, richtung: blickrichtung(p) };
    system.run(() => {
      if (!p.isValid) return;
      if (spitzhacke) drei(p, block, hand, blick);
      else abbauen(p, baum(block, typeId).filter((b) => darfBauen(p, b)), hand, block.center());
    });
  });
}
