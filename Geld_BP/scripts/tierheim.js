// Tierheim: Operatoren stellen mit /tierheim einen Tierpfleger auf, jeder ist ein eigenes Tierheim mit eigenem Namen.
// Klick auf ihn öffnet den Tier-Shop, einen anderen Weg dorthin gibt es nicht. Jedes Tier hat einen Namen.
// Verkauft wird eine Transportbox statt eines Spawn-Eis, damit sie nicht in einen Spawner passt.
//
// Speicher: Wesen geld:tierpfleger: geld:tiere { <Kategorie>: [{ n: Name, a: Nr der Art }] } · Item geld:tierbox: geld:tier, geld:tiername

import { EntityTypes, ItemStack, Player, system, world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { TIERHEIM } from "./config.js";
import { fliege, HERZ } from "./partikel.js";
import { darfBauen, davor, verboten } from "./bereiche.js";
import { kasse, setzeKasse } from "./steuern.js";
import { abbuchen, fehler, fmt, geldGesperrt, gibStack, inventar, istOperator, ladeJson, saubererText, speichereJson, stand, zeige } from "./konto.js";

const PFLEGER = "geld:tierpfleger";
export const TIERBOX = "geld:tierbox";
const B = "§2[Tierheim]§f";
const NAMEN = TIERHEIM.namen.split(" ");
const KATEGORIEN = Object.entries(TIERHEIM.tiere);
const heimName = (e) => String(e.getDynamicProperty("geld:name") ?? "Tierheim");

async function menue(p, titel, body, eintraege) {
  const f = new ActionFormData().title(titel).body(body);
  for (const [t] of eintraege) f.button(t);
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return undefined;
  return eintraege[r.selection]?.[1]();
}

// ---------- Bestand ----------

const zufall = (n) => Math.floor(Math.random() * n);
/** Tiere einer Kategorie, bei Bedarf aufgefüllt. Kein Name kommt darin doppelt vor. */
function tiere(e, key) {
  const alle = ladeJson(e, "geld:tiere");
  const liste = alle[key] ?? [];
  if (liste.length < TIERHEIM.auswahl) {
    while (liste.length < TIERHEIM.auswahl) {
      const frei = NAMEN.filter((n) => !liste.some((x) => x.n === n));
      liste.push({ n: frei[zufall(frei.length)], a: zufall(TIERHEIM.tiere[key].arten.length) });
    }
    speichereJson(e, "geld:tiere", { ...alle, [key]: liste });
  }
  return liste;
}

// ---------- Kaufen ----------

function heim(p, e) {
  if (!e.isValid || geldGesperrt(p)) return undefined;
  /** @type {[string, () => any][]} */
  const a = KATEGORIEN.filter(([, k]) => k.arten.every(([id]) => EntityTypes.get(`minecraft:${id}`) !== undefined)).map(([key, k]) => [`${k.name}\n§2${fmt(k.preis)}`, () => kategorie(p, e, key)]);
  if (istOperator(p)) a.push(["§cTierheim verwalten (Operator)", () => verwalten(p, e)]);
  return menue(p, `§2${heimName(e)}`, `Willkommen! Unsere Tiere suchen ein Zuhause.\nKontostand: §a${fmt(stand(p))}`, a);
}

function kategorie(p, e, key) {
  if (!e.isValid) return undefined;
  const k = TIERHEIM.tiere[key];
  /** @type {[string, () => any][]} */
  const a = tiere(e, key).map((t) => [`${t.n}\n§8${k.arten[t.a][1]}, §2${fmt(k.preis)}`, () => kaufen(p, e, key, t.n)]);
  a.push(["§7« Zurück", () => heim(p, e)]);
  return menue(p, k.name, `Wer darf mit zu dir?${k.wasser ? "\n§7Fische kannst du nur im Wasser freilassen." : ""}`, a);
}

async function kaufen(p, e, key, name) {
  const k = TIERHEIM.tiere[key];
  const f = new ModalFormData()
    .title(`${name} adoptieren`)
    .textField(`Kosten: §e${fmt(k.preis)}§r, du hast ${fmt(stand(p))}.\nDu bekommst eine Transportbox. Klick damit auf den Boden, dann kommt dein Tier heraus.\n\nName (du kannst ihn ändern)`, name, { defaultValue: name })
    .submitButton("Adoptieren");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues || !e.isValid) return undefined;
  const liste = tiere(e, key);
  const t = liste.find((x) => x.n === name);
  if (!t) return fehler(p, `${name} hat gerade jemand anderes adoptiert.`);
  if (inventar(p).emptySlotsCount < 1) return fehler(p, "Mach erst einen Platz im Inventar frei.");
  if (!abbuchen(p, k.preis)) return fehler(p, `Zu wenig Geld: ${name} kostet ${fmt(k.preis)}, du hast ${fmt(stand(p))}.`);
  setzeKasse(kasse() + k.preis);
  speichereJson(e, "geld:tiere", { ...ladeJson(e, "geld:tiere"), [key]: liste.filter((x) => x !== t) });
  const [art, artName] = k.arten[t.a];
  const eigener = saubererText(r.formValues[0], 24) || name;
  gibStack(p, tierbox(art, artName, eigener));
  fliege(p, HERZ);
  p.sendMessage(`${B} §a${eigener} gehört jetzt zu dir! §fKlick mit der Transportbox auf den Boden${k.wasser ? " im Wasser" : ""}.`);
  return undefined;
}

