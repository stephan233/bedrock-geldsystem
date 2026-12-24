// Einstellungen des Geldsystems – hier Preise und Beträge ändern (Codes: codes.js, Name der Bank: namen.js).

import { NAMEN } from "./namen.js";

export const START_GELD = 100; // bekommt jeder neue Spieler einmal
export const GELDBUENDEL_WERT = 100;
export const GELDBOERSE_WERT = 10000;
export const GELDSACK_WERT = 50000;
export const KRISTALL_WERT = 500; // Wert eines Kristall-Gutscheins
export const GELDKOFFER_WERT = 100000; // Wert eines Geldkoffers
export const STEUER_MAX = 10000; // höchste Steuer pro Minecraft-Tag

// Der Shop kauft Items zum Kaufpreis zurück. Ausnahme: `vk` = niedrigerer Verkaufspreis bei Items, die man aus
// anderen Shop-Items billiger herstellen kann. Ohne diese Grenze könnte man endlos Geld machen.
// Wer Preise ändert, muss prüfen: Der Verkaufspreis darf nie über den Kosten der Zutaten liegen.
export const verkaufspreis = (it) => it.vk ?? it.preis;

// Shop-Sortiment. Preis = Kaufpreis in $. Reihenfolge = Reihenfolge im Shop-Menü (wertvolle Kategorien zuerst).
// bild = Textur unter textures/ (aus dem Spiel oder aus Geld_RP).
export const SHOP = [
  {
    name: "Spezialitems",
    items: [
      { id: "geld:geldbuendel", name: "Geldbündel", preis: GELDBUENDEL_WERT, bild: "items/geld_geldbuendel" },
      { id: "geld:kristall", name: "Kristall-Gutschein", preis: KRISTALL_WERT, bild: "items/geld_kristall" },
      { id: "geld:geldboerse", name: "Geldbörse", preis: GELDBOERSE_WERT, bild: "items/geld_geldboerse" },
      { id: "geld:geldsack", name: "Geldsack", preis: GELDSACK_WERT, bild: "items/geld_geldsack" },
      { id: "geld:geldkoffer", name: "Geldkoffer", preis: GELDKOFFER_WERT, bild: "items/geld_geldkoffer" },
    ],
  },
  {
    name: "Sammelgegenstände",
    items: [
      { id: "minecraft:dragon_egg", name: "Drachenei", preis: 100000, bild: "blocks/dragon_egg" },
      { id: "minecraft:mob_spawner", name: "Monsterspawner", preis: 700000, bild: "blocks/mob_spawner" },
      { id: "minecraft:beacon", name: "Leuchtfeuer (Beacon)", preis: 1000000, bild: "blocks/beacon" },
    ],
  },
  {
    name: "Wertvolles",
    items: [
      { id: "minecraft:netherite_upgrade_smithing_template", name: "Netherit-Upgrade (Schmiedevorlage)", preis: 5000, vk: 700, bild: "items/netherite_upgrade_smithing_template" },
      { id: "minecraft:netherite_ingot", name: "Netheritbarren", preis: 10000, bild: "items/netherite_ingot" },
      { id: "minecraft:totem_of_undying", name: "Totem der Unsterblichkeit", preis: 60000, bild: "items/totem" },
      { id: "minecraft:mace", name: "Streitkolben", preis: 100000, bild: "items/mace" },
      { id: "minecraft:elytra", name: "Elytra", preis: 100000, bild: "items/elytra" },
    ],
  },
  {
    name: "Besonderes",
    items: [
      { id: "minecraft:firework_rocket", name: "Feuerwerksrakete", preis: 1, bild: "items/fireworks" },
      { id: "minecraft:wind_charge", name: "Windkugel", preis: 4, bild: "items/wind_charge" },
      { id: "minecraft:experience_bottle", name: "Erfahrungsfläschchen", preis: 5, bild: "items/experience_bottle" },
      { id: "minecraft:ender_pearl", name: "Enderperle", preis: 10, bild: "items/ender_pearl" },
      { id: "minecraft:leather", name: "Leder", preis: 3, bild: "items/leather" },
      { id: "geld:kuscheltier", name: "Creeper-Kuscheltier", preis: 50, bild: "items/geld_kuscheltier" },
      { id: "geld:weihnachtsbaum_klein", name: "Weihnachtsbaum (3 Blöcke)", preis: 100, bild: "items/geld_weihnachtsbaum_klein" },
      { id: "geld:weihnachtsbaum_gross", name: "Weihnachtsbaum (6 Blöcke)", preis: 250, bild: "items/geld_weihnachtsbaum_gross" },
      { id: "minecraft:ink_sac", name: "Tintensack", preis: 4, bild: "items/dye_powder_black" },
      { id: "minecraft:glow_ink_sac", name: "Leuchttintensack", preis: 6, bild: "items/dye_powder_glow" },
      { id: "minecraft:book", name: "Buch", preis: 6, bild: "items/book_normal" },
      { id: "minecraft:gunpowder", name: "Schwarzpulver", preis: 7, bild: "items/gunpowder" },
      { id: "minecraft:blaze_rod", name: "Lohenrute (Blazestab)", preis: 70, bild: "items/blaze_rod" },
      { id: "minecraft:white_harness", name: "Geschirr (Harnisch)", preis: 70, bild: "items/harness/harness_white" },
      { id: "minecraft:obsidian", name: "Obsidian", preis: 80, bild: "blocks/obsidian" },
      { id: "minecraft:end_crystal", name: "Endkristall", preis: 100, bild: "items/end_crystal" },
      { id: "minecraft:dried_ghast", name: "Getrockneter Ghast", preis: 200, bild: "blocks/dried_ghast_state_1_front" },
      { id: "minecraft:anvil", name: "Amboss", preis: 246, bild: "blocks/anvil_top_damaged_0" },
      { id: "minecraft:undyed_shulker_box", name: "Shulkerkiste", preis: 300, bild: "blocks/shulker_top_undyed" },
      { id: "minecraft:enchanting_table", name: "Zaubertisch", preis: 530, vk: 526, bild: "blocks/enchanting_table_top" },
    ],
  },
  {
    name: "Redstone",
    items: [
      { id: "minecraft:redstone", name: "Redstone-Staub", preis: 3, bild: "items/redstone_dust" },
      { id: "minecraft:lever", name: "Hebel", preis: 3, bild: "blocks/lever" },
      { id: "minecraft:redstone_torch", name: "Redstone-Fackel", preis: 4, bild: "blocks/redstone_torch_on" },
      { id: "minecraft:tripwire_hook", name: "Haken", preis: 5, bild: "blocks/trip_wire_source" },
      { id: "minecraft:slime_ball", name: "Schleimball", preis: 7, bild: "items/slimeball" },
      { id: "minecraft:rail", name: "Schiene", preis: 10, vk: 3, bild: "blocks/rail_normal" },
      { id: "minecraft:observer", name: "Beobachter", preis: 15, bild: "blocks/observer_front" },
      { id: "minecraft:repeater", name: "Redstone-Verstärker", preis: 15, bild: "items/repeater" },
      { id: "minecraft:golden_rail", name: "Antriebsschiene", preis: 20, vk: 10, bild: "blocks/rail_golden" },
      { id: "minecraft:detector_rail", name: "Sensorschiene", preis: 20, vk: 9, bild: "blocks/rail_detector" },
      { id: "minecraft:activator_rail", name: "Aktivierungsschiene", preis: 20, vk: 9, bild: "blocks/rail_activator" },
      { id: "minecraft:comparator", name: "Redstone-Komparator", preis: 20, bild: "items/comparator" },
      { id: "minecraft:redstone_lamp", name: "Redstone-Lampe", preis: 20, bild: "blocks/redstone_lamp_off" },
      { id: "minecraft:hopper", name: "Trichter", preis: 20, bild: "items/hopper" },
      { id: "minecraft:dispenser", name: "Werfer", preis: 20, bild: "blocks/dispenser_front_horizontal" },
      { id: "minecraft:dropper", name: "Spender", preis: 20, bild: "blocks/dropper_front_horizontal" },
      { id: "minecraft:target", name: "Zielblock", preis: 20, bild: "blocks/target_side" },
      { id: "minecraft:piston", name: "Kolben", preis: 25, bild: "blocks/piston_side" },
      { id: "minecraft:noteblock", name: "Notenblock", preis: 25, vk: 21, bild: "blocks/noteblock" },
      { id: "minecraft:daylight_detector", name: "Tageslichtsensor", preis: 35, vk: 33, bild: "blocks/daylight_detector_top" },
      { id: "minecraft:tnt", name: "TNT", preis: 45, vk: 43, bild: "blocks/tnt_side" },
      { id: "minecraft:crafter", name: "Werker", preis: 100, vk: 75, bild: "blocks/crafter_north" },
      { id: "minecraft:sculk_sensor", name: "Sculk-Sensor", preis: 300, bild: "blocks/sculk_sensor_top" },
      { id: "minecraft:copper_bulb", name: "Kupferlampe", preis: 370, vk: 45, bild: "blocks/copper_bulb" },
    ],
  },
  {
    name: "Erze",
    items: [
      { id: "minecraft:flint", name: "Feuerstein", preis: 4, bild: "items/flint" },
      { id: "minecraft:copper_ingot", name: "Kupferbarren", preis: 4, bild: "items/copper_ingot" },
      { id: "minecraft:coal", name: "Kohle", preis: 5, bild: "items/coal" },
      { id: "minecraft:emerald", name: "Smaragd", preis: 6, bild: "items/emerald" },
      { id: "minecraft:lapis_lazuli", name: "Lapislazuli", preis: 7, bild: "items/dye_powder_blue" },
      { id: "minecraft:iron_ingot", name: "Eisenbarren", preis: 8, bild: "items/iron_ingot" },
      { id: "minecraft:quartz", name: "Quarz", preis: 8, bild: "items/quartz" },
      { id: "minecraft:amethyst_shard", name: "Amethystscherbe", preis: 8, bild: "items/amethyst_shard" },
      { id: "minecraft:gold_ingot", name: "Goldbarren", preis: 10, bild: "items/gold_ingot" },
      { id: "minecraft:glowstone", name: "Glowstone", preis: 40, bild: "blocks/glowstone" },
      { id: "minecraft:diamond", name: "Diamant", preis: 100, bild: "items/diamond" },
    ],
  },
  {
    name: "Holz",
    items: [
      { id: "minecraft:bamboo_block", name: "Bambusblock", preis: 8, bild: "blocks/bamboo_block" },
      { id: "minecraft:oak_log", name: "Eichenstamm", preis: 9, bild: "blocks/log_oak" },
      { id: "minecraft:spruce_log", name: "Fichtenstamm", preis: 9, bild: "blocks/log_spruce" },
      { id: "minecraft:birch_log", name: "Birkenstamm", preis: 9, bild: "blocks/log_birch" },
      { id: "minecraft:jungle_log", name: "Tropenbaumstamm", preis: 9, bild: "blocks/log_jungle" },
      { id: "minecraft:acacia_log", name: "Akazienstamm", preis: 9, bild: "blocks/log_acacia" },
      { id: "minecraft:mangrove_log", name: "Mangrovenstamm", preis: 9, bild: "blocks/mangrove_log_side" },
      { id: "minecraft:cherry_log", name: "Kirschstamm", preis: 9, bild: "blocks/cherry_log_side" },
      { id: "minecraft:pale_oak_log", name: "Blasseichenstamm", preis: 9, bild: "blocks/pale_oak_log_side" },
      { id: "minecraft:crimson_stem", name: "Karmesinstiel", preis: 9, bild: "blocks/huge_fungus/crimson_log_side" },
      { id: "minecraft:warped_stem", name: "Wirrstiel", preis: 9, bild: "blocks/huge_fungus/warped_stem_side" },
      { id: "minecraft:dark_oak_log", name: "Schwarzeichenstamm", preis: 10, bild: "blocks/log_big_oak" },
    ],
  },
  {
    name: "Stein",
    items: [
      { id: "minecraft:cobblestone", name: "Bruchstein", preis: 4, bild: "blocks/cobblestone" },
      { id: "minecraft:stone", name: "Stein", preis: 5, vk: 4, bild: "blocks/stone" },
      { id: "minecraft:stone_bricks", name: "Steinziegel", preis: 5, vk: 4, bild: "blocks/stonebrick" },
      { id: "minecraft:smooth_stone", name: "Glatter Stein", preis: 6, vk: 4, bild: "blocks/stone_slab_top" },
      { id: "minecraft:granite", name: "Granit", preis: 5, bild: "blocks/stone_granite" },
      { id: "minecraft:diorite", name: "Diorit", preis: 5, bild: "blocks/stone_diorite" },
      { id: "minecraft:andesite", name: "Andesit", preis: 5, vk: 4, bild: "blocks/stone_andesite" },
      { id: "minecraft:calcite", name: "Kalzit", preis: 5, bild: "blocks/calcite" },
      { id: "minecraft:tuff", name: "Tuff", preis: 6, bild: "blocks/tuff" },
      { id: "minecraft:sulfur", name: "Schwefel", preis: 7, bild: "blocks/sulfur" },
      { id: "minecraft:deepslate_bricks", name: "Tiefenschieferziegel", preis: 7, bild: "blocks/deepslate/deepslate_bricks" },
      { id: "minecraft:deepslate", name: "Tiefenschiefer", preis: 8, bild: "blocks/deepslate/deepslate" },
      { id: "minecraft:cobbled_deepslate", name: "Bruchtiefenschiefer", preis: 8, bild: "blocks/deepslate/cobbled_deepslate" },
      { id: "minecraft:sandstone", name: "Sandstein", preis: 8, bild: "blocks/sandstone_normal" },
      { id: "minecraft:prismarine", name: "Prismarin", preis: 10, bild: "blocks/prismarine_rough" },
    ],
  },
  {
    name: "Nether und Ende",
    items: [
      { id: "minecraft:netherrack", name: "Netherrack", preis: 2, bild: "blocks/netherrack" },
      { id: "minecraft:soul_sand", name: "Seelensand", preis: 4, bild: "blocks/soul_sand" },
      { id: "minecraft:soul_soil", name: "Seelenerde", preis: 4, bild: "blocks/soul_soil" },
      { id: "minecraft:end_stone", name: "Endstein", preis: 4, bild: "blocks/end_stone" },
      { id: "minecraft:blackstone", name: "Schwarzstein", preis: 8, bild: "blocks/blackstone" },
      { id: "minecraft:magma", name: "Magmablock", preis: 10, bild: "blocks/magma" },
      { id: "minecraft:purpur_block", name: "Purpurblock", preis: 10, bild: "blocks/purpur_block" },
      { id: "minecraft:end_rod", name: "Endstab", preis: 17, bild: "blocks/end_rod" },
      { id: "minecraft:crying_obsidian", name: "Weinender Obsidian", preis: 30, bild: "blocks/crying_obsidian" },
    ],
  },
  {
    name: "Natur",
    items: [
      { id: "minecraft:dirt", name: "Erde", preis: 1, bild: "blocks/dirt" },
      { id: "minecraft:sand", name: "Sand", preis: 2, bild: "blocks/sand" },
      { id: "minecraft:red_sand", name: "Roter Sand", preis: 3, bild: "blocks/red_sand" },
      { id: "minecraft:snow", name: "Schneeblock", preis: 3, bild: "blocks/snow" },
      { id: "minecraft:gravel", name: "Kies", preis: 4, bild: "blocks/gravel" },
      { id: "minecraft:moss_block", name: "Moosblock", preis: 5, bild: "blocks/moss_block" },
      { id: "minecraft:pale_moss_block", name: "Blasser Moosblock", preis: 5, bild: "blocks/pale_moss_block" },
      { id: "minecraft:ice", name: "Eis", preis: 7, bild: "blocks/ice" },
      { id: "minecraft:packed_ice", name: "Packeis", preis: 7, bild: "blocks/ice_packed" },
      { id: "minecraft:blue_ice", name: "Blaues Eis", preis: 7, bild: "blocks/blue_ice" },
      { id: "minecraft:pumpkin", name: "Kürbis", preis: 8, bild: "blocks/pumpkin_side" },
      { id: "minecraft:ochre_froglight", name: "Ocker-Froschlicht", preis: 10, bild: "blocks/ochre_froglight_side" },
      { id: "minecraft:verdant_froglight", name: "Grünes Froschlicht", preis: 10, bild: "blocks/verdant_froglight_side" },
      { id: "minecraft:pearlescent_froglight", name: "Perlmutt-Froschlicht", preis: 10, bild: "blocks/pearlescent_froglight_side" },
      { id: "minecraft:sugar_cane", name: "Zuckerrohr", preis: 13, bild: "items/reeds" },
      { id: "minecraft:beehive", name: "Bienenstock", preis: 25, bild: "blocks/beehive_front" },
      { id: "minecraft:honey_block", name: "Honigblock", preis: 30, bild: "blocks/honey_side" },
      { id: "minecraft:bone_block", name: "Knochenblock", preis: 40, bild: "blocks/bone_block_side" },
      { id: "minecraft:bee_nest", name: "Bienennest", preis: 45, bild: "blocks/bee_nest_front" },
      { id: "minecraft:sponge", name: "Schwamm", preis: 100, bild: "blocks/sponge" },
    ],
  },
  {
    name: "Baublöcke",
    items: [
      { id: "minecraft:scaffolding", name: "Gerüst", preis: 3, bild: "blocks/scaffolding_side" },
      { id: "minecraft:brick", name: "Ziegel", preis: 4, bild: "items/brick" },
      { id: "minecraft:glass", name: "Glas", preis: 6, vk: 2, bild: "blocks/glass" },
      { id: "minecraft:white_wool", name: "Weiße Wolle", preis: 7, bild: "blocks/wool_colored_white" },
      { id: "minecraft:white_concrete", name: "Weißer Beton", preis: 7, vk: 3, bild: "blocks/concrete_white" },
      { id: "minecraft:brick_block", name: "Ziegelsteine", preis: 11, bild: "blocks/brick" },
      { id: "minecraft:quartz_block", name: "Quarzblock", preis: 30, bild: "blocks/quartz_block_side" },
      { id: "minecraft:amethyst_block", name: "Amethystblock", preis: 30, bild: "blocks/amethyst_block" },
    ],
  },
  {
    name: "Terrakotta",
    items: [
      { id: "minecraft:hardened_clay", name: "Terrakotta", preis: 6, bild: "blocks/hardened_clay" },
      { id: "minecraft:white_terracotta", name: "Weiße Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_white" },
      { id: "minecraft:light_gray_terracotta", name: "Hellgraue Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_silver" },
      { id: "minecraft:gray_terracotta", name: "Graue Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_gray" },
      { id: "minecraft:black_terracotta", name: "Schwarze Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_black" },
      { id: "minecraft:brown_terracotta", name: "Braune Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_brown" },
      { id: "minecraft:red_terracotta", name: "Rote Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_red" },
      { id: "minecraft:orange_terracotta", name: "Orange Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_orange" },
      { id: "minecraft:yellow_terracotta", name: "Gelbe Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_yellow" },
      { id: "minecraft:lime_terracotta", name: "Hellgrüne Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_lime" },
      { id: "minecraft:green_terracotta", name: "Grüne Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_green" },
      { id: "minecraft:cyan_terracotta", name: "Türkise Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_cyan" },
      { id: "minecraft:light_blue_terracotta", name: "Hellblaue Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_light_blue" },
      { id: "minecraft:blue_terracotta", name: "Blaue Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_blue" },
      { id: "minecraft:purple_terracotta", name: "Violette Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_purple" },
      { id: "minecraft:magenta_terracotta", name: "Magenta Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_magenta" },
      { id: "minecraft:pink_terracotta", name: "Rosa Terrakotta", preis: 6, bild: "blocks/hardened_clay_stained_pink" },
    ],
  },
];

