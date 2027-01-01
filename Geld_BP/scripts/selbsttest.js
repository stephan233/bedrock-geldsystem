// /geld:selbsttest – nur für die Serverkonsole: prüft hoch über dem Startpunkt Teile, die von der Minecraft-Version
// abhängen (Gruppentruhe, Buch, Blöcke, Items). Das Ergebnis steht im Log, alles wird wieder aufgeräumt.

import { BlockPermutation, EffectTypes, EnchantmentTypes, ItemStack, ItemTypes, system, world } from "@minecraft/server";
import { ESSEN, TIERHEIM, UEBERRASCHUNG } from "./config.js";
import { EXTRA_FIGUREN, EXTRA_KUSCHELTIERE } from "./extras.js";
import { schnellladen } from "./schuss.js";
import { pruefe as pruefeSpender } from "./spender.js";
import { pflanze } from "./pflanzer.js";
import { mitLager } from "./gruppentruhe.js";
import { lassFrei, tierbox, zaehmbar, ZAHM } from "./tierheim.js";
import { AXT, abbaubar, baum, beute, SPITZHACKE } from "./werkzeuge.js";
import { baueTafel, BILDER } from "./werbetafel.js";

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
    await warte(20); // Wesen und Items erscheinen erst kurz danach zuverlässig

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
    for (const id of ["weihnachtsbaum_gross", "weihnachtsbaum_klein"]) {
      try {
        const e = dim.spawnEntity(/** @type {any} */ (`geld:${id}`), ort);
        e.setProperty("geld:geschenke", true);
        await warte(3); // Der neue Wert gilt erst ab dem nächsten Tick
        const wert = e.getProperty("geld:geschenke");
        log(id, wert === true && new ItemStack(`geld:${id}`, 1).amount === 1, String(wert));
        e.remove();
      } catch (e) {
        log(id, false, String(e));
      }
    }
    pruefe("Geschenk", () => {
      const e = dim.spawnEntity(/** @type {any} */ ("geld:geschenk"), ort);
      e.nameTag = "Test";
      e.teleport({ x: ort.x + 0.5, y: ort.y, z: ort.z });
      const ok = e.isValid && e.nameTag === "Test" && Math.abs(e.location.x - ort.x - 0.5) < 0.01;
      e.remove();
      return ok;
    });
    // Die Werte selbst (nutrition …) gibt die Script API für eigene Items nicht heraus
    pruefe("Gerichte", () => {
      const fehlt = ESSEN.menues.filter((x) => x.id.startsWith("geld:") && !new ItemStack(x.id).getComponent("minecraft:food"));
      return fehlt.length === 0 || fehlt.map((x) => x.id).join();
    });
    pruefe("Zusätze", () => {
      const ids = [...Object.keys(EXTRA_KUSCHELTIERE), ...Object.keys(EXTRA_FIGUREN)];
      const fehlt = ids.filter((id) => ItemTypes.get(id) === undefined);
      return fehlt.length === 0 || fehlt.join();
    });
    pruefe("Spender drehen", () => {
      const b = dim.getBlock(ort);
      b.setPermutation(BlockPermutation.resolve("minecraft:dropper", { facing_direction: 2 }));
      b.getComponent("minecraft:inventory").container.setItem(0, new ItemStack("minecraft:dirt", 3));
      b.north().setType("minecraft:dispenser");
      const geaendert = pruefeSpender(b);
      const r = b.permutation.getState("facing_direction");
      const n = b.getComponent("minecraft:inventory").container.getItem(0)?.amount;
      b.getComponent("minecraft:inventory").container.setItem(0, undefined);
      b.north().setType("minecraft:air");
      b.setType("minecraft:air");
      return (geaendert && r !== 2 && n === 3) || `${geaendert}, Richtung ${r}, Inhalt ${n}`;
    });
    pruefe("Schnellladen", () => {
      const s = new ItemStack("minecraft:crossbow", 1);
      s.getComponent("minecraft:enchantable")?.addEnchantment({ type: EnchantmentTypes.get("quick_charge"), level: 1 });
      return schnellladen(s);
    });
    pruefe("Pfeil mit Namen", () => {
      const e = dim.spawnEntity("minecraft:arrow", ort);
      e.nameTag = "§c";
      const ok = e.nameTag === "§c" && e.getComponent("minecraft:projectile") !== undefined;
      dim.spawnParticle("geld:schuss", ort);
      e.remove();
      return ok;
    });
    pruefe("Zeitung und Karte merken sich Daten", () => {
      const e = dim.spawnEntity(/** @type {any} */ ("geld:zeitung"), ort);
      e.setDynamicProperty("geld:nr", 7);
      const n = e.getDynamicProperty("geld:nr");
      e.remove();
      const s = new ItemStack("geld:schatzkarte", 1);
      s.setDynamicProperty("geld:ziel", "x");
      return (n === 7 && s.getDynamicProperty("geld:ziel") === "x") || `${n}, ${s.getDynamicProperty("geld:ziel")}`;
    });
    pruefe("Sitzkissen", () => {
      const e = dim.spawnEntity(/** @type {any} */ ("geld:sitzkissen"), ort);
      const sitze = e.getComponent("minecraft:rideable")?.seatCount;
      e.remove();
      return sitze === 1 || `Sitze ${sitze}`;
    });
    for (const g of ESSEN.nurRestaurant) pruefe(g.name, () => new ItemStack(g.id, 1).typeId === g.id);
    for (const [art, name] of Object.values(TIERHEIM.tiere).flatMap((k) => k.arten)) {
      pruefe(`Tier ${name}`, () => {
        // Zahme Arten 20-mal, weil Minecraft manchmal ein Jungtier würfelt.
        for (let i = 0; i < (ZAHM.includes(art) ? 20 : 1); i++) {
          const e = lassFrei(dim, ort, art, "Test", undefined);
          const zahm = zaehmbar(e);
          const ok = e.typeId === `minecraft:${art}` && e.nameTag === "Test" && (zahm || !ZAHM.includes(art));
          const text = `${e.typeId}, zähmbar ${zahm}, Versuch ${i + 1}`;
          e.remove();
          if (!ok) return text;
        }
        return true;
      });
    }
    pruefe("Transportbox im Lager", () => {
      mitLager(dim, ort, undefined, "geld:selbsttest_a", (c) => c.setItem(0, tierbox("wolf", "Hund", "Bello")));
      const s = mitLager(dim, ort, "geld:selbsttest_a", undefined, (c) => c.getItem(0)?.clone());
      return (s?.getDynamicProperty("geld:tier") === "wolf" && s.getDynamicProperty("geld:tiername") === "Bello") || `${s?.typeId} ${s?.getDynamicProperty("geld:tier")}`;
    });
    try {
      const w = baueTafel(dim, { nr: 0, x: Math.floor(ort.x), y: ort.y, z: Math.floor(ort.z), r: 1, tafel: { v: 0, gross: true, bild: BILDER.length - 1, text: "Test Text" } });
      await warte(3);
      const wert = `${w[0].getProperty("geld:bild")} ${w[0].getProperty("geld:gross")} ${w[1].nameTag} ${Math.round(w[0].getRotation().y)}`;
      log("Werbetafel", wert === `${BILDER.length - 1} 1 §fTest Text 90`, wert);
      w.forEach((e) => e.remove());
    } catch (e) {
      log("Werbetafel", false, String(e));
    }
    try {
      const e = dim.spawnEntity(/** @type {any} */ ("geld:tierpfleger"), ort);
      e.setDynamicProperty("geld:name", "Test");
      const x = e.location.x;
      e.addEffect("freezing", 40);
      await warte(3);
      log("Tierpfleger", e.isValid && e.location.x === x && e.getDynamicProperty("geld:name") === "Test", String(e.isValid));
      e.remove();
    } catch (e) {
      log("Tierpfleger", false, String(e));
    }
    for (const [name, id, soll] of [["Stein", "stone", "cobblestone"], ["Diamanterz", "diamond_ore", "diamond"], ["Obsidian", "obsidian", "obsidian"], ["Erde", "dirt", "dirt"], ["Tiefenschiefer", "deepslate", "cobbled_deepslate"]])
      pruefe(`Spitzhacke ${name}`, () => {
        const b = dim.getBlock(ort);
        b.setType(`minecraft:${id}`);
        const geht = abbaubar(b.permutation);
        const s = beute(b, new ItemStack(SPITZHACKE, 1));
        b.setType("minecraft:air");
        return (geht && s[0]?.typeId === `minecraft:${soll}`) || `abbaubar ${geht}, ${s.map((x) => x.typeId).join()}`;
      });
    pruefe("Spitzhacke mit Behutsamkeit", () => {
      const s = new ItemStack(SPITZHACKE, 1);
      s.getComponent("minecraft:enchantable").addEnchantment({ type: EnchantmentTypes.get("silk_touch"), level: 1 });
      const b = dim.getBlock(ort);
      b.setType("minecraft:stone");
      const r = beute(b, s)[0]?.typeId;
      b.setType("minecraft:air");
      return r === "minecraft:stone" || String(r);
    });
    pruefe("Spitzhacke verschont Holz und Grundgestein", () => !["oak_planks", "bedrock", "chest"].some((x) => abbaubar(BlockPermutation.resolve(`minecraft:${x}`))) || ["oak_planks", "bedrock", "chest"].filter((x) => abbaubar(BlockPermutation.resolve(`minecraft:${x}`))).join());
    for (const id of UEBERRASCHUNG.eier.map((x) => `geld:ei_${x.preis}`)) pruefe(id, () => new ItemStack(id, 1).typeId === id);
    pruefe("Gewinne", () => {
      const fehlt = Object.values(UEBERRASCHUNG.preise).flat().filter((x) => ItemTypes.get(x.id) === undefined);
      return fehlt.length === 0 || fehlt.map((x) => x.id).join();
    });
    for (const id of ["schein_plus", "schein_minus", "hungerkeule", "herz"]) pruefe(`Partikel ${id}`, () => (dim.spawnParticle(`geld:${id}`, ort), true));
    try {
      const e = dim.spawnEntity(/** @type {any} */ ("geld:eierhaendler"), ort);
      await warte(3);
      log("Eierhändler", e.isValid && e.typeId === "geld:eierhaendler");
      e.remove();
    } catch (e) {
      log("Eierhändler", false, String(e));
    }
    pruefe("Frost", () => EffectTypes.get("freezing") !== undefined);
    pruefe("Pflanzer", () => {
      const gras = dim.getBlock({ ...ort, y: ort.y - 12 });
      gras.setType("minecraft:grass_block");
      const ok = pflanze(gras);
      const stamm = gras.above(1).typeId;
      const holz = stamm === "minecraft:oak_log" ? baum(gras.above(1), stamm) : [];
      const brett = holz.length ? beute(holz[0], new ItemStack(AXT, 1)).map((s) => s.typeId).join() : "";
      log("Axt findet den Baum", holz.length >= 3 && brett === stamm, `${holz.length} Stämme, ${brett}`);
      for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) for (let y = 0; y <= 7; y++) {
        const b = gras.offset({ x, y, z });
        if (["minecraft:oak_log", "minecraft:oak_leaves", "minecraft:dirt"].includes(b?.typeId ?? "")) b?.setType("minecraft:air");
      }
      return (ok && stamm === "minecraft:oak_log") || `${ok} ${stamm}`;
    });
    pruefe("Absperrband", () => {
      const b = dim.getBlock(ort);
      b.setPermutation(BlockPermutation.resolve("geld:absperrband", /** @type {any} */ ({ "geld:richtung": 1 })));
      const ok = b.typeId === "geld:absperrband";
      b.setType("minecraft:air");
      return ok;
    });
    pruefe("Rahmen", () => typeof BlockPermutation.resolve("minecraft:frame").getState("facing_direction") === "number");
    pruefe("Bett", () => {
      const p = BlockPermutation.resolve("minecraft:bed");
      return (typeof p.getState("head_piece_bit") === "boolean" && typeof p.getState("direction") === "number") || JSON.stringify(p.getAllStates());
    });
    for (const id of ["schnurrbart", "kreditkarte", "wintermuetze", "fischerhut", "zeitung", "schatzkarte", "kochmuetze", "kochloeffel", "sitzkissen", "absperrband", "kuscheltier", "kuschel_schattenling", "kuschel_hai", "kuschel_wolf", "kuschel_schwein", "zylinder", "peruecke", "weihnachtsmuetze", "weihnachtsjacke", "weihnachtshose", "weihnachtsstiefel", "kohla", "kohla_eis", "tierbox", "maklerhemd", "spitzhacke", "axt", "grubenhelm", "anzug", "anzughose", "graue_haare", "handschellen", "rote_kuh", "wasser", "dollarmuenze", "dollarschein", "pflanzer"]) pruefe(id, () => new ItemStack(`geld:${id}`, 1).typeId === `geld:${id}`);
  } finally {
    for (const id of ["geld:selbsttest_a", "geld:selbsttest_b"]) world.structureManager.delete(id);
    dim.runCommand(`tickingarea remove ${GEBIET}`);
    console.warn("[Selbsttest] fertig");
  }
}