export function tierbox(art, artName, name) {
  const s = new ItemStack(TIERBOX, 1);
  s.nameTag = `§r${name} §7(${artName})`;
  s.setLore(["§7Auf den Boden klicken = freilassen"]);
  s.setDynamicProperty("geld:tier", art);
  s.setDynamicProperty("geld:tiername", name);
  return s;
}

// ---------- Freilassen ----------

/** Diese Arten sollen immer zahm aus der Box kommen. */
export const ZAHM = ["wolf", "cat", "parrot", "horse", "donkey", "llama"];

/** Lässt sich das Tier zähmen? */
export const zaehmbar = (e) => !!(e.getComponent("minecraft:tameable") ?? e.getComponent("minecraft:tamemount"));

/**
 * Tier erscheinen lassen und zähmen. Minecraft würfelt manchmal ein Jungtier, und junge Reittiere
 * lassen sich nicht zähmen. Dann wird neu gewürfelt.
 */
export function lassFrei(dim, ort, art, name, p) {
  const neu = () => dim.spawnEntity(`minecraft:${art}`, ort, { initialPersistence: true });
  let e = neu();
  for (let i = 0; i < 50 && ZAHM.includes(art) && !zaehmbar(e); i++) {
    e.remove();
    e = neu();
  }
  e.nameTag = name;
  if (p) {
    e.getComponent("minecraft:tameable")?.tame(p);
    e.getComponent("minecraft:tamemount")?.tameToPlayer(true, p);
  }
  return e;
}

function freilassen(p, block, seite) {
  const inv = inventar(p);
  const slot = p.selectedSlotIndex;
  const s = inv.getItem(slot);
  if (s?.typeId !== TIERBOX) return undefined;
  const art = String(s.getDynamicProperty("geld:tier") ?? "");
  const k = Object.values(TIERHEIM.tiere).find((x) => x.arten.some(([id]) => id === art));
  if (!k) return fehler(p, "Diese Transportbox ist leer.");
  const ziel = block.dimension.getBlock(davor(block, seite));
  if (!ziel) return undefined;
  if (!darfBauen(p, ziel)) return verboten(p, ziel);
  const wasser = /water$/.test(ziel.typeId);
  if (k.wasser && !wasser) return fehler(p, "Fische brauchen Wasser. Klick auf den Grund eines Gewässers.");
  if (!ziel.isAir && !wasser) return fehler(p, "Hier ist kein Platz.");
  lassFrei(block.dimension, ziel.bottomCenter(), art, String(s.getDynamicProperty("geld:tiername") ?? ""), p);
  inv.setItem(slot, undefined);
  block.dimension.playSound("random.pop", ziel.bottomCenter());
  return undefined;
}