// Items des Geldsystems, die man gegen Bargeld einlösen kann (benutzen oder am Geldautomaten)
export const GUTSCHEINE = {
  "geld:geldbuendel": { name: "Geldbündel", mehrzahl: "Geldbündel", wert: GELDBUENDEL_WERT },
  "geld:geldboerse": { name: "Geldbörse", mehrzahl: "Geldbörsen", wert: GELDBOERSE_WERT },
  "geld:geldsack": { name: "Geldsack", mehrzahl: "Geldsäcke", wert: GELDSACK_WERT },
  "geld:kristall": { name: "Kristall", mehrzahl: "Kristalle", wert: KRISTALL_WERT },
  "geld:geldkoffer": { name: "Geldkoffer", mehrzahl: "Geldkoffer", wert: GELDKOFFER_WERT },
};

// ---------- Essen (Shop → Essen bestellen) ----------
// Essen kauft der Shop nicht zurück. `fleisch`: Der Spieler wählt die Haltung, sie steht nur im Namen.
// Alle Gerichte (geld:menue_…) füllen 10 Hungerkeulen und heilen. Zu jedem Menü wählt der Spieler ein Getränk.
export const ESSEN = {
  haltung: ["Bio", "Freiland", "Massentierhaltung"],
  besteck: "minecraft:stone_sword", // liegt jeder Bestellung eines Menüs bei
  heilung: { sekunden: 10, stufe: 2 }, // Regeneration nach jedem Gericht
  getraenke: [
    { id: "geld:kohla", name: "Kohla", wirkung: "10 Sekunden sehr schnell" },
    { id: "geld:rote_kuh", name: "Rote Kuh", wirkung: "kurz schweben" },
    { id: "geld:wasser", name: "Wasser", wirkung: "entfernt schlechte Effekte" },
  ],
  menues: [
    { id: "geld:menue_steak", name: "Steak mit Ofenkartoffel", preis: 50, fleisch: true, bild: "items/geld_menue_steak" },
    { id: "geld:menue_burger", name: "Burger mit Pommes", preis: 50, fleisch: true, bild: "items/geld_menue_burger" },
    { id: "geld:menue_haehnchen", name: "Hähnchenbeine mit Pommes", preis: 50, fleisch: true, bild: "items/geld_menue_haehnchen" },
    { id: "geld:menue_lamm", name: "Lamm mit Ofenkartoffel", preis: 50, fleisch: true, bild: "items/geld_menue_lamm" },
    { id: "geld:menue_doener", name: "Döner", preis: 50, fleisch: true, bild: "items/geld_menue_doener" },
    { id: "geld:menue_schnitzel", name: "Schnitzel mit Pommes", preis: 50, fleisch: true, bild: "items/geld_menue_schnitzel" },
    { id: "geld:menue_pizza", name: "Pizza", preis: 50, bild: "items/geld_menue_pizza" },
    { id: "geld:menue_nudeln_tomate", name: "Nudeln mit Tomatensoße", preis: 50, bild: "items/geld_menue_nudeln_tomate" },
    { id: "geld:menue_nudeln_pesto", name: "Nudeln mit Pesto", preis: 50, bild: "items/geld_menue_nudeln_pesto" },
    { id: "geld:menue_spiegelei", name: "Spiegelei auf Brot", preis: 50, bild: "items/geld_menue_spiegelei" },
    { id: "geld:menue_kuerbissuppe", name: "Kürbissuppe", preis: 50, bild: "items/geld_menue_kuerbissuppe" },
    { id: "geld:menue_sushi", name: "Sushirollen", preis: 50, bild: "items/geld_menue_sushi" },
    { id: "geld:menue_eisbecher", name: "Eisbecher", preis: 50, bild: "items/geld_menue_eisbecher" },
    { id: "minecraft:cake", dazu: "minecraft:candle", name: "Geburtstagskuchen mit Kerze", preis: 50, bild: "items/cake" },
  ],
  zutaten: [
    { id: "minecraft:cooked_beef", name: "Steak", preis: 10, fleisch: true, bild: "items/beef_cooked" },
    { id: "minecraft:cooked_mutton", name: "Hammelfleisch", preis: 10, fleisch: true, bild: "items/mutton_cooked" },
    { id: "minecraft:cooked_chicken", name: "Hähnchen", preis: 10, fleisch: true, bild: "items/chicken_cooked" },
    { id: "minecraft:carrot", name: "Karotte", preis: 6, bild: "items/carrot" },
    { id: "minecraft:potato", name: "Kartoffel", preis: 6, bild: "items/potato" },
    { id: "minecraft:baked_potato", name: "Ofenkartoffel", preis: 6, bild: "items/potato_baked" },
    { id: "minecraft:apple", name: "Apfel", preis: 6, bild: "items/apple" },
    { id: "minecraft:bread", name: "Brot", preis: 6, bild: "items/bread" },
  ],
};

