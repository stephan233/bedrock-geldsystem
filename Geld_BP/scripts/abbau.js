// Bonus der kaufbaren Berufe direkt beim Abbauen: Holzfäller für Stämme, Minengräber für Erze und Gestein,
// Winterdienst für Schnee und Eis.
// Nur natürliche Blöcke zählen. Von Spielern gesetzte Blöcke dieser Art merkt sich das Pack –
// sonst könnte man denselben Block immer wieder setzen und abbauen.
//
// Speicher (Welt): geld:gesetzt:<Dimension>:<x>:<y>:<z> je 16×16×16-Abschnitt, ein Zeichen pro gesetztem Block

import { world } from "@minecraft/server";
import { GEWERBE } from "./config.js";
import { buchen, fmt, TAG_SPERRE_GELD } from "./konto.js";
import { gewerbeVon } from "./berufe.js";

const GESTEIN = new Set(
  ["stone", "granite", "diorite", "andesite", "tuff", "calcite", "deepslate", "dripstone_block", "sulfur", "cinnabar", "netherrack", "basalt", "blackstone", "end_stone"].map((x) => `minecraft:${x}`)
);

const WINTER = new Set(["snow", "snow_layer", "powder_snow", "ice", "packed_ice", "blue_ice"].map((x) => `minecraft:${x}`));
const GOLEM_ABSTAND = 12;

/** Schneegolems legen endlos Schnee: In ihrer Nähe zählt dünner Schnee nicht. */
function vomGolem(block) {
  return block.dimension.getEntities({ type: "minecraft:snow_golem", location: block.location, maxDistance: GOLEM_ABSTAND, closest: 1 }).length > 0;
}

function art(typeId) {
  if (WINTER.has(typeId)) return "schnee";
  if (GESTEIN.has(typeId)) return "stein";
  if (typeId.endsWith("_ore") || typeId === "minecraft:ancient_debris") return "erz";
  if (typeId === "minecraft:crimson_stem" || typeId === "minecraft:warped_stem") return "stamm";
  if (typeId.endsWith("_log") && !typeId.startsWith("minecraft:stripped_")) return "stamm";
  return undefined;
}

const NULL = 0x100; // Zeichen ab hier: gültig und ohne Sonderbedeutung
function stelle(block) {
  const { x, y, z } = block.location;
  const key = `geld:gesetzt:${block.dimension.id.replace("minecraft:", "")}:${x >> 4}:${y >> 4}:${z >> 4}`;
  return { key, zeichen: String.fromCharCode(NULL + (x & 15) + (z & 15) * 16 + (y & 15) * 256) };
}

function merke(block) {
  const { key, zeichen } = stelle(block);
  const alt = String(world.getDynamicProperty(key) ?? "");
  if (!alt.includes(zeichen)) world.setDynamicProperty(key, alt + zeichen);
}

export const istStamm = (typeId) => art(typeId) === "stamm";

/** true, wenn der Block von einem Spieler gesetzt war. */
export function istGesetzt(block) {
  const { key, zeichen } = stelle(block);
  return String(world.getDynamicProperty(key) ?? "").includes(zeichen);
}

/** Wie istGesetzt, vergisst den Block aber. */
function warGesetzt(block) {
  const { key, zeichen } = stelle(block);
  const alt = world.getDynamicProperty(key);
  if (typeof alt !== "string" || !alt.includes(zeichen)) return false;
  world.setDynamicProperty(key, alt.replace(zeichen, "") || undefined);
  return true;
}

/** Was der Beruf für diesen abgebauten Block bringt. Der Aufrufer bucht mit zahleBonus. */
export function abbauBonus(p, block, typeId) {
  const a = art(typeId);
  if (!a || warGesetzt(block)) return 0;
  const bonus = GEWERBE[gewerbeVon(p)]?.[a];
  if (!bonus || p.getGameMode() === "Creative" || p.hasTag(TAG_SPERRE_GELD)) return 0;
  if (typeId === "minecraft:snow_layer" && vomGolem(block)) return 0;
  return bonus;
}

export function zahleBonus(p, bonus) {
  if (!bonus) return;
  buchen(p, bonus);
  p.onScreenDisplay.setActionBar(`§a+${fmt(bonus)} §7${GEWERBE[gewerbeVon(p)].name}`);
}

export function initAbbau() {
  world.afterEvents.playerPlaceBlock.subscribe(({ block }) => {
    if (art(block.typeId)) merke(block);
  });
  world.afterEvents.playerBreakBlock.subscribe(({ player: p, block, brokenBlockPermutation }) => {
    zahleBonus(p, abbauBonus(p, block, brokenBlockPermutation.type.id));
  });
}