// ---------- Operatoren ----------

export async function tierheimAufstellen(p) {
  if (!istOperator(p)) return fehler(p, "Nur für Operatoren.");
  const f = new ModalFormData().title("Tierheim eröffnen").textField("Der Tierpfleger steht dann genau hier und schaut in deine Richtung.\n\nName des Tierheims", "z. B. Tierheim Pfötchen").submitButton("Eröffnen");
  const ort = { x: Math.floor(p.location.x) + 0.5, y: p.location.y, z: Math.floor(p.location.z) + 0.5 };
  const dim = p.dimension;
  const y = p.getRotation().y;
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues || !istOperator(p)) return undefined;
  const e = dim.spawnEntity(/** @type {any} */ (PFLEGER), ort);
  e.setRotation({ x: 0, y });
  benenne(e, saubererText(r.formValues[0], 30) || "Tierheim");
  p.sendMessage(`${B} §a„${heimName(e)}“ ist eröffnet. §7Umbenennen, umsetzen oder schließen: Tierpfleger anklicken → Tierheim verwalten.`);
  return undefined;
}

function benenne(e, name) {
  e.setDynamicProperty("geld:name", name);
  e.nameTag = `§2${name}`;
}

async function verwalten(p, e) {
  return menue(p, heimName(e), "Was möchtest du ändern?", [
    ["Umbenennen", async () => {
      const r = await zeige(new ModalFormData().title("Umbenennen").textField("Name des Tierheims", "", { defaultValue: heimName(e) }).submitButton("Speichern"), p);
      const name = saubererText(r?.formValues?.[0], 30);
      if (name && e.isValid && istOperator(p)) benenne(e, name);
    }],
    ["Zu mir holen\n§8Der Pfleger steht dann, wo du gerade stehst", () => {
      if (e.isValid && istOperator(p)) e.teleport({ x: Math.floor(p.location.x) + 0.5, y: p.location.y, z: Math.floor(p.location.z) + 0.5 });
    }],
    ["§cTierheim schließen", () => menue(p, "Sicher?", "Der Tierpfleger verschwindet. Verkaufte Tiere bleiben bei ihren Besitzern.", [
      ["§cSchließen", () => {
        if (!e.isValid || !istOperator(p)) return;
        p.sendMessage(`${B} „${heimName(e)}“ ist geschlossen.`);
        e.remove();
      }],
      ["Abbrechen", () => undefined],
    ])],
    ["§7« Zurück", () => heim(p, e)],
  ]);
}

// ---------- Start ----------

export function initTierheim() {
  const letzter = new Map(); // Spieler-ID → Tick: Ein Klick kann zwei Ereignisse auslösen
  const einmal = (p, e) => {
    if (system.currentTick - (letzter.get(p.id) ?? -99) < 5) return;
    letzter.set(p.id, system.currentTick);
    void heim(p, e);
  };
  world.beforeEvents.playerInteractWithEntity.subscribe((ev) => {
    if (ev.target.typeId !== PFLEGER) return;
    ev.cancel = true;
    const { player: p, target: e } = ev;
    system.run(() => einmal(p, e));
  });
  world.afterEvents.entityHitEntity.subscribe(({ damagingEntity: p, hitEntity: e }) => {
    if (p instanceof Player && e.isValid && e.typeId === PFLEGER) einmal(p, e);
  });
  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    if (ev.itemStack?.typeId !== TIERBOX) return;
    ev.cancel = true;
    if (!ev.isFirstEvent) return;
    const { player: p, block, blockFace } = ev;
    system.run(() => freilassen(p, block, blockFace));
  });
  world.afterEvents.playerLeave.subscribe(({ playerId }) => letzter.delete(playerId));
}