// ---------- Weihnachten ----------
export const WEIHNACHT = {
  maxPreis: 15000, // so viel darf ein Geschenk im Shop höchstens kosten
  proTag: 1, // Geschenke pro Empfänger und Tag, sonst ließe sich mit Verkaufen endlos Geld machen
  maxOffen: 10, // nicht ausgepackte Geschenke pro Empfänger
};

// ---------- Kaufbare Berufe ----------
// Der Bonus kommt direkt beim Abbauen (abbau.js), nur für natürliche Blöcke.
export const GEWERBE = {
  holzfaeller: { name: "Holzfäller", farbe: "§a", preis: 10000, stamm: 7 }, // 9 $ im Shop + 7 $ = 16 $
  minengraeber: { name: "Minengräber", farbe: "§b", preis: 15000, erz: 8, stein: 1 },
  winterdienst: { name: "Winterdienst", farbe: "§f", preis: 7000, schnee: 4 }, // Schnee und Eis, dazu die Wintermütze
};
export const ADMIN_SCHERZ = 10; // „Admin“ im Berufe-Menü: kostet Geld, ist aber immer ausverkauft

// ---------- Gericht ----------
export const GERICHT = {
  kosten: 2000, // zahlt der Ankläger an die Staatskasse
  entschaedigung: 500, // vom Ankläger an jeden Angeklagten, wenn dieser recht bekommt
  maxOffen: 3, // offene Anklagen pro Spieler
  maxAngeklagte: 5, // pro Anklage
  maxHaft: 120, // Minuten, laufen nur online
  gefaengnisRadius: 8, // so weit dürfen Gefangene sich vom festgelegten Punkt entfernen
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
  kreditzinsMax: 10, // Prozent, einmalig beim Aufnehmen; einstellbar in der Bank-Verwaltung (Start: 0)
  kreditFrist: 10000, // Minecraft-Tage bis zur Rückzahlung
  pfandAb: 5, // Pfändung: Items, deren Shop-Preis über diesem Wert liegt
  maxOffeneAntraege: 5, // pro Spieler (Beantragen im Kaufmenü)
};
