// Einstellungen des Geldsystems – hier Preise und Beträge ändern (Codes: codes.js, Name der Bank: namen.js).

import { NAMEN } from "./namen.js";

export const START_GELD = 100; // bekommt jeder neue Spieler einmal
export const KRISTALL_WERT = 500; // Wert eines Kristall-Gutscheins
export const GELDKOFFER_WERT = 100000; // Wert eines Geldkoffers
export const STEUER_MAX = 100; // höchste Steuer pro Minecraft-Tag

// Der Shop kauft Items zu 5/6 des Listenpreises zurück (abgerundet, mindestens 1 $).
// Kategorien mit `verkaufVoll: true` kauft er zum vollen Listenpreis zurück.
// Items mit `nurKauf: true` kauft er gar nicht zurück (gegen Gelddruck durch Vervielfältigen).
export function verkaufspreis(preis, verkaufVoll = false) {
  if (verkaufVoll) return preis;
  return Math.max(1, Math.floor((preis * 5) / 6));
}

// Shop-Sortiment. Preis = Kaufpreis in $. Reihenfolge = Reihenfolge im Shop-Menü.
export const SHOP = [
  {
    name: "Wertvolles",
    items: [
      { id: "minecraft:diamond_block", name: "Diamantblock", preis: 1000 },
      { id: "minecraft:netherite_upgrade_smithing_template", name: "Netherit-Upgrade (Schmiedevorlage)", preis: 5000, nurKauf: true },
      { id: "minecraft:netherite_ingot", name: "Netheritbarren", preis: 10000 },
      { id: "minecraft:totem_of_undying", name: "Totem der Unsterblichkeit", preis: 60000 },
      { id: "minecraft:mace", name: "Streitkolben", preis: 100000 },
      { id: "minecraft:dragon_egg", name: "Drachenei", preis: 100000 },
      { id: "minecraft:mob_spawner", name: "Monsterspawner", preis: 700000 },
      { id: "minecraft:beacon", name: "Leuchtfeuer (Beacon)", preis: 1000000 },
    ],
  },
  {
    name: "Besonderes",
    items: [
      { id: "minecraft:firework_rocket", name: "Feuerwerksrakete", preis: 1 },
      { id: "minecraft:wind_charge", name: "Windkugel", preis: 4 },
      { id: "minecraft:experience_bottle", name: "Erfahrungsfläschchen", preis: 5 },
      { id: "minecraft:ender_pearl", name: "Enderperle", preis: 10 },
      { id: "minecraft:blaze_rod", name: "Lohenrute (Blazestab)", preis: 70 },
      { id: "minecraft:white_harness", name: "Geschirr (Harnisch)", preis: 70 },
      { id: "minecraft:obsidian", name: "Obsidian", preis: 80 },
      { id: "minecraft:dried_ghast", name: "Getrockneter Ghast", preis: 200 },
      { id: "minecraft:undyed_shulker_box", name: "Shulkerkiste", preis: 300 },
      { id: "minecraft:elytra", name: "Elytra", preis: 50000 },
    ],
  },
  {
    name: "Baublöcke",
    verkaufVoll: true, // Verkaufspreis = Kaufpreis
    items: [
      { id: "minecraft:dirt", name: "Erde", preis: 4 },
      { id: "minecraft:cobblestone", name: "Bruchstein", preis: 4 },
      { id: "minecraft:gravel", name: "Kies", preis: 4 },
      { id: "minecraft:sand", name: "Sand", preis: 5 },
      { id: "minecraft:stone", name: "Stein", preis: 5 },
      { id: "minecraft:smooth_stone", name: "Glatter Stein", preis: 6 },
      { id: "minecraft:stone_bricks", name: "Steinziegel", preis: 5 },
      { id: "minecraft:deepslate_bricks", name: "Tiefenschieferziegel", preis: 7 },
      { id: "minecraft:oak_log", name: "Eichenstamm", preis: 9 },
      { id: "minecraft:spruce_log", name: "Fichtenstamm", preis: 9 },
      { id: "minecraft:birch_log", name: "Birkenstamm", preis: 9 },
      { id: "minecraft:glass", name: "Glas", preis: 6 },
      { id: "minecraft:brick_block", name: "Ziegelsteine", preis: 11 },
      { id: "minecraft:white_wool", name: "Weiße Wolle", preis: 7 },
      { id: "minecraft:white_concrete", name: "Weißer Beton", preis: 7 },
      { id: "minecraft:quartz_block", name: "Quarzblock", preis: 53 },
      { id: "minecraft:brick", name: "Ziegel", preis: 4 },
      { id: "minecraft:amethyst_block", name: "Amethystblock", preis: 30 },
    ],
  },
  {
    name: "Redstone",
    items: [
      { id: "minecraft:redstone", name: "Redstone-Staub", preis: 3 },
      { id: "minecraft:lever", name: "Hebel", preis: 3 },
      { id: "minecraft:redstone_torch", name: "Redstone-Fackel", preis: 4 },
      { id: "minecraft:tripwire_hook", name: "Haken", preis: 5 },
      { id: "minecraft:slime_ball", name: "Schleimball", preis: 7 },
      { id: "minecraft:observer", name: "Beobachter", preis: 15 },
      { id: "minecraft:repeater", name: "Redstone-Verstärker", preis: 15 },
      { id: "minecraft:comparator", name: "Redstone-Komparator", preis: 20 },
      { id: "minecraft:redstone_lamp", name: "Redstone-Lampe", preis: 20 },
      { id: "minecraft:hopper", name: "Trichter", preis: 20 },
      { id: "minecraft:dispenser", name: "Werfer", preis: 20 },
      { id: "minecraft:dropper", name: "Spender", preis: 20 },
      { id: "minecraft:target", name: "Zielblock", preis: 20 },
      { id: "minecraft:piston", name: "Kolben", preis: 25 },
      { id: "minecraft:crafter", name: "Werker", preis: 100 },
      { id: "minecraft:sculk_sensor", name: "Sculk-Sensor", preis: 300 },
    ],
  },
  {
    name: "Erze",
    items: [
      { id: "minecraft:copper_ingot", name: "Kupferbarren", preis: 4 },
      { id: "minecraft:coal", name: "Kohle", preis: 5 },
      { id: "minecraft:emerald", name: "Smaragd", preis: 6 },
      { id: "minecraft:lapis_lazuli", name: "Lapislazuli", preis: 7 },
      { id: "minecraft:iron_ingot", name: "Eisenbarren", preis: 8 },
      { id: "minecraft:gold_ingot", name: "Goldbarren", preis: 10 },
      { id: "minecraft:diamond", name: "Diamant", preis: 100 },
    ],
  },
  {
    name: "Spezialitems",
    verkaufVoll: true, // Gutscheine: Kauf = Verkauf = Einlösewert
    items: [
      { id: "geld:kristall", name: "Kristall-Gutschein", preis: KRISTALL_WERT },
      { id: "geld:geldkoffer", name: "Geldkoffer", preis: GELDKOFFER_WERT },
    ],
  },
];

// Items des Geldsystems, die man gegen Bargeld einlösen kann (benutzen oder am Geldautomaten)
export const GUTSCHEINE = {
  "geld:kristall": { name: "Kristall", mehrzahl: "Kristalle", wert: KRISTALL_WERT },
  "geld:geldkoffer": { name: "Geldkoffer", mehrzahl: "Geldkoffer", wert: GELDKOFFER_WERT },
};

// ---------- Bank ----------
export const BANK = {
  name: NAMEN.bank,
  kurz: NAMEN.kurz,
  startkapital: 40000000, // Konto der Bank beim ersten Start
  maxKonten: 10, // Konten pro Spieler
  kontoGebuehr: 100, // Eröffnung, geht an die Staatskasse
  zinsProHundert: 1, // 1 $ je volle 100 $ …
  zinsAlleTage: 10, // … alle 10 Minecraft-Tage, an denen der Spieler online war
  maxAbhebenProTag: 1000000, // pro Konto und Minecraft-Tag, nur am Geldautomaten
  maxKredit: 1000000,
  kreditFrist: 10000, // Minecraft-Tage bis zur Rückzahlung
  pfandAb: 5, // Pfändung: Items, deren Shop-Preis über diesem Wert liegt
  maxOffeneAntraege: 5, // pro Spieler (Beantragen im Kaufmenü)
};
